'use client';

import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { BookingDetail, Member, Service, Slot } from '@/lib/types';
import { SlotPicker } from './slot-picker';
import { useSession } from './session';
import { ErrorNote, Field, fieldError, focusFirstInvalid, useAction } from './ui';
import { timeOf } from '@/lib/format';

/** For bookings taken by phone or at the desk. The customer still gets the confirmation and reminders. */
export function NewBooking({
  services,
  team,
  onClose,
  onBooked,
}: {
  services: Service[];
  team: Member[];
  onClose: () => void;
  onBooked: (id: string) => void;
}) {
  const { user, settings } = useSession();
  const mine = user.role !== 'owner';
  // A team member can only book themselves, so they only see the services they do.
  const active = services.filter((s) => s.active && (!mine || s.staffIds.includes(user.id)));
  const [serviceId, setServiceId] = useState(active[0]?.id ?? '');
  const service = active.find((s) => s.id === serviceId);
  const people = team.filter((m) => m.active && m.bookable && service?.staffIds.includes(m.id));
  const [staffId, setStaffId] = useState<string>(mine ? user.id : 'any');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [form, setForm] = useState({ name: '', email: '', phone: '', note: '' });
  const action = useAction();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!slot || !service) return;
    const ok = await action.run(async () => {
      try {
        const res = await api<BookingDetail>('/admin/bookings', {
          body: {
            serviceId: service.id,
            staffId,
            start: slot.start,
            customer: { name: form.name, email: form.email.trim() || null, phone: form.phone || null },
            note: form.note || null,
          },
        });
        onBooked(res.booking.id);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'slot_taken') setSlot(null);
        throw err;
      }
    });
    if (!ok) window.setTimeout(() => focusFirstInvalid(), 0);
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <form className="drawer" role="dialog" aria-modal="true" aria-label="New booking" onSubmit={save} noValidate>
        <div className="drawer-head">
          <h2>New booking</h2>
          <button type="button" className="btn btn-quiet btn-small" onClick={onClose}>
            Close
          </button>
        </div>
        <ErrorNote error={action.error} known={['customer', 'note']} />
        {active.length === 0 && <p className="muted">You don&apos;t offer any services yet. Ask the owner to add you to one.</p>}
        <Field label="Service">
          <select
            value={serviceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              setSlot(null);
              if (!mine) setStaffId('any');
            }}
          >
            {active.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        {!mine && (
          <Field label="With">
            <select
              value={staffId}
              onChange={(e) => {
                setStaffId(e.target.value);
                setSlot(null);
              }}
            >
              <option value="any">Whoever is free</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {service ? (
          <SlotPicker
            key={`${serviceId}-${staffId}`}
            serviceId={serviceId}
            staffId={staffId}
            zone={settings.timezone}
            maxAdvanceDays={settings.maxAdvanceDays}
            value={slot}
            onChange={setSlot}
          />
        ) : null}
        <Field label="Customer name" error={fieldError(action.error, 'customer.name')}>
          <input value={form.name} onChange={set('name')} required />
        </Field>
        <Field
          label="Customer email (optional)"
          hint={form.email.trim() ? 'Confirmation and reminders go here.' : 'Leave empty for a walk-in or a caller without email. They get no confirmation or reminders.'}
          error={fieldError(action.error, 'customer.email')}
        >
          <input type="email" value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Phone (optional)" error={fieldError(action.error, 'customer.phone')}>
          <input type="tel" value={form.phone} onChange={set('phone')} />
        </Field>
        <Field label="Note (optional)" error={fieldError(action.error, 'note')}>
          <textarea value={form.note} onChange={set('note')} maxLength={500} />
        </Field>
        <div>
          <button className="btn" disabled={!slot || action.busy}>
            {action.busy ? 'Saving…' : slot ? `Book for ${timeOf(slot.start, settings.timezone)}` : 'Pick a time first'}
          </button>
        </div>
      </form>
    </>
  );
}
