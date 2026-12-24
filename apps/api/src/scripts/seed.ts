/**
 * Demo data for screenshots and the live demo: a small studio with three people,
 * five services, opening hours and a few weeks of bookings around today.
 * Safe to run twice: it stops if the business is already set up.
 * With --reset (and ALLOW_DEMO_RESET=true) it first wipes every table, for the hosted demo's nightly reset.
 *
 *   npm run seed                      # PGlite in apps/api/.data (development)
 *   node dist/src/scripts/seed.js     # inside the API container
 *   DATABASE_URL=postgres://... npm run seed
 *
 * Seeded bookings send no emails. Bookings made afterwards do.
 */
import { DateTime } from 'luxon';
import { loadConfig } from '../config';
import { hashPassword } from '../common/crypto';
import { createDb, Queryable } from '../db/db';
import { migrate } from '../db/migrate';
import { loadLocalEnv } from './env';

export const DEMO_PASSWORD = 'slotted-demo-1';

const TIMEZONE = 'America/New_York';

const people = [
  { key: 'rosa', name: 'Rosa Alvarez', email: 'owner@slotted.dev', role: 'owner', color: '#7a2e55', bio: 'Owner. Colour and cuts, 12 years.' },
  { key: 'jun', name: 'Jun Park', email: 'jun@slotted.dev', role: 'staff', color: '#2f6f62', bio: 'Precision cuts and beard work.' },
  { key: 'amara', name: 'Amara Osei', email: 'amara@slotted.dev', role: 'staff', color: '#b5632d', bio: 'Curly hair specialist.' },
] as const;

const services = [
  { key: 'cut', name: 'Haircut', description: 'Wash, cut and style.', duration: 45, before: 0, after: 15, price: 5500, staff: ['rosa', 'jun', 'amara'] },
  { key: 'trim', name: 'Beard trim', description: 'Shape and hot towel.', duration: 30, before: 0, after: 10, price: 2500, staff: ['jun'] },
  { key: 'curl', name: 'Curly cut', description: 'Cut dry, curl by curl.', duration: 45, before: 0, after: 15, price: 7500, staff: ['amara', 'rosa'] },
  { key: 'colour', name: 'Colour', description: 'All-over or roots.', duration: 90, before: 0, after: 15, price: 14000, staff: ['rosa'] },
  { key: 'consult', name: 'Free consultation', description: 'Talk it through before a colour.', duration: 30, before: 0, after: 0, price: null, staff: ['rosa', 'amara'] },
] as const;

/** Mon to Sat, with a lunch break; Jun works late on Thursdays, Amara is off Mondays. */
const hours: Record<string, [number, string, string][]> = {
  rosa: [1, 2, 3, 4, 5].flatMap((d) => [[d, '09:00', '12:30'], [d, '13:30', '17:30']] as [number, string, string][]).concat([[6, '10:00', '15:00']]),
  jun: [1, 2, 3, 5, 6].map((d) => [d, '09:00', '18:00'] as [number, string, string]).concat([[4, '12:00', '20:00']]),
  amara: [2, 3, 4, 5].flatMap((d) => [[d, '09:30', '13:00'], [d, '14:00', '17:00']] as [number, string, string][]).concat([[6, '09:00', '14:00']]),
};

const customers = [
  ['Noah Bennett', 'noah.bennett@example.com', '+1 555 0101'],
  ['Emma Clarke', 'emma.clarke@example.com', null],
  ['Liam Duarte', 'liam.duarte@example.com', '+1 555 0103'],
  ['Olivia Nguyen', 'olivia.nguyen@example.com', null],
  ['Ava Robinson', 'ava.robinson@example.com', '+1 555 0105'],
  ['Mateo Silva', 'mateo.silva@example.com', null],
  ['Sophia Brooks', 'sophia.brooks@example.com', '+1 555 0107'],
  ['Lucas Meyer', 'lucas.meyer@example.com', null],
  ['Isla Fraser', 'isla.fraser@example.com', null],
  ['Ethan Kim', 'ethan.kim@example.com', '+1 555 0110'],
] as const;

/** Each day, each person gets visits at fixed local times that fit inside their hours. */
const plan: Record<string, [string, string][]> = {
  rosa: [['09:00', 'colour'], ['11:00', 'cut'], ['14:00', 'curl'], ['16:00', 'consult']],
  jun: [['10:00', 'cut'], ['11:15', 'trim'], ['15:00', 'cut'], ['16:30', 'trim']],
  amara: [['09:30', 'curl'], ['11:30', 'cut'], ['14:00', 'curl']],
};

/** Every table the app writes to; schema_migrations stays. */
const RESET_TABLES = [
  'business', 'staff', 'sessions', 'password_tokens', 'services', 'staff_services', 'working_hours', 'time_off',
  'customers', 'bookings', 'booking_events', 'notifications', 'outbox_emails', 'business_hours', 'closed_dates',
];

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

async function main() {
  loadLocalEnv();
  const config = loadConfig();
  const db = createDb(config.databaseUrl, config.pgliteDir);
  await migrate(db);
  if (process.argv.includes('--reset')) {
    // Hosted demo only: wipe everything and seed again. Guarded so it can't empty a real database by mistake.
    if (process.env.ALLOW_DEMO_RESET !== 'true') {
      await db.close();
      throw new Error('--reset deletes every booking, customer and staff member. Set ALLOW_DEMO_RESET=true to confirm.');
    }
    await db.query(`truncate ${RESET_TABLES.join(', ')} restart identity cascade`);
    console.log('Demo data wiped.');
  }
  const [exists] = await db.query('select 1 from business where id = 1');
  if (exists) {
    console.log('The business is already set up. Nothing to do.');
    await db.close();
    return;
  }

  const hash = await hashPassword(DEMO_PASSWORD);
  const counts = await db.transaction(async (tx) => {
    await tx.query(
      `insert into business (name, tagline, timezone, email, phone, address, currency)
       values ('Linden Street Studio', 'Hair studio in Brooklyn.', $1,
               'hello@linden.example', '(718) 555-0142', '218 Linden St, Brooklyn, NY 11221', 'USD')`,
      [TIMEZONE],
    );

    const staffIds: Record<string, string> = {};
    for (const p of people) {
      const [row] = await tx.query<{ id: string }>(
        'insert into staff (name, email, role, password_hash, color, bio) values ($1, $2, $3, $4, $5, $6) returning id',
        [p.name, p.email, p.role, hash, p.color, p.bio],
      );
      staffIds[p.key] = row.id;
      for (const [weekday, start, end] of hours[p.key]) {
        await tx.query('insert into working_hours (staff_id, weekday, start_min, end_min) values ($1, $2, $3, $4)', [row.id, weekday, toMin(start), toMin(end)]);
      }
    }

    const serviceRows: Record<string, { id: string; name: string; duration: number; before: number; after: number; price: number | null }> = {};
    for (const [i, s] of services.entries()) {
      const [row] = await tx.query<{ id: string }>(
        `insert into services (name, description, duration_min, buffer_before_min, buffer_after_min, price_cents, sort)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [s.name, s.description, s.duration, s.before, s.after, s.price, i],
      );
      serviceRows[s.key] = { id: row.id, name: s.name, duration: s.duration, before: s.before, after: s.after, price: s.price };
      for (const k of s.staff) await tx.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [staffIds[k], row.id]);
    }

    const customerIds: string[] = [];
    for (const [name, email, phone] of customers) {
      const [row] = await tx.query<{ id: string }>('insert into customers (name, email, phone) values ($1, $2, $3) returning id', [name, email, phone]);
      customerIds.push(row.id);
    }

    // Opening hours for the whole studio: Mon to Fri 9 to 8 (Jun's late Thursday), Sat 9 to 3.
    await tx.query('delete from business_hours');
    for (const d of [1, 2, 3, 4, 5]) await tx.query('insert into business_hours (weekday, start_min, end_min) values ($1, 540, 1200)', [d]);
    await tx.query('insert into business_hours (weekday, start_min, end_min) values (6, 540, 900)');

    // Closed for the next Christmas Day and New Year's Day, so the closed-dates list has something in it.
    const today = DateTime.now().setZone(TIMEZONE).startOf('day');
    const christmas = DateTime.fromObject({ year: today.month === 12 && today.day > 25 ? today.year + 1 : today.year, month: 12, day: 25 }, { zone: TIMEZONE });
    const newYear = DateTime.fromObject({ year: today.month === 1 && today.day === 1 ? today.year : today.year + 1, month: 1, day: 1 }, { zone: TIMEZONE });
    const closedDays = new Set([christmas.toISODate(), newYear.toISODate()]);
    await tx.query("insert into closed_dates (starts_on, ends_on, reason) values ($1, $1, 'Christmas Day'), ($2, $2, 'New Year''s Day')", [christmas.toISODate(), newYear.toISODate()]);

    // Amara's week off, two weeks from now, so the time-off screen has something to show.
    await tx.query('insert into time_off (staff_id, starts_at, ends_at, reason, created_by) values ($1, $2, $3, $4, $5)', [
      staffIds.amara,
      today.plus({ days: 14 }).toJSDate(),
      today.plus({ days: 21 }).toJSDate(),
      'Holiday',
      staffIds.rosa,
    ]);

    let n = 0;
    const now = DateTime.now();
    for (let offset = -14; offset <= 13; offset++) {
      const day = today.plus({ days: offset });
      if (closedDays.has(day.toISODate())) continue;
      for (const p of people) {
        const worksToday = hours[p.key].some(([w]) => w === day.weekday);
        if (!worksToday || (p.key === 'amara' && offset >= 14)) continue;
        for (const [i, [time, serviceKey]] of plan[p.key].entries()) {
          // Leave gaps so the booking page has free times: skip about a third, in a fixed pattern.
          if ((offset * 7 + i * 3 + p.key.length) % 3 === 0) continue;
          const s = serviceRows[serviceKey];
          const start = day.set({ hour: Number(time.slice(0, 2)), minute: Number(time.slice(3)) });
          const inHours = hours[p.key].some(([w, a, b]) => w === day.weekday && toMin(time) >= toMin(a) && toMin(time) + s.duration <= toMin(b));
          if (!inHours) continue;
          const end = start.plus({ minutes: s.duration });
          const past = end < now;
          const status = past ? ((offset + i) % 9 === 0 ? 'no_show' : 'completed') : (offset + i) % 11 === 0 ? 'cancelled' : 'confirmed';
          const created = (start < now ? start : now).minus({ days: 3 + (i % 4) });
          await insertBooking(tx, {
            serviceId: s.id,
            staffId: staffIds[p.key],
            customerId: customerIds[(n * 7 + offset + 30) % customerIds.length],
            start: start.toJSDate(),
            end: end.toJSDate(),
            busyFrom: start.minus({ minutes: s.before }).toJSDate(),
            busyUntil: end.plus({ minutes: s.after }).toJSDate(),
            status,
            source: i % 4 === 3 ? 'staff' : 'online',
            serviceName: s.name,
            price: s.price,
            created: created.toJSDate(),
            actor: i % 4 === 3 ? `staff:${staffIds[p.key]}` : 'customer',
          });
          n++;
        }
      }
    }
    return n;
  });

  console.log(`Demo data added: Linden Street Studio, 3 people, ${services.length} services, ${counts} bookings.`);
  console.log(`Sign in as owner@slotted.dev (owner), jun@slotted.dev or amara@slotted.dev (staff), password "${DEMO_PASSWORD}".`);
  await db.close();
}

async function insertBooking(
  tx: Queryable,
  b: {
    serviceId: string;
    staffId: string;
    customerId: string;
    start: Date;
    end: Date;
    busyFrom: Date;
    busyUntil: Date;
    status: string;
    source: string;
    serviceName: string;
    price: number | null;
    created: Date;
    actor: string;
  },
) {
  const [row] = await tx.query<{ id: string }>(
    `insert into bookings (service_id, staff_id, customer_id, starts_at, ends_at, busy_from, busy_until, status, source,
                           service_name, price_cents, cancelled_at, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13) returning id`,
    [b.serviceId, b.staffId, b.customerId, b.start, b.end, b.busyFrom, b.busyUntil, b.status, b.source, b.serviceName, b.price,
      b.status === 'cancelled' ? b.created : null, b.created],
  );
  await tx.query('insert into booking_events (booking_id, type, actor, detail, created_at) values ($1, $2, $3, $4, $5)', [
    row.id, 'created', b.actor, JSON.stringify({ seeded: true }), b.created,
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
