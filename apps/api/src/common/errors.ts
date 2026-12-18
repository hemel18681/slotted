import { ConflictException } from '@nestjs/common';

/** 409 with a code the web app can react to (show other times, show the phone number). */
export class SlotTakenException extends ConflictException {
  constructor(message = 'That time was just taken. Pick another one.') {
    super({ statusCode: 409, error: 'slot_taken', message });
  }
}

export class TooLateToChangeException extends ConflictException {
  constructor(message: string) {
    super({ statusCode: 409, error: 'too_late', message });
  }
}

/** Postgres exclusion_violation: the no-overlap constraint refused a booking. */
export function isOverlapError(err: unknown): boolean {
  const e = err as { code?: string; constraint?: string; message?: string };
  return e?.code === '23P01' || (typeof e?.message === 'string' && e.message.includes('bookings_no_overlap'));
}
