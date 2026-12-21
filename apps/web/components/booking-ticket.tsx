'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { dayLabel, duration, money, timeRange, zoneAbbr } from '@/lib/format';
import type { CustomerBooking } from '@/lib/types';
import { googleCalendarUrl } from '@/lib/calendar-links';
import { ErrorNote, PhoneLink, StatusBadge } from './ui';
import { DateTime } from 'luxon';

interface DemoEmail {
  subject: string;
  text: string;
  html: string | null;
  sentAt: string;
  delivered: boolean;
}

/** The booking as a slip: when, what, who, where. Used on the confirmation and the manage page. */
export function BookingTicket({
  booking,
  token,
  demoInbox,
  children,
}: {
  booking: CustomerBooking;
  token: string;
  demoInbox?: boolean;
  children?: React.ReactNode;
}) {
  const zone = booking.business.timezone;
  const minutes = DateTime.fromISO(booking.endsAt).diff(DateTime.fromISO(booking.startsAt), 'minutes').minutes;
  return (
    <>
      <article className={`ticket-card ${booking.status === 'cancelled' ? 'cancelled' : ''}`}>
        <div className="ticket-top">
          <div className="spread">
            <span className="muted">{dayLabel(booking.startsAt, zone)}</span>
            <StatusBadge status={booking.status} />
          </div>
          <p className="ticket-when">
            <span>
              {timeRange(booking.startsAt, booking.endsAt, zone)}
            </span>
          </p>
          <span className="muted small">Times in {zoneAbbr(zone, new Date(booking.startsAt))}</span>
        </div>
        <dl className="ticket-body">
          <dt>Service</dt>
          <dd>
            {booking.service.name}, {duration(minutes)}
          </dd>
          <dt>With</dt>
          <dd>{booking.staff.name}</dd>
          <dt>Price</dt>
          <dd>{booking.service.priceCents === null ? 'Free' : `${money(booking.service.priceCents, booking.business.currency)}, paid at the visit`}</dd>
          {booking.business.address && (
            <>
              <dt>Where</dt>
              <dd>
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.business.address)}`} target="_blank" rel="noreferrer">
                  {booking.business.address}
                </a>
              </dd>
            </>
          )}
          {booking.business.phone && (
            <>
              <dt>Phone</dt>
              <dd>
                <PhoneLink phone={booking.business.phone} />
              </dd>
            </>
          )}
          {booking.note && (
            <>
              <dt>Your note</dt>
              <dd style={{ fontWeight: 400 }}>{booking.note}</dd>
            </>
          )}
        </dl>
        <div className="ticket-actions">
          {booking.status === 'confirmed' && (
            <>
              <a className="btn btn-quiet btn-small" href={googleCalendarUrl(booking, token)} target="_blank" rel="noreferrer">
                Add to Google Calendar
              </a>
              <a className="btn btn-quiet btn-small" href={`/api/public/bookings/${encodeURIComponent(token)}/calendar.ics`}>
                Apple or Outlook (.ics)
              </a>
            </>
          )}
          {children}
        </div>
      </article>
      {demoInbox && <DemoInbox token={token} key={`${booking.status}-${booking.startsAt}`} />}
    </>
  );
}

/** Portfolio demo only: shows the emails this booking produced, so visitors see them without a mailbox. */
function DemoInbox({ token }: { token: string }) {
  const [emails, setEmails] = useState<DemoEmail[]>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    // Emails go out right after the booking is saved; look twice so the confirmation shows up.
    const load = () => api<DemoEmail[]>(`/public/bookings/${encodeURIComponent(token)}/emails`).then(setEmails, setError);
    void load();
    const again = window.setTimeout(load, 2500);
    return () => window.clearTimeout(again);
  }, [token]);
  return (
    <section className="inbox" aria-label="Demo inbox">
      <h3>Demo inbox</h3>
      <p className="muted small">This demo doesn&apos;t send real email. Here is what the customer would get.</p>
      <ErrorNote error={error} />
      {emails?.length === 0 && <p className="muted small">The confirmation is on its way. Refresh in a moment.</p>}
      {emails?.map((m, i) => (
        <details key={i} open={i === 0}>
          <summary>{m.subject}</summary>
          {m.html ? (
            // The email as the customer would see it. Sandboxed: no scripts, no links that act on this page.
            <iframe className="inbox-mail" title={m.subject} sandbox="allow-popups" srcDoc={m.html} />
          ) : (
            <pre>{m.text}</pre>
          )}
        </details>
      ))}
    </section>
  );
}
