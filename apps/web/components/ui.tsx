'use client';

import { cloneElement, isValidElement, useCallback, useEffect, useId, useState } from 'react';
import { ApiError } from '@/lib/api';
import { initials } from '@/lib/format';
import type { BookingStatus } from '@/lib/types';

const FIELD_LABELS: Record<string, string> = {
  currency: 'Currency',
  timezone: 'Time zone',
  slotIntervalMin: 'Start times every',
  token: 'Link',
  email: 'Email',
  phone: 'Phone',
  name: 'Name',
  start: 'Time',
  end: 'End time',
};

/** Turns an API field path like "hours.2.end" into words people know. */
export function fieldLabel(key: string): string {
  const hour = /^hours\.(\d+)\.(start|end)$/.exec(key);
  if (hour) return `Hours row ${Number(hour[1]) + 1}`;
  const last = key.split('.').at(-1) ?? key;
  return FIELD_LABELS[last] ?? FIELD_LABELS[key] ?? last.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

/**
 * The form's error. `known` lists the fields that show their own error next to the input;
 * any other field error is listed here, so "Some fields need attention" never stands alone.
 */
export function ErrorNote({ error, known }: { error: unknown; known?: string[] }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : String(error);
  const fields = error instanceof ApiError ? error.fields : {};
  const shown = new Set(known ?? []);
  const extra = Object.entries(fields).filter(([k]) => !shown.has(k) && !shown.has(k.split('.')[0]));
  return (
    <div className="notice notice-bad" role="alert">
      {/fields need attention/i.test(message) ? (extra.length ? null : 'Check the marked fields below.') : message}
      {extra.length > 0 && (
        <ul className="notice-list">
          {extra.map(([k, v]) => (
            <li key={k}>
              <strong>{fieldLabel(k)}:</strong> {v}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function fieldError(error: unknown, field: string): string | undefined {
  return error instanceof ApiError ? error.fields[field] : undefined;
}

/** Inline loader: a small spinning ring and what is loading. */
export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <p className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}…
    </p>
  );
}

/** Full-page loader: the logo with its slot filling, centred, while a whole page opens. */
export function PageLoader({ label }: { label: string }) {
  return (
    <div className="page-loader" role="status">
      <span className="brand-mark brand-mark-lg loader-mark" aria-hidden="true" />
      <span>{label}…</span>
    </div>
  );
}

/** What a list shows when it has nothing in it yet, with the one action that fills it. */
export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden="true" />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <span className="avatar" style={{ background: color }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

const STATUS_LABEL: Record<BookingStatus, string> = {
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  completed: 'Completed',
  no_show: 'No-show',
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

/**
 * A labelled input with its hint and error under it. The hint and error are linked to the
 * input (aria-describedby) and the input is marked invalid, so screen readers read them.
 */
export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const hintId = hint && !error ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
  const inputId = `${id}-input`;
  const control = isValidElement<Record<string, unknown>>(children)
    ? cloneElement(children, { id: inputId, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })
    : children;
  // A div with a label pointing at the input, so extra controls beside it (like Show password) keep their own names.
  return (
    <div className={className ? `field ${className}` : 'field'}>
      <label htmlFor={inputId} className="field-label">
        {label}
      </label>
      {control}
      {hintId && <small id={hintId}>{hint}</small>}
      {errId && (
        <span className="err" id={errId}>
          {error}
        </span>
      )}
    </div>
  );
}

/** After a failed save, moves focus to the first field marked invalid. */
export function focusFirstInvalid(root: ParentNode | null = typeof document === 'undefined' ? null : document) {
  const el = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  el?.focus();
}

/** Loads data once and on demand. `reload` keeps the old data on screen while it refetches. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    try {
      setData(await run());
      setError(undefined);
    } catch (e) {
      setError(e);
    }
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload, setData };
}

/** Runs an action, tracking whether it is in flight and its last error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

/**
 * A whole page that couldn't load: says so in plain words, offers Try again, and never shows
 * the server's raw text. Customers also get the business phone when it is known.
 */
export function LoadError({
  error,
  onRetry,
  title = "We can't load this right now",
  phone,
}: {
  error: unknown;
  onRetry: () => void | Promise<void>;
  title?: string;
  phone?: string | null;
}) {
  const [trying, setTrying] = useState(false);
  const notFound = error instanceof ApiError && error.status === 404;
  const message = error instanceof ApiError && error.status !== 400 ? error.message : "Something went wrong on our side. It isn't you: try again in a moment.";
  return (
    <div className="state-card" role="alert">
      <span className="state-slot state-slot-bad" aria-hidden="true" />
      <h1>{title}</h1>
      <p className="muted">{notFound ? "We couldn't find that." : message}</p>
      {phone && (
        <p className="muted">
          To book or change a visit now, call <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>.
        </p>
      )}
      <button
        className="btn"
        disabled={trying}
        onClick={async () => {
          setTrying(true);
          try {
            await onRetry();
          } finally {
            setTrying(false);
          }
        }}
      >
        {trying ? 'Trying…' : 'Try again'}
      </button>
    </div>
  );
}

/** A phone number as a tap-to-call link. */
export function PhoneLink({ phone }: { phone: string }) {
  return <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>;
}

/** A password box with a Show button, so people can check what they typed. */
export function PasswordInput({ value, onChange, autoComplete, id, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { value: string }) {
  const [show, setShow] = useState(false);
  return (
    <span className="password-box">
      <input {...rest} id={id} type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} />
      <button type="button" className="password-toggle" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? 'Hide' : 'Show'}
      </button>
    </span>
  );
}

/** Shown to team members who open an owner-only page by its address. */
export function OwnerOnly({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{title}</h1>
        </div>
      </header>
      <EmptyState title="Only the owner can change this">{children}</EmptyState>
    </>
  );
}
