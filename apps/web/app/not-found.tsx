import type { Metadata } from 'next';
import Link from 'next/link';
import { Brand } from '@/components/brand';
import { businessBrand } from '@/lib/business-server';

// Customers are the ones who meet a broken link, so the page carries the business's name
// and points back to booking. The team signs in from /sign-in as usual.
export async function generateMetadata(): Promise<Metadata> {
  const { name } = await businessBrand();
  return { title: { absolute: `Page not found | ${name}` } };
}

export default async function NotFound() {
  const { name } = await businessBrand();
  return (
    <main className="state-page">
      <Brand name={name} />
      <div className="state-card">
        <span className="state-slot" aria-hidden="true" />
        <h1>This page isn&apos;t here</h1>
        <p className="muted">The link may be old or have a typo. If you were changing a booking, open the link in your confirmation email again.</p>
        <div className="row">
          <Link className="btn" href="/">
            Book a visit
          </Link>
        </div>
      </div>
    </main>
  );
}
