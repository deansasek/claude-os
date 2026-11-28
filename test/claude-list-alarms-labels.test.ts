// list_alarms names each alarm by its label, says which ones Claude set, and lists up to MAX_ACTIVE (not four).
// Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const relay = readFileSync(new URL('../src/apps/claude/web/browser-relay.ts', import.meta.url), 'utf8');
const tablet = readFileSync(new URL('../src/apps/claude/server/tablet.ts', import.meta.url), 'utf8');

test('list_alarms gives each alarm its label and marks the ones Claude set', () => {
  assert.ok(relay.includes('const parts = all.slice(0, MAX_ACTIVE).map(a =>'));
  assert.ok(relay.includes("${a.label ? ` (${a.label})` : ''}"));
  assert.ok(relay.includes("${a.claude ? ' (set by Claude)' : ''}"));
});

test('list_alarms no longer cuts the list at four', () => {
  assert.ok(!relay.includes('all.slice(0, 4)'));
});

test('the list_alarms description says it gives the labels, not that it gives no names', () => {
  assert.ok(tablet.includes('with their times, days and labels'));
  assert.ok(!tablet.includes('It gives the times, not the names.'));
});
