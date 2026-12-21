import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DB, Db, Queryable } from '../db/db';

export interface Business {
  name: string;
  tagline: string | null;
  timezone: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  currency: string;
  slotIntervalMin: number;
  minNoticeMin: number;
  maxAdvanceDays: number;
  cancelCutoffMin: number;
  reminderOffsetsMin: number[];
}

export interface ClosedDate {
  id: string;
  startsOn: string;
  endsOn: string;
  reason: string | null;
}

const COLUMNS = `name, tagline, timezone, email, phone, address, currency,
  slot_interval_min as "slotIntervalMin", min_notice_min as "minNoticeMin",
  max_advance_days as "maxAdvanceDays", cancel_cutoff_min as "cancelCutoffMin",
  reminder_offsets_min as "reminderOffsetsMin"`;

const FIELD_TO_COLUMN: Record<keyof Business, string> = {
  name: 'name',
  tagline: 'tagline',
  timezone: 'timezone',
  email: 'email',
  phone: 'phone',
  address: 'address',
  currency: 'currency',
  slotIntervalMin: 'slot_interval_min',
  minNoticeMin: 'min_notice_min',
  maxAdvanceDays: 'max_advance_days',
  cancelCutoffMin: 'cancel_cutoff_min',
  reminderOffsetsMin: 'reminder_offsets_min',
};

@Injectable()
export class SettingsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async get(q: Queryable = this.db): Promise<Business> {
    const [row] = await q.query<Business>(`select ${COLUMNS} from business where id = 1`);
    if (!row) throw new NotFoundException('The business is not set up yet. Run npm run seed or npm run create-owner.');
    return { ...row, reminderOffsetsMin: (row.reminderOffsetsMin ?? []).map(Number) };
  }

  async hours(q: Queryable = this.db): Promise<{ weekday: number; startMin: number; endMin: number }[]> {
    return q.query(`select weekday, start_min as "startMin", end_min as "endMin" from business_hours order by weekday, start_min`);
  }

  async setHours(hours: { weekday: number; startMin: number; endMin: number }[]) {
    await this.db.transaction(async (tx) => {
      await tx.query('delete from business_hours');
      for (const h of hours) {
        await tx.query('insert into business_hours (weekday, start_min, end_min) values ($1, $2, $3)', [h.weekday, h.startMin, h.endMin]);
      }
    });
    return this.hours();
  }

  async closedDates(q: Queryable = this.db, from?: string): Promise<ClosedDate[]> {
    return q.query<ClosedDate>(
      `select id, to_char(starts_on, 'YYYY-MM-DD') as "startsOn", to_char(ends_on, 'YYYY-MM-DD') as "endsOn", reason
         from closed_dates where ($1::date is null or ends_on >= $1::date) order by starts_on`,
      [from ?? null],
    );
  }

  /** Adds closed days and returns the confirmed bookings that fall on them, to move or cancel. */
  async addClosedDate(input: { startsOn: string; endsOn: string; reason: string | null }) {
    const [row] = await this.db.query<ClosedDate>(
      `insert into closed_dates (starts_on, ends_on, reason) values ($1, $2, $3)
       returning id, to_char(starts_on, 'YYYY-MM-DD') as "startsOn", to_char(ends_on, 'YYYY-MM-DD') as "endsOn", reason`,
      [input.startsOn, input.endsOn, input.reason],
    );
    const { timezone } = await this.get();
    const clashes = await this.db.query<{ id: string; startsAt: Date; customerName: string; serviceName: string; staffName: string }>(
      `select b.id, b.starts_at as "startsAt", c.name as "customerName", b.service_name as "serviceName", st.name as "staffName"
         from bookings b join customers c on c.id = b.customer_id join staff st on st.id = b.staff_id
        where b.status = 'confirmed' and (b.starts_at at time zone $3)::date between $1::date and $2::date
        order by b.starts_at`,
      [input.startsOn, input.endsOn, timezone],
    );
    return { ...row, clashes };
  }

  async removeClosedDate(id: string) {
    const rows = await this.db.query('delete from closed_dates where id = $1 returning id', [id]);
    if (!rows.length) throw new NotFoundException('Closed date not found');
  }

  async update(patch: Partial<Business>): Promise<Business> {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof Business, unknown][];
    if (entries.length) {
      const sets = entries.map(([k], i) => `${FIELD_TO_COLUMN[k]} = $${i + 1}`);
      await this.db.query(`update business set ${sets.join(', ')}, updated_at = now() where id = 1`, entries.map(([, v]) => v));
    }
    return this.get();
  }
}
