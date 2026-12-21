import { DateTime } from 'luxon';

/**
 * Plain, short emails that read well on a phone. Each has a text and an HTML
 * version; the HTML is a single column with inline styles, which every client
 * shows the same way. All times are in the business's time zone, labelled.
 */

export interface MailContent {
  subject: string;
  text: string;
  html: string;
}

export interface BookingMailData {
  business: { name: string; timezone: string; phone: string | null; address: string | null; email: string | null; currency: string };
  booking: {
    serviceName: string;
    staffName: string;
    startsAt: Date;
    endsAt: Date;
    priceCents: number | null;
    customerName: string;
    customerEmail: string | null;
    customerPhone: string | null;
    customerNote: string | null;
    cancelReason: string | null;
  };
  manageUrl: string;
  dashboardUrl: string;
  previousStartsAt?: Date;
  /** Who cancelled, for the cancellation email's wording. */
  cancelledBy?: 'customer' | 'business';
}

export function escapeHtml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function formatWhen(d: Date, timezone: string): string {
  return DateTime.fromJSDate(d, { zone: timezone }).setLocale('en-US').toFormat("cccc, LLLL d 'at' h:mm a ZZZZ");
}

export function formatPrice(cents: number | null, currency: string): string | null {
  if (cents === null) return null;
  // Whole amounts without cents, as the booking page shows them: $140, $55.50.
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

function firstName(full: string) {
  return full.trim().split(/\s+/)[0] ?? full;
}

interface Section {
  greeting: string;
  lead: string;
  rows: [string, string | null][];
  button?: { label: string; url: string };
  footer: string;
}

function render(businessName: string, s: Section): { text: string; html: string } {
  const rows = s.rows.filter((r): r is [string, string] => Boolean(r[1]));
  const text = [
    s.greeting,
    '',
    s.lead,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(s.button ? ['', `${s.button.label}: ${s.button.url}`] : []),
    '',
    s.footer,
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#f1f2ee;font-family:Helvetica,Arial,sans-serif;color:#20262a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fbfbf9;border:1px solid #d5d9d2;border-radius:16px">
<tr><td style="padding:24px 28px 8px;font-size:17px;color:#20262a;font-weight:bold"><span style="display:inline-block;box-sizing:border-box;width:20px;height:20px;padding:12px 5px 0;border-radius:5px;background:#7a2e55;vertical-align:-4px;margin-right:8px"><span style="display:block;height:3px;border-radius:2px;background:#f2b84b"></span></span>${escapeHtml(businessName)}</td></tr>
<tr><td style="padding:8px 28px;font-size:16px;line-height:1.5">${escapeHtml(s.greeting)}<br><br>${escapeHtml(s.lead)}</td></tr>
<tr><td style="padding:8px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.5">
${rows.map(([k, v]) => `<tr><td style="padding:6px 0;color:#5a6266;width:110px;vertical-align:top">${escapeHtml(k)}</td><td style="padding:6px 0;font-weight:bold">${escapeHtml(v)}</td></tr>`).join('\n')}
</table></td></tr>
${s.button ? `<tr><td style="padding:16px 28px"><a href="${escapeHtml(s.button.url)}" style="display:inline-block;background:#7a2e55;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:bold">${escapeHtml(s.button.label)}</a></td></tr>` : ''}
<tr><td style="padding:8px 28px 24px;font-size:13px;color:#5a6266;line-height:1.5">${escapeHtml(s.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

function visitRows(d: BookingMailData): [string, string | null][] {
  return [
    ['What', d.booking.serviceName],
    ['When', formatWhen(d.booking.startsAt, d.business.timezone)],
    ['With', d.booking.staffName],
    ['Where', d.business.address],
    ['Price', formatPrice(d.booking.priceCents, d.business.currency)],
  ];
}

function contactLine(d: BookingMailData): string {
  const ways = [d.business.phone, d.business.email].filter(Boolean).join(' or ');
  return ways ? `Questions? Reach ${d.business.name} at ${ways}.` : `Sent by ${d.business.name}.`;
}

export function confirmationEmail(d: BookingMailData): MailContent {
  return {
    subject: `Booked: ${d.booking.serviceName}, ${formatWhen(d.booking.startsAt, d.business.timezone)}`,
    ...render(d.business.name, {
      greeting: `Hi ${firstName(d.booking.customerName)},`,
      lead: "You're booked. The calendar file attached adds it to your calendar.",
      rows: visitRows(d),
      button: { label: 'Change or cancel', url: d.manageUrl },
      footer: contactLine(d),
    }),
  };
}

export function reminderEmail(d: BookingMailData, offsetMin: number): MailContent {
  const soon = offsetMin <= 180 ? 'soon' : offsetMin <= 1500 ? 'tomorrow' : 'coming up';
  return {
    subject: `Reminder: ${d.booking.serviceName} ${soon === 'coming up' ? 'is coming up' : soon}`,
    ...render(d.business.name, {
      greeting: `Hi ${firstName(d.booking.customerName)},`,
      lead: `A reminder of your visit ${soon === 'coming up' ? 'coming up' : soon}.`,
      rows: visitRows(d),
      button: { label: 'Change or cancel', url: d.manageUrl },
      footer: contactLine(d),
    }),
  };
}

export function rescheduledEmail(d: BookingMailData): MailContent {
  return {
    subject: `Moved: ${d.booking.serviceName}, now ${formatWhen(d.booking.startsAt, d.business.timezone)}`,
    ...render(d.business.name, {
      greeting: `Hi ${firstName(d.booking.customerName)},`,
      lead: `Your visit has a new time. The attached calendar file updates the event you already have.`,
      rows: [...visitRows(d), ['Was', d.previousStartsAt ? formatWhen(d.previousStartsAt, d.business.timezone) : null]],
      button: { label: 'Change or cancel', url: d.manageUrl },
      footer: contactLine(d),
    }),
  };
}

export function cancelledEmail(d: BookingMailData): MailContent {
  return {
    subject: `Cancelled: ${d.booking.serviceName}, ${formatWhen(d.booking.startsAt, d.business.timezone)}`,
    ...render(d.business.name, {
      greeting: `Hi ${firstName(d.booking.customerName)},`,
      lead:
        d.cancelledBy === 'business'
          ? `${d.business.name} cancelled this visit. We're sorry for the change.`
          : 'Your visit is cancelled. Nothing else to do.',
      rows: [...visitRows(d), ['Reason', d.booking.cancelReason]],
      button: { label: 'Book another time', url: d.manageUrl.replace(/\/manage\/.*/, '/') },
      footer: contactLine(d),
    }),
  };
}

export function staffNewEmail(d: BookingMailData, to: string = d.booking.staffName): MailContent {
  return {
    subject: `New booking: ${d.booking.customerName}, ${formatWhen(d.booking.startsAt, d.business.timezone)}`,
    ...render(d.business.name, {
      greeting: `Hi ${firstName(to)},`,
      lead: 'A new visit is on your calendar.',
      rows: [
        ['What', d.booking.serviceName],
        ['When', formatWhen(d.booking.startsAt, d.business.timezone)],
        ['Customer', d.booking.customerName],
        ['Email', d.booking.customerEmail],
        ['Phone', d.booking.customerPhone],
        ['Note', d.booking.customerNote],
      ],
      button: { label: 'Open the calendar', url: d.dashboardUrl },
      footer: 'You get this because you are on the team at ' + d.business.name + '.',
    }),
  };
}

export function staffCancelledEmail(d: BookingMailData, to: string = d.booking.staffName): MailContent {
  return {
    subject: `Cancelled: ${d.booking.customerName}, ${formatWhen(d.booking.startsAt, d.business.timezone)}`,
    ...render(d.business.name, {
      greeting: `Hi ${firstName(to)},`,
      lead: 'This visit was cancelled, and the time is free again.',
      rows: [
        ['What', d.booking.serviceName],
        ['When', formatWhen(d.booking.startsAt, d.business.timezone)],
        ['Customer', d.booking.customerName],
        ['Reason', d.booking.cancelReason],
      ],
      button: { label: 'Open the calendar', url: d.dashboardUrl },
      footer: 'You get this because you are on the team at ' + d.business.name + '.',
    }),
  };
}

/** To the team member: the visit has a new time, or (away) it went to someone else. */
export function staffMovedEmail(d: BookingMailData, to: string, away: boolean): MailContent {
  const when = formatWhen(d.booking.startsAt, d.business.timezone);
  const was = d.previousStartsAt ? formatWhen(d.previousStartsAt, d.business.timezone) : null;
  return {
    subject: away ? `Moved to ${d.booking.staffName}: ${d.booking.customerName}` : `Moved: ${d.booking.customerName}, now ${when}`,
    ...render(d.business.name, {
      greeting: `Hi ${firstName(to)},`,
      lead: away
        ? `This visit is now with ${d.booking.staffName}, so the time is free on your calendar.`
        : 'This visit has a new time on your calendar.',
      rows: [
        ['What', d.booking.serviceName],
        [away ? 'Was' : 'Now', away ? was : when],
        [away ? 'Now' : 'Was', away ? `${when} with ${d.booking.staffName}` : was],
        ['Customer', d.booking.customerName],
      ],
      button: { label: 'Open the calendar', url: d.dashboardUrl },
      footer: 'You get this because you are on the team at ' + d.business.name + '.',
    }),
  };
}

export function passwordLinkEmail(p: { kind: 'invite' | 'reset'; name: string; business: string; link: string }): MailContent {
  const invite = p.kind === 'invite';
  return {
    subject: invite ? `Your sign-in for ${p.business}` : `Reset your ${p.business} password`,
    ...render(p.business, {
      greeting: `Hi ${firstName(p.name)},`,
      lead: invite
        ? `${p.business} uses Slotted for bookings. Choose a password to see your schedule. The link works for 3 days.`
        : 'Choose a new password with the button below. The link works for 1 hour. If you didn\'t ask for this, ignore this email.',
      rows: [],
      button: { label: invite ? 'Choose a password' : 'Reset password', url: p.link },
      footer: 'This link works once.',
    }),
  };
}
