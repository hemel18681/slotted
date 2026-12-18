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

  async update(patch: Partial<Business>): Promise<Business> {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof Business, unknown][];
    if (entries.length) {
      const sets = entries.map(([k], i) => `${FIELD_TO_COLUMN[k]} = $${i + 1}`);
      await this.db.query(`update business set ${sets.join(', ')}, updated_at = now() where id = 1`, entries.map(([, v]) => v));
    }
    return this.get();
  }
}
