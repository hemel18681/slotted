const apiOrigin = (process.env.API_ORIGIN ?? 'http://localhost:3001').replace(/\/$/, '');

export interface BusinessBrand {
  name: string;
  tagline: string | null;
}

/**
 * The business name for server-rendered titles, link previews and the 404 page, so customers
 * see the studio's name and not the product's. Falls back to "Slotted" when the API can't be reached.
 */
export async function businessBrand(): Promise<BusinessBrand> {
  try {
    const res = await fetch(`${apiOrigin}/api/public/business`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(String(res.status));
    const b = (await res.json()) as { name?: string; tagline?: string | null };
    return { name: b.name?.trim() || 'Slotted', tagline: b.tagline ?? null };
  } catch {
    return { name: 'Slotted', tagline: null };
  }
}
