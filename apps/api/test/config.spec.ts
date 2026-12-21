import { loadConfig } from '../src/config';

describe('config', () => {
  it('has safe defaults for local development', () => {
    const c = loadConfig({});
    expect(c.databaseUrl).toBeUndefined();
    expect(c.session.secure).toBe(false);
    expect(c.allowedOrigins).toEqual(['http://localhost:3000']);
    expect(c.mail.transport).toBe('log');
    expect(c.demoInbox).toBe(true); // shows emails on the page when developing
    expect(loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x@db/x', APP_SECRET: 'x'.repeat(40) }).demoInbox).toBe(false);
  });

  it('needs a database and a real secret in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', APP_SECRET: 'x'.repeat(40) })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x@db/x' })).toThrow(/APP_SECRET/);
    const c = loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x@db/x', APP_SECRET: 'x'.repeat(40) });
    expect(c.session.secure).toBe(true);
    expect(c.trustProxy).toBe(1);
    expect(c.runScheduler).toBe(false);
  });

  it('checks secrets, mail and the time zone', () => {
    expect(() => loadConfig({ JOB_SECRET: 'short' })).toThrow(/JOB_SECRET/);
    expect(() => loadConfig({ MAIL_TRANSPORT: 'smtp' })).toThrow(/SMTP_URL/);
    expect(() => loadConfig({ DEFAULT_TIMEZONE: 'Nowhere/Special' })).toThrow(/DEFAULT_TIMEZONE/);
    expect(loadConfig({ ALLOWED_ORIGINS: 'https://a.example, https://b.example' }).allowedOrigins).toEqual([
      'http://localhost:3000',
      'https://a.example',
      'https://b.example',
    ]);
  });
});
