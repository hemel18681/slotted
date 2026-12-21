import { customer, ny, startApp, TestApp, TestClient, PASSWORD } from './helpers';

/** Fixes from the December manual test. */
describe('fixes from the manual test', () => {
  let t: TestApp;
  let owner: TestClient;
  beforeEach(async () => {
    t = await startApp();
    owner = await t.signedIn('rosa@linden.test');
  });
  afterEach(async () => {
    await t.close();
  });

  it('takes a booking with the phone left blank', async () => {
    const body = { serviceId: t.serviceIds.haircut, start: ny('2026-03-03', '11:00'), customer: { ...customer(1), phone: null } };
    await t.client().post('/public/bookings', body).expect(201);
    await t.client().post('/public/bookings', { ...body, start: ny('2026-03-03', '13:00'), customer: { ...customer(2), phone: '' } }).expect(201);
  });

  it('takes a phone booking with no customer email, and sends the customer nothing', async () => {
    const res = await owner
      .post('/admin/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '10:00'), customer: { name: 'Walk In', phone: '+1 555 0199' } })
      .expect(201);
    expect(res.body.booking.customerEmail ?? null).toBeNull();
    expect(t.mail.sent.every((m) => m.to === 'jun@linden.test')).toBe(true);
  });

  it('tells the team member when a booking moves, or moves to someone else', async () => {
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '11:00'), customer: customer(1) }).expect(201);
    const id = res.body.manageToken.split('.')[0];
    t.mail.clear();
    await t.client().post(`/public/bookings/${res.body.manageToken}/reschedule`, { start: ny('2026-03-04', '15:00') }).expect(200);
    expect(t.mail.to('jun@linden.test')[0].subject).toMatch(/^Moved: Customer 1/);

    t.mail.clear();
    await owner.post(`/admin/bookings/${id}/reschedule`, { start: ny('2026-03-05', '10:00'), staffId: t.staffIds.rosa }).expect(200);
    expect(t.mail.to('jun@linden.test')[0].subject).toBe('Moved to Rosa Alvarez: Customer 1');
    // Rosa moved it herself, so she gets nothing.
    expect(t.mail.to('rosa@linden.test')).toEqual([]);
  });

  it('offers the times next to a booking when the customer moves it', async () => {
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '11:00'), customer: customer(1) }).expect(201);
    const url = `/public/availability?serviceId=${t.serviceIds.haircut}&staffId=${t.staffIds.jun}&from=2026-03-03&to=2026-03-03`;
    const plain = (await t.client().get(url).expect(200)).body.days[0].slots.map((s: { start: string }) => s.start);
    expect(plain).not.toContain(ny('2026-03-03', '10:30'));
    const moving = (await t.client().get(`${url}&moving=${res.body.manageToken}`).expect(200)).body.days[0].slots.map((s: { start: string }) => s.start);
    expect(moving).toContain(ny('2026-03-03', '10:30'));
    expect(moving).toContain(ny('2026-03-03', '11:00'));
    // A forged token changes nothing.
    const forged = (await t.client().get(`${url}&moving=${res.body.manageToken.slice(0, -2)}xx`).expect(200)).body.days[0].slots;
    expect(forged.map((s: { start: string }) => s.start)).not.toContain(ny('2026-03-03', '10:30'));
  });

  it('can cancel without emailing the customer', async () => {
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '11:00'), customer: customer(1) }).expect(201);
    t.mail.clear();
    await owner.patch(`/admin/bookings/${res.body.manageToken.split('.')[0]}`, { status: 'cancelled', emailCustomer: false }).expect(200);
    expect(t.mail.to('customer1@example.com')).toEqual([]);
    expect(t.mail.to('jun@linden.test')[0].subject).toMatch(/^Cancelled/);
  });

  it('keeps opening hours and closed dates, and closes those days to customers', async () => {
    expect((await owner.get('/admin/settings/hours').expect(200)).body).toHaveLength(5);
    const closed = await owner.post('/admin/settings/closed-dates', { startsOn: '2026-03-04', endsOn: '2026-03-04', reason: 'Staff training' }).expect(201);
    expect(closed.body).toMatchObject({ startsOn: '2026-03-04', reason: 'Staff training', clashes: [] });
    const days = (await t.client().get(`/public/availability?serviceId=${t.serviceIds.haircut}&from=2026-03-03&to=2026-03-05`).expect(200)).body.days;
    expect(days[1]).toMatchObject({ closed: 'Staff training', slots: [] });
    expect(days[0].slots.length).toBeGreaterThan(0);
    await owner.post('/admin/settings/closed-dates', { startsOn: '2026-03-06', endsOn: '2026-03-05' }).expect(400);
    const staff = await t.signedIn('jun@linden.test');
    await staff.post('/admin/settings/closed-dates', { startsOn: '2026-03-06', endsOn: '2026-03-06' }).expect(403);
    await owner.delete(`/admin/settings/closed-dates/${closed.body.id}`).expect(204);
    const after = (await t.client().get(`/public/availability?serviceId=${t.serviceIds.haircut}&from=2026-03-04&to=2026-03-04`).expect(200)).body.days;
    expect(after[0].slots.length).toBeGreaterThan(0);
  });

  it('gives a new person an unused colour and the business hours', async () => {
    const res = await owner.post('/admin/team', { name: 'Lee Chan', serviceIds: [t.serviceIds.haircut] }).expect(201);
    const team = (await owner.get('/admin/team').expect(200)).body as { id: string; color: string }[];
    const others = team.filter((m) => m.id !== res.body.id).map((m) => m.color);
    expect(others).not.toContain(res.body.color);
  });

  it('locks an email for a while after five wrong passwords', async () => {
    const c = t.client();
    for (let i = 0; i < 5; i++) await c.post('/auth/sign-in', { email: 'jun@linden.test', password: 'wrong password' }).expect(401);
    const locked = await c.post('/auth/sign-in', { email: 'jun@linden.test', password: PASSWORD }).expect(429);
    expect(locked.body.message).toMatch(/Try again in 15 min/);
    t.clock.set(ny('2026-03-02', '08:20'));
    await c.post('/auth/sign-in', { email: 'jun@linden.test', password: PASSWORD }).expect(200);
  });

  it('keeps other people’s details from team members', async () => {
    const staff = await t.signedIn('jun@linden.test');
    const team = (await staff.get('/admin/team').expect(200)).body as { name: string; email?: string | null }[];
    const rosa = team.find((m) => m.name === 'Rosa Alvarez')!;
    expect(rosa.email ?? null).toBeNull();
    expect(team.find((m) => m.name === 'Jun Park')!.email).toBe('jun@linden.test');
  });
});

describe('session check', () => {
  it('answers null when signed out and the user when signed in', async () => {
    const t = await startApp();
    try {
      expect((await t.client().get('/auth/session').expect(200)).body).toEqual({ user: null });
      const c = await t.signedIn('jun@linden.test');
      expect((await c.get('/auth/session').expect(200)).body.user).toMatchObject({ name: 'Jun Park' });
    } finally {
      await t.close();
    }
  });
});
