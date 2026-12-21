'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { duration, money, timeOf, timeRange, whenLabel } from '@/lib/format';
import type { BookingDetail, BookingStatus, Member, Slot } from '@/lib/types';
import { DateTime } from 'luxon';
import { SlotPicker } from './slot-picker';
import { useSession } from './session';
import { ErrorNote, Field, Loading, PhoneLink, StatusBadge, useAction, useLoad } from './ui';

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
  staff_moved: 'New time to team member',
  staff_moved_away: 'Moved-away note to the previous team member',
};

/** One booking: who, when, what happened to it, which emails went out, and what you can do next. */
export function BookingDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { settings, user } = useSession();
  const zone = settings.timezone;
  const loaded = useLoad(() => api<BookingDetail>(`/admin/bookings/${id}`), [id]);
  const action = useAction();
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState('');
  const [emailCustomer, setEmailCustomer] = useState(true);
  const [moveStaff, setMoveStaff] = useState<string>();
  const [copied, setCopied] = useState(false);
  const team = useLoad(() => (mode === 'move' && user.role === 'owner' ? api<Member[]>('/admin/team') : Promise.resolve(undefined)), [mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function update(body: { status: BookingStatus; reason?: string | null; emailCustomer?: boolean }) {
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
        await api<BookingDetail>(`/admin/bookings/${id}/reschedule`, { body: { start: slot.start, staffId: moveStaff ?? loaded.data!.booking.staffId } }),
      ),
    );
    if (ok) {
      setMode('view');
      setSlot(null);
      setMoveStaff(undefined);
      onChanged();
    }
  }

  const d = loaded.data;
  const b = d?.booking;
  const past = b ? DateTime.fromISO(b.startsAt) < DateTime.now() : false;
  // The manage token is the last part of the customer link; it lets the picker offer the times next to this booking.
  const token = d ? decodeURIComponent(d.manageUrl.split('/').at(-1) ?? '') : undefined;
  const movePeople = (team.data ?? []).filter((m) => m.active && m.bookable && b && (m.serviceIds ?? []).includes(b.serviceId));
  const moveTo = moveStaff ?? b?.staffId;
  const moveName = movePeople.find((m) => m.id === moveTo)?.name ?? b?.staffName;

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
              <dd>{b.customerEmail ? <a href={`mailto:${b.customerEmail}`}>{b.customerEmail}</a> : <span className="muted">None given</span>}</dd>
              {b.customerPhone && (
                <>
                  <dt>Phone</dt>
                  <dd>
                    <PhoneLink phone={b.customerPhone} />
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
                <h3>Pick a new time with {moveName}</h3>
                {movePeople.length > 1 && (
                  <Field label="With">
                    <select
                      value={moveTo}
                      onChange={(e) => {
                        setMoveStaff(e.target.value);
                        setSlot(null);
                      }}
                    >
                      {movePeople.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                          {m.id === b.staffId ? ' (as now)' : ''}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <SlotPicker
                  key={moveTo}
                  serviceId={b.serviceId}
                  staffId={moveTo ?? b.staffId}
                  zone={zone}
                  maxAdvanceDays={settings.maxAdvanceDays}
                  value={slot}
                  onChange={setSlot}
                  moving={token}
                  initialDay={DateTime.fromISO(b.startsAt, { zone }).toISODate() ?? undefined}
                />
                <div className="row">
                  <button className="btn btn-small" disabled={!slot || action.busy} onClick={move}>
                    {slot ? `Move to ${timeOf(slot.start, zone)}` : 'Pick a time first'}
                  </button>
                  <button className="btn btn-quiet btn-small" onClick={() => setMode('view')}>
                    Keep the time
                  </button>
                </div>
                <p className="muted small">
                  {b.customerEmail ? 'The customer gets an email with the new time' : 'This customer has no email, so tell them yourself'}
                  {moveTo !== b.staffId ? `, and ${moveName} and ${b.staffName} are both told.` : '.'}
                </p>
              </section>
            )}

            {mode === 'cancel' && (
              <section className="stack">
                <Field label="Reason (optional)" hint={emailCustomer && b.customerEmail ? 'The customer sees this in their cancellation email.' : 'Kept on the booking for the team.'}>
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
                </Field>
                {b.customerEmail && (
                  <label className="check small">
                    <input type="checkbox" checked={emailCustomer} onChange={(e) => setEmailCustomer(e.target.checked)} />
                    Email the customer about it (untick for a duplicate or a test booking)
                  </label>
                )}
                <div className="row">
                  <button
                    className="btn btn-danger btn-small"
                    disabled={action.busy}
                    onClick={() => update({ status: 'cancelled', reason: reason || null, emailCustomer: emailCustomer && !!b.customerEmail })}
                  >
                    {emailCustomer && b.customerEmail ? 'Cancel and email the customer' : 'Cancel without emailing'}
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
