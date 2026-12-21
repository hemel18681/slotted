import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AvailabilityService } from '../availability/availability.service';
import { localDate, localDaysToRange } from '../availability/engine';
import { AppConfig, CONFIG } from '../config';
import { Clock, CLOCK } from '../common/clock';
import { signManageToken } from '../common/crypto';
import { isOverlapError, SlotTakenException, TooLateToChangeException } from '../common/errors';
import type { SessionUser } from '../common/request';
import { DB, Db, Queryable } from '../db/db';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';

export type BookingStatus = 'confirmed' | 'cancelled' | 'completed' | 'no_show';

export interface NewBooking {
  serviceId: string;
  staffId?: string;
  start: Date;
  customer: { name: string; email?: string | null; phone?: string };
  note?: string | null;
}

/** Who is acting: a customer through their link, or a signed-in staff member. */
export type Actor = { kind: 'customer' } | { kind: 'staff'; user: SessionUser };

const actorLabel = (a: Actor) => (a.kind === 'customer' ? 'customer' : `staff:${a.user.id}`);
/** The team member who made a change, so they aren't emailed about their own change. */
const actorStaff = (a: Actor) => (a.kind === 'staff' ? a.user.id : null);

/**
 * All booking writes take one transaction-scoped advisory lock, so two people
 * clicking the same time are handled one after the other: the second sees the
 * first one's booking and gets a clear "just taken". The exclusion constraint on
 * the table backs this up if a write ever skips the lock. One lock per business
 * is plenty for a small business (hundreds of bookings a minute).
 */
const BOOKING_LOCK = 5311;

const SELECT_BOOKING = `select b.id, b.status, b.source, b.starts_at as "startsAt", b.ends_at as "endsAt",
    b.service_id as "serviceId", b.service_name as "serviceName", b.price_cents as "priceCents",
    b.staff_id as "staffId", st.name as "staffName", st.color as "staffColor",
    b.customer_id as "customerId", c.name as "customerName", c.email as "customerEmail", c.phone as "customerPhone",
    b.customer_note as "note", b.cancel_reason as "cancelReason", b.created_at as "createdAt"
  from bookings b join staff st on st.id = b.staff_id join customers c on c.id = b.customer_id`;

@Injectable()
export class BookingsService {
  private readonly logger = new Logger('Bookings');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly availability: AvailabilityService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(input: NewBooking, actor: Actor): Promise<{ id: string; manageToken: string }> {
    const id = await this.db
      .transaction(async (tx) => {
        await tx.query('select pg_advisory_xact_lock($1)', [BOOKING_LOCK]);
        const business = await this.settings.get(tx);
        const staffId = await this.pickStaff(tx, input.serviceId, input.staffId, input.start, actor, business.timezone);

        // Customers are matched by email; one without an email is a new record each time.
        const [customer] = await tx.query<{ id: string }>(
          input.customer.email
            ? `insert into customers (name, email, phone) values ($1, $2, $3)
               on conflict (lower(email)) do update set name = excluded.name, phone = coalesce(excluded.phone, customers.phone)
               returning id`
            : `insert into customers (name, email, phone) values ($1, $2, $3) returning id`,
          [input.customer.name, input.customer.email ?? null, input.customer.phone ?? null],
        );
        const [service] = await tx.query<{ name: string; duration_min: number; buffer_before_min: number; buffer_after_min: number; price_cents: number | null }>(
          'select name, duration_min, buffer_before_min, buffer_after_min, price_cents from services where id = $1',
          [input.serviceId],
        );
        const t = timing(input.start, service);
        const [row] = await tx.query<{ id: string }>(
          `insert into bookings (service_id, staff_id, customer_id, starts_at, ends_at, busy_from, busy_until,
                                 source, customer_note, service_name, price_cents)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
          [input.serviceId, staffId, customer.id, t.startsAt, t.endsAt, t.busyFrom, t.busyUntil,
            actor.kind === 'customer' ? 'online' : 'staff', input.note ?? null, service.name, service.price_cents],
        );
        await this.event(tx, row.id, 'created', actor, { start: t.startsAt.toISOString(), staffId });
        await this.notifications.queue(tx, row.id, 'confirmation');
        await this.notifications.queueStaff(tx, row.id, 'staff_new', staffId, actorStaff(actor));
        await this.notifications.queueReminders(tx, row.id, t.startsAt, business.reminderOffsetsMin);
        return row.id;
      })
      .catch(rethrowOverlap);
    await this.sendNow(id);
    return { id, manageToken: signManageToken(id, this.config.appSecret) };
  }

  async reschedule(id: string, input: { start: Date; staffId?: string }, actor: Actor) {
    await this.db
      .transaction(async (tx) => {
        await tx.query('select pg_advisory_xact_lock($1)', [BOOKING_LOCK]);
        const b = await this.load(tx, id, actor);
        if (b.status !== 'confirmed') throw new ConflictException('Only confirmed bookings can be moved');
        const business = await this.settings.get(tx);
        if (actor.kind === 'customer') this.assertBeforeCutoff(b.starts_at, business.cancelCutoffMin, business.phone);
        // Keep the same person unless another is asked for; "any" lets the system choose.
        const wanted = input.staffId === 'any' ? undefined : (input.staffId ?? b.staff_id);
        const staffId = await this.pickStaff(tx, b.service_id, wanted, input.start, actor, business.timezone, id);
        const [service] = await tx.query<{ duration_min: number; buffer_before_min: number; buffer_after_min: number }>(
          'select duration_min, buffer_before_min, buffer_after_min from services where id = $1',
          [b.service_id],
        );
        const t = timing(input.start, service);
        await tx.query(
          `update bookings set starts_at = $2, ends_at = $3, busy_from = $4, busy_until = $5, staff_id = $6, updated_at = $7 where id = $1`,
          [id, t.startsAt, t.endsAt, t.busyFrom, t.busyUntil, staffId, this.clock.now()],
        );
        await this.event(tx, id, 'rescheduled', actor, { from: new Date(b.starts_at).toISOString(), to: t.startsAt.toISOString(), staffId });
        await this.notifications.skipPending(tx, id, ['reminder']);
        await this.notifications.skipPending(tx, id, ['staff_new', 'staff_moved']);
        await this.notifications.queue(tx, id, 'rescheduled');
        if (staffId !== b.staff_id) {
          await this.notifications.queueStaff(tx, id, 'staff_new', staffId, actorStaff(actor));
          await this.notifications.queueStaff(tx, id, 'staff_moved_away', b.staff_id, actorStaff(actor));
        } else {
          await this.notifications.queueStaff(tx, id, 'staff_moved', staffId, actorStaff(actor));
        }
        await this.notifications.queueReminders(tx, id, t.startsAt, business.reminderOffsetsMin);
      })
      .catch(rethrowOverlap);
    await this.sendNow(id);
  }

  async cancel(id: string, reason: string | null, actor: Actor, notifyCustomer = true) {
    await this.db.transaction(async (tx) => {
      const b = await this.load(tx, id, actor);
      if (b.status === 'cancelled') return;
      if (b.status !== 'confirmed') throw new ConflictException('This visit is already marked ' + b.status.replace('_', '-'));
      const business = await this.settings.get(tx);
      if (actor.kind === 'customer') this.assertBeforeCutoff(b.starts_at, business.cancelCutoffMin, business.phone);
      await tx.query(`update bookings set status = 'cancelled', cancelled_at = $2, cancel_reason = $3, updated_at = $2 where id = $1`, [
        id,
        this.clock.now(),
        reason,
      ]);
      await this.event(tx, id, 'cancelled', actor, reason ? { reason } : {});
      await this.notifications.skipPending(tx, id, ['reminder', 'confirmation', 'rescheduled', 'staff_new', 'staff_moved']);
      if (notifyCustomer) await this.notifications.queue(tx, id, 'cancelled');
      await this.notifications.queueStaff(tx, id, 'staff_cancelled', b.staff_id, actorStaff(actor));
    });
    await this.sendNow(id);
  }

  /** Staff mark a visit that has started as completed or no-show, or undo that. */
  async setOutcome(id: string, status: 'completed' | 'no_show' | 'confirmed', user: SessionUser) {
    await this.db.transaction(async (tx) => {
      const b = await this.load(tx, id, { kind: 'staff', user });
      if (b.status === 'cancelled') throw new ConflictException('This booking is cancelled');
      if (status !== 'confirmed' && new Date(b.starts_at).getTime() > this.clock.now().getTime()) {
        throw new ConflictException("This visit hasn't started yet");
      }
      if (b.status === status) return;
      await tx.query('update bookings set status = $2, updated_at = $3 where id = $1', [id, status, this.clock.now()]);
      await this.event(tx, id, status === 'confirmed' ? 'reopened' : status, { kind: 'staff', user }, {});
    });
  }

  /** What the customer's manage page shows. No internal ids beyond what it needs. */
  async forCustomer(id: string) {
    const business = await this.settings.get();
    const [b] = await this.db.query<{
      id: string;
      status: BookingStatus;
      starts_at: Date;
      ends_at: Date;
      service_id: string;
      service_name: string;
      price_cents: number | null;
      staff_id: string;
      staff_name: string;
      customer_name: string;
      customer_email: string;
      customer_note: string | null;
    }>(
      `select b.id, b.status, b.starts_at, b.ends_at, b.service_id, b.service_name, b.price_cents,
              b.staff_id, st.name as staff_name, c.name as customer_name, c.email as customer_email, b.customer_note
         from bookings b join staff st on st.id = b.staff_id join customers c on c.id = b.customer_id
        where b.id = $1`,
      [id],
    );
    if (!b) throw new NotFoundException('Booking not found');
    const msLeft = new Date(b.starts_at).getTime() - this.clock.now().getTime();
    return {
      status: b.status,
      startsAt: b.starts_at,
      endsAt: b.ends_at,
      service: { id: b.service_id, name: b.service_name, priceCents: b.price_cents },
      staff: { id: b.staff_id, name: b.staff_name },
      customer: { name: b.customer_name, email: maskEmail(b.customer_email) },
      note: b.customer_note,
      canChange: b.status === 'confirmed' && msLeft > business.cancelCutoffMin * 60_000,
      cancelCutoffMin: business.cancelCutoffMin,
      business: { name: business.name, timezone: business.timezone, phone: business.phone, email: business.email, address: business.address, currency: business.currency },
    };
  }

  async list(filter: { from: Date; to: Date; staffId?: string; status?: BookingStatus }, user: SessionUser) {
    // Staff see their own calendar only; the owner sees everyone's.
    const staffId = user.role === 'owner' ? filter.staffId : user.id;
    return this.db.query(
      `${SELECT_BOOKING}
        where b.starts_at < $2 and b.ends_at > $1
          and ($3::uuid is null or b.staff_id = $3::uuid)
          and ($4::text is null or b.status = $4::text)
        order by b.starts_at, st.name
        limit 2000`,
      [filter.from, filter.to, staffId ?? null, filter.status ?? null],
    );
  }

  async detail(id: string, user: SessionUser) {
    await this.load(this.db, id, { kind: 'staff', user });
    const [booking] = await this.db.query(`${SELECT_BOOKING} where b.id = $1`, [id]);
    const events = await this.db.query(
      `select e.type, e.actor, e.detail, e.created_at as "at", st.name as "staffName"
         from booking_events e left join staff st on e.actor = 'staff:' || st.id::text
        where e.booking_id = $1 order by e.created_at`,
      [id],
    );
    const emails = await this.db.query(
      `select kind, status, due_at as "dueAt", sent_at as "sentAt", attempts, last_error as "lastError"
         from notifications where booking_id = $1 order by due_at`,
      [id],
    );
    return { booking, events, emails, manageUrl: `${this.config.appUrl}/manage/${signManageToken(id, this.config.appSecret)}` };
  }

  /** Numbers for the dashboard header, over [from, to). */
  async summary(from: Date, to: Date, user: SessionUser) {
    const staffId = user.role === 'owner' ? null : user.id;
    const [row] = await this.db.query<{ confirmed: number; cancelled: number; completed: number; no_show: number; booked_value: number }>(
      `select count(*) filter (where status = 'confirmed')::int as confirmed,
              count(*) filter (where status = 'cancelled')::int as cancelled,
              count(*) filter (where status = 'completed')::int as completed,
              count(*) filter (where status = 'no_show')::int as no_show,
              coalesce(sum(price_cents) filter (where status in ('confirmed', 'completed')), 0)::int as booked_value
         from bookings where starts_at >= $1 and starts_at < $2 and ($3::uuid is null or staff_id = $3::uuid)`,
      [from, to, staffId],
    );
    return {
      confirmed: row.confirmed,
      cancelled: row.cancelled,
      completed: row.completed,
      noShow: row.no_show,
      bookedValueCents: row.booked_value,
    };
  }

  /**
   * Checks the requested start against fresh availability (inside the lock) and
   * returns who takes it: the person asked for, or for "anyone", whoever has the
   * fewest visits that day.
   */
  private async pickStaff(
    tx: Queryable,
    serviceId: string,
    staffId: string | undefined,
    start: Date,
    actor: Actor,
    timezone: string,
    excludeBookingId?: string,
  ): Promise<string> {
    const day = localDate(start, timezone);
    const found = await this.availability.find(
      { serviceId, staffId, from: day, to: day, ignoreNoticeAndHorizon: actor.kind === 'staff', excludeBookingId },
      tx,
    );
    const slot = found.days[0]?.slots.find((s) => new Date(s.start).getTime() === start.getTime());
    if (!slot) throw new SlotTakenException();
    if (slot.staffIds.length === 1) return slot.staffIds[0];
    const dayRange = localDaysToRange(timezone, day, day);
    const counts = await tx.query<{ staff_id: string; n: number }>(
      `select staff_id, count(*)::int as n from bookings
        where staff_id = any($1::uuid[]) and status <> 'cancelled' and starts_at >= $2 and starts_at < $3
        group by staff_id`,
      [slot.staffIds, dayRange.start, dayRange.end],
    );
    const load = (id: string) => counts.find((c) => c.staff_id === id)?.n ?? 0;
    return [...slot.staffIds].sort((a, b) => load(a) - load(b))[0];
  }

  private async load(q: Queryable, id: string, actor: Actor) {
    const [b] = await q.query<{ id: string; status: BookingStatus; starts_at: Date; staff_id: string; service_id: string }>(
      'select id, status, starts_at, staff_id, service_id from bookings where id = $1',
      [id],
    );
    if (!b) throw new NotFoundException('Booking not found');
    if (actor.kind === 'staff' && actor.user.role !== 'owner' && b.staff_id !== actor.user.id) {
      throw new NotFoundException('Booking not found');
    }
    return b;
  }

  private assertBeforeCutoff(startsAt: Date, cutoffMin: number, phone: string | null) {
    const msLeft = new Date(startsAt).getTime() - this.clock.now().getTime();
    if (msLeft <= cutoffMin * 60_000) {
      const hours = cutoffMin >= 120 ? `${Math.round(cutoffMin / 60)} hours` : `${cutoffMin} minutes`;
      throw new TooLateToChangeException(
        `Online changes close ${hours} before the visit.${phone ? ` Please call ${phone}.` : ' Please contact us directly.'}`,
      );
    }
  }

  private async event(tx: Queryable, bookingId: string, type: string, actor: Actor, detail: object) {
    await tx.query('insert into booking_events (booking_id, type, actor, detail, created_at) values ($1, $2, $3, $4, $5)', [
      bookingId,
      type,
      actorLabel(actor),
      JSON.stringify(detail),
      this.clock.now(),
    ]);
  }

  /** Sends this booking's immediate emails now instead of waiting for the next job run. */
  private async sendNow(bookingId: string) {
    try {
      await this.notifications.runDue({ bookingId });
    } catch (err) {
      this.logger.warn(`Emails for ${bookingId} left for the next run: ${err instanceof Error ? err.message : err}`);
    }
  }
}

function timing(start: Date, s: { duration_min: number; buffer_before_min: number; buffer_after_min: number }) {
  const startsAt = new Date(start);
  const endsAt = new Date(startsAt.getTime() + s.duration_min * 60_000);
  return {
    startsAt,
    endsAt,
    busyFrom: new Date(startsAt.getTime() - s.buffer_before_min * 60_000),
    busyUntil: new Date(endsAt.getTime() + s.buffer_after_min * 60_000),
  };
}

function rethrowOverlap(err: unknown): never {
  if (isOverlapError(err)) throw new SlotTakenException();
  throw err;
}

/** j***@example.com: enough for the customer to recognise, not enough to harvest from a forwarded link. */
export function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [user, domain] = email.split('@');
  return `${user.slice(0, 1)}***@${domain}`;
}
