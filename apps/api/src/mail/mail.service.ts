import { Inject, Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { AppConfig, CONFIG } from '../config';
import { DB, Db } from '../db/db';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** An .ics calendar file to attach. */
  ics?: string;
  bookingId?: string;
}

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

/** What actually delivers a message. Tests swap it for one that records or fails. */
export interface MailTransport {
  deliver(from: string, mail: OutgoingMail): Promise<void>;
}

export function createTransport(config: AppConfig): MailTransport {
  const logger = new Logger('Mail');
  if (config.mail.transport === 'smtp') {
    const t: Transporter = nodemailer.createTransport(config.mail.smtpUrl);
    return {
      async deliver(from, m) {
        await t.sendMail({
          from,
          to: m.to,
          subject: m.subject,
          text: m.text,
          html: m.html,
          icalEvent: m.ics ? { filename: 'booking.ics', method: m.ics.includes('METHOD:CANCEL') ? 'CANCEL' : 'PUBLISH', content: m.ics } : undefined,
        });
      },
    };
  }
  if (config.mail.transport === 'log') {
    return { deliver: async (_from, m) => logger.log(`To ${m.to}: ${m.subject}\n${m.text}`) };
  }
  return { deliver: async () => undefined };
}

/**
 * Every email is recorded in `outbox_emails`, then delivered. Free SMTP that works
 * for a demo: Brevo (300 a day) or Resend (100 a day); locally, Mailpit in Docker.
 * Throws when delivery fails, so the reminder queue can retry.
 */
@Injectable()
export class MailService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
  ) {}

  async send(mail: OutgoingMail): Promise<void> {
    const [row] = await this.db.query<{ id: string }>(
      `insert into outbox_emails (booking_id, to_email, subject, text_body, html_body, ics)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [mail.bookingId ?? null, mail.to, mail.subject, mail.text, mail.html, mail.ics ?? null],
    );
    try {
      await this.transport.deliver(this.config.mail.from, mail);
      await this.db.query('update outbox_emails set sent_at = now() where id = $1', [row.id]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.db.query('update outbox_emails set error = $2 where id = $1', [row.id, message.slice(0, 500)]);
      throw err;
    }
  }
}
