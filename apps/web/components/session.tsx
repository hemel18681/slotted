'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import type { Settings, User } from '@/lib/types';
import { PageLoader } from './ui';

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
  const [failed, setFailed] = useState<string>();

  useEffect(() => {
    Promise.all([api<{ user: User }>('/auth/me'), api<Settings>('/admin/settings')])
      .then(([me, s]) => {
        setUser(me.user);
        setSettings(s);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
        else setFailed(e instanceof Error ? e.message : 'Could not load your calendar.');
      });
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) {
    return (
      <div style={{ padding: 40 }}>
        <div className="notice notice-bad" role="alert">
          {failed}{' '}
          <button className="link-btn" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </div>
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
