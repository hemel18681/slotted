import request from 'supertest';
import { customer, ny, startApp, TestApp, TestClient } from './helpers';

describe('the dashboard API', () => {
  let t: TestApp;
  let owner: TestClient;
  let staff: TestClient;
  beforeEach(async () => {
    t = await startApp();
    owner = await t.signedIn('rosa@linden.test');
    staff = await t.signedIn('jun@linden.test');
  });
  afterEach(async () => {
    await t.close();
  });

  const week = `from=${ny('2026-03-02', '00:00')}&to=${ny('2026-03-09', '00:00')}`;

  async function bookFor(staffId: string, start: string, n = 1) {
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId, start, customer: customer(n) }).expect(201);
    return res.body.manageToken.split('.')[0] as string;
  }

  it('needs a sign-in, and stays closed to other sites', async () => {
    await t.client().get(`/admin/bookings?${week}`).expect(401);
    await t.client().post('/auth/sign-in', { email: 'rosa@linden.test', password: 'wrong password' }).expect(401);
    const me = await owner.get('/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ name: 'Rosa Alvarez', role: 'owner' });
    // A form on another site can't change anything.
    await request(t.app.getHttpServer()).post('/api/public/bookings').set('Content-Type', 'text/plain').send('{}').expect(415);
    await request(t.app.getHttpServer())
      .post('/api/public/bookings')
      .set('Content-Type', 'application/json')
      .set('Origin', 'https://evil.example')
      .send({})
      .expect(403);
  });

  it('lets the owner see every calendar, and staff only their own', async () => {
    await bookFor(t.staffIds.rosa, ny('2026-03-03', '10:00'), 1);
    const junsId = await bookFor(t.staffIds.jun, ny('2026-03-03', '10:00'), 2);
    expect((await owner.get(`/admin/bookings?${week}`).expect(200)).body).toHaveLength(2);
    const mine = (await staff.get(`/admin/bookings?${week}&staffId=${t.staffIds.rosa}`).expect(200)).body;
    expect(mine.map((b: { staffName: string }) => b.staffName)).toEqual(['Jun Park']);
    const detail = await staff.get(`/admin/bookings/${junsId}`).expect(200);
    expect(detail.body.booking.customerEmail).toBe('customer2@example.com');
    expect(detail.body.events.map((e: { type: string }) => e.type)).toEqual(['created']);
    expect(detail.body.emails.map((e: { kind: string }) => e.kind)).toEqual(expect.arrayContaining(['confirmation', 'staff_new', 'reminder']));
    expect(detail.body.manageUrl).toMatch(/\/manage\//);
    const rosasId = (await owner.get(`/admin/bookings?${week}&staffId=${t.staffIds.rosa}`)).body[0].id;
    await staff.get(`/admin/bookings/${rosasId}`).expect(404);
  });

  it('takes phone bookings inside the notice period and on behalf of anyone (owner)', async () => {
    const res = await owner
      .post('/admin/bookings', { serviceId: t.serviceIds.colour, staffId: t.staffIds.rosa, start: ny('2026-03-02', '09:00'), customer: { name: 'Walk In', email: 'walkin@example.com', phone: '+1 555 0123' } })
      .expect(201);
    expect(res.body.booking).toMatchObject({ source: 'staff', staffName: 'Rosa Alvarez', customerPhone: '+1 555 0123' });
    expect(res.body.events[0].staffName).toBe('Rosa Alvarez');
    // Staff can only add to their own calendar.
    await staff.post('/admin/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.rosa, start: ny('2026-03-02', '11:00'), customer: customer(3) }).expect(400);
    const own = await staff.post('/admin/bookings', { serviceId: t.serviceIds.haircut, start: ny('2026-03-02', '09:00'), customer: customer(3) }).expect(201);
    expect(own.body.booking.staffName).toBe('Jun Park');
  });

  it('cancels, moves and records the outcome of a visit', async () => {
    const id = await bookFor(t.staffIds.jun, ny('2026-03-03', '10:00'));
    t.mail.clear();
    await staff.post(`/admin/bookings/${id}/reschedule`, { start: ny('2026-03-03', '15:00') }).expect(200);
    await staff.patch(`/admin/bookings/${id}`, { status: 'completed' }).expect(409); // hasn't happened yet
    t.clock.set(ny('2026-03-03', '15:50'));
    const done = await staff.patch(`/admin/bookings/${id}`, { status: 'no_show' }).expect(200);
    expect(done.body.booking.status).toBe('no_show');
    await staff.patch(`/admin/bookings/${id}`, { status: 'confirmed' }).expect(200);

    const other = await bookFor(t.staffIds.rosa, ny('2026-03-04', '10:00'), 2);
    t.mail.clear();
    const cancelled = await owner.patch(`/admin/bookings/${other}`, { status: 'cancelled', reason: 'Rosa is unwell' }).expect(200);
    expect(cancelled.body.booking).toMatchObject({ status: 'cancelled', cancelReason: 'Rosa is unwell' });
    const mail = t.mail.to('customer2@example.com')[0];
    expect(mail.subject).toMatch(/^Cancelled/);
    expect(mail.text).toContain('Rosa is unwell');
    expect(t.mail.to('rosa@linden.test')).toEqual([]); // staff aren't told about their own cancellations
  });

  it('counts the week for the header', async () => {
    await bookFor(t.staffIds.jun, ny('2026-03-03', '10:00'), 1);
    const id = await bookFor(t.staffIds.rosa, ny('2026-03-03', '10:00'), 2);
    await owner.patch(`/admin/bookings/${id}`, { status: 'cancelled' }).expect(200);
    const all = (await owner.get(`/admin/summary?${week}`).expect(200)).body;
    expect(all).toEqual({ confirmed: 1, cancelled: 1, completed: 0, noShow: 0, bookedValueCents: 5500 });
    expect((await staff.get(`/admin/summary?${week}`)).body.confirmed).toBe(1);
  });

  it('keeps business settings to the owner, and checks them', async () => {
    await staff.patch('/admin/settings', { name: 'Hijacked' }).expect(403);
    const bad = await owner.patch('/admin/settings', { timezone: 'Mars/Olympus', slotIntervalMin: 2, reminderOffsetsMin: [5] }).expect(400);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['reminderOffsetsMin.0', 'slotIntervalMin', 'timezone']);
    const ok = await owner.patch('/admin/settings', { minNoticeMin: 0, reminderOffsetsMin: [60, 1440, 60] }).expect(200);
    expect(ok.body.reminderOffsetsMin).toEqual([1440, 60]);
    // No notice: Monday 08:00 now, and 09:00 opens up.
    const slots = await t.client().get(`/public/availability?serviceId=${t.serviceIds.haircut}&from=2026-03-02&to=2026-03-02`);
    expect(slots.body.days[0].slots[0].start).toBe(ny('2026-03-02', '09:00'));
  });

  it('changes what customers can book when hours, time off and services change', async () => {
    const avail = async () =>
      (await t.client().get(`/public/availability?serviceId=${t.serviceIds.haircut}&staffId=${t.staffIds.jun}&from=2026-03-03&to=2026-03-03`)).body.days[0].slots.map(
        (s: { start: string }) => s.start,
      );
    // Jun can set his own hours: Tuesdays 12:00 to 14:00 only.
    await staff.put(`/admin/team/${t.staffIds.jun}/hours`, { hours: [{ weekday: 2, start: '12:00', end: '14:00' }] }).expect(200);
    expect((await avail())[0]).toBe(ny('2026-03-03', '12:00'));
    expect((await avail()).at(-1)).toBe(ny('2026-03-03', '13:15'));
    await staff.put(`/admin/team/${t.staffIds.rosa}/hours`, { hours: [] }).expect(403); // but not Rosa's
    await staff.put(`/admin/team/${t.staffIds.jun}/hours`, { hours: [{ weekday: 2, start: '12:00', end: '14:00' }, { weekday: 2, start: '13:00', end: '15:00' }] }).expect(400);

    // Time off that clashes with a booking is allowed, and the clash is reported.
    await bookFor(t.staffIds.jun, ny('2026-03-03', '12:00'));
    const off = await staff.post(`/admin/team/${t.staffIds.jun}/time-off`, { startsAt: ny('2026-03-03', '12:00'), endsAt: ny('2026-03-03', '14:00'), reason: 'Dentist' }).expect(201);
    expect(off.body.clashes).toHaveLength(1);
    expect(await avail()).toEqual([]);

    // A new service only appears once someone offers it.
    const svc = await owner.post('/admin/services', { name: 'Kids cut', durationMin: 30, bufferBeforeMin: 0, bufferAfterMin: 0, priceCents: 3000, active: true, sort: 5, staffIds: [] }).expect(201);
    expect((await t.client().get('/public/services')).body.map((s: { name: string }) => s.name)).not.toContain('Kids cut');
    await owner.patch(`/admin/services/${svc.body.id}`, { staffIds: [t.staffIds.rosa] }).expect(200);
    expect((await t.client().get('/public/services')).body.map((s: { name: string }) => s.name)).toContain('Kids cut');
    await staff.post('/admin/services', { name: 'Nope', durationMin: 30, bufferBeforeMin: 0, bufferAfterMin: 0, priceCents: null, active: true, sort: 0, staffIds: [] }).expect(403);
  });

  it('invites a new team member, who sets a password and signs in', async () => {
    const res = await owner.post('/admin/team', { name: 'Amara Osei', email: 'amara@linden.test', serviceIds: [t.serviceIds.haircut] }).expect(201);
    // Adding someone with an email sends their invite straight away.
    expect(t.mail.to('amara@linden.test')).toHaveLength(1);
    const firstToken = new URL(t.mail.to('amara@linden.test')[0].text.match(/http:\/\/localhost:3000\/set-password\?token=\S+/)![0]).searchParams.get('token')!;
    // Sending again replaces the first link.
    await owner.post(`/admin/team/${res.body.id}/sign-in-link`, {}).expect(200).expect((r) => expect(r.body.sent).toBe(true));
    const invite = t.mail.to('amara@linden.test').at(-1)!;
    expect(invite.subject).toBe('Your sign-in for Linden Street Studio');
    const token = new URL(invite.text.match(/http:\/\/localhost:3000\/set-password\?token=\S+/)![0]).searchParams.get('token')!;
    const c = t.client();
    expect((await c.post('/auth/check-link', { token: firstToken }).expect(200)).body).toEqual({ valid: false });
    expect((await c.post('/auth/check-link', { token }).expect(200)).body).toMatchObject({ valid: true, kind: 'invite', name: 'Amara' });
    await c.post('/auth/set-password', { token, password: 'short' }).expect(400);
    await c.post('/auth/set-password', { token, password: 'a much longer password' }).expect(200);
    expect((await c.get('/auth/me').expect(200)).body.user).toMatchObject({ name: 'Amara Osei', role: 'staff' });
    await t.client().post('/auth/set-password', { token, password: 'another long password' }).expect(400); // used once
    await owner.post('/admin/team', { name: 'Copy', email: 'AMARA@linden.test' }).expect(400);
  });

  it('never leaves the business without an owner', async () => {
    await owner.patch(`/admin/team/${t.staffIds.rosa}`, { role: 'staff' }).expect(409);
    await owner.patch(`/admin/team/${t.staffIds.rosa}`, { active: false }).expect(409);
  });
});
