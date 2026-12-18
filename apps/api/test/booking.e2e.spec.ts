import { customer, ny, startApp, TestApp } from './helpers';

describe('booking online', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await startApp();
  });
  afterEach(async () => {
    await t.close();
  });

  const book = (body: object) => t.client().post('/public/bookings', body);

  it('shows the business, its services and who offers them', async () => {
    const c = t.client();
    const biz = await c.get('/public/business').expect(200);
    expect(biz.body).toMatchObject({ name: 'Linden Street Studio', timezone: 'America/New_York', demoInbox: false });
    const services = await c.get('/public/services').expect(200);
    expect(services.body.map((s: { name: string }) => s.name).sort()).toEqual(['Colour', 'Haircut']);
    const haircut = services.body.find((s: { name: string }) => s.name === 'Haircut');
    expect(haircut.staff.map((p: { name: string }) => p.name)).toEqual(['Jun Park', 'Rosa Alvarez']);
    expect(JSON.stringify(services.body)).not.toContain('@linden.test'); // staff emails stay private
  });

  it('lists free times that respect notice, then books one and sends the emails', async () => {
    const c = t.client();
    const res = await c.get(`/public/availability?serviceId=${t.serviceIds.haircut}&from=2026-03-02&to=2026-03-03`).expect(200);
    // It is 08:00; with 2 hours' notice Monday starts at 10:00. Last start is 16:15 (45 minutes before 17:00).
    const monday = res.body.days[0].slots;
    expect(monday[0].start).toBe(ny('2026-03-02', '10:00'));
    expect(monday.at(-1).start).toBe(ny('2026-03-02', '16:15'));
    expect(monday[0].staffIds.sort()).toEqual([t.staffIds.rosa, t.staffIds.jun].sort());

    const booked = await book({ serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '11:00'), customer: customer(1), note: 'Short on the sides' }).expect(201);
    expect(booked.body.manageToken).toMatch(/^[0-9a-f-]{36}\.[\w-]{32}$/);
    expect(booked.body.booking).toMatchObject({ status: 'confirmed', staff: { name: 'Jun Park' }, customer: { email: 'c***@example.com' }, canChange: true });

    expect(t.mail.to('customer1@example.com')).toHaveLength(1);
    const confirmation = t.mail.to('customer1@example.com')[0];
    expect(confirmation.subject).toBe('Booked: Haircut, Tuesday, March 3 at 11:00 AM EST');
    expect(confirmation.text).toContain(`/manage/${booked.body.manageToken}`);
    expect(confirmation.ics).toContain('DTSTART:20260303T160000Z');
    expect(t.mail.to('jun@linden.test')[0].subject).toMatch(/^New booking: Customer 1/);

    // The time is gone, with its 15-minute buffer: 10:15 would end at 11:00 + tidy-up, so it's blocked too.
    const after = await c.get(`/public/availability?serviceId=${t.serviceIds.haircut}&staffId=${t.staffIds.jun}&from=2026-03-03&to=2026-03-03`).expect(200);
    const starts = after.body.days[0].slots.map((s: { start: string }) => s.start);
    expect(starts).not.toContain(ny('2026-03-03', '11:00'));
    expect(starts).not.toContain(ny('2026-03-03', '10:15'));
    expect(starts).toContain(ny('2026-03-03', '10:00'));
    expect(starts).toContain(ny('2026-03-03', '12:00'));
    expect(starts).not.toContain(ny('2026-03-03', '11:45'));
  });

  it('refuses a time that is already taken, with a clear message', async () => {
    const body = { serviceId: t.serviceIds.haircut, staffId: t.staffIds.rosa, start: ny('2026-03-03', '14:00'), customer: customer(1) };
    await book(body).expect(201);
    const second = await book({ ...body, customer: customer(2) }).expect(409);
    expect(second.body).toMatchObject({ error: 'slot_taken' });
  });

  it('gives exactly one of many simultaneous requests the last free time', async () => {
    // Rosa is the only one who does colour; ten people click the same time at once.
    const body = (n: number) => ({ serviceId: t.serviceIds.colour, start: ny('2026-03-04', '13:00'), customer: customer(n) });
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => book(body(i))));
    expect(results.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(409)]);
    const [{ n }] = await t.db.query<{ n: number }>(`select count(*)::int as n from bookings where status = 'confirmed'`);
    expect(n).toBe(1);
  });

  it('gives "anyone" to whoever is free, and spreads the work', async () => {
    const start = ny('2026-03-05', '10:00');
    const first = await book({ serviceId: t.serviceIds.haircut, start, customer: customer(1) }).expect(201);
    const second = await book({ serviceId: t.serviceIds.haircut, start, customer: customer(2) }).expect(201);
    expect(new Set([first.body.booking.staff.name, second.body.booking.staff.name])).toEqual(new Set(['Rosa Alvarez', 'Jun Park']));
    await book({ serviceId: t.serviceIds.haircut, start, customer: customer(3) }).expect(409);
  });

  it('turns away times outside the rules', async () => {
    const tooSoon = await book({ serviceId: t.serviceIds.haircut, start: ny('2026-03-02', '09:00'), customer: customer(1) });
    expect(tooSoon.status).toBe(409); // inside the 2-hour notice
    await book({ serviceId: t.serviceIds.haircut, start: ny('2026-03-07', '10:00'), customer: customer(1) }).expect(409); // Saturday, closed
    await book({ serviceId: t.serviceIds.haircut, start: ny('2026-03-03', '10:07'), customer: customer(1) }).expect(409); // not on the 15-minute grid
    await book({ serviceId: t.serviceIds.haircut, start: ny('2026-05-04', '10:00'), customer: customer(1) }).expect(409); // past 60 days
    await book({ serviceId: t.serviceIds.colour, staffId: t.staffIds.jun, start: ny('2026-03-03', '10:00'), customer: customer(1) }).expect(400);
  });

  it('checks the form and quietly drops bots', async () => {
    const bad = await book({ serviceId: 'nope', start: 'tomorrow', customer: { name: '', email: 'not-an-email' } }).expect(400);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['customer.email', 'customer.name', 'serviceId', 'start']);
    await book({ serviceId: t.serviceIds.haircut, start: ny('2026-03-03', '10:00'), customer: customer(1), website: 'http://spam.example' }).expect(400);
    const [{ n }] = await t.db.query<{ n: number }>('select count(*)::int as n from bookings');
    expect(n).toBe(0);
  });

  it('keeps one customer record per email address', async () => {
    await book({ serviceId: t.serviceIds.haircut, start: ny('2026-03-03', '10:00'), customer: { name: 'Sam Lee', email: 'Sam@Example.com' } }).expect(201);
    await book({ serviceId: t.serviceIds.haircut, start: ny('2026-03-04', '10:00'), customer: { name: 'Sam Lee', email: 'sam@example.com', phone: '+1 555 0199' } }).expect(201);
    const rows = await t.db.query<{ email: string; phone: string }>('select email, phone from customers');
    expect(rows).toEqual([{ email: 'sam@example.com', phone: '+1 555 0199' }]);
  });

  it('limits how far one availability request can reach', async () => {
    await t.client().get(`/public/availability?serviceId=${t.serviceIds.haircut}&from=2026-03-01&to=2026-05-01`).expect(400);
  });
});

describe('managing a booking from the email link', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await startApp();
  });
  afterEach(async () => {
    await t.close();
  });

  async function booked(start = ny('2026-03-03', '11:00'), staffId?: string) {
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId, start, customer: customer(1) }).expect(201);
    t.mail.clear();
    return res.body.manageToken as string;
  }

  it('shows the booking, and nothing for a forged link', async () => {
    const token = await booked();
    const c = t.client();
    const res = await c.get(`/public/bookings/${token}`).expect(200);
    expect(res.body).toMatchObject({ status: 'confirmed', service: { name: 'Haircut' }, business: { name: 'Linden Street Studio' } });
    const [id, sig] = token.split('.');
    await c.get(`/public/bookings/${id}.${sig.replace(/^./, sig[0] === 'a' ? 'b' : 'a')}`).expect(404);
    await c.get(`/public/bookings/${id}`).expect(404);
    await c.post(`/public/bookings/${id}.xxxx/cancel`, {}).expect(404);
  });

  it('cancels: frees the time, tells both sides, and is safe to repeat', async () => {
    const token = await booked();
    const c = t.client();
    const res = await c.post(`/public/bookings/${token}/cancel`, { reason: 'Feeling unwell' }).expect(200);
    expect(res.body.status).toBe('cancelled');
    expect(t.mail.to('customer1@example.com')[0].subject).toMatch(/^Cancelled: Haircut/);
    expect(t.mail.to('customer1@example.com')[0].ics).toContain('METHOD:CANCEL');
    expect(t.mail.to('rosa@linden.test').length + t.mail.to('jun@linden.test').length).toBe(1);
    await c.post(`/public/bookings/${token}/cancel`, {}).expect(200);
    expect(t.mail.sent).toHaveLength(2);
    // Someone else can now have that time.
    await c.post('/public/bookings', { serviceId: t.serviceIds.haircut, start: ny('2026-03-03', '11:00'), customer: customer(2) }).expect(201);
  });

  it('reschedules: frees the old time, keeps the same person, and sends an updated calendar entry', async () => {
    const token = await booked(ny('2026-03-03', '11:00'), undefined);
    const c = t.client();
    const before = (await c.get(`/public/bookings/${token}`)).body;
    const res = await c.post(`/public/bookings/${token}/reschedule`, { start: ny('2026-03-04', '15:00') }).expect(200);
    expect(res.body.startsAt).toBe(ny('2026-03-04', '15:00'));
    expect(res.body.staff.name).toBe(before.staff.name);
    const mail = t.mail.to('customer1@example.com')[0];
    expect(mail.subject).toMatch(/^Moved: Haircut/);
    expect(mail.ics).toContain('SEQUENCE:1');
    const old = await c.get(`/public/availability?serviceId=${t.serviceIds.haircut}&staffId=${before.staff.id}&from=2026-03-03&to=2026-03-03`);
    expect(old.body.days[0].slots.map((s: { start: string }) => s.start)).toContain(ny('2026-03-03', '11:00'));
  });

  it('can move a booking to overlap its own old time', async () => {
    const token = await booked(ny('2026-03-03', '11:00'), undefined);
    await t.client().post(`/public/bookings/${token}/reschedule`, { start: ny('2026-03-03', '11:30') }).expect(200);
  });

  it('closes online changes 2 hours before the visit', async () => {
    const token = await booked(ny('2026-03-03', '11:00'));
    t.clock.set(ny('2026-03-03', '09:30'));
    const c = t.client();
    expect((await c.get(`/public/bookings/${token}`)).body.canChange).toBe(false);
    const res = await c.post(`/public/bookings/${token}/cancel`, {}).expect(409);
    expect(res.body.message).toBe('Online changes close 2 hours before the visit. Please call +1 555 0100.');
    await c.post(`/public/bookings/${token}/reschedule`, { start: ny('2026-03-04', '15:00') }).expect(409);
  });

  it('serves a calendar file, and the demo inbox only when it is turned on', async () => {
    const token = await booked();
    const ics = await t.client().get(`/public/bookings/${token}/calendar.ics`).expect(200);
    expect(ics.headers['content-type']).toMatch(/text\/calendar/);
    expect(ics.text).toContain('SUMMARY:Haircut at Linden Street Studio');
    await t.client().get(`/public/bookings/${token}/emails`).expect(404);
  });
});

describe('demo inbox', () => {
  it('shows the emails sent about a booking when DEMO_INBOX is on', async () => {
    const t = await startApp({ DEMO_INBOX: 'true' });
    try {
      const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, start: ny('2026-03-03', '11:00'), customer: customer(1) }).expect(201);
      const inbox = await t.client().get(`/public/bookings/${res.body.manageToken}/emails`).expect(200);
      const subjects = inbox.body.map((m: { subject: string }) => m.subject);
      expect(subjects).toEqual(expect.arrayContaining([expect.stringMatching(/^Booked: Haircut/)]));
      // The team member's notice went out too, but it is not the customer's to see.
      expect(t.mail.sent.some((m) => m.subject.startsWith('New booking'))).toBe(true);
      expect(subjects.some((s: string) => s.startsWith('New booking'))).toBe(false);
    } finally {
      await t.close();
    }
  });
});
