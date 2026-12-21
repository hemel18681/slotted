'use client';

import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { duration, timeOf, whenLabel } from '@/lib/format';
import type { Business, CustomerBooking, PublicService, Slot } from '@/lib/types';
import { DateTime } from 'luxon';
import { Brand } from '@/components/brand';
import { BookingTicket } from '@/components/booking-ticket';
import { SlotPicker } from '@/components/slot-picker';
import { ErrorNote, Field, LoadError, PageLoader, PhoneLink, useAction, useLoad } from '@/components/ui';
import { useTitle } from '@/components/use-title';

type Mode = 'view' | 'move' | 'cancel';

/** Where the link in every email lands: see the booking, move it, or cancel it. No account needed. */
export default function ManagePage() {
  const { token } = useParams<{ token: string }>();
  const loaded = useLoad(
    () => Promise.all([api<CustomerBooking>(`/public/bookings/${encodeURIComponent(token)}`), api<Business>('/public/business')]),
    [token],
  );
  // Loaded on its own too, so even a bad link shows the business's name and phone.
  const biz = useLoad(() => api<Business>('/public/business'), []);
  const [mode, setModeState] = useState<Mode>('view');
  const [message, setMessage] = useState<string>();
  // A new step clears the last step's note ("Moved to ..."), so old news doesn't sit above a new form.
  const setMode = (m: Mode) => {
    if (m !== 'view') setMessage(undefined);
    setModeState(m);
  };
  // The confirmation page links here with ?do=move or ?do=cancel to open that step straight away.
  const ready = loaded.data?.[0];
  const opened = useRef(false);
  useEffect(() => {
    // Only once, on arrival: after a move the booking reloads, and that must not reopen the step.
    if (!ready || opened.current) return;
    opened.current = true;
    const want = new URLSearchParams(window.location.search).get('do');
    if (want) window.history.replaceState(null, '', window.location.pathname);
    if (ready.status !== 'confirmed' || !ready.canChange) return;
    if (want === 'move' || want === 'cancel') setModeState(want);
  }, [ready]);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [moveStaff, setMoveStaff] = useState<string>();
  const [reason, setReason] = useState('');
  const action = useAction();
  const services = useLoad(() => (mode === 'move' ? api<PublicService[]>('/public/services') : Promise.resolve(undefined)), [mode]);
  useTitle(loaded.data ? 'Your booking' : loaded.error ? "Booking not found" : undefined, biz.data?.name);

  if (loaded.error) {
    const notFound = loaded.error instanceof ApiError && loaded.error.status === 404;
    return (
      <main className={notFound ? 'ticket' : 'state-page'}>
        <Brand name={biz.data?.name ?? ''} />
        {notFound ? (
          <div className="stack">
            <h1>We couldn&apos;t find that booking</h1>
            <p className="muted">The link may be incomplete. Open it again from your confirmation email.</p>
            {biz.data?.phone && (
              <p className="muted">
                Need help? Call <PhoneLink phone={biz.data.phone} />.
              </p>
            )}
            <div>
              <a className="btn" href="/">
                Book a visit
              </a>
            </div>
          </div>
        ) : (
          <LoadError error={loaded.error} onRetry={loaded.reload} title="We can't load your booking right now" phone={biz.data?.phone} />
        )}
      </main>
    );
  }
  if (!loaded.data) {
    return <PageLoader label="Opening your booking" />;
  }
  const [booking, business] = loaded.data;
  const zone = booking.business.timezone;

  // Who the move is with: the same person by default, or another person or "anyone" for the same service.
  const movingWith = moveStaff ?? booking.staff.id;
  const people = services.data?.find((s) => s.id === booking.service.id)?.staff ?? [];
  const movingName = movingWith === 'any' ? undefined : (people.find((p) => p.id === movingWith)?.name ?? booking.staff.name);

  async function move() {
    if (!slot) return;
    const staffId = movingWith === 'any' ? (slot.staffIds.includes(booking.staff.id) ? booking.staff.id : 'any') : movingWith;
    let next: CustomerBooking | undefined;
    const ok = await action.run(async () => {
      next = await api<CustomerBooking>(`/public/bookings/${encodeURIComponent(token)}/reschedule`, {
        body: { start: slot.start, staffId },
      });
      loaded.setData([next, business]);
    });
    if (ok && next) {
      const changed = next.staff.id !== booking.staff.id ? ` with ${next.staff.name}` : '';
      setMessage(`Moved to ${whenLabel(slot.start, zone)}${changed}. We emailed you the new time.`);
      setSlot(null);
      setMoveStaff(undefined);
      setModeState('view');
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
      setModeState('view');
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
          {booking.business.phone ? (
            <>
              {' '}
              Call <PhoneLink phone={booking.business.phone} /> and we&apos;ll sort it out.
            </>
          ) : (
            ' Contact the business directly.'
          )}
        </div>
      )}
      {booking.status !== 'confirmed' && (
        <div className="row">
          <a className="btn" href={`/?service=${encodeURIComponent(booking.service.id)}&staff=${encodeURIComponent(booking.staff.id)}`}>
            {booking.status === 'cancelled' ? 'Book a new time' : `Book ${booking.service.name} again`}
          </a>
        </div>
      )}

      {mode === 'move' && (
        <section className="stack" style={{ gap: 16 }}>
          <div className="spread">
            <h2>{movingName ? `Pick a new time with ${movingName}` : 'Pick a new time with anyone free'}</h2>
            <button className="link-btn" onClick={() => setMode('view')}>
              Keep the current time
            </button>
          </div>
          {people.length > 1 && (
            <Field label="With">
              <select
                value={movingWith}
                onChange={(e) => {
                  setMoveStaff(e.target.value);
                  setSlot(null);
                }}
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.id === booking.staff.id ? ' (as now)' : ''}
                  </option>
                ))}
                <option value="any">Anyone free</option>
              </select>
            </Field>
          )}
          <ErrorNote error={action.error} />
          <SlotPicker
            serviceId={booking.service.id}
            staffId={movingWith}
            personName={movingName}
            zone={zone}
            maxAdvanceDays={business.maxAdvanceDays}
            value={slot}
            onChange={setSlot}
            moving={token}
            initialDay={DateTime.fromISO(booking.startsAt, { zone }).toISODate() ?? undefined}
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
