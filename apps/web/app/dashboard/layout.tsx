'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { Brand } from '@/components/brand';
import { SessionProvider, useSession } from '@/components/session';
import { useTitle } from '@/components/use-title';

/**
 * Desktop: a dark rail down the left. Phone: a slim top bar with the page name
 * and a Menu button; the same rail slides in as a sheet and closes when you pick a page.
 */
function Shell({ children }: { children: ReactNode }) {
  const { user, settings } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const links = [
    { href: '/dashboard', label: 'Calendar' },
    { href: '/dashboard/team', label: user.role === 'owner' ? 'Team and hours' : 'My hours' },
    ...(user.role === 'owner'
      ? [
          { href: '/dashboard/services', label: 'Services' },
          { href: '/dashboard/settings', label: 'Settings' },
        ]
      : []),
  ];
  const current = links.find((l) => l.href === pathname)?.label ?? settings.name;
  useTitle(current, settings.name);

  // Picking a page closes the menu.
  useEffect(() => setMenuOpen(false), [pathname]);

  // Escape closes it and puts focus back on the Menu button; the page behind does not scroll while it is open.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [menuOpen]);

  return (
    <div className="shell">
      <header className="topbar">
        <Brand name={settings.name} href="/dashboard" />
        <span className="topbar-title">{current}</span>
        <button
          ref={menuButton}
          className="menu-btn"
          aria-expanded={menuOpen}
          aria-controls="dashboard-menu"
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span className="menu-icon" aria-hidden="true" />
          {menuOpen ? 'Close' : 'Menu'}
        </button>
      </header>
      {menuOpen && <div className="scrim rail-scrim" onClick={() => setMenuOpen(false)} />}
      <aside className="rail" id="dashboard-menu" data-open={menuOpen}>
        <Brand name={settings.name} href="/dashboard" />
        <nav aria-label="Dashboard">
          {links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={pathname === l.href ? 'page' : undefined}>
              {l.label}
            </Link>
          ))}
          <a href="/" target="_blank" rel="noreferrer">
            Booking page
          </a>
        </nav>
        <div className="rail-foot">
          <span>
            {user.name}, {user.role === 'owner' ? 'owner' : 'team'}
          </span>
          <button
            onClick={async () => {
              await api('/auth/sign-out', { method: 'POST' }).catch(() => undefined);
              router.replace('/sign-in');
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <Shell>{children}</Shell>
    </SessionProvider>
  );
}
