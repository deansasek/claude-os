// Claude's stopwatch tool starts, stops, resets or laps the Clock's stopwatch (src/apps/claude/web/browser-relay.ts runStopwatch). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../src/apps/claude/server/tablet.ts';

const read = (p: string) => readFileSync(new URL(`../src/apps/claude/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const relay = read('web/browser-relay.ts');
const tablet = read('server/tablet.ts');

test('the stopwatch takes start, stop, reset or lap, and refuses anything else in a plain sentence', () => {
  assert.deepEqual(check('stopwatch', { action: 'lap' }), { ok: true, op: 'stopwatch', args: { action: 'lap' } });
  const bad = check('stopwatch', { action: 'pause' });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.error.includes('start, stop, reset or lap'));
});

test('the tool is wired in, and each reply matches the voice’s words', () => {
  assert.ok(tablet.includes("tool('stopwatch',"));
  assert.ok(relay.includes("if (job.op === 'stopwatch') return runStopwatch(job.args || {});"));
  assert.ok(relay.includes("'Stopwatch reset.'"));
  assert.ok(relay.includes('`Lap ${n}.`'));
  assert.ok(relay.includes("'The stopwatch isn’t running.'"));
  assert.ok(relay.includes("'The stopwatch is already running.'"));
});
