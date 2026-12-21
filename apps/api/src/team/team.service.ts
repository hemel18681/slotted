import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Clock, CLOCK } from '../common/clock';
import type { Role, SessionUser } from '../common/request';
import { DB, Db } from '../db/db';

export interface Hours {
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface TimeOff {
  id: string;
  startsAt: Date;
  endsAt: Date;
  reason: string | null;
}

export interface Member {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  color: string;
  bio: string | null;
  bookable: boolean;
  active: boolean;
  canSignIn: boolean;
  serviceIds: string[];
  hours: Hours[];
  timeOff: TimeOff[];
}

export interface MemberInput {
  name: string;
  email: string | null;
  role: Role;
  color: string;
  bio: string | null;
  bookable: boolean;
  active: boolean;
  serviceIds: string[];
}

@Injectable()
export class TeamService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<Member[]> {
    const people = await this.db.query<Omit<Member, 'hours' | 'timeOff'>>(
      `select s.id, s.name, s.email, s.role, s.color, s.bio, s.bookable, s.active,
              s.password_hash is not null as "canSignIn",
              coalesce(array_agg(ss.service_id) filter (where ss.service_id is not null), '{}') as "serviceIds"
         from staff s left join staff_services ss on ss.staff_id = s.id
        group by s.id order by s.active desc, s.name`,
    );
    const hours = await this.db.query<Hours & { staffId: string }>(
      `select staff_id as "staffId", weekday, start_min as "startMin", end_min as "endMin"
         from working_hours order by weekday, start_min`,
    );
    const off = await this.db.query<TimeOff & { staffId: string }>(
      `select id, staff_id as "staffId", starts_at as "startsAt", ends_at as "endsAt", reason
         from time_off where ends_at > $1 order by starts_at`,
      [this.clock.now()],
    );
    return people.map((p) => ({
      ...p,
      hours: hours.filter((h) => h.staffId === p.id).map(({ weekday, startMin, endMin }) => ({ weekday, startMin, endMin })),
      timeOff: off.filter((t) => t.staffId === p.id).map(({ id, startsAt, endsAt, reason }) => ({ id, startsAt, endsAt, reason })),
    }));
  }

  async get(id: string): Promise<Member> {
    const found = (await this.list()).find((m) => m.id === id);
    if (!found) throw new NotFoundException('Team member not found');
    return found;
  }

  /** Team members as a team member may see them: their own record whole, others by name and colour only. */
  async listFor(user: SessionUser): Promise<Member[]> {
    const all = await this.list();
    if (user.role === 'owner') return all;
    return all.map((m) => (m.id === user.id ? m : { ...m, email: null, canSignIn: false, hours: [], timeOff: [] }));
  }

  async create(input: MemberInput & { colorGiven?: boolean }): Promise<Member> {
    const id = await this.db.transaction(async (tx) => {
      // A new person gets a colour nobody uses yet, so the calendar can tell people apart.
      let color = input.color;
      if (!input.colorGiven) {
        const used = new Set((await tx.query<{ color: string }>('select lower(color) as color from staff where active')).map((r) => r.color));
        color = TEAM_COLORS.find((c) => !used.has(c)) ?? input.color;
      }
      const [row] = await tx
        .query<{ id: string }>(
          `insert into staff (name, email, role, color, bio, bookable, active) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [input.name, input.email, input.role, color, input.bio, input.bookable, input.active],
        )
        .catch(rethrowDuplicateEmail);
      // Starting hours: the business's opening hours, so a new person is bookable straight away.
      await tx.query(
        `insert into working_hours (staff_id, weekday, start_min, end_min)
         select $1, weekday, start_min, end_min from business_hours`,
        [row.id],
      );
      for (const serviceId of new Set(input.serviceIds)) {
        await tx.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [row.id, serviceId]);
      }
      return row.id;
    });
    return this.get(id);
  }

  async update(id: string, patch: Partial<MemberInput>, actor: SessionUser): Promise<Member> {
    const current = await this.get(id);
    const losingOwner = current.role === 'owner' && ((patch.role && patch.role !== 'owner') || patch.active === false);
    if (losingOwner) {
      const [{ n }] = await this.db.query<{ n: number }>("select count(*)::int as n from staff where role = 'owner' and active");
      if (n <= 1) throw new ConflictException('The business needs at least one active owner');
    }
    if (id === actor.id && patch.active === false) throw new ConflictException("You can't deactivate yourself");
    await this.db.transaction(async (tx) => {
      const cols: Record<string, string> = { name: 'name', email: 'email', role: 'role', color: 'color', bio: 'bio', bookable: 'bookable', active: 'active' };
      const entries = Object.entries(patch).filter(([k, v]) => k in cols && v !== undefined);
      if (entries.length) {
        const sets = entries.map(([k], i) => `${cols[k]} = $${i + 2}`);
        await tx.query(`update staff set ${sets.join(', ')} where id = $1`, [id, ...entries.map(([, v]) => v)]).catch(rethrowDuplicateEmail);
      }
      if (patch.serviceIds) {
        await tx.query('delete from staff_services where staff_id = $1', [id]);
        for (const serviceId of new Set(patch.serviceIds)) {
          await tx.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [id, serviceId]);
        }
      }
      if (patch.active === false) await tx.query('delete from sessions where staff_id = $1', [id]);
    });
    return this.get(id);
  }

  /** Replaces a person's weekly hours. Windows on one day may not overlap. */
  async setHours(id: string, hours: Hours[], actor: SessionUser): Promise<Member> {
    this.assertSelfOrOwner(id, actor);
    await this.get(id);
    const byDay = new Map<number, Hours[]>();
    for (const h of hours) byDay.set(h.weekday, [...(byDay.get(h.weekday) ?? []), h]);
    for (const [day, list] of byDay) {
      const sorted = [...list].sort((a, b) => a.startMin - b.startMin);
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].startMin < sorted[i - 1].endMin) {
          throw new BadRequestException({ message: 'Some fields need attention', fields: { hours: `Times overlap on day ${day}` } });
        }
      }
    }
    await this.db.transaction(async (tx) => {
      await tx.query('delete from working_hours where staff_id = $1', [id]);
      for (const h of hours) {
        await tx.query('insert into working_hours (staff_id, weekday, start_min, end_min) values ($1, $2, $3, $4)', [id, h.weekday, h.startMin, h.endMin]);
      }
    });
    return this.get(id);
  }

  async addTimeOff(id: string, input: { startsAt: Date; endsAt: Date; reason: string | null }, actor: SessionUser) {
    this.assertSelfOrOwner(id, actor);
    await this.get(id);
    if (input.endsAt <= input.startsAt) throw new BadRequestException({ message: 'Some fields need attention', fields: { endsAt: 'End after the start' } });
    const [row] = await this.db.query<TimeOff>(
      `insert into time_off (staff_id, starts_at, ends_at, reason, created_by) values ($1, $2, $3, $4, $5)
       returning id, starts_at as "startsAt", ends_at as "endsAt", reason`,
      [id, input.startsAt, input.endsAt, input.reason, actor.id],
    );
    // Bookings already in that time stay as they are; they come back as clashes to move or cancel.
    const clashes = await this.db.query<{ id: string; startsAt: Date; customerName: string; serviceName: string }>(
      `select b.id, b.starts_at as "startsAt", c.name as "customerName", b.service_name as "serviceName"
         from bookings b join customers c on c.id = b.customer_id
        where b.staff_id = $1 and b.status = 'confirmed' and b.starts_at < $3 and b.ends_at > $2
        order by b.starts_at`,
      [id, input.startsAt, input.endsAt],
    );
    return { ...row, clashes };
  }

  async removeTimeOff(id: string, timeOffId: string, actor: SessionUser): Promise<void> {
    this.assertSelfOrOwner(id, actor);
    const rows = await this.db.query('delete from time_off where id = $1 and staff_id = $2 returning id', [timeOffId, id]);
    if (!rows.length) throw new NotFoundException('Time off not found');
  }

  private assertSelfOrOwner(id: string, actor: SessionUser) {
    if (actor.role !== 'owner' && actor.id !== id) throw new ForbiddenException('You can change only your own hours and time off');
  }
}

/** The calendar colours, in the order new people get them. */
export const TEAM_COLORS = ['#7a2e55', '#2f6f62', '#b5632d', '#3d5a99', '#8a6d1f', '#5b4b8a', '#a3322b', '#1f6f8b'];

function rethrowDuplicateEmail(err: unknown): never {
  const e = err as { code?: string; message?: string };
  if (e?.code === '23505' || e?.message?.includes('staff_email_key')) {
    throw new BadRequestException({ message: 'Some fields need attention', fields: { email: 'Someone on the team already uses this email' } });
  }
  throw err;
}
