// The lists tools decide "already ticked" and "already on" with the same match the store uses (server/store.ts).
// Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const src = readFileSync(new URL('../src/apps/lists/server/tools.ts', import.meta.url), 'utf8');

test('lists_tick checks the item the store will change (findItem), not a bare exact match', () => {
  assert.ok(src.includes("const hit = findItem(l, id ? { id } : { text: t });"));
  assert.ok(src.includes("const same = hit && hit !== 'many' ? hit : undefined;"));
  assert.ok(!src.includes("l.items.find(i => i.text.trim().toLowerCase() === (t ?? '').trim().toLowerCase())"));
});

test('lists_add checks "already on" with the same text rule as addItem (cleanText)', () => {
  assert.ok(src.includes('cleanText(i.text).toLowerCase() === cleanText(t).toLowerCase()'));
  assert.ok(src.includes("import { MAX_LIST_NAME, MAX_TEXT, cleanText, findList"));
});
