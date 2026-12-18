'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Brand } from '@/components/brand';
import { ErrorNote, Field, useAction } from '@/components/ui';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const action = useAction();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await action.run(() => api('/auth/forgot-password', { body: { email } }))) setSent(true);
  }

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={submit}>
        <Brand />
        <h1 style={{ fontSize: '1.6rem' }}>Reset your password</h1>
        {sent ? (
          <p>If {email} belongs to a team member, a link to choose a new password is on its way. It works for one hour.</p>
        ) : (
          <>
            <ErrorNote error={action.error} />
            <Field label="Email">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
            </Field>
            <button className="btn" disabled={action.busy}>
              {action.busy ? 'Sending…' : 'Send reset link'}
            </button>
          </>
        )}
        <Link href="/sign-in" className="small">
          Back to sign in
        </Link>
      </form>
    </main>
  );
}
