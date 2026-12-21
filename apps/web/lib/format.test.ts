import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, dayRange, daysBetween, duration, hhmm, initials, minutesFrom, money, partOfDay, timeOf, weekStart, whenLabel } from './format.ts';

test('times are shown in the business time zone', () => {
  assert.equal(timeOf('2026-03-02T14:00:00Z', 'America/New_York'), '9:00 AM');
  assert.equal(timeOf('2026-03-02T14:00:00Z', 'Asia/Dhaka'), '8:00 PM');
  assert.equal(whenLabel('2026-03-09T13:00:00Z', 'America/New_York'), 'Monday, March 9 at 9:00 AM');
  assert.equal(partOfDay('2026-03-02T14:00:00Z', 'America/New_York'), 'Morning');
  assert.equal(partOfDay('2026-03-02T19:00:00Z', 'America/New_York'), 'Afternoon');
});

test('day ranges follow daylight saving', () => {
  const r = dayRange('America/New_York', '2026-03-08', '2026-03-08');
  assert.equal(r.from, '2026-03-08T05:00:00.000Z');
  assert.equal(r.to, '2026-03-09T04:00:00.000Z');
});

test('dates step by calendar day and weeks start on Monday', () => {
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(weekStart('2026-03-08'), '2026-03-02');
  assert.equal(weekStart('2026-03-02'), '2026-03-02');
});

test('money, durations and clock times read naturally', () => {
  assert.equal(money(5500, 'USD'), '$55');
  assert.equal(money(2550, 'USD'), '$25.50');
  assert.equal(money(null, 'USD'), 'Free');
  assert.equal(duration(45), '45 min');
  assert.equal(duration(90), '1 h 30 min');
  assert.equal(duration(120), '2 h');
  assert.equal(hhmm(570), '09:30');
  assert.equal(minutesFrom('17:45'), 1065);
  assert.equal(initials('Rosa  Alvarez Diaz'), 'RA');
});

test('timeRange writes AM or PM once when both ends share it', async () => {
  const { timeRange } = await import('./format.ts');
  const z = 'America/New_York';
  assert.equal(timeRange('2026-12-18T19:00:00Z', '2026-12-18T19:45:00Z', z), '2:00 – 2:45 PM');
  assert.equal(timeRange('2026-12-18T16:30:00Z', '2026-12-18T17:15:00Z', z), '11:30 AM – 12:15 PM');
});

test('firstName takes the first word and stays empty for a blank name', async () => {
  const { firstName } = await import('./format.ts');
  assert.equal(firstName('  Maya Chen '), 'Maya');
  assert.equal(firstName(''), '');
});

test('openingsLine names the person, or counts free times for anyone', async () => {
  const { openingsLine } = await import('./format.ts');
  assert.equal(openingsLine(9, '2026-12-18', 'Jun Park'), 'Jun has 9 openings on Friday.');
  assert.equal(openingsLine(1, '2026-12-18', 'Jun Park'), 'Jun has 1 opening on Friday.');
  assert.equal(openingsLine(12, '2026-12-18'), '12 times free on Friday.');
});

test('longDuration spells out hours and minutes for sentences', async () => {
  const { longDuration } = await import('./format.ts');
  assert.equal(longDuration(120), '2 hours');
  assert.equal(longDuration(60), '1 hour');
  assert.equal(longDuration(30), '30 minutes');
  assert.equal(longDuration(90), '1 hour 30 minutes');
  assert.equal(longDuration(1440), '24 hours');
});

test('counts whole days between dates', () => {
  assert.equal(daysBetween('2026-12-19', '2026-12-25'), 6);
  assert.equal(daysBetween('2026-12-25', '2027-01-01'), 7);
  assert.equal(daysBetween('2026-03-01', '2026-03-01'), 0);
});
