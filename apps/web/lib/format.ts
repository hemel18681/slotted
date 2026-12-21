import { DateTime } from 'luxon';

/** Every time on screen is shown in the business's time zone, with the zone named where it could be misread. */

export function timeOf(iso: string, zone: string): string {
  return DateTime.fromISO(iso, { zone }).setLocale('en-US').toFormat('h:mm a');
}

/** "2:00 – 2:45 PM", or "11:30 AM – 12:15 PM" when the range crosses noon. */
export function timeRange(startIso: string, endIso: string, zone: string): string {
  const a = DateTime.fromISO(startIso, { zone }).setLocale('en-US');
  const b = DateTime.fromISO(endIso, { zone }).setLocale('en-US');
  const sameHalf = a.toFormat('a') === b.toFormat('a');
  return `${a.toFormat(sameHalf ? 'h:mm' : 'h:mm a')} – ${b.toFormat('h:mm a')}`;
}

/** First word of a name, for a friendly heading. Empty when there is no name. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

export function dayLabel(iso: string, zone: string): string {
  return DateTime.fromISO(iso, { zone }).setLocale('en-US').toFormat('cccc, LLLL d');
}

export function whenLabel(iso: string, zone: string): string {
  return DateTime.fromISO(iso, { zone }).setLocale('en-US').toFormat("cccc, LLLL d 'at' h:mm a");
}

/** "EST", "GMT+6": shown once next to a list of times. */
export function zoneAbbr(zone: string, at: Date = new Date()): string {
  return DateTime.fromJSDate(at, { zone }).setLocale('en-US').toFormat('ZZZZ');
}

/** True when the visitor's own clock is in a different zone from the business. */
export function differentZone(zone: string, at: Date = new Date()): boolean {
  const here = DateTime.fromJSDate(at).offset;
  return DateTime.fromJSDate(at, { zone }).offset !== here;
}

export function money(cents: number | null, currency: string): string {
  if (cents === null) return 'Free';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

export function duration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Spelled out for sentences: "2 hours", "30 minutes", "1 hour 30 minutes". */
export function longDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hs = h ? `${h} ${h === 1 ? 'hour' : 'hours'}` : '';
  const ms = m ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : '';
  return [hs, ms].filter(Boolean).join(' ') || '0 minutes';
}

export function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

export function minutesFrom(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

/** Today's date in the zone, as YYYY-MM-DD. */
export function today(zone: string, now: Date = new Date()): string {
  return DateTime.fromJSDate(now, { zone }).toISODate()!;
}

export function addDays(date: string, n: number): string {
  return DateTime.fromISO(date, { zone: 'UTC' }).plus({ days: n }).toISODate()!;
}

/** Whole days from `a` to `b` (ISO dates). */
export function daysBetween(a: string, b: string): number {
  return Math.round(DateTime.fromISO(b, { zone: 'UTC' }).diff(DateTime.fromISO(a, { zone: 'UTC' }), 'days').days);
}

/** Monday of the week that holds `date`. */
export function weekStart(date: string): string {
  return DateTime.fromISO(date, { zone: 'UTC' }).startOf('week').toISODate()!;
}

/** UTC instants for local midnight at the start of `from` and after `to`, for API queries. */
export function dayRange(zone: string, from: string, to: string): { from: string; to: string } {
  return {
    from: DateTime.fromISO(from, { zone }).startOf('day').toUTC().toISO()!,
    to: DateTime.fromISO(to, { zone }).plus({ days: 1 }).startOf('day').toUTC().toISO()!,
  };
}

/** Short day header: "Mon 2". */
export function shortDay(date: string): { weekday: string; day: string } {
  const d = DateTime.fromISO(date, { zone: 'UTC' }).setLocale('en-US');
  return { weekday: d.toFormat('ccc'), day: d.toFormat('d') };
}

/** "Friday" for a YYYY-MM-DD date. */
export function weekdayOf(date: string): string {
  return DateTime.fromISO(date, { zone: 'UTC' }).setLocale('en-US').toFormat('cccc');
}

/** The line under the day strip: "Jun has 9 openings on Friday." or "9 times free on Friday." */
export function openingsLine(count: number, date: string, person?: string): string {
  const day = weekdayOf(date);
  if (person) return `${firstName(person)} has ${count} ${count === 1 ? 'opening' : 'openings'} on ${day}.`;
  return `${count} ${count === 1 ? 'time' : 'times'} free on ${day}.`;
}

export function monthOf(date: string): string {
  return DateTime.fromISO(date, { zone: 'UTC' }).setLocale('en-US').toFormat('LLLL yyyy');
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** Groups a day's slots into morning, afternoon and evening, by local hour. */
export function partOfDay(iso: string, zone: string): 'Morning' | 'Afternoon' | 'Evening' {
  const h = DateTime.fromISO(iso, { zone }).hour;
  return h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
