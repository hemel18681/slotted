import type { Metadata } from 'next';
import Link from 'next/link';
import { Brand } from '@/components/brand';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main className="state-page">
      <Brand />
      <div className="state-card">
        <span className="state-slot" aria-hidden="true" />
        <h1>This page isn&apos;t here</h1>
        <p className="muted">The link may be old or have a typo. If you were changing a booking, open the link in your confirmation email again.</p>
        <div className="row">
          <Link className="btn" href="/">
            Book a visit
          </Link>
          <Link className="btn btn-quiet" href="/sign-in">
            Team sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
