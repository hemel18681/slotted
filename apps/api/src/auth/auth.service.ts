import { BadRequestException, Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config';
import { Clock, CLOCK } from '../common/clock';
import { getDummyHash, hashPassword, randomToken, sha256, verifyPassword } from '../common/crypto';
import type { Role, SessionUser } from '../common/request';
import { DB, Db } from '../db/db';
import { MailService } from '../mail/mail.service';
import { passwordLinkEmail } from '../mail/templates';
import { SessionsService } from './sessions.service';

const HOUR = 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionsService,
    private readonly mail: MailService,
  ) {}

  async signIn(email: string, password: string): Promise<{ user: SessionUser; token: string }> {
    const [row] = await this.db.query<{ id: string; email: string; name: string; role: Role; password_hash: string | null }>(
      'select id, email, name, role, password_hash from staff where lower(email) = lower($1) and active',
      [email],
    );
    // Always run one password check, so a missing account takes as long as a wrong password.
    const ok = await verifyPassword(password, row?.password_hash ?? (await getDummyHash()));
    if (!row || !row.password_hash || !ok) throw new UnauthorizedException('Email or password is not right');
    const token = await this.sessions.create(row.id);
    return { user: { id: row.id, email: row.email, name: row.name, role: row.role }, token };
  }

  /** Emails a link to choose a password. Says nothing about whether the email exists. */
  async requestPasswordLink(email: string): Promise<void> {
    const [row] = await this.db.query<{ id: string }>('select id from staff where lower(email) = lower($1) and active', [email]);
    if (row) await this.sendPasswordLink(row.id, 'reset');
  }

  /** Invites start a 3-day link; resets last 1 hour. Older unused links stop working. */
  async sendPasswordLink(staffId: string, kind: 'invite' | 'reset'): Promise<void> {
    const [staff] = await this.db.query<{ email: string | null; name: string }>('select email, name from staff where id = $1', [staffId]);
    if (!staff?.email) throw new BadRequestException('Add an email address for this person first');
    const [biz] = await this.db.query<{ name: string }>('select name from business where id = 1');
    const token = randomToken();
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      await tx.query('update password_tokens set used_at = $2 where staff_id = $1 and used_at is null', [staffId, now]);
      await tx.query('insert into password_tokens (staff_id, token_hash, expires_at) values ($1, $2, $3)', [
        staffId,
        sha256(token),
        new Date(now.getTime() + (kind === 'invite' ? 72 : 1) * HOUR),
      ]);
    });
    const link = `${this.config.appUrl}/set-password?token=${encodeURIComponent(token)}`;
    try {
      await this.mail.send({ to: staff.email, ...passwordLinkEmail({ kind, name: staff.name, business: biz?.name ?? 'Slotted', link }) });
    } catch (err) {
      this.logger.error(`Password link to ${staff.email} not sent: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Uses a link once, sets the password, signs out other devices and signs this one in. */
  async setPassword(token: string, password: string): Promise<{ user: SessionUser; token: string }> {
    const now = this.clock.now();
    const hash = await hashPassword(password);
    const staffId = await this.db.transaction(async (tx) => {
      const [row] = await tx.query<{ id: string; staff_id: string }>(
        `update password_tokens set used_at = $2
          where token_hash = $1 and used_at is null and expires_at > $2
          returning id, staff_id`,
        [sha256(token), now],
      );
      if (!row) throw new BadRequestException('This link has expired or was already used. Ask for a new one.');
      await tx.query('update staff set password_hash = $2 where id = $1', [row.staff_id, hash]);
      await tx.query('delete from sessions where staff_id = $1', [row.staff_id]);
      return row.staff_id;
    });
    const [s] = await this.db.query<SessionUser>('select id, email, name, role from staff where id = $1', [staffId]);
    return { user: s, token: await this.sessions.create(staffId) };
  }
}
