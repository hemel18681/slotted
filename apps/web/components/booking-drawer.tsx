'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { duration, money, timeOf, timeRange, whenLabel } from '@/lib/format';
import type { BookingDetail, BookingStatus, Slot } from '@/lib/types';
import { DateTime } from 'luxon';
import { SlotPicker } from './slot-picker';
import { useSession } from './session';
import { ErrorNote, Field, Loading, StatusBadge, useAction, useLoad } from './ui';

const EVENT_LABEL: Record<string, string> = {
  created: 'Booked',
  rescheduled: 'Moved',
  cancelled: 'Cancelled',
  completed: 'Marked completed',
  no_show: 'Marked no-show',
  reopened: 'Set back to confirmed',
};

const EMAIL_LABEL: Record<string, string> = {
  confirmation: 'Confirmation to customer',
  reminder: 'Reminder to customer',
  rescheduled: 'New time to customer',
  cancelled: 'Cancellation to customer',
  staff_new: 'New booking to team member',
  staff_cancelled: 'Cancellation to team member',
};

/** One booking: who, when, what happened to it, which emails went out, and what you can do next. */
export function BookingDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { settings } = useSession();
  const zone = settings.timezone;
  const loaded = useLoad(() => api<BookingDetail>(`/admin/bookings/${id}`), [id]);
  const action = useAction();
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function update(body: { status: BookingStatus; reason?: string | null }) {
    const ok = await action.run(async () => loaded.setData(await api<BookingDetail>(`/admin/bookings/${id}`, { method: 'PATCH', body })));
    if (ok) {
      setMode('view');
      onChanged();
    }
  }

  async function move() {
    if (!slot || !loaded.data) return;
    const ok = await action.run(async () =>
      loaded.setData(
        await api<BookingDetail>(`/admin/bookings/${id}/reschedule`, { body: { start: slot.start, staffId: loaded.data!.booking.staffId } }),
      ),
    );
    if (ok) {
      setMode('view');
      setSlot(null);
      onChanged();
    }
  }

  const d = loaded.data;
  const b = d?.booking;
  const past = b ? DateTime.fromISO(b.startsAt) < DateTime.now() : false;

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Booking">
        <div className="drawer-head">
          {b ? (
            <div className="stack" style={{ gap: 4 }}>
              <h2>{b.customerName}</h2>
              <span className="muted">{whenLabel(b.startsAt, zone)}</span>
            </div>
          ) : (
            <h2>Booking</h2>
          )}
          <button className="btn btn-quiet btn-small" onClick={onClose}>
            Close
          </button>
        </div>
        <ErrorNote error={loaded.error} />
        {!d && !loaded.error && <Loading label="Opening the booking" />}
        {d && b && (
          <>
            <div className="row">
              <StatusBadge status={b.status} />
              <span className="muted small">{b.source === 'online' ? 'Booked online' : 'Added by the team'}</span>
            </div>
            <dl className="kv">
              <dt>Service</dt>
              <dd>
                {b.serviceName}, {duration(DateTime.fromISO(b.endsAt).diff(DateTime.fromISO(b.startsAt), 'minutes').minutes)}
              </dd>
              <dt>Time</dt>
              <dd>
                {timeRange(b.startsAt, b.endsAt, zone)}
              </dd>
              <dt>With</dt>
              <dd className="row" style={{ gap: 6 }}>
                <span className="dot" style={{ background: b.staffColor }} />
                {b.staffName}
              </dd>
              <dt>Price</dt>
              <dd>{money(b.priceCents, settings.currency)}</dd>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${b.customerEmail}`}>{b.customerEmail}</a>
              </dd>
              {b.customerPhone && (
                <>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${b.customerPhone}`}>{b.customerPhone}</a>
                  </dd>
                </>
              )}
              {b.note && (
                <>
                  <dt>Note</dt>
                  <dd>{b.note}</dd>
                </>
              )}
              {b.cancelReason && (
                <>
                  <dt>Reason</dt>
                  <dd>{b.cancelReason}</dd>
                </>
              )}
            </dl>

            <ErrorNote error={action.error} />
            {mode === 'view' && (
              <div className="row">
                {b.status === 'confirmed' && !past && (
                  <>
                    <button className="btn btn-small" onClick={() => setMode('move')}>
                      Move
                    </button>
                    <button className="btn btn-danger btn-small" onClick={() => setMode('cancel')}>
                      Cancel
                    </button>
                  </>
                )}
                {b.status === 'confirmed' && past && (
                  <>
                    <button className="btn btn-small" disabled={action.busy} onClick={() => update({ status: 'completed' })}>
                      Mark completed
                    </button>
                    <button className="btn btn-quiet btn-small" disabled={action.busy} onClick={() => update({ status: 'no_show' })}>
                      Mark no-show
                    </button>
                  </>
                )}
                {(b.status === 'completed' || b.status === 'no_show') && (
                  <button className="btn btn-quiet btn-small" disabled={action.busy} onClick={() => update({ status: 'confirmed' })}>
                    Undo outcome
                  </button>
                )}
                <button
                  className="btn btn-quiet btn-small"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(d.manageUrl);
                    setCopied(true);
                  }}
                >
                  {copied ? 'Link copied' : 'Copy customer link'}
                </button>
              </div>
            )}

            {mode === 'move' && (
              <section className="stack">
                <h3>Pick a new time with {b.staffName}</h3>
                <SlotPicker
                  serviceId={b.serviceId}
                  staffId={b.staffId}
                  zone={zone}
                  maxAdvanceDays={settings.maxAdvanceDays}
                  value={slot}
                  onChange={setSlot}
                />
                <div className="row">
                  <button className="btn btn-small" disabled={!slot || action.busy} onClick={move}>
                    {slot ? `Move to ${timeOf(slot.start, zone)}` : 'Pick a time first'}
                  </button>
                  <button className="btn btn-quiet btn-small" onClick={() => setMode('view')}>
                    Keep the time
                  </button>
                </div>
                <p className="muted small">The customer gets an email with the new time.</p>
              </section>
            )}

            {mode === 'cancel' && (
              <section className="stack">
                <Field label="Reason (optional)" hint="The customer sees this in their cancellation email.">
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
                </Field>
                <div className="row">
                  <button className="btn btn-danger btn-small" disabled={action.busy} onClick={() => update({ status: 'cancelled', reason: reason || null })}>
                    Cancel and email the customer
                  </button>
                  <button className="btn btn-quiet btn-small" onClick={() => setMode('view')}>
                    Keep it
                  </button>
                </div>
              </section>
            )}

            <section className="stack" style={{ gap: 8 }}>
              <h3>History</h3>
              <ul className="timeline">
                {d.events.map((e, i) => (
                  <li key={i}>
                    <span>
                      {EVENT_LABEL[e.type] ?? e.type} by {e.actor === 'customer' ? 'the customer' : (e.staffName ?? 'the system')}
                      <span className="muted">, {whenLabel(e.at, zone)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="stack" style={{ gap: 8 }}>
              <h3>Emails</h3>
              {d.emails.length === 0 && <p className="muted small">No emails for this booking.</p>}
              <ul className="timeline">
                {d.emails.map((m, i) => (
                  <li key={i} className={m.status}>
                    <span>
                      {EMAIL_LABEL[m.kind] ?? m.kind}
                      <span className="muted">
                        ,{' '}
                        {m.status === 'sent' && m.sentAt
                          ? `sent ${whenLabel(m.sentAt, zone)}`
                          : m.status === 'pending'
                            ? `due ${whenLabel(m.dueAt, zone)}`
                            : m.status === 'failed'
                              ? `failed after ${m.attempts} tries`
                              : 'not needed'}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </aside>
    </>
  );
}
