'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/api';
import { Brand } from '@/components/brand';
import { ErrorNote, Field, fieldError, focusFirstInvalid, PageLoader, PasswordInput, useAction, useLoad } from '@/components/ui';

type LinkCheck = { valid: boolean; kind?: 'invite' | 'reset'; name?: string };

/**
 * Where invite and reset emails land. The link is checked as the page opens, so an old
 * or broken link says so straight away, with a way to get a new one. Choosing a password also signs you in.
 */
function SetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const action = useAction();
  const check = useLoad(
    () => (token ? api<LinkCheck>('/auth/check-link', { body: { token } }) : Promise.resolve<LinkCheck>({ valid: false })),
    [token],
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await action.run(() => api('/auth/set-password', { body: { token, password } }))) router.replace('/dashboard');
    else window.setTimeout(() => focusFirstInvalid(), 0);
  }

  if (!check.data && !check.error) return <PageLoader label="Checking your link" />;

  if (check.data && !check.data.valid) {
    return (
      <div className="auth-card">
        <Brand />
        <h1 style={{ fontSize: '1.6rem' }}>{token ? 'This link has expired' : 'This link is incomplete'}</h1>
        <p className="muted">
          {token
            ? 'Sign-in links work once, and only for a while: 3 days for an invite, 1 hour for a password reset. Ask for a new one and use the newest email.'
            : 'The link is missing its code. Open it again from your email, or ask for a new one.'}
        </p>
        <Link className="btn" href="/forgot-password">
          Send me a new link
        </Link>
        <p className="muted small">New to the team? Ask the owner to send your invite again from Team and hours.</p>
      </div>
    );
  }

  const invite = check.data?.kind === 'invite';
  return (
    <form className="auth-card" onSubmit={submit} noValidate>
      <Brand />
      <div>
        <h1 style={{ fontSize: '1.6rem' }}>{invite ? `Welcome${check.data?.name ? `, ${check.data.name}` : ''}` : 'Choose a new password'}</h1>
        <p className="muted" style={{ marginTop: 4 }}>
          {invite ? 'Choose a password to finish setting up your sign-in.' : 'Your old password stops working once you save this one.'}
        </p>
      </div>
      <ErrorNote error={action.error ?? check.error} known={['password']} />
      <Field label="New password" hint="At least 10 characters." error={fieldError(action.error, 'password')}>
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
      </Field>
      <button className="btn" disabled={action.busy}>
        {action.busy ? 'Saving…' : 'Save and sign in'}
      </button>
    </form>
  );
}

export default function SetPasswordPage() {
  return (
    <main className="auth">
      <Suspense>
        <SetPasswordForm />
      </Suspense>
    </main>
  );
}
