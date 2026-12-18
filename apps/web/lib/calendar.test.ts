import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agendaForDay, layoutDay, minuteOfDay, visibleWindow } from './calendar.ts';

const NY = 'America/New_York';
const at = (time: string) => new Date(`2026-03-02T${time}:00-05:00`).toISOString();
const item = (id: string, from: string, to: string) => ({ id, startsAt: at(from), endsAt: at(to) });

test('places a booking by its local time within the visible hours', () => {
  const [p] = layoutDay([item('a', '10:00', '11:00')], NY, { startMin: 540, endMin: 1020 });
  assert.equal(minuteOfDay(at('10:00'), NY), 600);
  assert.equal(p.top, (60 / 480) * 100);
  assert.equal(p.height, (60 / 480) * 100);
  assert.deepEqual([p.lane, p.lanes], [0, 1]);
});

test('puts overlapping blocks side by side and gives the rest full width', () => {
  const placed = layoutDay(
    [item('cancelled', '10:00', '11:00'), item('new', '10:30', '11:30'), item('later', '13:00', '14:00')],
    NY,
    { startMin: 540, endMin: 1020 },
  );
  const byId = Object.fromEntries(placed.map((p) => [p.item.id, p]));
  assert.deepEqual([byId.cancelled.lane, byId.cancelled.lanes], [0, 2]);
  assert.deepEqual([byId.new.lane, byId.new.lanes], [1, 2]);
  assert.deepEqual([byId.later.lane, byId.later.lanes], [0, 1]);
});

test('back-to-back bookings share a lane', () => {
  const placed = layoutDay([item('a', '09:00', '10:00'), item('b', '10:00', '11:00')], NY, { startMin: 540, endMin: 1020 });
  assert.deepEqual(placed.map((p) => p.lanes), [1, 1]);
});

test('clips blocks to the window and keeps short ones visible', () => {
  const [early, tiny] = layoutDay([item('a', '07:30', '09:30'), item('b', '12:00', '12:05')], NY, { startMin: 540, endMin: 1020 });
  assert.equal(early.top, 0);
  assert.equal(early.height, (30 / 480) * 100);
  assert.equal(tiny.height, (10 / 480) * 100);
});

test('draws whole hours that cover everyone and anything booked outside them', () => {
  assert.deepEqual(visibleWindow([{ startMin: 570, endMin: 1020 }, { startMin: 600, endMin: 1200 }]), { startMin: 540, endMin: 1200 });
  assert.deepEqual(visibleWindow([{ startMin: 540, endMin: 1020 }], [{ start: 1050, end: 1110 }]), { startMin: 540, endMin: 1140 });
  assert.deepEqual(visibleWindow([]), { startMin: 480, endMin: 1080 });
});

test('the phone agenda lists one local day in time order', () => {
  const items = [
    { id: 'late', startsAt: at('15:00'), endsAt: at('16:00'), staffName: 'Rosa' },
    { id: 'jun', startsAt: at('09:00'), endsAt: at('10:00'), staffName: 'Jun' },
    { id: 'amara', startsAt: at('09:00'), endsAt: at('10:00'), staffName: 'Amara' },
    { id: 'short', startsAt: at('09:00'), endsAt: at('09:30'), staffName: 'Rosa' },
    // 11:30 PM in New York is already the next day in UTC; it still belongs to March 2.
    { id: 'night', startsAt: at('23:30'), endsAt: new Date('2026-03-03T00:15:00-05:00').toISOString(), staffName: 'Jun' },
    { id: 'next', startsAt: new Date('2026-03-03T09:00:00-05:00').toISOString(), endsAt: new Date('2026-03-03T10:00:00-05:00').toISOString() },
  ];
  assert.deepEqual(agendaForDay(items, '2026-03-02', NY).map((b) => b.id), ['short', 'amara', 'jun', 'late', 'night']);
  assert.deepEqual(agendaForDay(items, '2026-03-03', NY).map((b) => b.id), ['next']);
  assert.deepEqual(agendaForDay([], '2026-03-02', NY), []);
});
