import { computeSlots, daysInclusive, localDate, localDaysToRange, SlotQuery, StaffAvailabilityInput, WorkingWindow } from '../src/availability/engine';

const NY = 'America/New_York';
const hm = (h: number, m = 0) => h * 60 + m;
const weekdays = (start: number, end: number, days = [1, 2, 3, 4, 5, 6, 7]): WorkingWindow[] =>
  days.map((weekday) => ({ weekday, startMin: start, endMin: end }));

function person(id: string, hours: WorkingWindow[], extra: Partial<StaffAvailabilityInput> = {}): StaffAvailabilityInput {
  return { id, hours, timeOff: [], busy: [], ...extra };
}

function query(over: Partial<SlotQuery>): SlotQuery {
  return {
    timezone: NY,
    from: '2026-03-02', // a Monday
    to: '2026-03-02',
    now: new Date('2026-02-20T12:00:00Z'),
    rules: { slotIntervalMin: 30, minNoticeMin: 0, maxAdvanceDays: 60 },
    service: { durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 0 },
    staff: [person('a', weekdays(hm(9), hm(12)))],
    ...over,
  };
}

const starts = (q: SlotQuery, day = 0) => computeSlots(q)[day].slots.map((s) => s.start);

describe('availability engine', () => {
  it('offers every interval that fits inside working hours, in the business time zone', () => {
    // 09:00 in New York in early March is 14:00 UTC (EST, UTC-5).
    expect(starts(query({}))).toEqual([
      '2026-03-02T14:00:00.000Z',
      '2026-03-02T14:30:00.000Z',
      '2026-03-02T15:00:00.000Z',
      '2026-03-02T15:30:00.000Z',
      '2026-03-02T16:00:00.000Z',
    ]);
    const [slot] = computeSlots(query({}))[0].slots;
    expect(slot.end).toBe('2026-03-02T15:00:00.000Z');
    expect(slot.staffIds).toEqual(['a']);
  });

  it('uses the slot interval and respects breaks between windows', () => {
    const q = query({
      rules: { slotIntervalMin: 15, minNoticeMin: 0, maxAdvanceDays: 60 },
      service: { durationMin: 45, bufferBeforeMin: 0, bufferAfterMin: 0 },
      staff: [person('a', [{ weekday: 1, startMin: hm(9), endMin: hm(10, 30) }, { weekday: 1, startMin: hm(11, 30), endMin: hm(12, 30) }])],
    });
    // 09:00 to 09:45 fit before 10:30; nothing starts in the 10:30 to 11:30 break; 11:30 and 11:45 fit after it.
    expect(starts(q).map((s) => localTime(s))).toEqual(['09:00', '09:15', '09:30', '09:45', '11:30', '11:45']);
  });

  it('days with no hours come back empty, so the page can grey them out', () => {
    const q = query({ from: '2026-03-01', to: '2026-03-02', staff: [person('a', weekdays(hm(9), hm(12), [1]))] });
    const days = computeSlots(q);
    expect(days.map((d) => d.date)).toEqual(['2026-03-01', '2026-03-02']);
    expect(days[0].slots).toEqual([]);
    expect(days[1].slots.length).toBe(5);
  });

  it('keeps existing bookings and their buffers free', () => {
    // A booking from 10:00 to 11:00 local (15:00 to 16:00 UTC).
    const busy = [{ start: new Date('2026-03-02T15:00:00Z'), end: new Date('2026-03-02T16:00:00Z') }];
    const plain = query({ staff: [person('a', weekdays(hm(9), hm(13)), { busy })] });
    expect(starts(plain).map(localTime)).toEqual(['09:00', '11:00', '11:30', '12:00']);

    // With 15 minutes to tidy up afterwards, 09:00 to 10:00 would run into the 10:00 visit.
    const withBuffer = query({
      service: { durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 15 },
      staff: [person('a', weekdays(hm(9), hm(13)), { busy })],
    });
    expect(starts(withBuffer).map(localTime)).toEqual(['11:00', '11:30', '12:00']);

    // A buffer before the visit keeps 11:00 from starting straight after the 10:00 visit ends.
    // (09:00 is fine: its buffer may start before opening time.)
    const before = query({
      service: { durationMin: 60, bufferBeforeMin: 10, bufferAfterMin: 0 },
      staff: [person('a', weekdays(hm(9), hm(13)), { busy })],
    });
    expect(starts(before).map(localTime)).toEqual(['09:00', '11:30', '12:00']);
  });

  it('lets buffers run past closing time, but not the visit itself', () => {
    const q = query({ service: { durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 30 } });
    expect(starts(q).map(localTime).at(-1)).toBe('11:00');
  });

  it('holds back slots inside the minimum notice', () => {
    // It is 09:20 local; with 2 hours' notice the first bookable start is 11:30.
    const q = query({ now: new Date('2026-03-02T14:20:00Z'), rules: { slotIntervalMin: 30, minNoticeMin: 120, maxAdvanceDays: 60 }, staff: [person('a', weekdays(hm(9), hm(17)))] });
    expect(starts(q).map(localTime)[0]).toBe('11:30');
  });

  it('stops at the booking horizon', () => {
    // Now is Monday 09:30; one day ahead allows Tuesday up to 09:30.
    const q = query({
      from: '2026-03-03',
      to: '2026-03-04',
      now: new Date('2026-03-02T14:30:00Z'),
      rules: { slotIntervalMin: 30, minNoticeMin: 0, maxAdvanceDays: 1 },
    });
    const days = computeSlots(q);
    expect(days[0].slots.map((s) => localTime(s.start))).toEqual(['09:00', '09:30']);
    expect(days[1].slots).toEqual([]);
  });

  it('lets staff ignore notice and the horizon for phone bookings', () => {
    const q = query({
      now: new Date('2026-03-02T14:20:00Z'),
      rules: { slotIntervalMin: 30, minNoticeMin: 120, maxAdvanceDays: 0 },
      ignoreNoticeAndHorizon: true,
    });
    // Still never in the past: 09:00 has gone, 09:30 hasn't.
    expect(starts(q).map(localTime)).toEqual(['09:30', '10:00', '10:30', '11:00']);
  });

  it('blocks time off, even when it only touches part of a slot', () => {
    const timeOff = [{ start: new Date('2026-03-02T15:30:00Z'), end: new Date('2026-03-02T16:00:00Z') }]; // 10:30 to 11:00
    const q = query({ staff: [person('a', weekdays(hm(9), hm(12)), { timeOff })] });
    expect(starts(q).map(localTime)).toEqual(['09:00', '09:30', '11:00']);
  });

  it('merges people: a time is offered while anyone is free, listing who', () => {
    const busyB = [{ start: new Date('2026-03-02T14:00:00Z'), end: new Date('2026-03-02T15:00:00Z') }]; // 09:00 to 10:00
    const q = query({ staff: [person('a', weekdays(hm(9), hm(11))), person('b', weekdays(hm(9), hm(12)), { busy: busyB })] });
    const slots = computeSlots(q)[0].slots.map((s) => [localTime(s.start), s.staffIds.join('+')]);
    expect(slots).toEqual([
      ['09:00', 'a'],
      ['09:30', 'a'],
      ['10:00', 'a+b'],
      ['10:30', 'b'],
      ['11:00', 'b'],
    ]);
  });

  describe('daylight saving time', () => {
    it('keeps 9 o’clock at 9 o’clock on the day the clocks go forward', () => {
      // US clocks go forward on Sunday 8 March 2026. 09:00 is 14:00 UTC before and 13:00 UTC after.
      const q = query({ from: '2026-03-07', to: '2026-03-09', staff: [person('a', weekdays(hm(9), hm(10)))] });
      const firsts = computeSlots(q).map((d) => d.slots[0].start);
      expect(firsts).toEqual(['2026-03-07T14:00:00.000Z', '2026-03-08T13:00:00.000Z', '2026-03-09T13:00:00.000Z']);
    });

    it('never offers a local time that doesn’t exist', () => {
      // Hours 01:00 to 04:00 on the night 02:00 to 02:59 is skipped.
      const q = query({ from: '2026-03-08', to: '2026-03-08', service: { durationMin: 30, bufferBeforeMin: 0, bufferAfterMin: 0 }, staff: [person('a', weekdays(hm(1), hm(4)))] });
      const local = starts(q).map(localTime);
      expect(local).toEqual(['01:00', '01:30', '03:00', '03:30']);
    });

    it('keeps 9 o’clock at 9 o’clock on the day the clocks go back', () => {
      // US clocks go back on Sunday 1 November 2026.
      const q = query({ from: '2026-10-31', to: '2026-11-02', now: new Date('2026-10-01T00:00:00Z'), staff: [person('a', weekdays(hm(9), hm(10)))] });
      const firsts = computeSlots(q).map((d) => d.slots[0].start);
      expect(firsts).toEqual(['2026-10-31T13:00:00.000Z', '2026-11-01T14:00:00.000Z', '2026-11-02T14:00:00.000Z']);
    });
  });

  it('works for zones without daylight saving', () => {
    const q = query({ timezone: 'Asia/Dhaka', staff: [person('a', weekdays(hm(10), hm(11)))] });
    expect(starts(q)).toEqual(['2026-03-02T04:00:00.000Z']); // Dhaka is UTC+6
  });

  it('has helpers for local dates and day ranges', () => {
    expect(localDate(new Date('2026-03-02T03:00:00Z'), NY)).toBe('2026-03-01');
    const r = localDaysToRange(NY, '2026-03-08', '2026-03-08');
    expect((r.end.getTime() - r.start.getTime()) / 3600_000).toBe(23); // the short day
    expect(daysInclusive('2026-02-27', '2026-03-02')).toBe(4);
  });
});

function localTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: NY, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
