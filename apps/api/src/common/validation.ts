import { BadRequestException } from '@nestjs/common';
import { IANAZone } from 'luxon';
import { z, ZodTypeAny } from 'zod';

/** Parses a request body or query with a zod schema and returns a 400 listing every problem. */
export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw new BadRequestException({
      message: 'Some fields need attention',
      fields: Object.fromEntries(result.error.issues.map((i) => [i.path.join('.') || '_', i.message])),
    });
  }
  return result.data;
}

export const uuid = z.string().uuid('Not a valid id');
export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(200, 'Use at most 200 characters');
export const nameSchema = z.string().trim().min(1, 'Required').max(80, 'Use at most 80 characters');
export const phoneSchema = z
  .string()
  .trim()
  .max(30, 'Use at most 30 characters')
  .regex(/^[+()\d\s.-]*$/, 'Use digits, spaces and + ( ) - only')
  .optional()
  .nullable()
  .transform((v) => (v ? v : undefined));
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const instant = z
  .string()
  .datetime({ offset: true, message: 'Use an ISO date and time, such as 2026-03-02T14:00:00Z' })
  .transform((v) => new Date(v));
export const timezoneSchema = z.string().refine((v) => IANAZone.isValidZone(v), 'Not a valid time zone, such as Europe/London');
/** "09:30" to minutes from midnight. "24:00" is allowed as the end of a day. */
export const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-4]):[0-5]\d$/, 'Use HH:MM, 24-hour')
  .transform((v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3)))
  .refine((m) => m <= 1440, 'Latest is 24:00');
export const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #7a2e55');
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
