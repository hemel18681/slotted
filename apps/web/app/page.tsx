'use client';

import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { dayLabel, duration, firstName, longDuration, money, timeOf, zoneAbbr } from '@/lib/format';
import type { Business, CustomerBooking, PublicService, Slot } from '@/lib/types';
import { Brand } from '@/components/brand';
import { BookingTicket } from '@/components/booking-ticket';
import { SlotPicker } from '@/components/slot-picker';
import { Avatar, ErrorNote, Field, fieldError, focusFirstInvalid, LoadError, PageLoader, useAction, useLoad } from '@/components/ui';
import { useTitle } from '@/components/use-title';

type Step = 'service' | 'person' | 'time' | 'details';

/** The public booking page: service, person, time, details. The slip on the left fills in as they go. */
export default function BookPage() {
  const loaded = useLoad(
    () => Promise.all([api<Business>('/public/business'), api<PublicService[]>('/public/services')]),
    [],
  );
  const [step, setStep] = useState<Step>('service');
  const [service, setService] = useState<PublicService>();
  const [staffId, setStaffId] = useState<string>('any');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [done, setDone] = useState<{ token: string; booking: CustomerBooking }>();
  const [taken, setTaken] = useState<string>();
  // Kept here, not in the details step, so "that time was just taken" loses nothing they typed.
  const [form, setForm] = useState<DetailsForm>({ name: '', email: '', phone: '', note: '', website: '' });
  const [day, setDay] = useState<string>();
  useTitle(loaded.data ? (done ? "You're booked" : 'Book a visit') : undefined, loaded.data?.[0].name);

  // "Book again" links arrive with ?service=...&staff=..., so the same visit is one step from booked.
  const services0 = loaded.data?.[1];
  useEffect(() => {
    if (!services0) return;
    const q = new URLSearchParams(window.location.search);
    const s = services0.find((x) => x.id === q.get('service'));
    if (!s) return;
    const who = q.get('staff');
    setService(s);
    setStaffId(who && s.staff.some((p) => p.id === who) ? who : s.staff.length === 1 ? s.staff[0]!.id : 'any');
    setStep('time');
  }, [services0]);

  if (loaded.error) {
    return (
      <main className="state-page">
        <Brand />
        <LoadError error={loaded.error} onRetry={loaded.reload} title="We can't load bookings right now" />
      </main>
    );
  }
  if (!loaded.data) {
    return <PageLoader label="Opening the booking page" />;
  }
  const [business, services] = loaded.data;

  if (done) {
    return (
      <main className="ticket">
        <Brand name={business.name} />
        <div>
          <h1>{firstName(done.booking.customer.name) ? `You're booked, ${firstName(done.booking.customer.name)}.` : "You're booked"}</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            We sent the details to {done.booking.customer.email}.{' '}
            {business.cancelCutoffMin > 0
              ? `You can move or cancel this visit up to ${longDuration(business.cancelCutoffMin)} before it starts.`
              : 'You can move or cancel this visit any time before it starts.'}
          </p>
        </div>
        <BookingTicket booking={done.booking} token={done.token} demoInbox={business.demoInbox}>
          <a className="btn btn-quiet btn-small" href={`/manage/${encodeURIComponent(done.token)}?do=move`}>
            Move this visit
          </a>
          <a className="btn btn-danger btn-small" href={`/manage/${encodeURIComponent(done.token)}?do=cancel`}>
            Cancel this visit
          </a>
        </BookingTicket>
        <a className="link-btn" href="/">
          Book something else
        </a>
      </main>
    );
  }

  const person = service?.staff.find((s) => s.id === staffId);
  // The trail across the top: done steps show what was chosen, so they double as a summary.
  const askPerson = !service || service.staff.length > 1;
  const trail: TrailStep[] = [
    { key: 'service', label: service?.name ?? 'Service' },
    ...(askPerson ? [{ key: 'person' as Step, label: service && step !== 'service' && step !== 'person' ? (person?.name ?? 'Anyone free') : 'Person' }] : []),
    { key: 'time', label: 'Time' },
    { key: 'details', label: 'Your details' },
  ];
  const chosenStaff = slot && staffId === 'any' && slot.staffIds.length === 1 ? service?.staff.find((s) => s.id === slot.staffIds[0]) : person;

  return (
    <main className="book">
      <header className="book-head">
        <div>
          <Brand name={business.name} />
          <h1 style={{ marginTop: 14 }}>Book a visit</h1>
          {business.tagline && <p>{business.tagline}</p>}
        </div>
        {business.address && <p className="muted small">{business.address}</p>}
      </header>

      <aside className={`slip${service ? '' : ' slip-empty'}`} aria-label="Your booking so far">
        <h2>Your visit</h2>
        <dl>
          <div className="slip-key">
            <dt>When</dt>
            <dd>
              {slot ? (
                <span className="slip-when chosen">
                  {dayLabel(slot.start, business.timezone)}, {timeOf(slot.start, business.timezone)}
                </span>
              ) : (
                <span className="slip-when muted" style={{ color: 'var(--ink-3)' }}>
                  Pick a time
                </span>
              )}
            </dd>
          </div>
          <div className="slip-key">
            <dt>Service</dt>
            <dd className={service ? '' : 'empty'}>
              {service ? `${service.name}, ${duration(service.durationMin)}` : 'Not chosen yet'}
            </dd>
          </div>
          <div>
            <dt>With</dt>
            <dd className={service ? '' : 'empty'}>{service ? (chosenStaff?.name ?? 'Whoever is free') : 'Not chosen yet'}</dd>
          </div>
          <div className="slip-price">
            <dt>Price</dt>
            <dd className={service ? '' : 'empty'}>{service ? money(service.priceCents, business.currency) : 'Not chosen yet'}</dd>
          </div>
        </dl>
        <p className="slip-foot">
          {business.cancelCutoffMin > 0
            ? `Free to change or cancel up to ${duration(business.cancelCutoffMin)} before.`
            : 'Free to change or cancel any time before.'}{' '}
          Times are in {zoneAbbr(business.timezone)}.
        </p>
        {step === 'time' && slot && (
          // On a phone the slip is a bar at the bottom of the screen, so the next step sits under the thumb.
          <button className="btn slip-continue" onClick={() => setStep('details')}>
            Continue to your details
          </button>
        )}
      </aside>

      <section aria-live="polite">
        {step === 'service' && (
          <div className="step">
            <StepHead trail={trail} current="service" title="Choose a service" />
            {services.length === 0 && <p className="muted">Nothing is open for booking right now.</p>}
            <div className="services">
              {services.map((s) => (
                <button
                  key={s.id}
                  className="service"
                  aria-pressed={service?.id === s.id}
                  onClick={() => {
                    setService(s);
                    setSlot(null);
                    setDay(undefined);
                    setStaffId(s.staff.length === 1 ? s.staff[0]!.id : 'any');
                    setStep(s.staff.length > 1 ? 'person' : 'time');
                  }}
                >
                  <strong>{s.name}</strong>
                  <span className="price">{money(s.priceCents, business.currency)}</span>
                  <span className="meta">
                    {duration(s.durationMin)}
                    {s.description ? `. ${s.description}` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 'person' && service && (
          <div className="step">
            <button className="link-btn back" onClick={() => setStep('service')}>
              Change service
            </button>
            <StepHead trail={trail} current="person" title="Who would you like?" />
            <div className="people">
              <button
                className="person anyone"
                aria-pressed={staffId === 'any'}
                onClick={() => {
                  setStaffId('any');
                  setSlot(null);
                  setStep('time');
                }}
              >
                <span className="avatar" aria-hidden="true">
                  ?
                </span>
                <span>
                  Anyone free
                  <small>Shows the most times</small>
                </span>
              </button>
              {service.staff.map((p) => (
                <button
                  key={p.id}
                  className="person"
                  aria-pressed={staffId === p.id}
                  onClick={() => {
                    setStaffId(p.id);
                    setSlot(null);
                    setStep('time');
                  }}
                >
                  <Avatar name={p.name} color={p.color} />
                  <span>
                    {p.name}
                    {p.bio && <small>{p.bio}</small>}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 'time' && service && (
          <div className="step">
            <button className="link-btn back" onClick={() => setStep(service.staff.length > 1 ? 'person' : 'service')}>
              {service.staff.length > 1 ? 'Change person' : 'Change service'}
            </button>
            <StepHead trail={trail} current="time" title="When suits you?" />
            {taken && <div className="notice notice-warm" role="alert">{taken}</div>}
            <SlotPicker
              serviceId={service.id}
              staffId={staffId}
              zone={business.timezone}
              maxAdvanceDays={business.maxAdvanceDays}
              value={slot}
              onChange={(s) => {
                setTaken(undefined);
                setSlot(s);
              }}
              personName={person?.name}
              initialDay={day}
              onDayChange={setDay}
            />
            {person && service.staff.length > 1 && (
              <button
                className="link-btn"
                style={{ justifySelf: 'start' }}
                onClick={() => {
                  setStaffId('any');
                  setSlot(null);
                }}
              >
                Anyone free instead of {person.name.split(' ')[0]}
              </button>
            )}
            <div className="continue-inline">
              <button className="btn" disabled={!slot} onClick={() => setStep('details')}>
                Continue to your details
              </button>
            </div>
          </div>
        )}

        {step === 'details' && service && slot && (
          <Details
            business={business}
            service={service}
            staffId={staffId}
            slot={slot}
            onBack={() => setStep('time')}
            onTaken={(message) => {
              setTaken(`${message} Your details are kept.`);
              setSlot(null);
              setStep('time');
            }}
            onBooked={(token, booking) => {
              // Give the confirmation its own address, so a refresh or the back button keeps it.
              window.history.replaceState(null, '', `/manage/${encodeURIComponent(token)}`);
              setDone({ token, booking });
            }}
            trail={trail}
            form={form}
            setForm={setForm}
          />
        )}
      </section>
    </main>
  );
}

type TrailStep = { key: Step; label: string };
type DetailsForm = { name: string; email: string; phone: string; note: string; website: string };

/** Desktop shows the whole trail as pills; a phone shows "Step 3 of 4" instead. */
function StepHead({ trail, current, title }: { trail: TrailStep[]; current: Step; title: string }) {
  const at = trail.findIndex((t) => t.key === current);
  return (
    <div className="step-head">
      <ol className="trail" aria-label="Booking steps">
        {trail.map((t, i) => (
          <li key={t.key} className={i < at ? 'done' : i === at ? 'now' : 'later'} aria-current={i === at ? 'step' : undefined}>
            <span className="n">{i + 1}</span>
            {t.label}
          </li>
        ))}
      </ol>
      <p className="step-of">
        Step {at + 1} of {trail.length}
      </p>
      <h2>{title}</h2>
    </div>
  );
}

function Details({
  business,
  service,
  staffId,
  slot,
  trail,
  onBack,
  onTaken,
  onBooked,
  form,
  setForm,
}: {
  form: DetailsForm;
  setForm: (f: DetailsForm) => void;
  business: Business;
  service: PublicService;
  staffId: string;
  slot: Slot;
  trail: TrailStep[];
  onBack: () => void;
  onTaken: (message: string) => void;
  onBooked: (token: string, booking: CustomerBooking) => void;
}) {
  const action = useAction();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(async () => {
      try {
        const res = await api<{ manageToken: string; booking: CustomerBooking }>('/public/bookings', {
          body: {
            serviceId: service.id,
            staffId,
            start: slot.start,
            customer: { name: form.name, email: form.email, phone: form.phone || null },
            note: form.note || null,
            website: form.website || undefined,
          },
        });
        onBooked(res.manageToken, res.booking);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'slot_taken') {
          onTaken(err.message);
          return;
        }
        throw err;
      }
    });
    if (!ok) window.setTimeout(() => focusFirstInvalid(), 0);
  }

  return (
    <form className="step" onSubmit={submit} noValidate>
      <button type="button" className="link-btn back" onClick={onBack}>
        Change the time
      </button>
      <StepHead trail={trail} current="details" title="Your details" />
      <div className="details">
        <ErrorNote error={action.error} known={['customer', 'note']} />
        <Field label="Your name" error={fieldError(action.error, 'customer.name')}>
          <input value={form.name} onChange={set('name')} autoComplete="name" required />
        </Field>
        <Field label="Email" hint="Your confirmation and reminders go here." error={fieldError(action.error, 'customer.email')}>
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
        </Field>
        <Field label="Phone (optional)" hint="Only used if we need to reach you about this visit." error={fieldError(action.error, 'customer.phone')}>
          <input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" />
        </Field>
        <Field label="Anything we should know? (optional)" error={fieldError(action.error, 'note')}>
          <textarea value={form.note} onChange={set('note')} maxLength={500} />
        </Field>
        {/* Hidden from people; bots that fill every field get refused. */}
        <div className="hp" aria-hidden="true">
          <label>
            Website
            <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
          </label>
        </div>
        <div>
          <button className="btn" disabled={action.busy}>
            {action.busy ? 'Booking…' : `Book for ${timeOf(slot.start, business.timezone)}`}
          </button>
        </div>
      </div>
    </form>
  );
}
