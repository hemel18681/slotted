'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { duration, money } from '@/lib/format';
import type { Member, Service } from '@/lib/types';
import { useSession } from '@/components/session';
import { EmptyState, ErrorNote, Field, fieldError, focusFirstInvalid, Loading, LoadError, OwnerOnly, useAction, useLoad } from '@/components/ui';

type Draft = {
  name: string;
  description: string;
  durationMin: string;
  bufferBeforeMin: string;
  bufferAfterMin: string;
  price: string;
  active: boolean;
  staffIds: string[];
};

const blank: Draft = { name: '', description: '', durationMin: '30', bufferBeforeMin: '0', bufferAfterMin: '0', price: '', active: true, staffIds: [] };

function toDraft(s: Service): Draft {
  return {
    name: s.name,
    description: s.description ?? '',
    durationMin: String(s.durationMin),
    bufferBeforeMin: String(s.bufferBeforeMin),
    bufferAfterMin: String(s.bufferAfterMin),
    price: s.priceCents === null ? '' : (s.priceCents / 100).toFixed(2).replace(/\.00$/, ''),
    active: s.active,
    staffIds: s.staffIds,
  };
}

/** What customers can book, how long it takes, the gap kept around it, and who does it. */
export default function ServicesPage() {
  const { settings, user } = useSession();
  const loaded = useLoad(() => Promise.all([api<Service[]>('/admin/services'), api<Member[]>('/admin/team')]), []);
  const [editing, setEditing] = useState<string | 'new'>();
  const [draft, setDraft] = useState<Draft>(blank);
  const action = useAction();

  if (user.role !== 'owner') {
    return (
      <OwnerOnly title="Services">
        The owner decides what customers can book, how long it takes and who does it. The services you do are listed when you add a booking.
      </OwnerOnly>
    );
  }
  if (loaded.error) return <LoadError error={loaded.error} onRetry={loaded.reload} title="We can't load your services right now" />;
  if (!loaded.data) return <Loading label="Loading your services" />;
  const [services, team] = loaded.data;
  const people = team.filter((m) => m.active && m.bookable);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      name: draft.name,
      description: draft.description || null,
      durationMin: Number(draft.durationMin),
      bufferBeforeMin: Number(draft.bufferBeforeMin || 0),
      bufferAfterMin: Number(draft.bufferAfterMin || 0),
      priceCents: draft.price.trim() === '' ? null : Math.round(Number(draft.price) * 100),
      active: draft.active,
      staffIds: draft.staffIds,
    };
    const ok = await action.run(() =>
      editing === 'new' ? api('/admin/services', { body }) : api(`/admin/services/${editing}`, { method: 'PATCH', body }),
    );
    if (ok) {
      setEditing(undefined);
      await loaded.reload();
    } else window.setTimeout(() => focusFirstInvalid(), 0);
  }

  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [k]: e.target.value });

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Services</h1>
          <p>Hidden services stay on past bookings but can&apos;t be booked.</p>
        </div>
        <button
          className="btn"
          onClick={() => {
            setDraft(blank);
            setEditing('new');
          }}
        >
          Add a service
        </button>
      </header>

      {services.length === 0 && (
        <EmptyState
          title="No services yet"
          action={
            <button
              className="btn"
              onClick={() => {
                setDraft(blank);
                setEditing('new');
              }}
            >
              Add your first service
            </button>
          }
        >
          Add what customers can book, how long it takes and who does it. It shows on your booking page once it is switched on.
        </EmptyState>
      )}

      {services.length > 0 && (
        // On a phone each service is a card, so the people and the Edit button are always in view.
        <ul className="service-cards" aria-label="Services">
          {services.map((s) => (
            <li key={s.id} className={s.active ? '' : 'is-hidden'}>
              <div className="spread" style={{ alignItems: 'start' }}>
                <div style={{ minWidth: 0 }}>
                  <strong>{s.name}</strong>
                  {!s.active && <span className="badge" style={{ marginLeft: 8 }}>Hidden</span>}
                  <div className="muted small">
                    {duration(s.durationMin)}
                    {s.bufferBeforeMin + s.bufferAfterMin > 0 ? ` plus ${duration(s.bufferBeforeMin + s.bufferAfterMin)} gap` : ''}, {money(s.priceCents, settings.currency)}
                  </div>
                </div>
                <button
                  className="btn btn-quiet btn-small"
                  onClick={() => {
                    setDraft(toDraft(s));
                    setEditing(s.id);
                  }}
                >
                  Edit
                </button>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {s.staffIds.map((id) => {
                  const m = team.find((t) => t.id === id);
                  return m ? (
                    <span key={id} className="chip">
                      <span className="dot" style={{ background: m.color }} />
                      {m.name.split(' ')[0]}
                    </span>
                  ) : null;
                })}
                {s.staffIds.length === 0 && <span className="muted small">Nobody does this yet</span>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {services.length > 0 && (
      <div className="panel services-table" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="table">
          <thead>
            <tr>
              <th style={{ paddingTop: 14 }}>Service</th>
              <th style={{ paddingTop: 14 }}>Length</th>
              <th style={{ paddingTop: 14 }}>Price</th>
              <th style={{ paddingTop: 14 }}>Who does it</th>
              <th style={{ paddingTop: 14 }} />
            </tr>
          </thead>
          <tbody>
            {services.map((s) => (
              <tr key={s.id} style={{ opacity: s.active ? 1 : 0.6 }}>
                <td>
                  <strong>{s.name}</strong>
                  {!s.active && <span className="badge" style={{ marginLeft: 8 }}>Hidden</span>}
                  {s.description && <div className="muted small">{s.description}</div>}
                </td>
                <td>
                  {duration(s.durationMin)}
                  {(s.bufferBeforeMin > 0 || s.bufferAfterMin > 0) && (
                    <div className="muted small">plus {duration(s.bufferBeforeMin + s.bufferAfterMin)} gap</div>
                  )}
                </td>
                <td>{money(s.priceCents, settings.currency)}</td>
                <td>
                  <div className="row" style={{ gap: 6 }}>
                    {s.staffIds.map((id) => {
                      const m = team.find((t) => t.id === id);
                      return m ? <span key={id} className="dot" style={{ background: m.color }} title={m.name} /> : null;
                    })}
                    <span className="muted small">{s.staffIds.length === 0 ? 'Nobody yet' : s.staffIds.length === 1 ? '1 person' : `${s.staffIds.length} people`}</span>
                  </div>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button
                    className="btn btn-quiet btn-small"
                    onClick={() => {
                      setDraft(toDraft(s));
                      setEditing(s.id);
                    }}
                  >
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {editing && (
        <>
          <div className="scrim" onClick={() => setEditing(undefined)} />
          <form className="drawer" role="dialog" aria-modal="true" aria-label="Service" onSubmit={save} noValidate>
            <div className="drawer-head">
              <h2>{editing === 'new' ? 'New service' : 'Edit service'}</h2>
              <button type="button" className="btn btn-quiet btn-small" onClick={() => setEditing(undefined)}>
                Close
              </button>
            </div>
            <ErrorNote error={action.error} known={['name', 'description', 'durationMin', 'priceCents', 'bufferBeforeMin', 'bufferAfterMin']} />
            <Field label="Name" error={fieldError(action.error, 'name')}>
              <input value={draft.name} onChange={set('name')} required />
            </Field>
            <Field label="Description (optional)" hint="Shown on the booking page." error={fieldError(action.error, 'description')}>
              <textarea value={draft.description} onChange={set('description')} />
            </Field>
            <div className="grid-2">
              <Field label="Length in minutes" error={fieldError(action.error, 'durationMin')}>
                <input type="number" min={5} step={5} value={draft.durationMin} onChange={set('durationMin')} />
              </Field>
              <Field label={`Price in ${settings.currency}`} hint="Leave empty for free." error={fieldError(action.error, 'priceCents')}>
                <input inputMode="decimal" value={draft.price} onChange={set('price')} />
              </Field>
              <Field label="Gap before, minutes" hint="Setup time nobody can book." error={fieldError(action.error, 'bufferBeforeMin')}>
                <input type="number" min={0} step={5} value={draft.bufferBeforeMin} onChange={set('bufferBeforeMin')} />
              </Field>
              <Field label="Gap after, minutes" hint="Clean-up time nobody can book." error={fieldError(action.error, 'bufferAfterMin')}>
                <input type="number" min={0} step={5} value={draft.bufferAfterMin} onChange={set('bufferAfterMin')} />
              </Field>
            </div>
            <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Who does it</legend>
              {people.map((p) => (
                <label key={p.id} className="check">
                  <input
                    type="checkbox"
                    checked={draft.staffIds.includes(p.id)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        staffIds: e.target.checked ? [...draft.staffIds, p.id] : draft.staffIds.filter((id) => id !== p.id),
                      })
                    }
                  />
                  <span className="dot" style={{ background: p.color }} />
                  {p.name}
                </label>
              ))}
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
              Customers can book this
            </label>
            <div>
              <button className="btn" disabled={action.busy}>
                {action.busy ? 'Saving…' : editing === 'new' ? 'Add service' : 'Save changes'}
              </button>
            </div>
          </form>
        </>
      )}
    </>
  );
}
