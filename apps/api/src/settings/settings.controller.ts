import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { OwnerOnly } from '../common/decorators';
import { emailSchema, isoDate, optionalText, parse, timeOfDay, timezoneSchema } from '../common/validation';
import { SettingsService } from './settings.service';

const SLOT_STEPS = [5, 10, 15, 20, 30, 45, 60];
const KNOWN_CURRENCIES = new Set<string>(
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : ['USD', 'EUR', 'GBP', 'BDT', 'INR', 'CAD', 'AUD'],
);

const hoursSchema = z.object({
  hours: z
    .array(
      z
        .object({ weekday: z.number().int().min(1).max(7), start: timeOfDay, end: timeOfDay })
        .refine((h) => h.end > h.start, { message: 'End after the start', path: ['end'] })
        .transform((h) => ({ weekday: h.weekday, startMin: h.start, endMin: h.end })),
    )
    .max(28),
});

const closedSchema = z
  .object({ startsOn: isoDate, endsOn: isoDate, reason: optionalText(80) })
  .refine((c) => c.endsOn >= c.startsOn, { message: 'End on or after the first day', path: ['endsOn'] });

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    tagline: optionalText(140),
    timezone: timezoneSchema,
    email: emailSchema.nullable().or(z.literal('').transform(() => null)),
    phone: optionalText(30),
    address: optionalText(200),
    currency: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z]{3}$/.test(v) && KNOWN_CURRENCIES.has(v), 'Use a currency code, like USD, EUR or BDT'),
    slotIntervalMin: z
      .number()
      .int()
      .refine((v) => SLOT_STEPS.includes(v), 'Pick 5, 10, 15, 20, 30, 45 or 60 minutes'),
    minNoticeMin: z.number().int().min(0).max(20160),
    maxAdvanceDays: z.number().int().min(1).max(365),
    cancelCutoffMin: z.number().int().min(0).max(20160),
    reminderOffsetsMin: z
      .array(z.number().int().min(15).max(10080))
      .max(3, 'Up to 3 reminders')
      .transform((a) => [...new Set(a)].sort((x, y) => y - x)),
  })
  .partial()
  .strict();

@Controller('admin/settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get() {
    return this.settings.get();
  }

  @OwnerOnly()
  @Patch()
  update(@Body() body: unknown) {
    return this.settings.update(parse(patchSchema, body));
  }

  @Get('hours')
  hours() {
    return this.settings.hours();
  }

  @OwnerOnly()
  @Put('hours')
  setHours(@Body() body: unknown) {
    return this.settings.setHours(parse(hoursSchema, body).hours);
  }

  @Get('closed-dates')
  closed() {
    return this.settings.closedDates();
  }

  @OwnerOnly()
  @Post('closed-dates')
  addClosed(@Body() body: unknown) {
    return this.settings.addClosedDate(parse(closedSchema, body));
  }

  @OwnerOnly()
  @HttpCode(204)
  @Delete('closed-dates/:id')
  removeClosed(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeClosedDate(id);
  }
}
