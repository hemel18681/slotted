import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * The small things that make the app feel finished: an icon in the tab, a real 404,
 * loaders that move only for people who allow motion, and a step trail that gives way on phones.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../app/globals.css');

test('the app ships a favicon, a home-screen icon, a 404 page and error pages', () => {
  for (const f of ['icon.svg', 'apple-icon.tsx', 'not-found.tsx', 'error.tsx', 'global-error.tsx']) {
    assert.ok(existsSync(new URL(`../app/${f}`, import.meta.url)), `app/${f} exists`);
  }
  const icon = read('../app/icon.svg');
  assert.match(icon, /#7A2E55/i, 'favicon uses the berry tile');
  assert.match(icon, /#F2B84B/i, 'favicon uses the marigold slot');
});

test('tab titles use a plain bar between page and site, never a middle dot', () => {
  const layout = read('../app/layout.tsx');
  assert.match(layout, /template: '%s \| Slotted'/);
  assert.doesNotMatch(layout, /·/);
});

test('loaders only animate inside the reduced-motion guard', () => {
  const guard = css.indexOf('@media (prefers-reduced-motion: no-preference)');
  assert.ok(guard > 0);
  for (const name of ['spin', 'fill-slot']) {
    const at = css.indexOf(`animation: ${name}`);
    assert.ok(at > guard, `${name} animation sits inside the motion guard`);
  }
  assert.match(css, /\.spinner \{[^}]*border-top-color: var\(--berry\)/);
});

test('phones swap the step trail for "Step N of M"', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 860px) {'));
  assert.match(phone.slice(0, 200), /\.trail \{ display: none; \}/);
  assert.match(phone.slice(0, 200), /\.step-of \{ display: block; \}/);
});
