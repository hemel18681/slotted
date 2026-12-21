import { IANAZone } from 'luxon';
import { z } from 'zod';

/**
 * Every setting comes from environment variables and is checked once at start-up,
 * so a typo fails loudly instead of half-working in production.
 */
const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => (v === undefined || v === '' ? undefined : v === 'true' || v === '1'));

const list = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const DEV_SECRET = 'dev-only-secret-change-me-dev-only-secret';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    /** Public address of the web app; used in email links. */
    APP_URL: z.string().url().default('http://localhost:3000'),
    /** Extra origins allowed to send state-changing requests (APP_URL is always allowed). */
    ALLOWED_ORIGINS: list,
    /** Postgres connection string. Leave empty to use PGlite (Postgres in WebAssembly). */
    DATABASE_URL: z.string().optional(),
    /** Folder for PGlite data. Empty means in memory (lost on restart). */
    PGLITE_DIR: z.string().optional(),
    /** Signs the customers' manage links. At least 32 characters; changing it voids every link already sent. */
    APP_SECRET: z.string().optional(),
    /** Bearer token for POST /api/jobs/run-due, called by a cron (GitHub Actions on the free plan). */
    // Empty means unset, so a blank line in .env turns the cron endpoint off.
    JOB_SECRET: z.string().optional().transform((v) => (v ? v : undefined)),
    /** Run the reminder queue inside the API every minute. On by default in development. */
    RUN_SCHEDULER: bool,
    SESSION_COOKIE_NAME: z.string().default('sl_session'),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),
    COOKIE_SECURE: bool,
    /** Proxies in front of the API, so rate limits see the visitor's IP. 2 for Vercel's rewrite to Render. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(120),
    /** Sign-in, password links and new bookings, per IP. */
    STRICT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
    MAIL_TRANSPORT: z.enum(['log', 'smtp', 'none']).default('log'),
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default('Slotted <bookings@slotted.local>'),
    /** Public demo only: the manage page lists the emails that booking produced. */
    DEMO_INBOX: bool,
    /** Default time zone for a new business (the seed and create-owner use it). */
    DEFAULT_TIMEZONE: z.string().default('America/New_York'),
  })
  .superRefine((env, ctx) => {
    const isProd = env.NODE_ENV === 'production';
    if (isProd && !env.DATABASE_URL) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['DATABASE_URL'], message: 'required when NODE_ENV=production (PGlite is for development and tests)' });
    }
    if (isProd && (!env.APP_SECRET || env.APP_SECRET.length < 32)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['APP_SECRET'], message: 'required in production, at least 32 characters (openssl rand -base64 48)' });
    }
    if (env.APP_SECRET !== undefined && env.APP_SECRET.length < 32) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['APP_SECRET'], message: 'use at least 32 characters' });
    }
    if (env.JOB_SECRET !== undefined && env.JOB_SECRET.length < 24) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['JOB_SECRET'], message: 'use at least 24 characters' });
    }
    if (env.MAIL_TRANSPORT === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['SMTP_URL'], message: 'required when MAIL_TRANSPORT=smtp' });
    }
    if (!IANAZone.isValidZone(env.DEFAULT_TIMEZONE)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['DEFAULT_TIMEZONE'], message: 'not a valid IANA time zone, such as Europe/London' });
    }
  });

export type AppConfig = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const isProd = e.NODE_ENV === 'production';
  const appOrigin = new URL(e.APP_URL).origin;
  return {
    env: e.NODE_ENV,
    isProd,
    port: e.PORT,
    appUrl: e.APP_URL.replace(/\/$/, ''),
    allowedOrigins: [appOrigin, ...e.ALLOWED_ORIGINS],
    databaseUrl: e.DATABASE_URL || undefined,
    pgliteDir: e.PGLITE_DIR || (e.NODE_ENV === 'development' ? './.data/pglite' : undefined),
    appSecret: e.APP_SECRET ?? DEV_SECRET,
    jobSecret: e.JOB_SECRET,
    runScheduler: e.RUN_SCHEDULER ?? e.NODE_ENV === 'development',
    session: {
      cookieName: e.SESSION_COOKIE_NAME,
      ttlDays: e.SESSION_TTL_DAYS,
      secure: e.COOKIE_SECURE ?? isProd,
    },
    trustProxy: e.TRUST_PROXY ?? (isProd ? 1 : 0),
    rateLimit: { perMinute: e.RATE_LIMIT_PER_MINUTE, strictPerMinute: e.STRICT_RATE_LIMIT_PER_MINUTE },
    mail: { transport: e.MAIL_TRANSPORT, smtpUrl: e.SMTP_URL, from: e.MAIL_FROM },
    // On by default when developing, so the confirmation page shows the emails without a mailbox.
    demoInbox: e.DEMO_INBOX ?? e.NODE_ENV === 'development',
    defaultTimezone: e.DEFAULT_TIMEZONE,
  };
}

export const CONFIG = Symbol('CONFIG');
