import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config';
import { Clock, CLOCK } from '../common/clock';
import { signManageToken } from '../common/crypto';
import { DB, Db, Queryable } from '../db/db';
import { buildIcs } from '../mail/ics';
import { MailService } from '../mail/mail.service';
import {
  BookingMailData,
  cancelledEmail,
  confirmationEmail,
  MailContent,
  reminderEmail,
  rescheduledEmail,
  staffCancelledEmail,
  staffMovedEmail,
  staffNewEmail,
} from '../mail/templates';

export type NotificationKind =
  | 'confirmation'
  | 'reminder'
  | 'cancelled'
  | 'rescheduled'
  | 'staff_new'
  | 'staff_cancelled'
  | 'staff_moved'
  | 'staff_moved_away';

/** A reminder closer than this to the moment it would be queued isn't worth sending. */
const MIN_REMINDER_LEAD_MS = 30 * 60_000;
const MAX_ATTEMPTS = 5;
/** A row stuck in "sending" this long (a crash mid-send) is picked up again. */
const STALE_LOCK_MS = 10 * 60_000;

export interface RunResult {
  sent: number;
  skipped: number;
  retrying: number;
  failed: number;
}

interface Claimed {
  id: string;
  booking_id: string;
  kind: NotificationKind;
  offset_min: number | null;
  attempts: number;
  staff_id: string | null;
}

/**
 * The email queue. Booking changes add rows in the same transaction as the change,
 * so a booking never exists without its emails, and the emails never go out for a
 * change that rolled back. `runDue` claims due rows atomically, so a cron and the
 * in-process scheduler (or two API instances) never send the same email twice.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly mail: MailService,
  ) {}

  async queue(
    tx: Queryable,
    bookingId: string,
    kind: NotificationKind,
    dueAt: Date = this.clock.now(),
    offsetMin: number | null = null,
    staffId: string | null = null,
  ) {
    await tx.query('insert into notifications (booking_id, kind, offset_min, due_at, staff_id) values ($1, $2, $3, $4, $5)', [
      bookingId,
      kind,
      offsetMin,
      dueAt,
      staffId,
    ]);
  }

  /** A note to a team member, unless they made the change themselves. */
  async queueStaff(tx: Queryable, bookingId: string, kind: NotificationKind, staffId: string, actorStaffId: string | null) {
    if (actorStaffId && actorStaffId === staffId) return;
    await this.queue(tx, bookingId, kind, this.clock.now(), null, staffId);
  }

  /** One reminder per offset, skipping any that would be due too soon to be useful. */
  async queueReminders(tx: Queryable, bookingId: string, startsAt: Date, offsetsMin: number[]) {
    const now = this.clock.now().getTime();
    for (const offset of offsetsMin) {
      const due = new Date(startsAt.getTime() - offset * 60_000);
      if (due.getTime() - now >= MIN_REMINDER_LEAD_MS) await this.queue(tx, bookingId, 'reminder', due, offset);
    }
  }

  /** Called when a booking is cancelled or moved: its unsent reminders no longer apply. */
  async skipPending(tx: Queryable, bookingId: string, kinds: NotificationKind[]) {
    await tx.query(
      `update notifications set status = 'skipped', last_error = 'booking changed'
        where booking_id = $1 and status = 'pending' and kind = any($2::text[])`,
      [bookingId, kinds],
    );
  }

  /** Sends whatever is due. Safe to call from several places at once. */
  async runDue(opts: { limit?: number; bookingId?: string } = {}): Promise<RunResult> {
    const result: RunResult = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
    const now = this.clock.now();
    const claimed = await this.db.query<Claimed>(
      `update notifications set status = 'sending', attempts = attempts + 1, locked_at = $1
        where id in (
          select id from notifications
           where ((status = 'pending' and due_at <= $1) or (status = 'sending' and locked_at < $2))
             and ($4::uuid is null or booking_id = $4::uuid)
           order by due_at
           limit $3
           for update skip locked)
        returning id, booking_id, kind, offset_min, attempts, staff_id`,
      [now, new Date(now.getTime() - STALE_LOCK_MS), opts.limit ?? 50, opts.bookingId ?? null],
    );
    for (const n of claimed) {
      try {
        const outcome = await this.deliver(n);
        if (outcome === 'sent') {
          await this.db.query("update notifications set status = 'sent', sent_at = $2, last_error = null where id = $1", [n.id, this.clock.now()]);
          result.sent++;
        } else {
          await this.db.query("update notifications set status = 'skipped', last_error = $2 where id = $1", [n.id, outcome]);
          result.skipped++;
        }
      } catch (err) {
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        if (n.attempts >= MAX_ATTEMPTS) {
          await this.db.query("update notifications set status = 'failed', last_error = $2 where id = $1", [n.id, message]);
          result.failed++;
          this.logger.error(`Gave up on ${n.kind} for booking ${n.booking_id}: ${message}`);
        } else {
          // Back off 2, 4, 8, 16 minutes.
          const retryAt = new Date(this.clock.now().getTime() + 2 ** n.attempts * 60_000);
          await this.db.query("update notifications set status = 'pending', due_at = $2, last_error = $3 where id = $1", [n.id, retryAt, message]);
          result.retrying++;
        }
      }
    }
    return result;
  }

  /** Builds and sends one email. Returns 'sent' or the reason it was skipped. */
  private async deliver(n: Claimed): Promise<'sent' | string> {
    const data = await this.loadMailData(n.booking_id);
    if (!data) return 'booking not found';
    const { mail, status, staffEmail, sequence } = data;
    const now = this.clock.now();

    let content: MailContent;
    let to = mail.booking.customerEmail ?? '';
    const toCustomer = !n.kind.startsWith('staff_');
    if (toCustomer && !to) return 'customer has no email';
    let ics: string | undefined;
    const event = (cancelled = false) =>
      buildIcs({
        uid: `${n.booking_id}@slotted`,
        sequence: sequence + (cancelled ? 1 : 0),
        start: mail.booking.startsAt,
        end: mail.booking.endsAt,
        stamp: now,
        summary: `${mail.booking.serviceName} at ${mail.business.name}`,
        description: `With ${mail.booking.staffName}. Change or cancel: ${mail.manageUrl}`,
        location: mail.business.address ?? undefined,
        url: mail.manageUrl,
        cancelled,
      });

    switch (n.kind) {
      case 'confirmation':
        if (status === 'cancelled') return 'booking cancelled';
        content = confirmationEmail(mail);
        ics = event();
        break;
      case 'reminder':
        if (status !== 'confirmed') return `booking ${status}`;
        if (mail.booking.startsAt.getTime() <= now.getTime()) return 'visit already started';
        content = reminderEmail(mail, n.offset_min ?? 0);
        break;
      case 'rescheduled':
        if (status !== 'confirmed') return `booking ${status}`;
        content = rescheduledEmail(mail);
        ics = event();
        break;
      case 'cancelled':
        content = cancelledEmail(mail);
        ics = event(true);
        break;
      case 'staff_new':
      case 'staff_cancelled':
      case 'staff_moved':
      case 'staff_moved_away': {
        const recipient = n.staff_id ? await this.staffContact(n.staff_id) : { name: mail.booking.staffName, email: staffEmail };
        if (!recipient?.email) return 'staff member has no email';
        if (n.kind !== 'staff_cancelled' && status === 'cancelled') return 'booking cancelled';
        to = recipient.email;
        content =
          n.kind === 'staff_new'
            ? staffNewEmail(mail, recipient.name)
            : n.kind === 'staff_cancelled'
              ? staffCancelledEmail(mail, recipient.name)
              : staffMovedEmail(mail, recipient.name, n.kind === 'staff_moved_away');
        break;
      }
    }
    await this.mail.send({ to, ...content, ics, bookingId: n.booking_id });
    return 'sent';
  }

  private async staffContact(staffId: string): Promise<{ name: string; email: string | null } | null> {
    const [row] = await this.db.query<{ name: string; email: string | null }>('select name, email from staff where id = $1', [staffId]);
    return row ?? null;
  }

  async loadMailData(bookingId: string, q: Queryable = this.db) {
    const [row] = await q.query<{
      status: string;
      starts_at: Date;
      ends_at: Date;
      service_name: string;
      price_cents: number | null;
      customer_note: string | null;
      cancel_reason: string | null;
      cancelled_by: string | null;
      staff_name: string;
      staff_email: string | null;
      customer_name: string;
      customer_email: string | null;
      customer_phone: string | null;
      previous_starts_at: string | null;
      sequence: number;
    }>(
      `select b.status, b.starts_at, b.ends_at, b.service_name, b.price_cents, b.customer_note, b.cancel_reason,
              (select e.actor from booking_events e where e.booking_id = b.id and e.type = 'cancelled' order by e.created_at desc limit 1) as cancelled_by,
              st.name as staff_name, st.email as staff_email,
              c.name as customer_name, c.email as customer_email, c.phone as customer_phone,
              (select e.detail->>'from' from booking_events e where e.booking_id = b.id and e.type = 'rescheduled' order by e.created_at desc limit 1) as previous_starts_at,
              (select count(*)::int from booking_events e where e.booking_id = b.id and e.type = 'rescheduled') as sequence
         from bookings b join staff st on st.id = b.staff_id join customers c on c.id = b.customer_id
        where b.id = $1`,
      [bookingId],
    );
    if (!row) return null;
    const [biz] = await q.query<{ name: string; timezone: string; phone: string | null; address: string | null; email: string | null; currency: string }>(
      'select name, timezone, phone, address, email, currency from business where id = 1',
    );
    const mail: BookingMailData = {
      business: biz,
      booking: {
        serviceName: row.service_name,
        staffName: row.staff_name,
        startsAt: new Date(row.starts_at),
        endsAt: new Date(row.ends_at),
        priceCents: row.price_cents,
        customerName: row.customer_name,
        customerEmail: row.customer_email,
        customerPhone: row.customer_phone,
        customerNote: row.customer_note,
        cancelReason: row.cancel_reason,
      },
      manageUrl: `${this.config.appUrl}/manage/${signManageToken(bookingId, this.config.appSecret)}`,
      dashboardUrl: `${this.config.appUrl}/dashboard`,
      previousStartsAt: row.previous_starts_at ? new Date(row.previous_starts_at) : undefined,
      cancelledBy: row.cancelled_by === 'customer' ? 'customer' : 'business',
    };
    return { mail, status: row.status, staffEmail: row.staff_email, sequence: row.sequence };
  }
}
