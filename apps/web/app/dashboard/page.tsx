'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import { api } from '@/lib/api';
import { agendaForDay, layoutDay, minuteOfDay, visibleWindow } from '@/lib/calendar';
import { addDays, dayRange, duration, money, partOfDay, shortDay, timeOf, today, weekStart } from '@/lib/format';
import type { Booking, Member, Service, Summary } from '@/lib/types';
import { BookingDrawer } from '@/components/booking-drawer';
import { NewBooking } from '@/components/new-booking';
import { useSession } from '@/components/session';
import { EmptyState, ErrorNote, Loading, LoadError, StatusBadge, useLoad } from '@/components/ui';
import { useNarrow } from '@/components/use-narrow';

type View = 'week' | 'day';
const HOUR_PX = 72;

/**
 * The team's calendar. Week view puts days side by side; day view puts people
 * side by side. Each person keeps their colour in both, so the eye can follow them.
 * On a phone the grid would be too narrow to read, so it becomes a week strip
 * with one day's bookings listed underneath in time order.
 */
export default function CalendarPage() {
  const { user, settings } = useSession();
  const zone = settings.timezone;
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState(() => today(zone));
  const [openId, setOpenId] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [hideCancelled, setHideCancelled] = useState(true);
  // The owner can pick one person in the legend to see only their bookings.
  const [only, setOnly] = useState<string>();
  const phone = useNarrow();
  const strip = useRef<HTMLDivElement>(null);

  const days = useMemo(() => {
    if (view === 'day' && !phone) return [anchor];
    const start = weekStart(anchor);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [view, anchor, phone]);
  const range = dayRange(zone, days[0]!, days[days.length - 1]!);

  const team = useLoad(() => Promise.all([api<Member[]>('/admin/team'), api<Service[]>('/admin/services')]), []);
  const data = useLoad(
    () =>
      Promise.all([
        api<Booking[]>(`/admin/bookings?${new URLSearchParams(range)}`),
        api<Summary>(`/admin/summary?${new URLSearchParams(range)}`),
      ]),
    [range.from, range.to],
  );
  const reload = data.reload;
  const changed = useCallback(() => void reload(), [reload]);

  const members = (team.data?.[0] ?? []).filter((m) => m.active && m.bookable && (user.role === 'owner' || m.id === user.id));
  const bookings = (data.data?.[0] ?? []).filter((b) => (!hideCancelled || b.status !== 'cancelled') && (!only || b.staffId === only));

  // On a phone, bring the chosen day (today when the page opens) into view in the strip.
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [anchor, phone, data.data]);
  const summary = data.data?.[1];

  const win = visibleWindow(
    members.flatMap((m) => m.hours),
    bookings.map((b) => ({ start: minuteOfDay(b.startsAt, zone), end: minuteOfDay(b.endsAt, zone) || 1440 })),
  );
  const hours = Array.from({ length: (win.endMin - win.startMin) / 60 + 1 }, (_, i) => win.startMin / 60 + i);
  const height = ((win.endMin - win.startMin) / 60) * HOUR_PX;

  const columns =
    view === 'week'
      ? days.map((d) => ({ key: d, date: d, staffId: undefined as string | undefined, head: shortDay(d), color: undefined as string | undefined }))
      : members.filter((m) => !only || m.id === only).map((m) => ({ key: m.id, date: anchor, staffId: m.id, head: { weekday: m.name, day: '' }, color: m.color }));

  const step = view === 'week' && !phone ? 7 : 1;
  const now = DateTime.now().setZone(zone);
  const nowMin = now.hour * 60 + now.minute;
  const title =
    view === 'week' && !phone
      ? `Week of ${DateTime.fromISO(days[0]!).toFormat('LLLL d')}`
      : DateTime.fromISO(anchor).setLocale('en-US').toFormat('cccc, LLLL d');

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          <p>
            {partOfDay(now.toISO()!, zone) === 'Morning' ? 'Good morning' : partOfDay(now.toISO()!, zone) === 'Afternoon' ? 'Good afternoon' : 'Good evening'}, {user.name.split(' ')[0]}.
          </p>
        </div>
        <button className="btn new-booking-btn" onClick={() => setCreating(true)}>
          New booking
        </button>
      </header>

      {summary && (
        <div className="stats" aria-label="This period">
          <div className="stat">
            <b>{summary.confirmed}</b>
            <span>Booked</span>
          </div>
          <div className="stat">
            <b>{summary.completed}</b>
            <span>Completed</span>
          </div>
          <div className="stat">
            <b>{summary.cancelled}</b>
            <span>Cancelled</span>
          </div>
          <div className="stat">
            <b>{summary.noShow}</b>
            <span>No-shows</span>
          </div>
          <div className="stat stat-wide" title="Confirmed and completed visits. Cancelled visits and no-shows aren't counted.">
            <b>{money(summary.bookedValueCents, settings.currency)}</b>
            <span>Booked value</span>
          </div>
        </div>
      )}

      <div className="spread">
        <div className="toolbar">
          <button
            className="btn btn-quiet btn-small"
            onClick={() => setAnchor(addDays(anchor, -step))}
            aria-label={step === 1 ? 'Previous day' : 'Previous week'}
          >
            Previous
          </button>
          <button className="btn btn-quiet btn-small" onClick={() => setAnchor(today(zone))}>
            Today
          </button>
          <button
            className="btn btn-quiet btn-small"
            onClick={() => setAnchor(addDays(anchor, step))}
            aria-label={step === 1 ? 'Next day' : 'Next week'}
          >
            Next
          </button>
          <div className="seg desktop-only" role="group" aria-label="View">
            <button aria-pressed={view === 'week'} onClick={() => setView('week')}>
              Week
            </button>
            <button aria-pressed={view === 'day'} onClick={() => setView('day')}>
              Day
            </button>
          </div>
          <label className="check small">
            <input type="checkbox" checked={!hideCancelled} onChange={(e) => setHideCancelled(!e.target.checked)} />
            Show cancelled
          </label>
        </div>
        {members.length > 1 ? (
          <div className="legend" role="group" aria-label="Show one person">
            {members.map((m) => (
              <button
                key={m.id}
                aria-pressed={only === m.id}
                className={only && only !== m.id ? 'dimmed' : undefined}
                title={only === m.id ? 'Show everyone' : `Show only ${m.name}`}
                onClick={() => setOnly(only === m.id ? undefined : m.id)}
              >
                <span className="dot" style={{ background: m.color }} />
                {m.name}
              </button>
            ))}
            {only && (
              <button className="link-btn" onClick={() => setOnly(undefined)}>
                Show everyone
              </button>
            )}
          </div>
        ) : (
          <div className="legend">
            {members.map((m) => (
              <span key={m.id}>
                <span className="dot" style={{ background: m.color }} />
                {m.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {data.error && !data.data ? (
        <LoadError
          error={data.error}
          onRetry={async () => {
            await Promise.all([data.reload(), team.reload()]);
          }}
          title="We can't load bookings right now"
        />
      ) : (
        <ErrorNote error={data.error ?? team.error} />
      )}
      {!data.data && !data.error && <Loading label="Loading the calendar" />}

      {data.data && phone && (
        <>
          <div className="week-strip" role="group" aria-label="Pick a day" ref={strip}>
            {days.map((d) => {
              const { weekday, day: n } = shortDay(d);
              const count = bookings.filter((b) => b.status !== 'cancelled' && DateTime.fromISO(b.startsAt, { zone }).toISODate() === d).length;
              return (
                <button
                  key={d}
                  className={`day ${d === today(zone) ? 'is-today' : ''}`}
                  aria-pressed={d === anchor}
                  aria-label={`${weekday} ${n}, ${count} booked`}
                  onClick={() => setAnchor(d)}
                >
                  <span className="wd">{weekday}</span>
                  <span className="dn">{n}</span>
                  <span className="n">{count ? `${count} booked` : 'Free'}</span>
                </button>
              );
            })}
          </div>
          <ol className="agenda" aria-label={`Bookings on ${title}`}>
            {agendaForDay(bookings, anchor, zone).map((b) => (
              <li key={b.id}>
                <button className={`agenda-item is-${b.status}`} style={{ ['--c' as string]: b.staffColor }} onClick={() => setOpenId(b.id)}>
                  <span className="agenda-time">
                    <b>{timeOf(b.startsAt, zone)}</b>
                    <span>{duration(Math.round((Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 60000))}</span>
                  </span>
                  <span className="agenda-body">
                    <b>{b.customerName}</b>
                    <span>
                      {b.serviceName} with {b.staffName}
                    </span>
                  </span>
                  {b.status !== 'confirmed' && <StatusBadge status={b.status} />}
                </button>
              </li>
            ))}
          </ol>
          {agendaForDay(bookings, anchor, zone).length === 0 && (
            <EmptyState title="Nothing booked on this day">Share your booking page to fill it, or add a booking yourself.</EmptyState>
          )}
        </>
      )}

      {data.data && !phone && (
        <div className="cal">
          <div className="cal-grid" style={{ gridTemplateColumns: `56px repeat(${columns.length}, minmax(110px, 1fr))` }}>
            <div className="cal-colhead" />
            {columns.map((c) => (
              <div key={c.key} className={`cal-colhead ${c.date === today(zone) && view === 'week' ? 'is-today' : ''}`}>
                {view === 'week' ? (
                  <>
                    {c.head.weekday}
                    <b>{c.head.day}</b>
                  </>
                ) : (
                  <span className="row" style={{ justifyContent: 'center', gap: 6, color: 'var(--ink)', fontWeight: 600 }}>
                    <span className="dot" style={{ background: c.color }} />
                    {c.head.weekday}
                  </span>
                )}
              </div>
            ))}
            <div className="cal-hours" style={{ height }}>
              {hours.slice(0, -1).map((h, i) => (
                <span key={h} style={{ top: (h * 60 - win.startMin) * (HOUR_PX / 60), transform: i === 0 ? 'translateY(2px)' : undefined }}>
                  {DateTime.fromObject({ hour: h }).toFormat('h a')}
                </span>
              ))}
            </div>
            {columns.map((c) => {
              const items = bookings.filter(
                (b) => DateTime.fromISO(b.startsAt, { zone }).toISODate() === c.date && (!c.staffId || b.staffId === c.staffId),
              );
              const placed = layoutDay(items, zone, win);
              const isToday = c.date === today(zone);
              return (
                <div key={c.key} className="cal-col" style={{ height, ['--hour' as string]: `${HOUR_PX}px` }}>
                  {isToday && nowMin >= win.startMin && nowMin <= win.endMin && (
                    <div className="cal-now" style={{ top: `${((nowMin - win.startMin) / (win.endMin - win.startMin)) * 100}%` }} />
                  )}
                  {placed.map(({ item: b, top, height: h, lane, lanes }) => (
                    <button
                      key={b.id}
                      className={`appt is-${b.status}${Date.parse(b.endsAt) - Date.parse(b.startsAt) <= 30 * 60000 ? ' appt-short' : ''}`}
                      title={`${timeOf(b.startsAt, zone)} ${b.serviceName}: ${b.customerName} with ${b.staffName}`}
                      style={{
                        top: `${top}%`,
                        height: `${h}%`,
                        left: `calc(${(lane / lanes) * 100}% + 3px)`,
                        width: `calc(${100 / lanes}% - 6px)`,
                        ['--c' as string]: b.staffColor,
                      }}
                      onClick={() => setOpenId(b.id)}
                      aria-label={`${timeOf(b.startsAt, zone)}, ${b.serviceName} for ${b.customerName} with ${b.staffName}, ${b.status}`}
                    >
                      <b>{b.customerName}</b>
                      <span className="appt-line">
                        {timeOf(b.startsAt, zone)} {b.serviceName}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {data.data && !phone && bookings.length === 0 && (
        <p className="muted">Nothing booked {view === 'week' ? 'this week' : 'on this day'} yet. Share your booking page to fill it.</p>
      )}

      {openId && <BookingDrawer id={openId} onClose={() => setOpenId(undefined)} onChanged={changed} />}
      {creating && team.data && (
        <NewBooking
          services={team.data[1]}
          team={team.data[0]}
          onClose={() => setCreating(false)}
          onBooked={(id) => {
            setCreating(false);
            changed();
            setOpenId(id);
          }}
        />
      )}
    </>
  );
}
