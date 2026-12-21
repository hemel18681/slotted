import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../common/request';
import type { SessionUser } from '../common/request';
import { emailSchema, instant, nameSchema, optionalText, parse, phoneSchema, uuid } from '../common/validation';
import { BookingsService } from './bookings.service';

const MAX_RANGE_MS = 62 * 24 * 3600_000;

const listQuery = z
  .object({
    from: instant,
    to: instant,
    staffId: uuid.optional(),
    status: z.enum(['confirmed', 'cancelled', 'completed', 'no_show']).optional(),
  })
  .refine((q) => q.to > q.from, { message: 'End after the start', path: ['to'] })
  .refine((q) => q.to.getTime() - q.from.getTime() <= MAX_RANGE_MS, { message: 'Ask for 62 days at most', path: ['to'] });

/** A booking taken by staff, for example over the phone. Minimum notice doesn't apply. */
const staffBooking = z.object({
  serviceId: uuid,
  staffId: z.union([uuid, z.literal('any')]).default('any'),
  start: instant,
  // Email is optional here: a phone or walk-in customer may not give one. Then no customer emails go out.
  customer: z.object({
    name: nameSchema,
    email: emailSchema.nullable().optional().or(z.literal('').transform(() => null)),
    phone: phoneSchema,
  }),
  note: optionalText(500),
});

const patchBooking = z.union([
  z.object({ status: z.literal('cancelled'), reason: optionalText(300), emailCustomer: z.boolean().default(true) }).strict(),
  z.object({ status: z.enum(['completed', 'no_show', 'confirmed']) }).strict(),
]);

const rescheduleBody = z.object({ start: instant, staffId: z.union([uuid, z.literal('any')]).optional() });

@Controller('admin')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get('bookings')
  list(@Query() query: unknown, @CurrentUser() user: SessionUser) {
    return this.bookings.list(parse(listQuery, query), user);
  }

  @Get('bookings/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: SessionUser) {
    return this.bookings.detail(id, user);
  }

  @Post('bookings')
  async create(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const input = parse(staffBooking, body);
    // Staff book for themselves unless they are the owner.
    if (user.role !== 'owner' && input.staffId !== user.id && input.staffId !== 'any') {
      throw new BadRequestException('You can only add bookings to your own calendar');
    }
    const staffId = user.role !== 'owner' ? user.id : input.staffId === 'any' ? undefined : input.staffId;
    const { id } = await this.bookings.create({ ...input, staffId }, { kind: 'staff', user });
    return this.bookings.detail(id, user);
  }

  @Patch('bookings/:id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const patch = parse(patchBooking, body);
    if (patch.status === 'cancelled') {
      await this.bookings.cancel(id, 'reason' in patch ? patch.reason : null, { kind: 'staff', user }, 'emailCustomer' in patch ? patch.emailCustomer : true);
    }
    else await this.bookings.setOutcome(id, patch.status, user);
    return this.bookings.detail(id, user);
  }

  @HttpCode(200)
  @Post('bookings/:id/reschedule')
  async reschedule(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const input = parse(rescheduleBody, body);
    const staffId = user.role !== 'owner' ? user.id : input.staffId;
    await this.bookings.reschedule(id, { start: input.start, staffId }, { kind: 'staff', user });
    return this.bookings.detail(id, user);
  }

  @Get('summary')
  summary(@Query() query: unknown, @CurrentUser() user: SessionUser) {
    const q = parse(listQuery, query);
    return this.bookings.summary(q.from, q.to, user);
  }
}
