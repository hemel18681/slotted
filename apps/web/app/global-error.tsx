'use client';

/** Last resort when the root layout itself fails, so it brings its own html and plain styles. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#F1F2EE', color: '#20262A' }}>
        <title>Something went wrong | Slotted</title>
        <main style={{ maxWidth: 440, margin: '15vh auto', padding: 24, display: 'grid', gap: 14 }}>
          <span style={{ width: 40, height: 40, borderRadius: 10, background: '#7A2E55', position: 'relative', display: 'block' }}>
            <span style={{ position: 'absolute', left: 9, right: 9, bottom: 9, height: 6, borderRadius: 3, background: '#F2B84B' }} />
          </span>
          <h1 style={{ margin: 0, fontSize: 26 }}>Slotted didn&apos;t load</h1>
          <p style={{ margin: 0, color: '#4A5256' }}>Something broke while opening the app. Try again in a moment.</p>
          <button
            onClick={reset}
            style={{ justifySelf: 'start', minHeight: 44, padding: '0 18px', borderRadius: 999, border: 0, background: '#7A2E55', color: '#FBFBF9', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
