import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { businessBrand } from '@/lib/business-server';
import { SITE_URL, jsonLd } from '@/lib/seo';
import './globals.css';

/** Customers share the booking page, so titles and link previews carry the business's own name. */
export async function generateMetadata(): Promise<Metadata> {
  const { name, tagline } = await businessBrand();
  const description = tagline ? `${tagline} Book online: pick a service, a person and a time.` : 'Book online: pick a service, a person and a time. Confirmation and reminders by email.';
  return {
    // Link previews need full addresses for the preview image.
    metadataBase: new URL(SITE_URL),
    // './' gives every page its own address as the canonical one.
    alternates: { canonical: './' },
    title: { default: `Book a visit | ${name}`, template: '%s | Slotted' },
    description,
    applicationName: name,
    manifest: '/manifest.webmanifest',
    openGraph: { type: 'website', url: './', locale: 'en_US', siteName: name, title: `Book a visit at ${name}`, description },
    twitter: { card: 'summary_large_image', title: `Book a visit at ${name}`, description },
  };
}

export const viewport: Viewport = { themeColor: '#20262A' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..700&family=Figtree:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd()) }} />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
