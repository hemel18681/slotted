/** What search engines are told about the booking site. */

/**
 * The one public address: APP_URL (slotted-booking-demo.vercel.app on the demo). Vercel's
 * per-deployment address is only a fallback for copies that don't set APP_URL.
 */
export const SITE_URL = (process.env.APP_URL ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000')).replace(/\/$/, '');

/** Pages that stay out of search: sign-in, password, the dashboard and customers' own booking links. */
export const PRIVATE_PATHS = ['/sign-in', '/forgot-password', '/set-password', '/dashboard', '/dashboard/:path*', '/manage/:path*'];

export const REPO_URL = 'https://github.com/hemel18681/slotted';
export const AUTHOR = { name: 'Asif Uddin Ahmed Hemel', url: 'https://hemel18681.netlify.app', github: 'https://github.com/hemel18681' };

/** Structured data for the booking software itself (the business on the demo is made up). */
export function jsonLd() {
  const author = { '@type': 'Person', name: AUTHOR.name, url: AUTHOR.url, sameAs: [AUTHOR.github] };
  const description =
    'Slotted is online booking for salons, clinics, tutors and studios: customers pick a service, a person and a free time, get a confirmation and reminders by email, and change or cancel through a link. The team works from a calendar dashboard, with no double bookings.';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${SITE_URL}/#app`,
        name: 'Slotted',
        url: SITE_URL,
        description,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        author,
        sameAs: [REPO_URL],
      },
      {
        '@type': 'SoftwareSourceCode',
        name: 'Slotted source code',
        codeRepository: REPO_URL,
        programmingLanguage: ['TypeScript', 'NestJS', 'Next.js'],
        runtimePlatform: 'Node.js',
        license: 'https://opensource.org/licenses/MIT',
        author,
      },
    ],
  };
}
