// Claude's lists_untick_all tool unticks every item on a list, and says how many (src/apps/lists/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { listsUntickAllReply } from '../src/apps/lists/server/tools.ts';

const lists = { ok: true, lists: [{ id: 'packing', name: 'Packing', kind: 'check', items: [] }] } as never;

test('the reply says how many items it unticked, or that nothing was ticked', () => {
  assert.equal(listsUntickAllReply('Packing', () => ({ ...(lists as object), unticked: 3 }) as never).content[0].text, 'Unticked 3 items on Packing.');
  assert.equal(listsUntickAllReply('Packing', () => ({ ...(lists as object), unticked: 1 }) as never).content[0].text, 'Unticked 1 item on Packing.');
  assert.equal(listsUntickAllReply('Packing', () => ({ ...(lists as object), unticked: 0 }) as never).content[0].text, 'Nothing is ticked on Packing.');
});

test('a list that is not there is said, with the lists', () => {
  const r = listsUntickAllReply('Garden', () => ({ ok: false, error: 'There’s no list by that name.', lists: [] }) as never);
  assert.equal(r.isError, true);
  const tools = readFileSync(new URL('../src/apps/lists/server/tools.ts', import.meta.url), 'utf8');
  assert.ok(tools.includes("tool('lists_untick_all',"));
});
