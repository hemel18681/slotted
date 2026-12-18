'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/api';
import { Brand } from '@/components/brand';
import { ErrorNote, Field, fieldError, useAction } from '@/components/ui';

/** Where invite and reset emails land. Choosing a password also signs you in. */
function SetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const action = useAction();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await action.run(() => api('/auth/set-password', { body: { token, password } }))) router.replace('/dashboard');
  }

  return (
    <form className="auth-card" onSubmit={submit}>
      <Brand />
      <h1 style={{ fontSize: '1.6rem' }}>Choose a password</h1>
      {!token && <div className="notice notice-bad">This link is missing its code. Open it again from your email.</div>}
      <ErrorNote error={action.error} />
      <Field label="New password" hint="At least 10 characters." error={fieldError(action.error, 'password')}>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
      </Field>
      <button className="btn" disabled={action.busy || !token}>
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
