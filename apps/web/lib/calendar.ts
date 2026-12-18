import { DateTime } from 'luxon';

/**
 * Places a day's bookings on the dashboard calendar. Live bookings for one
 * person never overlap (the database refuses it), but cancelled ones can sit
 * under a newer booking, so overlapping blocks share the width side by side.
 */

export interface CalendarItem {
  id: string;
  startsAt: string;
  endsAt: string;
}

export interface Placed<T> {
  item: T;
  /** Percent of the column height from the top, and the block's height. */
  top: number;
  height: number;
  /** Which side-by-side lane, and how many lanes the overlapping group needs. */
  lane: number;
  lanes: number;
}

/** Minutes from local midnight. */
export function minuteOfDay(iso: string, zone: string): number {
  const d = DateTime.fromISO(iso, { zone });
  return d.hour * 60 + d.minute;
}

export function layoutDay<T extends CalendarItem>(items: T[], zone: string, window: { startMin: number; endMin: number }): Placed<T>[] {
  const span = window.endMin - window.startMin;
  const sorted = [...items].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || b.endsAt.localeCompare(a.endsAt));
  const placed: Placed<T>[] = [];
  let group: Placed<T>[] = [];
  let groupEnd = '';
  const laneEnds: string[] = [];

  const closeGroup = () => {
    const lanes = Math.max(1, ...group.map((p) => p.lane + 1));
    for (const p of group) p.lanes = lanes;
    group = [];
    laneEnds.length = 0;
  };

  for (const item of sorted) {
    if (group.length && item.startsAt >= groupEnd) closeGroup();
    let lane = laneEnds.findIndex((end) => end <= item.startsAt);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.endsAt;
    const start = Math.max(minuteOfDay(item.startsAt, zone), window.startMin);
    const endRaw = minuteOfDay(item.endsAt, zone) || 1440;
    const end = Math.min(endRaw, window.endMin);
    const p: Placed<T> = {
      item,
      top: ((start - window.startMin) / span) * 100,
      height: (Math.max(end - start, 10) / span) * 100,
      lane,
      lanes: 1,
    };
    placed.push(p);
    group.push(p);
    groupEnd = groupEnd > item.endsAt && group.length > 1 ? groupEnd : item.endsAt;
  }
  closeGroup();
  return placed;
}

/**
 * The hours to draw: the earliest start and latest end of anyone's working
 * hours, widened to fit any booking outside them, rounded to whole hours.
 */
export function visibleWindow(hours: { startMin: number; endMin: number }[], bookingMinutes: { start: number; end: number }[] = []) {
  if (!hours.length && !bookingMinutes.length) return { startMin: 8 * 60, endMin: 18 * 60 };
  const starts = [...hours.map((h) => h.startMin), ...bookingMinutes.map((b) => b.start)];
  const ends = [...hours.map((h) => h.endMin), ...bookingMinutes.map((b) => b.end)];
  return {
    startMin: Math.floor(Math.min(...starts) / 60) * 60,
    endMin: Math.min(1440, Math.ceil(Math.max(...ends) / 60) * 60),
  };
}

/** The width below which the dashboard and booking page switch to their phone layout. Matches the CSS. */
export const PHONE_MAX_WIDTH = 860;

export interface AgendaItem extends CalendarItem {
  staffName?: string;
}

/**
 * The phone calendar is a list, not a grid: one day's bookings in time order,
 * taken by their local date in the business's zone (so a 11:30 PM booking stays
 * on its own day), earliest first, then the shorter one, then by person.
 */
export function agendaForDay<T extends AgendaItem>(items: T[], date: string, zone: string): T[] {
  return items
    .filter((b) => DateTime.fromISO(b.startsAt, { zone }).toISODate() === date)
    .sort(
      (a, b) =>
        a.startsAt.localeCompare(b.startsAt) ||
        a.endsAt.localeCompare(b.endsAt) ||
        (a.staffName ?? '').localeCompare(b.staffName ?? ''),
    );
}
