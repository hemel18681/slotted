'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { addDays, monthOf, openingsLine, partOfDay, shortDay, timeOf, today, zoneAbbr, differentZone } from '@/lib/format';
import type { Availability, Slot } from '@/lib/types';
import { ErrorNote, Loading } from './ui';

const WINDOW = 14;

/**
 * Day strip plus time grid. Asks the API for two weeks at a time and shows
 * every time in the business's zone, naming the zone when the visitor's clock differs.
 */
export function SlotPicker({
  serviceId,
  staffId,
  zone,
  maxAdvanceDays,
  value,
  onChange,
  personName,
}: {
  serviceId: string;
  staffId: string;
  zone: string;
  maxAdvanceDays: number;
  value: Slot | null;
  onChange: (slot: Slot | null) => void;
  /** Named in the openings line when one person is chosen. */
  personName?: string;
}) {
  const first = today(zone);
  const last = addDays(first, maxAdvanceDays);
  const [from, setFrom] = useState(first);
  const [data, setData] = useState<Availability>();
  const [error, setError] = useState<unknown>();
  const [day, setDay] = useState<string>();

  useEffect(() => {
    let live = true;
    const to = addDays(from, WINDOW - 1) > last ? last : addDays(from, WINDOW - 1);
    setData(undefined);
    setError(undefined);
    const q = new URLSearchParams({ serviceId, from, to });
    if (staffId !== 'any') q.set('staffId', staffId);
    api<Availability>(`/public/availability?${q}`)
      .then((a) => {
        if (!live) return;
        setData(a);
        // Open on the selected day if it is in view, otherwise the first day with room.
        setDay((current) =>
          current && a.days.some((d) => d.date === current && d.slots.length) ? current : a.days.find((d) => d.slots.length)?.date,
        );
      })
      .catch((e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [serviceId, staffId, from, last]);

  const slots = data?.days.find((d) => d.date === day)?.slots ?? [];
  const groups = useMemo(() => {
    const out = new Map<string, Slot[]>();
    for (const s of slots) out.set(partOfDay(s.start, zone), [...(out.get(partOfDay(s.start, zone)) ?? []), s]);
    return [...out.entries()];
  }, [slots, zone]);

  const canGoBack = from > first;
  const canGoOn = addDays(from, WINDOW) <= last;
  const anyFree = data?.days.some((d) => d.slots.length);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="spread">
        <span className="month">{monthOf(day ?? from)}</span>
        <div className="row">
          <button className="btn btn-quiet btn-small" disabled={!canGoBack} onClick={() => setFrom(addDays(from, -WINDOW))}>
            Earlier dates
          </button>
          <button className="btn btn-quiet btn-small" disabled={!canGoOn} onClick={() => setFrom(addDays(from, WINDOW))}>
            Later dates
          </button>
        </div>
      </div>
      <ErrorNote error={error} />
      {!data && !error && <Loading label="Finding free times" />}
      {data && (
        <>
          {anyFree && day && <p className="openings">{openingsLine(slots.length, day, personName)}</p>}
          <div className="days" role="group" aria-label="Pick a day">
            {data.days.map((d) => {
              const { weekday, day: n } = shortDay(d.date);
              const free = d.slots.length;
              return (
                <button
                  key={d.date}
                  className="day"
                  disabled={!free}
                  aria-pressed={d.date === day}
                  aria-label={`${weekday} ${n}, ${free ? `${free} times free` : 'no times'}`}
                  onClick={() => setDay(d.date)}
                >
                  <span className="wd">{weekday}</span>
                  <span className="dn">{n}</span>
                  <span className="n">{free ? `${free} free` : 'No times'}</span>
                </button>
              );
            })}
          </div>
          {!anyFree && (
            <div className="empty-day">
              <p>No free times in these two weeks.</p>
              {canGoOn && (
                <button className="btn btn-quiet btn-small" onClick={() => setFrom(addDays(from, WINDOW))}>
                  Look at the next two weeks
                </button>
              )}
            </div>
          )}
          {anyFree && (
            <div className="times">
              {groups.map(([label, list]) => (
                <section key={label}>
                  <h3>{label}</h3>
                  <div className="time-grid">
                    {list.map((s) => (
                      <button
                        key={s.start}
                        className="time"
                        aria-pressed={value?.start === s.start}
                        onClick={() => onChange(value?.start === s.start ? null : s)}
                      >
                        {timeOf(s.start, zone)}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
              {differentZone(zone) && (
                <p className="zone-note">
                  Times are shown in the business&apos;s time zone ({zoneAbbr(zone)}), which is different from yours.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
