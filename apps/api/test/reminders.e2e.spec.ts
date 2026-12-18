import { customer, JOB_SECRET, ny, startApp, TestApp } from './helpers';

describe('reminders and the email queue', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await startApp();
  });
  afterEach(async () => {
    await t.close();
  });

  const runJob = (secret = JOB_SECRET) =>
    t.client().post('/jobs/run-due').set('Authorization', `Bearer ${secret}`);

  async function bookTuesday11() {
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '11:00'), customer: customer(1) }).expect(201);
    t.mail.clear();
    return res.body.manageToken as string;
  }

  it('sends the 24-hour and 2-hour reminders when they fall due, once each', async () => {
    await bookTuesday11();
    expect((await runJob().expect(200)).body).toEqual({ sent: 0, skipped: 0, retrying: 0, failed: 0 });

    t.clock.set(ny('2026-03-02', '11:00')); // 24 hours before
    expect((await runJob()).body.sent).toBe(1);
    expect(t.mail.sent.map((m) => m.subject)).toEqual(['Reminder: Haircut tomorrow']);
    expect((await runJob()).body.sent).toBe(0); // not twice

    t.clock.set(ny('2026-03-03', '09:05'));
    expect((await runJob()).body.sent).toBe(1);
    expect(t.mail.sent.at(-1)!.subject).toBe('Reminder: Haircut soon');
    expect(t.mail.sent.at(-1)!.text).toContain('/manage/');
  });

  it('only queues reminders that are still useful', async () => {
    // Booked at 08:00 for 10:30 the same morning: the 2-hour reminder would be due in 30 minutes, the 24-hour one has passed.
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, start: ny('2026-03-02', '10:30'), customer: customer(1) }).expect(201);
    const rows = await t.db.query<{ offset_min: number }>(`select offset_min from notifications where kind = 'reminder'`);
    expect(rows.map((r) => r.offset_min)).toEqual([120]);
    expect(res.body.booking.status).toBe('confirmed');
  });

  it('drops reminders for cancelled bookings and moves them with rescheduled ones', async () => {
    const token = await bookTuesday11();
    await t.client().post(`/public/bookings/${token}/reschedule`, { start: ny('2026-03-04', '11:00') }).expect(200);
    t.mail.clear();
    t.clock.set(ny('2026-03-02', '11:00')); // when the old 24-hour reminder was due
    expect((await runJob()).body.sent).toBe(0);
    t.clock.set(ny('2026-03-03', '11:00'));
    expect((await runJob()).body.sent).toBe(1);

    await t.client().post(`/public/bookings/${token}/cancel`, {}).expect(200);
    t.mail.clear();
    t.clock.set(ny('2026-03-04', '09:00'));
    expect((await runJob()).body).toMatchObject({ sent: 0 });
    expect(t.mail.sent).toEqual([]);
  });

  it('keeps the booking when email is down, then retries with backoff', async () => {
    t.mail.failNext = 2;
    const res = await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '11:00'), customer: customer(1) }).expect(201);
    expect(res.body.booking.status).toBe('confirmed');
    expect(t.mail.sent).toEqual([]);
    const pending = await t.db.query<{ kind: string; attempts: number; last_error: string }>(
      `select kind, attempts, last_error from notifications where status = 'pending' and kind <> 'reminder' order by kind`,
    );
    expect(pending.map((p) => [p.kind, p.attempts])).toEqual([['confirmation', 1], ['staff_new', 1]]);
    expect(pending[0].last_error).toBe('SMTP connection refused');

    expect((await runJob()).body.sent).toBe(0); // not due again yet
    t.clock.advance(2);
    expect((await runJob()).body.sent).toBe(2);
    expect(t.mail.sent.map((m) => m.to).sort()).toEqual(['customer1@example.com', 'jun@linden.test']);
  });

  it('gives up after five tries and records why', async () => {
    t.mail.failNext = 100;
    await t.client().post('/public/bookings', { serviceId: t.serviceIds.haircut, staffId: t.staffIds.jun, start: ny('2026-03-03', '11:00'), customer: customer(1) }).expect(201);
    for (let i = 0; i < 6; i++) {
      t.clock.advance(20);
      await runJob();
    }
    const rows = await t.db.query<{ status: string; attempts: number }>(`select status, attempts from notifications where kind = 'confirmation'`);
    expect(rows).toEqual([{ status: 'failed', attempts: 5 }]);
  });

  it('needs the job secret, and is off without one', async () => {
    await runJob('wrong-secret').expect(401);
    await t.client().post('/jobs/run-due').expect(401);
    const off = await startApp({ JOB_SECRET: '' });
    try {
      await off.client().post('/jobs/run-due').set('Authorization', `Bearer ${JOB_SECRET}`).expect(404);
    } finally {
      await off.close();
    }
  });
});
