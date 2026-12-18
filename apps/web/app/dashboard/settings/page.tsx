'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { duration } from '@/lib/format';
import type { Settings } from '@/lib/types';
import { useSession } from '@/components/session';
import { ErrorNote, Field, fieldError, useAction } from '@/components/ui';

const REMINDER_CHOICES = [
  { min: 2880, label: '2 days before' },
  { min: 1440, label: '1 day before' },
  { min: 240, label: '4 hours before' },
  { min: 120, label: '2 hours before' },
  { min: 60, label: '1 hour before' },
];

/** The business: name, zone, booking rules and reminders. Owner only. */
export default function SettingsPage() {
  const { user, settings, setSettings } = useSession();
  const [form, setForm] = useState(() => ({
    name: settings.name,
    tagline: settings.tagline ?? '',
    timezone: settings.timezone,
    email: settings.email ?? '',
    phone: settings.phone ?? '',
    address: settings.address ?? '',
    currency: settings.currency,
    slotIntervalMin: String(settings.slotIntervalMin),
    minNoticeMin: String(settings.minNoticeMin),
    maxAdvanceDays: String(settings.maxAdvanceDays),
    cancelCutoffMin: String(settings.cancelCutoffMin),
    reminderOffsetsMin: settings.reminderOffsetsMin,
  }));
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [settings.timezone];

  if (user.role !== 'owner') return <p className="muted">Only the owner can change settings.</p>;

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setSaved(false);
    setForm({ ...form, [k]: e.target.value });
  };
  const err = (k: string) => fieldError(action.error, k);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      name: form.name,
      tagline: form.tagline || null,
      timezone: form.timezone,
      email: form.email,
      phone: form.phone || null,
      address: form.address || null,
      currency: form.currency.toUpperCase(),
      slotIntervalMin: Number(form.slotIntervalMin),
      minNoticeMin: Number(form.minNoticeMin),
      maxAdvanceDays: Number(form.maxAdvanceDays),
      cancelCutoffMin: Number(form.cancelCutoffMin),
      reminderOffsetsMin: form.reminderOffsetsMin,
    };
    if (await action.run(async () => setSettings(await api<Settings>('/admin/settings', { method: 'PATCH', body })))) setSaved(true);
  }

  return (
    <form className="stack" style={{ gap: 20, maxWidth: 760 }} onSubmit={save}>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Changes apply to new bookings. Existing ones keep their time.</p>
        </div>
      </header>
      <ErrorNote error={action.error} />
      <section className="panel">
        <h2>Business</h2>
        <div className="grid-2">
          <Field label="Name" error={err('name')}>
            <input value={form.name} onChange={set('name')} required />
          </Field>
          <Field label="Line under the name (optional)" error={err('tagline')}>
            <input value={form.tagline} onChange={set('tagline')} maxLength={140} />
          </Field>
          <Field label="Email for customer replies" error={err('email')}>
            <input type="email" value={form.email} onChange={set('email')} />
          </Field>
          <Field label="Phone" hint="Shown when it's too late to change online." error={err('phone')}>
            <input value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label="Address" error={err('address')}>
            <input value={form.address} onChange={set('address')} />
          </Field>
          <Field label="Currency" hint="3-letter code, like USD or BDT." error={err('currency')}>
            <input value={form.currency} onChange={set('currency')} maxLength={3} />
          </Field>
          <Field label="Time zone" hint="Every time on the booking page uses this zone." error={err('timezone')}>
            <select value={form.timezone} onChange={set('timezone')}>
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className="panel">
        <h2>Booking rules</h2>
        <div className="grid-2">
          <Field label="Start times every (minutes)" hint="15 gives 9:00, 9:15, 9:30." error={err('slotIntervalMin')}>
            <input type="number" min={5} max={120} value={form.slotIntervalMin} onChange={set('slotIntervalMin')} />
          </Field>
          <Field label="Least notice (minutes)" hint={`Now ${duration(Number(form.minNoticeMin) || 0)}.`} error={err('minNoticeMin')}>
            <input type="number" min={0} value={form.minNoticeMin} onChange={set('minNoticeMin')} />
          </Field>
          <Field label="Book up to (days ahead)" error={err('maxAdvanceDays')}>
            <input type="number" min={1} max={365} value={form.maxAdvanceDays} onChange={set('maxAdvanceDays')} />
          </Field>
          <Field
            label="Customers can change until (minutes before)"
            hint={`Now ${duration(Number(form.cancelCutoffMin) || 0)}. After that they call you.`}
            error={err('cancelCutoffMin')}
          >
            <input type="number" min={0} value={form.cancelCutoffMin} onChange={set('cancelCutoffMin')} />
          </Field>
        </div>
      </section>

      <section className="panel">
        <h2>Reminder emails</h2>
        <p className="muted small">Up to three. A reminder that would land less than 30 minutes before is skipped.</p>
        <div className="row" style={{ gap: 18 }}>
          {REMINDER_CHOICES.map((c) => (
            <label key={c.min} className="check">
              <input
                type="checkbox"
                checked={form.reminderOffsetsMin.includes(c.min)}
                onChange={(e) => {
                  setSaved(false);
                  setForm({
                    ...form,
                    reminderOffsetsMin: e.target.checked
                      ? [...form.reminderOffsetsMin, c.min]
                      : form.reminderOffsetsMin.filter((m) => m !== c.min),
                  });
                }}
              />
              {c.label}
            </label>
          ))}
        </div>
        {err('reminderOffsetsMin') && <span className="err small" style={{ color: 'var(--bad)' }}>{err('reminderOffsetsMin')}</span>}
      </section>

      <div className="row">
        <button className="btn" disabled={action.busy}>
          {action.busy ? 'Saving…' : 'Save settings'}
        </button>
        {saved && <span className="muted small" role="status">Saved.</span>}
      </div>
    </form>
  );
}
