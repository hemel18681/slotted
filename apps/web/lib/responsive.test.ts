import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PHONE_MAX_WIDTH } from './calendar.ts';

/**
 * Guards the phone layout against quiet regressions. No browser runs here, so
 * this reads the stylesheet and checks the rules that make the app usable by thumb.
 */
const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

function phoneBlock(): string {
  const start = css.indexOf(`@media (max-width: ${PHONE_MAX_WIDTH}px) {`);
  assert.ok(start >= 0, `the stylesheet has a phone block at ${PHONE_MAX_WIDTH}px, the same width the code switches at`);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error('phone block is not closed');
}

function rule(block: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = block.match(new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `phone rule for ${selector}`);
  return match[1]!;
}

const px = (decl: string, prop: string) => Number(decl.match(new RegExp(`${prop}:\\s*(\\d+)px`))?.[1] ?? NaN);

test('time buttons are at least 48px tall and sit three to a row on phones', () => {
  const phone = phoneBlock();
  assert.ok(px(rule(phone, '.time'), 'min-height') >= 48);
  assert.match(rule(phone, '.time-grid'), /grid-template-columns:\s*repeat\(3, 1fr\)/);
  assert.match(rule(phone, '.days'), /scroll-snap-type:\s*x mandatory/);
});

test('the dashboard swaps its side rail for a top bar and a menu sheet on phones', () => {
  const phone = phoneBlock();
  assert.match(css, /\.topbar\s*\{\s*display:\s*none;/);
  assert.match(rule(phone, '.topbar'), /display:\s*flex/);
  assert.match(rule(phone, '.rail'), /position:\s*fixed/);
  assert.match(rule(phone, '.rail'), /transform:\s*translateX\(-105%\)/);
  assert.match(rule(phone, ".rail[data-open='true']"), /transform:\s*none/);
  assert.ok(px(rule(phone, '.rail nav a'), 'min-height') >= 44);
  assert.ok(px(css.match(/\.menu-btn\s*\{([^}]*)\}/)![1]!, 'min-height') >= 44);
});

test('drawers fill the screen and the booking slip is pinned to the bottom on phones', () => {
  const phone = phoneBlock();
  assert.match(rule(phone, '.drawer'), /width:\s*100%/);
  assert.match(rule(phone, '.slip'), /bottom:\s*0/);
  assert.match(rule(phone, '.slip-continue'), /display:\s*inline-flex/);
  assert.match(rule(phone, '.continue-inline'), /display:\s*none/);
});

test('on phones the New booking button floats within thumb reach and the list leaves room under it', () => {
  const phone = phoneBlock();
  assert.match(rule(phone, '.new-booking-btn'), /position:\s*fixed/);
  assert.ok(px(rule(phone, '.new-booking-btn'), 'min-height') >= 48);
  assert.ok(px(rule(phone, '.agenda'), 'padding-bottom') >= 52);
});
