'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { duration, timeOf, whenLabel } from '@/lib/format';
import type { Business, CustomerBooking, Slot } from '@/lib/types';
import { Brand } from '@/components/brand';
import { BookingTicket } from '@/components/booking-ticket';
import { SlotPicker } from '@/components/slot-picker';
import { ErrorNote, Field, PageLoader, useAction, useLoad } from '@/components/ui';

type Mode = 'view' | 'move' | 'cancel';

/** Where the link in every email lands: see the booking, move it, or cancel it. No account needed. */
export default function ManagePage() {
  const { token } = useParams<{ token: string }>();
  const loaded = useLoad(
    () => Promise.all([api<CustomerBooking>(`/public/bookings/${encodeURIComponent(token)}`), api<Business>('/public/business')]),
    [token],
  );
  const [mode, setMode] = useState<Mode>('view');
  // The confirmation page links here with ?do=move or ?do=cancel to open that step straight away.
  const ready = loaded.data?.[0];
  useEffect(() => {
    if (!ready || ready.status !== 'confirmed' || !ready.canChange) return;
    const want = new URLSearchParams(window.location.search).get('do');
    if (want === 'move' || want === 'cancel') setMode(want);
  }, [ready]);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<string>();
  const action = useAction();

  if (loaded.error) {
    const notFound = loaded.error instanceof ApiError && loaded.error.status === 404;
    return (
      <main className="ticket">
        <Brand />
        {notFound ? (
          <div className="stack">
            <h1>We couldn&apos;t find that booking</h1>
            <p className="muted">The link may be incomplete. Open it again from your confirmation email.</p>
          </div>
        ) : (
          <ErrorNote error={loaded.error} />
        )}
      </main>
    );
  }
  if (!loaded.data) {
    return <PageLoader label="Opening your booking" />;
  }
  const [booking, business] = loaded.data;
  const zone = booking.business.timezone;

  async function move() {
    if (!slot) return;
    const ok = await action.run(async () => {
      const next = await api<CustomerBooking>(`/public/bookings/${encodeURIComponent(token)}/reschedule`, {
        body: { start: slot.start, staffId: booking.staff.id },
      });
      loaded.setData([next, business]);
    });
    if (ok) {
      setMessage(`Moved to ${whenLabel(slot.start, zone)}. We emailed you the new time.`);
      setSlot(null);
      setMode('view');
    }
  }

  async function cancel() {
    const ok = await action.run(async () => {
      const next = await api<CustomerBooking>(`/public/bookings/${encodeURIComponent(token)}/cancel`, {
        body: { reason: reason || null },
      });
      loaded.setData([next, business]);
    });
    if (ok) {
      setMessage('Your booking is cancelled. We emailed you a note of it.');
      setMode('view');
    }
  }

  const cutoff = booking.cancelCutoffMin > 0 ? duration(booking.cancelCutoffMin) : null;

  return (
    <main className="ticket">
      <Brand name={booking.business.name} />
      <h1>
        {booking.status === 'cancelled'
          ? 'This booking is cancelled'
          : booking.status === 'confirmed'
            ? 'Your booking'
            : 'Your past visit'}
      </h1>
      {message && (
        <div className="notice notice-good" role="status">
          {message}
        </div>
      )}
      <BookingTicket booking={booking} token={token} demoInbox={business.demoInbox}>
        {booking.status === 'confirmed' && booking.canChange && mode === 'view' && (
          <>
            <button className="btn btn-small" onClick={() => setMode('move')}>
              Move this visit
            </button>
            <button className="btn btn-danger btn-small" onClick={() => setMode('cancel')}>
              Cancel this visit
            </button>
          </>
        )}
      </BookingTicket>

      {booking.status === 'confirmed' && !booking.canChange && (
        <div className="notice notice-warm">
          It&apos;s too close to the visit to change it online{cutoff ? ` (the limit is ${cutoff} before)` : ''}.
          {booking.business.phone ? ` Call ${booking.business.phone} and we'll sort it out.` : ' Contact the business directly.'}
        </div>
      )}
      {booking.status === 'cancelled' && (
        <a className="btn" href="/">
          Book a new time
        </a>
      )}

      {mode === 'move' && (
        <section className="stack" style={{ gap: 16 }}>
          <div className="spread">
            <h2>Pick a new time with {booking.staff.name}</h2>
            <button className="link-btn" onClick={() => setMode('view')}>
              Keep the current time
            </button>
          </div>
          <ErrorNote error={action.error} />
          <SlotPicker
            serviceId={booking.service.id}
            staffId={booking.staff.id}
            personName={booking.staff.name}
            zone={zone}
            maxAdvanceDays={business.maxAdvanceDays}
            value={slot}
            onChange={setSlot}
          />
          <div>
            <button className="btn" disabled={!slot || action.busy} onClick={move}>
              {action.busy ? 'Moving…' : slot ? `Move to ${timeOf(slot.start, zone)}` : 'Pick a time first'}
            </button>
          </div>
        </section>
      )}

      {mode === 'cancel' && (
        <section className="panel">
          <h2>Cancel this booking?</h2>
          <p className="muted">The time goes back on the calendar for someone else. You can book again any time.</p>
          <ErrorNote error={action.error} />
          <Field label="Reason (optional)" hint="Helps the business plan. They see this.">
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
          <div className="row">
            <button className="btn btn-danger" disabled={action.busy} onClick={cancel}>
              {action.busy ? 'Cancelling…' : 'Cancel booking'}
            </button>
            <button className="btn btn-quiet" onClick={() => setMode('view')}>
              Keep it
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
