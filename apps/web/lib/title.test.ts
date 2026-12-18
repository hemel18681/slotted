import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabTitle } from './title.ts';

test('tab titles name the page, then the site', () => {
  assert.equal(tabTitle('Calendar'), 'Calendar | Slotted');
  assert.equal(tabTitle('Book a visit', 'Linden Street Studio'), 'Book a visit | Linden Street Studio');
});

test('tab titles fall back to the product name', () => {
  assert.equal(tabTitle(''), 'Slotted');
  assert.equal(tabTitle('Settings', '  '), 'Settings | Slotted');
});
