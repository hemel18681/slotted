import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ManualClock } from '../src/common/clock';
import { hashPassword } from '../src/common/crypto';
import { loadConfig } from '../src/config';
import { DB, Db } from '../src/db/db';
import { MAIL_TRANSPORT, MailTransport, OutgoingMail } from '../src/mail/mail.service';
import { configureApp } from '../src/setup';

export const APP_URL = 'http://localhost:3000';
export const PASSWORD = 'correct horse 42';
export const JOB_SECRET = 'job-secret-for-tests-0123456789';

/** Monday 2 March 2026, 08:00 in New York (EST). Tests move this clock by hand. */
export const T0 = new Date('2026-03-02T13:00:00Z');

/** Records every delivered email. Set `failNext` to make deliveries throw, as a broken SMTP server would. */
export class RecordingTransport implements MailTransport {
  sent: OutgoingMail[] = [];
  failNext = 0;
  async deliver(_from: string, mail: OutgoingMail) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('SMTP connection refused');
    }
    this.sent.push(mail);
  }
  to(address: string) {
    return this.sent.filter((m) => m.to === address);
  }
  clear() {
    this.sent = [];
  }
}

/**
 * Starts a real app on an empty database: PGlite in memory by default, or a fresh
 * database on the Postgres server in TEST_DATABASE_URL (created here, dropped after).
 */
export async function startApp(env: Record<string, string> = {}) {
  const server = process.env.TEST_DATABASE_URL;
  let dropDatabase: (() => Promise<void>) | undefined;
  let databaseUrl: string | undefined;
  if (server) {
    const name = `sl_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const admin = new Client({ connectionString: server });
    await admin.connect();
    await admin.query(`create database ${name}`);
    await admin.end();
    const url = new URL(server);
    url.pathname = `/${name}`;
    databaseUrl = url.toString();
    dropDatabase = async () => {
      const c = new Client({ connectionString: server });
      await c.connect();
      await c.query(`drop database if exists ${name} with (force)`);
      await c.end();
    };
  }

  const config = loadConfig({
    NODE_ENV: 'test',
    APP_URL,
    MAIL_TRANSPORT: 'none',
    RATE_LIMIT_PER_MINUTE: '10000',
    STRICT_RATE_LIMIT_PER_MINUTE: '10000',
    JOB_SECRET,
    RUN_SCHEDULER: 'false',
    ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}),
    ...env,
  });
  const clock = new ManualClock(T0);
  const mail = new RecordingTransport();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, clock)] })
    .overrideProvider(MAIL_TRANSPORT)
    .useValue(mail)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app, config);
  await app.init();
  const db = app.get<Db>(DB);
  const fixture = await seedFixture(db);

  return {
    app,
    db,
    config,
    clock,
    mail,
    ...fixture,
    /** A browser-like client: keeps its cookie and sends JSON from the app's origin, as the web app does. */
    client: () => new TestClient(app),
    async signedIn(email: string) {
      const c = new TestClient(app);
      await c.post('/auth/sign-in', { email, password: PASSWORD }).expect(200);
      return c;
    },
    async close() {
      await app.close();
      if (dropDatabase) await dropDatabase();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;

/**
 * A small studio in New York: Rosa (owner) and Jun (staff) both cut hair,
 * Monday to Friday 09:00 to 17:00. Only Rosa does colour. Bookings need 2 hours'
 * notice and can be changed online until 2 hours before; reminders go 24 hours
 * and 2 hours before.
 */
async function seedFixture(db: Db) {
  const hash = await hashPassword(PASSWORD);
  await db.query(
    `insert into business (name, timezone, phone, address, slot_interval_min, min_notice_min, max_advance_days, cancel_cutoff_min, reminder_offsets_min)
     values ('Linden Street Studio', 'America/New_York', '+1 555 0100', '214 Linden Street', 15, 120, 60, 120, '{1440,120}')`,
  );
  const staff = async (name: string, email: string, role: string) => {
    const [row] = await db.query<{ id: string }>(
      'insert into staff (name, email, role, password_hash) values ($1, $2, $3, $4) returning id',
      [name, email, role, hash],
    );
    for (let weekday = 1; weekday <= 5; weekday++) {
      await db.query('insert into working_hours (staff_id, weekday, start_min, end_min) values ($1, $2, 540, 1020)', [row.id, weekday]);
    }
    return row.id;
  };
  const rosa = await staff('Rosa Alvarez', 'rosa@linden.test', 'owner');
  const jun = await staff('Jun Park', 'jun@linden.test', 'staff');
  const service = async (name: string, duration: number, after: number, price: number | null, people: string[]) => {
    const [row] = await db.query<{ id: string }>(
      'insert into services (name, duration_min, buffer_after_min, price_cents) values ($1, $2, $3, $4) returning id',
      [name, duration, after, price],
    );
    for (const p of people) await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [p, row.id]);
    return row.id;
  };
  const haircut = await service('Haircut', 45, 15, 5500, [rosa, jun]);
  const colour = await service('Colour', 90, 0, 12000, [rosa]);
  return { staffIds: { rosa, jun }, serviceIds: { haircut, colour } };
}

export class TestClient {
  private readonly agent: ReturnType<typeof request.agent>;

  constructor(app: INestApplication) {
    this.agent = request.agent(app.getHttpServer());
  }

  get(path: string) {
    return this.agent.get(`/api${path}`);
  }
  post(path: string, body: object = {}) {
    return this.agent.post(`/api${path}`).set('Content-Type', 'application/json').set('Origin', APP_URL).send(body);
  }
  patch(path: string, body: object = {}) {
    return this.agent.patch(`/api${path}`).set('Content-Type', 'application/json').set('Origin', APP_URL).send(body);
  }
  put(path: string, body: object = {}) {
    return this.agent.put(`/api${path}`).set('Content-Type', 'application/json').set('Origin', APP_URL).send(body);
  }
  delete(path: string) {
    return this.agent.delete(`/api${path}`).set('Content-Type', 'application/json').set('Origin', APP_URL);
  }
}

/** A local New York time on a given date, as a UTC ISO string. Early March 2026 is EST (UTC-5). */
export const ny = (date: string, time: string) => new Date(`${date}T${time}:00-05:00`).toISOString();

export const customer = (n = 1) => ({ name: `Customer ${n}`, email: `customer${n}@example.com` });
