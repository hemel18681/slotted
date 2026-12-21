/** "Add to Google Calendar" link for a booking: opens Google's new-event page filled in, nothing is sent. */
export function googleCalendarUrl(
  b: { startsAt: string; endsAt: string; service: { name: string }; staff: { name: string }; business: { name: string; address: string | null } },
  token: string,
  origin: string = typeof window === 'undefined' ? '' : window.location.origin,
): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${b.service.name} at ${b.business.name}`,
    dates: `${stamp(b.startsAt)}/${stamp(b.endsAt)}`,
    details: `With ${b.staff.name}. Change or cancel: ${origin}/manage/${encodeURIComponent(token)}`,
  });
  if (b.business.address) q.set('location', b.business.address);
  return `https://calendar.google.com/calendar/render?${q}`;
}
