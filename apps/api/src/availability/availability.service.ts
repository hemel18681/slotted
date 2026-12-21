import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Clock, CLOCK } from '../common/clock';
import { DB, Db, Queryable } from '../db/db';
import { SettingsService } from '../settings/settings.service';
import { computeSlots, DaySlots, localDaysToRange, Range, StaffAvailabilityInput, WorkingWindow } from './engine';

export interface AvailabilityRequest {
  serviceId: string;
  /** A person, or undefined for anyone who offers the service. */
  staffId?: string;
  from: string;
  to: string;
  /** Phone bookings by staff skip minimum notice and the booking horizon. */
  ignoreNoticeAndHorizon?: boolean;
  /** When moving a booking, its own time doesn't count as busy. */
  excludeBookingId?: string;
}

export interface Availability {
  timezone: string;
  service: { id: string; name: string; durationMin: number; bufferBeforeMin: number; bufferAfterMin: number; priceCents: number | null };
  staff: { id: string; name: string; color: string }[];
  days: (DaySlots & { closed?: string })[];
}

/** Buffers can reach this far outside a day, so bookings that far out are loaded too. */
const MAX_BUFFER_MS = 240 * 60_000;

/** Loads what the engine needs from the database and runs it. */
@Injectable()
export class AvailabilityService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly settings: SettingsService,
  ) {}

  async find(req: AvailabilityRequest, q: Queryable = this.db): Promise<Availability> {
    const business = await this.settings.get(q);
    const [service] = await q.query<Availability['service']>(
      `select id, name, duration_min as "durationMin", buffer_before_min as "bufferBeforeMin",
              buffer_after_min as "bufferAfterMin", price_cents as "priceCents"
         from services where id = $1 and active`,
      [req.serviceId],
    );
    if (!service) throw new NotFoundException('Service not found');

    const staff = await q.query<{ id: string; name: string; color: string }>(
      `select st.id, st.name, st.color from staff st join staff_services ss on ss.staff_id = st.id
        where ss.service_id = $1 and st.active and st.bookable and ($2::uuid is null or st.id = $2::uuid)
        order by st.name`,
      [req.serviceId, req.staffId ?? null],
    );
    if (req.staffId && !staff.length) throw new BadRequestException("That person doesn't offer this service");

    const range = localDaysToRange(business.timezone, req.from, req.to);
    const wide: Range = { start: new Date(range.start.getTime() - MAX_BUFFER_MS), end: new Date(range.end.getTime() + MAX_BUFFER_MS) };
    const ids = staff.map((s) => s.id);

    const hours = await q.query<WorkingWindow & { staffId: string }>(
      `select staff_id as "staffId", weekday, start_min as "startMin", end_min as "endMin"
         from working_hours where staff_id = any($1::uuid[])`,
      [ids],
    );
    const off = await q.query<{ staffId: string; start: Date; end: Date }>(
      `select staff_id as "staffId", starts_at as start, ends_at as "end"
         from time_off where staff_id = any($1::uuid[]) and starts_at < $3 and ends_at > $2`,
      [ids, wide.start, wide.end],
    );
    const busy = await q.query<{ staffId: string; start: Date; end: Date }>(
      `select staff_id as "staffId", busy_from as start, busy_until as "end"
         from bookings
        where staff_id = any($1::uuid[]) and status <> 'cancelled' and busy_from < $3 and busy_until > $2
          and ($4::uuid is null or id <> $4::uuid)`,
      [ids, wide.start, wide.end, req.excludeBookingId ?? null],
    );

    const inputs: StaffAvailabilityInput[] = staff.map((s) => ({
      id: s.id,
      hours: hours.filter((h) => h.staffId === s.id),
      timeOff: off.filter((o) => o.staffId === s.id).map((o) => ({ start: new Date(o.start), end: new Date(o.end) })),
      busy: busy.filter((b) => b.staffId === s.id).map((b) => ({ start: new Date(b.start), end: new Date(b.end) })),
    }));

    const days = computeSlots({
      timezone: business.timezone,
      from: req.from,
      to: req.to,
      now: this.clock.now(),
      rules: { slotIntervalMin: business.slotIntervalMin, minNoticeMin: business.minNoticeMin, maxAdvanceDays: business.maxAdvanceDays },
      service,
      staff: inputs,
      ignoreNoticeAndHorizon: req.ignoreNoticeAndHorizon,
    });
    // Whole days the business is closed: no times, and the day says why.
    const closed = await this.settings.closedDates(q, req.from);
    const closedOn = (date: string) => closed.find((c) => c.startsOn <= date && c.endsOn >= date);
    const marked = days.map((d) => {
      const c = closedOn(d.date);
      return c ? { ...d, slots: [], closed: c.reason ?? 'Closed' } : d;
    });
    return { timezone: business.timezone, service, staff, days: marked };
  }
}
