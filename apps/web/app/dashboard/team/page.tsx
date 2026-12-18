'use client';

import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { api } from '@/lib/api';
import { hhmm, whenLabel, WEEKDAYS } from '@/lib/format';
import type { Member, Role, Service } from '@/lib/types';
import { useSession } from '@/components/session';
import { Avatar, ErrorNote, Field, fieldError, Loading, useAction, useLoad } from '@/components/ui';

const COLORS = ['#7a2e55', '#2f6f62', '#b5632d', '#3d5a99', '#8a6d1f', '#5b4b8a'];

/** The team, their working hours and their time off. Staff see only themselves. */
export default function TeamPage() {
  const { user } = useSession();
  const loaded = useLoad(() => Promise.all([api<Member[]>('/admin/team'), api<Service[]>('/admin/services')]), []);
  const [selected, setSelected] = useState<string | 'new'>();

  if (loaded.error) return <ErrorNote error={loaded.error} />;
  if (!loaded.data) return <Loading label="Loading your team" />;
  const [all, services] = loaded.data;
  const owner = user.role === 'owner';
  const team = owner ? all : all.filter((m) => m.id === user.id);
  const current = selected === 'new' ? undefined : (team.find((m) => m.id === selected) ?? team[0]);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{owner ? 'Team and hours' : 'My hours'}</h1>
          <p>Customers can only book inside working hours, minus time off and existing bookings.</p>
        </div>
        {owner && (
          <button className="btn" onClick={() => setSelected('new')}>
            Add a team member
          </button>
        )}
      </header>
      <div className="split">
        {owner && (
          <div className="team-list" role="list">
            {team.map((m) => (
              <button key={m.id} className="team-item" aria-pressed={selected !== 'new' && current?.id === m.id} onClick={() => setSelected(m.id)}>
                <Avatar name={m.name} color={m.color} />
                <span>
                  <strong>{m.name}</strong>
                  <small className="muted" style={{ display: 'block' }}>
                    {m.role === 'owner' ? 'Owner' : 'Team'}
                    {!m.active ? ', inactive' : !m.bookable ? ', not bookable' : ''}
                  </small>
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="stack" style={{ gap: 20 }}>
          {selected === 'new' ? (
            <Profile
              key="new"
              services={services}
              onSaved={async (id) => {
                await loaded.reload();
                setSelected(id);
              }}
            />
          ) : (
            current && (
              <>
                {owner && <Profile key={current.id} member={current} services={services} onSaved={() => loaded.reload()} />}
                <Hours key={`h-${current.id}`} member={current} onSaved={() => loaded.reload()} />
                <TimeOff key={`t-${current.id}`} member={current} onSaved={() => loaded.reload()} />
              </>
            )
          )}
        </div>
      </div>
    </>
  );
}

function Profile({ member, services, onSaved }: { member?: Member; services: Service[]; onSaved: (id: string) => void }) {
  const [form, setForm] = useState({
    name: member?.name ?? '',
    email: member?.email ?? '',
    role: (member?.role ?? 'staff') as Role,
    color: member?.color ?? COLORS[1]!,
    bio: member?.bio ?? '',
    bookable: member?.bookable ?? true,
    active: member?.active ?? true,
    serviceIds: member?.serviceIds ?? [],
  });
  const action = useAction();
  const link = useAction();
  const [linkSent, setLinkSent] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { ...form, email: form.email || null, bio: form.bio || null };
    await action.run(async () => {
      const saved = member
        ? await api<Member>(`/admin/team/${member.id}`, { method: 'PATCH', body })
        : await api<Member>('/admin/team', { body });
      onSaved(saved.id);
    });
  }

  return (
    <form className="panel" onSubmit={save}>
      <div className="spread">
        <h2>{member ? member.name : 'New team member'}</h2>
        {member?.email && (
          <button
            type="button"
            className="btn btn-quiet btn-small"
            disabled={link.busy}
            onClick={async () => {
              if (await link.run(() => api(`/admin/team/${member.id}/sign-in-link`, { method: 'POST' }))) setLinkSent(true);
            }}
          >
            {linkSent ? 'Sign-in link sent' : member.canSignIn ? 'Send a password reset' : 'Email a sign-in link'}
          </button>
        )}
      </div>
      <ErrorNote error={action.error ?? link.error} />
      <div className="grid-2">
        <Field label="Name" error={fieldError(action.error, 'name')}>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </Field>
        <Field label="Email" hint="Needed to sign in and get booking emails." error={fieldError(action.error, 'email')}>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Role">
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            <option value="staff">Team: sees their own calendar</option>
            <option value="owner">Owner: sees and changes everything</option>
          </select>
        </Field>
        <Field label="Short bio (optional)" hint="Shown when customers pick a person.">
          <input value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={200} />
        </Field>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Calendar colour</legend>
        <div className="row">
          {COLORS.map((c) => (
            <label key={c} className="check" style={{ gap: 4 }}>
              <input type="radio" name="color" checked={form.color === c} onChange={() => setForm({ ...form, color: c })} />
              <span className="dot" style={{ background: c, width: 18, height: 18 }} />
              <span className="sr-only">{c}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <legend style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Services they do</legend>
        <div className="row" style={{ gap: 16 }}>
          {services.map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={form.serviceIds.includes(s.id)}
                onChange={(e) =>
                  setForm({ ...form, serviceIds: e.target.checked ? [...form.serviceIds, s.id] : form.serviceIds.filter((id) => id !== s.id) })
                }
              />
              {s.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="row" style={{ gap: 20 }}>
        <label className="check">
          <input type="checkbox" checked={form.bookable} onChange={(e) => setForm({ ...form, bookable: e.target.checked })} />
          Customers can book them
        </label>
        <label className="check">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          Active
        </label>
      </div>
      <div>
        <button className="btn" disabled={action.busy}>
          {action.busy ? 'Saving…' : member ? 'Save changes' : 'Add team member'}
        </button>
      </div>
    </form>
  );
}

type Window = { start: string; end: string };

function Hours({ member, onSaved }: { member: Member; onSaved: () => void }) {
  const initial = () =>
    Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7].map((d) => [d, member.hours.filter((h) => h.weekday === d).map((h) => ({ start: hhmm(h.startMin), end: hhmm(h.endMin) }))]),
    ) as Record<number, Window[]>;
  const [days, setDays] = useState(initial);
  const [saved, setSaved] = useState(false);
  const action = useAction();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDays(initial()), [member]);

  const change = (d: number, list: Window[]) => {
    setSaved(false);
    setDays({ ...days, [d]: list });
  };

  async function save() {
    const hours = Object.entries(days).flatMap(([d, list]) => list.map((w) => ({ weekday: Number(d), start: w.start, end: w.end })));
    if (await action.run(() => api(`/admin/team/${member.id}/hours`, { method: 'PUT', body: { hours } }))) {
      setSaved(true);
      onSaved();
    }
  }

  return (
    <section className="panel">
      <div className="spread">
        <h2>Working hours</h2>
        <span className="muted small">Split a day into two windows for a lunch break.</span>
      </div>
      <ErrorNote error={action.error} />
      <div>
        {WEEKDAYS.map((name, i) => {
          const d = i + 1;
          const list = days[d] ?? [];
          return (
            <div key={d} className="hours-row">
              <strong>{name}</strong>
              <div className="windows">
                {list.length === 0 && <span className="muted">Not working</span>}
                {list.map((w, j) => (
                  <div key={j} className="window">
                    <input
                      className="input"
                      type="time"
                      aria-label={`${name} start`}
                      value={w.start}
                      onChange={(e) => change(d, list.map((x, k) => (k === j ? { ...x, start: e.target.value } : x)))}
                    />
                    <span className="muted">to</span>
                    <input
                      className="input"
                      type="time"
                      aria-label={`${name} end`}
                      value={w.end}
                      onChange={(e) => change(d, list.map((x, k) => (k === j ? { ...x, end: e.target.value } : x)))}
                    />
                    <button type="button" className="link-btn small" onClick={() => change(d, list.filter((_, k) => k !== j))}>
                      Remove
                    </button>
                  </div>
                ))}
                {list.length < 4 && (
                  <button
                    type="button"
                    className="link-btn small"
                    style={{ justifySelf: 'start' }}
                    onClick={() => change(d, [...list, list.length ? { start: '13:00', end: '17:00' } : { start: '09:00', end: '17:00' }])}
                  >
                    {list.length ? 'Add another window' : 'Add hours'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="row">
        <button className="btn" disabled={action.busy} onClick={save}>
          {action.busy ? 'Saving…' : 'Save hours'}
        </button>
        {saved && <span className="muted small" role="status">Saved. New hours apply to new bookings.</span>}
      </div>
    </section>
  );
}

function TimeOff({ member, onSaved }: { member: Member; onSaved: () => void }) {
  const { settings } = useSession();
  const zone = settings.timezone;
  const [form, setForm] = useState({ from: '', to: '', reason: '' });
  const [clashes, setClashes] = useState<number>();
  const action = useAction();
  const upcoming = member.timeOff.filter((t) => DateTime.fromISO(t.endsAt) > DateTime.now());

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const startsAt = DateTime.fromISO(form.from, { zone }).toUTC().toISO();
    const endsAt = DateTime.fromISO(form.to, { zone }).toUTC().toISO();
    const ok = await action.run(async () => {
      const res = await api<{ clashes: unknown[] }>(`/admin/team/${member.id}/time-off`, {
        body: { startsAt, endsAt, reason: form.reason || null },
      });
      setClashes(res.clashes?.length ?? 0);
    });
    if (ok) {
      setForm({ from: '', to: '', reason: '' });
      onSaved();
    }
  }

  return (
    <section className="panel">
      <h2>Time off</h2>
      <p className="muted small">
        Existing bookings stay put. Move or cancel them from the calendar if needed. Times are in the business&apos;s zone.
      </p>
      {upcoming.length === 0 && <p className="muted">No time off coming up.</p>}
      {upcoming.length > 0 && (
        <ul className="timeline">
          {upcoming.map((t) => (
            <li key={t.id}>
              <span className="spread">
                <span>
                  {whenLabel(t.startsAt, zone)} to {whenLabel(t.endsAt, zone)}
                  {t.reason && <span className="muted">, {t.reason}</span>}
                </span>
                <button
                  className="link-btn small"
                  onClick={async () => {
                    if (await action.run(() => api(`/admin/team/${member.id}/time-off/${t.id}`, { method: 'DELETE' }))) onSaved();
                  }}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form className="grid-2" onSubmit={add} style={{ alignItems: 'end' }}>
        <Field label="From" error={fieldError(action.error, 'startsAt')}>
          <input type="datetime-local" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} required />
        </Field>
        <Field label="Until" error={fieldError(action.error, 'endsAt')}>
          <input type="datetime-local" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} required />
        </Field>
        <Field label="Reason (optional)" hint="Only the team sees this.">
          <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={120} />
        </Field>
        <div>
          <button className="btn" disabled={action.busy}>
            Add time off
          </button>
        </div>
      </form>
      {clashes ? (
        <div className="notice notice-warm" role="status">
          {clashes === 1 ? '1 booking falls' : `${clashes} bookings fall`} in this time off. Move or cancel {clashes === 1 ? 'it' : 'them'} from the calendar.
        </div>
      ) : null}
      <ErrorNote error={action.error} />
    </section>
  );
}
