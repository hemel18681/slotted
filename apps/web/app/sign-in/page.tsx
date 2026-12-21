'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/api';
import { Brand } from '@/components/brand';
import { ErrorNote, Field, PasswordInput, useAction } from '@/components/ui';

function SignInForm() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => api('/auth/sign-in', { body: { email, password } }));
    // Only follow a path inside this app.
    if (ok) router.replace(next && next.startsWith('/dashboard') ? next : '/dashboard');
  }

  return (
    <form className="auth-card" onSubmit={submit}>
      <Brand />
      <div>
        <h1 style={{ fontSize: '1.6rem' }}>Sign in to your calendar</h1>
        <p className="muted" style={{ marginTop: 4 }}>
          For the business and its team. Customers don&apos;t need an account.
        </p>
      </div>
      <ErrorNote error={action.error} />
      <Field label="Email">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
      </Field>
      <Field label="Password">
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </Field>
      <button className="btn" disabled={action.busy}>
        {action.busy ? 'Signing in…' : 'Sign in'}
      </button>
      <div className="auth-foot small">
        <Link href="/forgot-password">Forgot your password?</Link>
        <Link href="/">Go to the booking page</Link>
      </div>
      {process.env.NEXT_PUBLIC_DEMO_HINT === 'true' && (
        <p className="demo-hint">Demo: owner@slotted.dev with the password slotted-demo-1</p>
      )}
    </form>
  );
}

export default function SignInPage() {
  return (
    <main className="auth">
      <Suspense>
        <SignInForm />
      </Suspense>
    </main>
  );
}
