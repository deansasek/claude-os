// Claude's set_brightness tool reads and sets the screen brightness, with the voice's words and floor (src/apps/claude/web/browser-relay.ts runBrightness). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../src/apps/claude/server/tablet.ts';
import { askFor } from '../src/apps/claude/server/describe.ts';

const read = (p: string) => readFileSync(new URL(`../src/apps/claude/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const relay = read('web/browser-relay.ts');
const tablet = read('server/tablet.ts');

test('set_brightness takes a level or an action, and not both', () => {
  assert.deepEqual(check('brightness', { level: 40 }), { ok: true, op: 'brightness', args: { level: 40 } });
  assert.deepEqual(check('brightness', { action: 'up' }), { ok: true, op: 'brightness', args: { action: 'up' } });
  assert.deepEqual(check('brightness', {}), { ok: true, op: 'brightness', args: {} });
  assert.equal(check('brightness', { level: 101 }).ok, false);
  assert.equal(check('brightness', { level: 40, action: 'up' }).ok, false);
});

test('the tool is wired in, keeps auto-brightness, and uses the voice’s words', () => {
  assert.ok(tablet.includes("tool('set_brightness',"));
  assert.ok(relay.includes("if (job.op === 'brightness') return runBrightness(job.args || {});"));
  assert.ok(relay.includes('Auto-brightness is on, so the screen sets its own brightness.'));
  assert.ok(relay.includes('Math.max(0.05, Math.min(1, x))'));
  assert.ok(relay.includes('`Brightness ${Math.round(v * 100)} percent.`'));
});

test('the approval card shows the level or the step', () => {
  assert.equal(askFor('mcp__claudeos_tablet__set_brightness', { level: 40 }).detail, 'to 40');
  assert.equal(askFor('mcp__claudeos_tablet__set_brightness', { action: 'up' }).detail, 'up');
});
