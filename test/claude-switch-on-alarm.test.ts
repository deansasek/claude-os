// Claude's switch_on_alarm tool turns one off alarm back on by its time (src/apps/claude/server/tablet.ts, browser-relay.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../src/apps/claude/server/tablet.ts';

const read = (p: string) => readFileSync(new URL(`../src/apps/claude/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const relay = read('web/browser-relay.ts');
const tablet = read('server/tablet.ts');

test('switch_on_alarm refuses a time that is not HH:MM, before the cap is checked', () => {
  const bad = check('switch_on_alarm', { time: '7 am' });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.error.includes('HH:MM on the 24-hour clock'));
});

test('switch_on_alarm is wired in, and the relay says what happened', () => {
  assert.ok(tablet.includes("tool('switch_on_alarm',"));
  assert.ok(relay.includes("|| job.op === 'switch_on_alarm') return runClock"));
  assert.ok(relay.includes("if (op === 'switch_on_alarm') {"));
  assert.ok(relay.includes('const n = clock.switchOnAlarm(h, m);'));
  assert.ok(relay.includes('`Switched on your ${hhmm(h, m)} alarm.`'));
  assert.ok(relay.includes('`You don’t have an alarm at ${hhmm(h, m)}.`'));
});
