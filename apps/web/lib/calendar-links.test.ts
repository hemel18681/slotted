import assert from 'node:assert/strict';
import { test } from 'node:test';
import { googleCalendarUrl } from './calendar-links.ts';

test('Google Calendar link carries the time in UTC, the place and the manage link', () => {
  const url = new URL(
    googleCalendarUrl(
      { startsAt: '2026-03-03T16:00:00.000Z', endsAt: '2026-03-03T16:45:00.000Z', service: { name: 'Haircut' }, staff: { name: 'Jun Park' }, business: { name: 'Linden Street Studio', address: '218 Linden St' } },
      'abc.def',
      'http://localhost:3000',
    ),
  );
  assert.equal(url.hostname, 'calendar.google.com');
  assert.equal(url.searchParams.get('dates'), '20260303T160000Z/20260303T164500Z');
  assert.equal(url.searchParams.get('text'), 'Haircut at Linden Street Studio');
  assert.equal(url.searchParams.get('location'), '218 Linden St');
  assert.match(url.searchParams.get('details')!, /localhost:3000\/manage\/abc\.def$/);
});
