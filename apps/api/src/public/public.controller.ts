import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { daysInclusive } from '../availability/engine';
import { AvailabilityService } from '../availability/availability.service';
import { BookingsService } from '../bookings/bookings.service';
import { CatalogService } from '../catalog/catalog.service';
import { AppConfig, CONFIG } from '../config';
import { verifyManageToken } from '../common/crypto';
import { Public } from '../common/decorators';
import { strictRateLimit } from '../common/throttle';
import { emailSchema, instant, isoDate, nameSchema, optionalText, parse, phoneSchema, uuid } from '../common/validation';
import { DB, Db } from '../db/db';
import { buildIcs } from '../mail/ics';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { TeamService } from '../team/team.service';

const Strict = () => Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } });

const availabilityQuery = z
  .object({
    serviceId: uuid,
    staffId: uuid.optional(),
    from: isoDate,
    to: isoDate,
    /** The manage link of a booking being moved: its own time doesn't block the times around it. */
    moving: z.string().max(300).optional(),
  })
  .refine((q) => q.to >= q.from, { message: 'End on or after the start', path: ['to'] })
  .refine((q) => daysInclusive(q.from, q.to) <= 42, { message: 'Ask for 42 days at most', path: ['to'] });

const bookingBody = z.object({
  serviceId: uuid,
  staffId: z.union([uuid, z.literal('any')]).default('any'),
  start: instant,
  customer: z.object({ name: nameSchema, email: emailSchema, phone: phoneSchema }),
  note: optionalText(500),
  /** Hidden field: people never fill it in, form-filling bots usually do. */
  website: z.string().max(200).optional(),
});

const rescheduleBody = z.object({ start: instant, staffId: z.union([uuid, z.literal('any')]).optional() });
const cancelBody = z.object({ reason: optionalText(300) });

/** Everything a customer can do without an account: see times, book, and manage through the link in their email. */
@Public()
@Controller('public')
export class PublicController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(DB) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
    private readonly team: TeamService,
    private readonly availability: AvailabilityService,
    private readonly bookings: BookingsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('business')
  async business() {
    const b = await this.settings.get();
    return {
      name: b.name,
      tagline: b.tagline,
      timezone: b.timezone,
      email: b.email,
      phone: b.phone,
      address: b.address,
      currency: b.currency,
      cancelCutoffMin: b.cancelCutoffMin,
      maxAdvanceDays: b.maxAdvanceDays,
      demoInbox: this.config.demoInbox,
    };
  }

  @Get('services')
  async services() {
    const [services, members] = await Promise.all([this.catalog.listPublic(), this.team.list()]);
    const people = new Map(members.filter((m) => m.active && m.bookable).map((m) => [m.id, m]));
    return services.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      durationMin: s.durationMin,
      priceCents: s.priceCents,
      staff: s.staffIds
        .map((id) => people.get(id))
        .filter((m) => m !== undefined)
        .map((m) => ({ id: m.id, name: m.name, color: m.color, bio: m.bio })),
    }));
  }

  @Get('availability')
  available(@Query() query: unknown) {
    const { moving, ...q } = parse(availabilityQuery, query);
    const excludeBookingId = moving ? (verifyManageToken(moving, this.config.appSecret) ?? undefined) : undefined;
    return this.availability.find({ ...q, excludeBookingId });
  }

  @Strict()
  @Post('bookings')
  async book(@Body() body: unknown) {
    const input = parse(bookingBody, body);
    if (input.website) throw new BadRequestException('Some fields need attention');
    const { manageToken } = await this.bookings.create(
      { ...input, staffId: input.staffId === 'any' ? undefined : input.staffId },
      { kind: 'customer' },
    );
    return { manageToken, booking: await this.bookings.forCustomer(this.idFrom(manageToken)) };
  }

  @Get('bookings/:token')
  get(@Param('token') token: string) {
    return this.bookings.forCustomer(this.idFrom(token));
  }

  @Strict()
  @HttpCode(200)
  @Post('bookings/:token/cancel')
  async cancel(@Param('token') token: string, @Body() body: unknown) {
    const id = this.idFrom(token);
    await this.bookings.cancel(id, parse(cancelBody, body).reason, { kind: 'customer' });
    return this.bookings.forCustomer(id);
  }

  @Strict()
  @HttpCode(200)
  @Post('bookings/:token/reschedule')
  async reschedule(@Param('token') token: string, @Body() body: unknown) {
    const id = this.idFrom(token);
    await this.bookings.reschedule(id, parse(rescheduleBody, body), { kind: 'customer' });
    return this.bookings.forCustomer(id);
  }

  /** "Add to calendar" on the confirmation page. Same file the emails carry. */
  @Get('bookings/:token/calendar.ics')
  async calendar(@Param('token') token: string, @Res() res: Response) {
    const id = this.idFrom(token);
    const data = await this.notifications.loadMailData(id);
    if (!data) throw new NotFoundException('Booking not found');
    const { mail, status, sequence } = data;
    const cancelled = status === 'cancelled';
    const ics = buildIcs({
      uid: `${id}@slotted`,
      sequence: sequence + (cancelled ? 1 : 0),
      start: mail.booking.startsAt,
      end: mail.booking.endsAt,
      stamp: new Date(),
      summary: `${mail.booking.serviceName} at ${mail.business.name}`,
      description: `With ${mail.booking.staffName}. Change or cancel: ${mail.manageUrl}`,
      location: mail.business.address ?? undefined,
      url: mail.manageUrl,
      cancelled,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="booking.ics"');
    res.send(ics);
  }

  /**
   * Demo inbox: the emails sent about one booking, so a portfolio visitor can see
   * the confirmation and reminders without a real mailbox. Off unless DEMO_INBOX=true.
   */
  @Get('bookings/:token/emails')
  async emails(@Param('token') token: string) {
    if (!this.config.demoInbox) throw new NotFoundException();
    const id = this.idFrom(token);
    return this.db.query(
      `select subject, text_body as "text", html_body as "html", created_at as "sentAt", sent_at is not null as delivered
         from outbox_emails o
        where o.booking_id = $1
          -- Only what the customer received: team notifications name staff and stay private.
          and lower(o.to_email) = (select lower(c.email) from bookings b join customers c on c.id = b.customer_id where b.id = $1)
        order by o.created_at desc limit 20`,
      [id],
    );
  }

  private idFrom(token: string): string {
    const id = verifyManageToken(token, this.config.appSecret);
    if (!id) throw new NotFoundException('Booking not found');
    return id;
  }
}
