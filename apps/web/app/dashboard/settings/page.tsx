'use client';

import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { api } from '@/lib/api';
import { duration, hhmm, today, whenLabel, WEEKDAYS } from '@/lib/format';
import type { Settings } from '@/lib/types';
import { useSession } from '@/components/session';
import { ErrorNote, Field, fieldError, focusFirstInvalid, Loading, OwnerOnly, useAction, useLoad } from '@/components/ui';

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

  if (user.role !== 'owner') {
    return <OwnerOnly title="Settings">The owner sets the business details, booking rules, opening hours and closed dates.</OwnerOnly>;
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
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
      currency: form.currency.trim().toUpperCase(),
      slotIntervalMin: Number(form.slotIntervalMin),
      minNoticeMin: Number(form.minNoticeMin),
      maxAdvanceDays: Number(form.maxAdvanceDays),
      cancelCutoffMin: Number(form.cancelCutoffMin),
      reminderOffsetsMin: form.reminderOffsetsMin,
    };
    const ok = await action.run(async () => {
      const next = await api<Settings>('/admin/settings', { method: 'PATCH', body });
      setSettings(next);
      // Show what was saved, like the currency in capitals.
      setForm((f) => ({ ...f, currency: next.currency, timezone: next.timezone }));
    });
    if (ok) setSaved(true);
    else window.setTimeout(() => focusFirstInvalid(), 0);
  }

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 760 }}>
    <form className="stack" style={{ gap: 20 }} onSubmit={save} noValidate>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Changes apply to new bookings. Existing ones keep their time.</p>
        </div>
      </header>
      <ErrorNote error={action.error} known={Object.keys(form)} />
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
          <Field label="Currency" hint="3-letter code, like USD, EUR or BDT." error={err('currency')}>
            <input value={form.currency} onChange={set('currency')} autoCapitalize="characters" spellCheck={false} />
          </Field>
          <Field label="Time zone" hint="Type to search, like New York or Dhaka. Every time on the booking page uses this zone." error={err('timezone')}>
            <input list="zones" value={form.timezone} onChange={set('timezone')} spellCheck={false} autoComplete="off" />
          </Field>
          <datalist id="zones">
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
          <Field label="Address" hint="Shown on confirmations and in calendar invites." error={err('address')} className="span-2">
            <textarea value={form.address} onChange={set('address')} rows={2} maxLength={200} />
          </Field>
        </div>
      </section>

      <section className="panel">
        <h2>Booking rules</h2>
        <div className="grid-2">
          <Field label="Start times every" hint="15 minutes gives 9:00, 9:15, 9:30." error={err('slotIntervalMin')}>
            <select value={form.slotIntervalMin} onChange={set('slotIntervalMin')}>
              {[5, 10, 15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={String(m)}>
                  {m === 60 ? '1 hour' : `${m} minutes`}
                </option>
              ))}
            </select>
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
    <OpeningHours />
    <ClosedDates zone={settings.timezone} />
    </div>
  );
}

type HoursRow = { open: boolean; start: string; end: string };

/** The business's own hours. New team members start with these. */
function OpeningHours() {
  const loaded = useLoad(() => api<{ weekday: number; startMin: number; endMin: number }[]>('/admin/settings/hours'), []);
  const [rows, setRows] = useState<Record<number, HoursRow>>();
  const [saved, setSaved] = useState(false);
  const action = useAction();
  useEffect(() => {
    if (!loaded.data) return;
    const next: Record<number, HoursRow> = {};
    for (let d = 1; d <= 7; d++) {
      const h = loaded.data.find((x) => x.weekday === d);
      next[d] = h ? { open: true, start: hhmm(h.startMin), end: hhmm(h.endMin) } : { open: false, start: '09:00', end: '17:00' };
    }
    setRows(next);
  }, [loaded.data]);

  const bad = (r: HoursRow) => r.open && r.end <= r.start;

  async function save() {
    if (!rows) return;
    if (Object.values(rows).some(bad)) return;
    const hours = Object.entries(rows).filter(([, r]) => r.open).map(([d, r]) => ({ weekday: Number(d), start: r.start, end: r.end }));
    if (await action.run(() => api('/admin/settings/hours', { method: 'PUT', body: { hours } }))) setSaved(true);
  }

  return (
    <section className="panel">
      <div className="spread">
        <h2>Opening hours</h2>
        <span className="muted small">New team members start with these hours.</span>
      </div>
      {loaded.error ? <ErrorNote error={loaded.error} /> : null}
      {!rows && !loaded.error && <Loading label="Loading opening hours" />}
      {rows && (
        <>
          <ErrorNote error={action.error} known={['hours']} />
          <div>
            {WEEKDAYS.map((name, i) => {
              const d = i + 1;
              const r = rows[d]!;
              const set = (patch: Partial<HoursRow>) => {
                setSaved(false);
                setRows({ ...rows, [d]: { ...r, ...patch } });
              };
              return (
                <div key={d} className={`hours-row${bad(r) ? ' has-error' : ''}`}>
                  <strong>{name}</strong>
                  <div className="windows">
                    {bad(r) && <span className="err">The closing time must be after the opening time.</span>}
                    <div className="window">
                      <label className="check">
                        <input type="checkbox" checked={r.open} onChange={(e) => set({ open: e.target.checked })} />
                        Open
                      </label>
                      {r.open ? (
                        <>
                          <input className="input" type="time" aria-label={`${name} opens`} value={r.start} onChange={(e) => set({ start: e.target.value })} aria-invalid={bad(r) || undefined} />
                          <span className="muted">to</span>
                          <input className="input" type="time" aria-label={`${name} closes`} value={r.end} onChange={(e) => set({ end: e.target.value })} aria-invalid={bad(r) || undefined} />
                        </>
                      ) : (
                        <span className="muted">Closed</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="row">
            <button type="button" className="btn" disabled={action.busy} onClick={save}>
              {action.busy ? 'Saving…' : 'Save opening hours'}
            </button>
            {saved && <span className="muted small" role="status">Saved.</span>}
          </div>
        </>
      )}
    </section>
  );
}

interface ClosedDate {
  id: string;
  startsOn: string;
  endsOn: string;
  reason: string | null;
}
interface Clash {
  id: string;
  startsAt: string;
  customerName: string;
  serviceName: string;
  staffName: string;
}

/** Holidays and other days the whole business is closed. Nobody can book them online. */
function ClosedDates({ zone }: { zone: string }) {
  const loaded = useLoad(() => api<ClosedDate[]>('/admin/settings/closed-dates'), []);
  const [form, setForm] = useState({ startsOn: '', endsOn: '', reason: '' });
  const [clashes, setClashes] = useState<Clash[]>();
  const action = useAction();
  const todayIso = today(zone);
  const upcoming = (loaded.data ?? []).filter((c) => c.endsOn >= todayIso);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(async () => {
      const res = await api<ClosedDate & { clashes: Clash[] }>('/admin/settings/closed-dates', {
        body: { startsOn: form.startsOn, endsOn: form.endsOn || form.startsOn, reason: form.reason || null },
      });
      setClashes(res.clashes);
    });
    if (ok) {
      setForm({ startsOn: '', endsOn: '', reason: '' });
      await loaded.reload();
    } else window.setTimeout(() => focusFirstInvalid(), 0);
  }

  const label = (c: ClosedDate) => {
    const f = (iso: string) => DateTime.fromISO(iso).setLocale('en-US').toFormat('ccc, LLL d, yyyy');
    return c.startsOn === c.endsOn ? f(c.startsOn) : `${f(c.startsOn)} to ${f(c.endsOn)}`;
  };

  return (
    <section className="panel">
      <h2>Closed dates</h2>
      <p className="muted small">Holidays and other days the business is closed. Customers can&apos;t book them, and the booking page shows them as closed. Bookings already on those days stay put.</p>
      {loaded.error ? <ErrorNote error={loaded.error} /> : null}
      {loaded.data && upcoming.length === 0 && <p className="muted">No closed dates coming up.</p>}
      {upcoming.length > 0 && (
        <ul className="timeline">
          {upcoming.map((c) => (
            <li key={c.id}>
              <span className="spread">
                <span>
                  {label(c)}
                  {c.reason && <span className="muted">, {c.reason}</span>}
                </span>
                <button
                  className="link-btn small"
                  onClick={async () => {
                    if (await action.run(() => api(`/admin/settings/closed-dates/${c.id}`, { method: 'DELETE' }))) await loaded.reload();
                  }}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form className="grid-2" onSubmit={add} noValidate>
        <Field label="First day" error={fieldError(action.error, 'startsOn')}>
          <input type="date" value={form.startsOn} min={todayIso} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} required />
        </Field>
        <Field label="Last day" hint="Leave empty for one day." error={fieldError(action.error, 'endsOn')}>
          <input type="date" value={form.endsOn} min={form.startsOn || todayIso} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} />
        </Field>
        <Field label="Reason (optional)" hint="Customers see this on the booking page, like Christmas Day." error={fieldError(action.error, 'reason')}>
          <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={80} />
        </Field>
        <div style={{ alignSelf: 'end' }}>
          <button className="btn" disabled={action.busy || !form.startsOn}>
            Add closed dates
          </button>
        </div>
      </form>
      <ErrorNote error={action.error} known={['startsOn', 'endsOn', 'reason']} />
      {clashes && clashes.length > 0 && (
        <div className="notice notice-warm" role="status">
          {clashes.length === 1 ? '1 booking is' : `${clashes.length} bookings are`} already on these days. Move or cancel {clashes.length === 1 ? 'it' : 'them'} from the calendar:
          <ul className="notice-list">
            {clashes.map((c) => (
              <li key={c.id}>
                {whenLabel(c.startsAt, zone)}: {c.customerName}, {c.serviceName} with {c.staffName}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
