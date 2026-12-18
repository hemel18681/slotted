/** Tab titles read "What you're doing | Where", so a row of tabs stays easy to scan. */
export const PRODUCT = 'Slotted';

export function tabTitle(page: string, site: string = PRODUCT): string {
  const p = page.trim();
  const s = site.trim() || PRODUCT;
  return p ? `${p} | ${s}` : s;
}
