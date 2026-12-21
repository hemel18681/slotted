'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import type { Settings, User } from '@/lib/types';
import { Brand } from './brand';
import { LoadError, PageLoader } from './ui';

interface Session {
  user: User;
  settings: Settings;
  setSettings: (s: Settings) => void;
}

const SessionContext = createContext<Session | null>(null);

/** Loads the signed-in person and the business settings once for every dashboard screen. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User>();
  const [settings, setSettings] = useState<Settings>();
  const [failed, setFailed] = useState<unknown>();

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const toSignIn = () => router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
    // Ask who is signed in first (never a 401), and only load settings for someone who is.
    api<{ user: User | null }>('/auth/session')
      .then(async ({ user: me }) => {
        if (!live) return;
        if (!me) return toSignIn();
        const s = await api<Settings>('/admin/settings');
        if (!live) return;
        setUser(me);
        setSettings(s);
        setFailed(undefined);
      })
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 401) toSignIn();
        else setFailed(e);
      });
    return () => {
      live = false;
    };
    // Only on first load and on Try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  if (failed) {
    return (
      <main className="state-page">
        <Brand />
        <LoadError error={failed} onRetry={() => setAttempt((n) => n + 1)} title="We can't open your calendar right now" />
      </main>
    );
  }
  if (!user || !settings) {
    return <PageLoader label="Opening your calendar" />;
  }
  return <SessionContext.Provider value={{ user, settings, setSettings }}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession must be used inside SessionProvider');
  return s;
}
