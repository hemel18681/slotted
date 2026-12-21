/** Thrown for any non-2xx answer. `fields` holds per-field messages for a 400. */
export class ApiError extends Error {
  readonly status: number;
  readonly fields: Record<string, string>;
  readonly code?: string;

  constructor(status: number, message: string, fields: Record<string, string> = {}, code?: string) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.code = code;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/**
 * Calls the API through this app's /api proxy. Mutations always send JSON: the API
 * refuses anything else, which is what keeps forms on other sites from posting here.
 */
export async function api<T>(path: string, init: { method?: Method; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: method === 'GET' ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(init.body ?? {}),
      cache: 'no-store',
    });
  } catch {
    // Offline, or the server can't be reached at all.
    throw new ApiError(0, defaultMessage(0), {}, 'offline');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? safeJson(text) : undefined;
  if (!res.ok) throw toApiError(res.status, data);
  return data as T;
}

export function toApiError(status: number, data: unknown): ApiError {
  const d = (data ?? {}) as { message?: unknown; fields?: Record<string, string>; error?: unknown };
  // The API marks a lost race for a time with error "slot_taken"; say it the same way everywhere.
  if (status === 409 && d.error === 'slot_taken') return new ApiError(status, defaultMessage(409), {}, 'slot_taken');
  // Server faults and rate limits never show their raw text ("Internal Server Error", "ThrottlerException").
  const raw = status >= 500 || (status === 429 && d.error !== 'locked') ? '' : d.message;
  let message = Array.isArray(raw) ? raw.join(' ') : typeof raw === 'string' ? raw : '';
  if (!message) message = defaultMessage(status);
  const fields = d.fields ?? {};
  return new ApiError(status, message, fields, status >= 500 ? 'server' : typeof d.error === 'string' ? d.error : undefined);
}

export function defaultMessage(status: number): string {
  if (status === 0) return "We can't reach the booking system right now. Check your connection and try again.";
  if (status === 401) return 'Please sign in again.';
  if (status === 403) return "You don't have permission to do that.";
  if (status === 404) return "We couldn't find that.";
  if (status === 409) return 'That time was just taken. Pick another one.';
  if (status === 429) return 'Too many tries. Wait a minute and try again.';
  if (status >= 500) return "Something went wrong on our side. It isn't you: try again in a moment.";
  return "That didn't work. Check the form and try again.";
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 200) };
  }
}
