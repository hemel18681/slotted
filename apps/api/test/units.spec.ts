import { randomUUID } from 'node:crypto';
import { maskEmail } from '../src/bookings/bookings.service';
import { signManageToken, verifyManageToken } from '../src/common/crypto';
import { buildIcs, escapeText, fold } from '../src/mail/ics';
import { formatPrice, formatWhen, reminderEmail } from '../src/mail/templates';

const SECRET = 'test-secret-test-secret-test-secret-123';

describe('manage links', () => {
  it('round-trip, and reject anything changed', () => {
    const id = randomUUID();
    const token = signManageToken(id, SECRET);
    expect(verifyManageToken(token, SECRET)).toBe(id);
    expect(verifyManageToken(token, SECRET + 'x')).toBeNull();
    expect(verifyManageToken(`${randomUUID()}.${token.split('.')[1]}`, SECRET)).toBeNull();
    expect(verifyManageToken(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'), SECRET)).toBeNull();
    expect(verifyManageToken('not-a-token', SECRET)).toBeNull();
    expect(verifyManageToken(`${id}.`, SECRET)).toBeNull();
  });
});

describe('calendar files', () => {
  const base = {
    uid: 'abc@slotted',
    sequence: 2,
    start: new Date('2026-03-02T14:00:00Z'),
    end: new Date('2026-03-02T15:00:00Z'),
    stamp: new Date('2026-03-01T10:00:00Z'),
    summary: 'Haircut at Linden; Street, Studio',
    description: 'Line one\nLine two',
  };

  it('escapes text and uses CRLF line ends', () => {
    expect(escapeText('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
    const ics = buildIcs(base);
    expect(ics).toContain('SUMMARY:Haircut at Linden\\; Street\\, Studio\r\n');
    expect(ics).toContain('DTSTART:20260302T140000Z');
    expect(ics).toContain('SEQUENCE:2');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });

  it('marks cancellations so calendar apps remove the event', () => {
    const ics = buildIcs({ ...base, cancelled: true });
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).not.toContain('VALARM');
  });

  it('folds long lines without splitting a character', () => {
    const folded = fold('DESCRIPTION:' + 'é'.repeat(60));
    const lines = folded.split('\r\n ');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(lines.join('')).toBe('DESCRIPTION:' + 'é'.repeat(60));
  });
});

describe('emails', () => {
  it('give times in the business time zone', () => {
    expect(formatWhen(new Date('2026-03-02T14:00:00Z'), 'America/New_York')).toBe('Monday, March 2 at 9:00 AM EST');
    expect(formatWhen(new Date('2026-03-02T14:00:00Z'), 'Asia/Dhaka')).toMatch(/^Monday, March 2 at 8:00 PM/);
  });

  it('escape names in the HTML version', () => {
    const mail = reminderEmail(
      {
        business: { name: 'Linden', timezone: 'America/New_York', phone: null, address: null, email: null, currency: 'USD' },
        booking: {
          serviceName: 'Haircut',
          staffName: 'Jun',
          startsAt: new Date('2026-03-02T14:00:00Z'),
          endsAt: new Date('2026-03-02T15:00:00Z'),
          priceCents: 5500,
          customerName: '<script>alert(1)</script>',
          customerEmail: 'x@example.com',
          customerPhone: null,
          customerNote: null,
          cancelReason: null,
        },
        manageUrl: 'http://localhost:3000/manage/x',
        dashboardUrl: 'http://localhost:3000/dashboard',
      },
      1440,
    );
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.subject).toMatch(/tomorrow/i);
  });

  it('mask the customer email on the manage page', () => {
    expect(maskEmail('jordan@example.com')).toBe('j***@example.com');
  });
});

describe('fixes from the manual test', () => {
  it('puts the calendar alarm on its own lines', () => {
    const ics = buildIcs({ uid: 'a@slotted', sequence: 0, start: new Date('2026-03-02T14:00:00Z'), end: new Date('2026-03-02T15:00:00Z'), stamp: new Date('2026-03-01T10:00:00Z'), summary: 'Haircut', description: 'x' });
    const lines = ics.split('\r\n');
    for (const l of ['BEGIN:VALARM', 'ACTION:DISPLAY', 'END:VALARM']) expect(lines).toContain(l);
    expect(lines.some((l) => l.startsWith('TRIGGER:'))).toBe(true);
  });

  it('writes whole prices without .00', () => {
    expect(formatPrice(5500, 'USD')).toBe('$55');
    expect(formatPrice(5550, 'USD')).toBe('$55.50');
    expect(formatPrice(null, 'USD')).toBeNull();
  });
});
