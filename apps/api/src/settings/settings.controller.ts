import { Body, Controller, Get, Patch } from '@nestjs/common';
import { z } from 'zod';
import { OwnerOnly } from '../common/decorators';
import { emailSchema, optionalText, parse, timezoneSchema } from '../common/validation';
import { SettingsService } from './settings.service';

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    tagline: optionalText(140),
    timezone: timezoneSchema,
    email: emailSchema.nullable().or(z.literal('').transform(() => null)),
    phone: optionalText(30),
    address: optionalText(200),
    currency: z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter code like USD'),
    slotIntervalMin: z.number().int().min(5).max(120),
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
}
