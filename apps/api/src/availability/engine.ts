import { DateTime } from 'luxon';

/**
 * The availability engine: a pure function from hours, time off and existing
 * bookings to bookable start times. No database and no clock of its own, so
 * every rule is covered by fast unit tests (test/engine.spec.ts).
 *
 * Working hours are wall-clock times in the business's time zone ("Mondays
 * 09:00 to 17:00"). Each day's window is built from the local date and time,
 * never by adding minutes to midnight, so a 9 o'clock start stays at 9 o'clock
 * on the days daylight saving begins and ends.
 */

/** A half-open span of time: [start, end). */
export interface Range {
  start: Date;
  end: Date;
}

/** ISO weekday (1 = Monday) and minutes from local midnight. */
export interface WorkingWindow {
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface StaffAvailabilityInput {
  id: string;
  hours: WorkingWindow[];
  timeOff: Range[];
  /** Other bookings, already widened by their own buffers (busy_from to busy_until). */
  busy: Range[];
}

export interface BookingRules {
  slotIntervalMin: number;
  minNoticeMin: number;
  maxAdvanceDays: number;
}

export interface ServiceTiming {
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
}

export interface SlotQuery {
  timezone: string;
  /** Local dates, inclusive, as YYYY-MM-DD. */
  from: string;
  to: string;
  now: Date;
  rules: BookingRules;
  service: ServiceTiming;
  staff: StaffAvailabilityInput[];
  /** Staff taking a phone booking aren't held to minimum notice or the booking horizon. */
  ignoreNoticeAndHorizon?: boolean;
}

export interface Slot {
  /** UTC instants as ISO strings. */
  start: string;
  end: string;
  /** Who can take this slot, in the order given. */
  staffIds: string[];
}

export interface DaySlots {
  date: string;
  slots: Slot[];
}

const MINUTE = 60_000;

export function overlaps(a: Range, b: Range): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

/** The local wall-clock time `minutes` after midnight on `day`, in the day's zone. */
function atMinutes(day: DateTime, minutes: number): DateTime {
  if (minutes >= 1440) return day.plus({ days: 1 }).startOf('day');
  return day.set({ hour: Math.floor(minutes / 60), minute: minutes % 60, second: 0, millisecond: 0 });
}

export function computeSlots(q: SlotQuery): DaySlots[] {
  const first = DateTime.fromISO(q.from, { zone: q.timezone }).startOf('day');
  const last = DateTime.fromISO(q.to, { zone: q.timezone }).startOf('day');
  if (!first.isValid || !last.isValid) throw new Error(`Invalid date range ${q.from} to ${q.to} in ${q.timezone}`);

  const nowMs = q.now.getTime();
  const earliest = q.ignoreNoticeAndHorizon ? nowMs : nowMs + q.rules.minNoticeMin * MINUTE;
  const latest = q.ignoreNoticeAndHorizon ? Number.POSITIVE_INFINITY : nowMs + q.rules.maxAdvanceDays * 24 * 60 * MINUTE;
  const duration = q.service.durationMin * MINUTE;
  const before = q.service.bufferBeforeMin * MINUTE;
  const after = q.service.bufferAfterMin * MINUTE;
  const step = q.rules.slotIntervalMin;

  const days: DaySlots[] = [];
  for (let day = first; day <= last; day = day.plus({ days: 1 })) {
    const byStart = new Map<number, string[]>();
    for (const person of q.staff) {
      const windows = person.hours.filter((w) => w.weekday === day.weekday).sort((a, b) => a.startMin - b.startMin);
      for (const w of windows) {
        const windowEnd = atMinutes(day, w.endMin).toMillis();
        for (let t = atMinutes(day, w.startMin); t.toMillis() + duration <= windowEnd; t = t.plus({ minutes: step })) {
          const start = t.toMillis();
          if (start < earliest || start > latest) continue;
          // The buffers must be free of other bookings and time off, but may run
          // past working hours (tidying up after the last client is normal).
          const blocked: Range = { start: new Date(start - before), end: new Date(start + duration + after) };
          const visit: Range = { start: new Date(start), end: new Date(start + duration) };
          if (person.timeOff.some((r) => overlaps(visit, r) || overlaps(blocked, r))) continue;
          if (person.busy.some((r) => overlaps(blocked, r))) continue;
          const ids = byStart.get(start) ?? [];
          if (!ids.includes(person.id)) ids.push(person.id);
          byStart.set(start, ids);
        }
      }
    }
    const slots = [...byStart.entries()]
      .sort(([a], [b]) => a - b)
      .map(([start, staffIds]) => ({
        start: new Date(start).toISOString(),
        end: new Date(start + duration).toISOString(),
        staffIds: q.staff.map((s) => s.id).filter((id) => staffIds.includes(id)),
      }));
    days.push({ date: day.toISODate()!, slots });
  }
  return days;
}

/** The local date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(instant: Date, timezone: string): string {
  return DateTime.fromJSDate(instant, { zone: timezone }).toISODate()!;
}

/** The UTC span covering whole local days `from` to `to`, for loading bookings and time off. */
export function localDaysToRange(timezone: string, from: string, to: string): Range {
  const start = DateTime.fromISO(from, { zone: timezone }).startOf('day');
  const end = DateTime.fromISO(to, { zone: timezone }).plus({ days: 1 }).startOf('day');
  return { start: start.toJSDate(), end: end.toJSDate() };
}

/** Days between two local dates, inclusive of both. */
export function daysInclusive(from: string, to: string): number {
  const a = DateTime.fromISO(from, { zone: 'UTC' });
  const b = DateTime.fromISO(to, { zone: 'UTC' });
  return Math.round(b.diff(a, 'days').days) + 1;
}
