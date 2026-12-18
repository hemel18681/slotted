'use client';

import { useEffect } from 'react';
import { Brand } from '@/components/brand';
import { tabTitle } from '@/lib/title';

/** Shown when a page throws while rendering. Nothing the person typed is lost by trying again. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    document.title = tabTitle('Something went wrong');
    console.error(error);
  }, [error]);
  return (
    <main className="state-page">
      <Brand />
      <div className="state-card">
        <span className="state-slot state-slot-bad" aria-hidden="true" />
        <h1>This page didn&apos;t load</h1>
        <p className="muted">Something broke on our side while opening it. Try again, and if it keeps happening, come back in a few minutes.</p>
        {error.digest && <p className="muted small">Reference {error.digest}</p>}
        <div className="row">
          <button className="btn" onClick={reset}>
            Try again
          </button>
          <a className="btn btn-quiet" href="/">
            Go to the booking page
          </a>
        </div>
      </div>
    </main>
  );
}
