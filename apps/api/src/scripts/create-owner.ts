/**
 * First-time setup for a real business: creates the business and its owner,
 * and prints a link to choose the owner's password. No demo data.
 *
 *   npm run create-owner -- --business "Linden Street Studio" --timezone America/New_York \
 *     --name "Rosa Alvarez" --email rosa@example.com
 *
 * Run it again with the same email to get a fresh link (the old one stops working).
 */
import { parseArgs } from 'node:util';
import { IANAZone } from 'luxon';
import { loadConfig } from '../config';
import { randomToken, sha256 } from '../common/crypto';
import { createDb } from '../db/db';
import { migrate } from '../db/migrate';
import { loadLocalEnv } from './env';

async function main() {
  loadLocalEnv();
  const { values } = parseArgs({
    options: {
      business: { type: 'string' },
      timezone: { type: 'string' },
      name: { type: 'string' },
      email: { type: 'string' },
    },
  });
  const config = loadConfig();
  const email = values.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Pass --email with the owner’s email address');
  const timezone = values.timezone ?? config.defaultTimezone;
  if (!IANAZone.isValidZone(timezone)) throw new Error(`"${timezone}" is not a time zone. Use one like Europe/London.`);

  const db = createDb(config.databaseUrl, config.pgliteDir);
  await migrate(db);
  const token = randomToken();
  await db.transaction(async (tx) => {
    const [biz] = await tx.query('select 1 from business where id = 1');
    if (!biz) {
      if (!values.business) throw new Error('Pass --business with the business name (first run only)');
      await tx.query('insert into business (name, timezone) values ($1, $2)', [values.business, timezone]);
    }
    let [owner] = await tx.query<{ id: string }>('select id from staff where lower(email) = $1', [email]);
    if (!owner) {
      if (!values.name) throw new Error('Pass --name with the owner’s name');
      [owner] = await tx.query<{ id: string }>(`insert into staff (name, email, role) values ($1, $2, 'owner') returning id`, [values.name, email]);
    } else {
      await tx.query(`update staff set role = 'owner', active = true where id = $1`, [owner.id]);
    }
    await tx.query('update password_tokens set used_at = now() where staff_id = $1 and used_at is null', [owner.id]);
    await tx.query(`insert into password_tokens (staff_id, token_hash, expires_at) values ($1, $2, now() + interval '72 hours')`, [
      owner.id,
      sha256(token),
    ]);
  });
  await db.close();
  console.log(`Owner ready. Open this link within 3 days to choose a password:\n${config.appUrl}/set-password?token=${encodeURIComponent(token)}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
