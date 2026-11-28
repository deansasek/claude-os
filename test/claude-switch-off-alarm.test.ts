// switch_off_alarm switches off one alarm by its time, and says when there is none (browser-relay.ts, tablet.ts).
// Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../src/apps/claude/server/tablet.ts';

const relay = readFileSync(new URL('../src/apps/claude/web/browser-relay.ts', import.meta.url), 'utf8');
const tablet = readFileSync(new URL('../src/apps/claude/server/tablet.ts', import.meta.url), 'utf8');

test('switch_off_alarm takes HH:MM and gives the hour and minute, with the same error as set_alarm', () => {
  assert.deepEqual(check('switch_off_alarm', { time: '07:00' }), { ok: true, op: 'switch_off_alarm', args: { h: 7, m: 0 } });
  const bad = check('switch_off_alarm', { time: '7 am' });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.error.includes('HH:MM on the 24-hour clock'));
});

test('switch_off_alarm is a Claude tool that runs on the tablet', () => {
  assert.ok(tablet.includes("tool('switch_off_alarm',"));
  assert.ok(tablet.includes("run('switch_off_alarm', { time })"));
});

test('the relay says it switched the alarm off, or that there is none at that time', () => {
  assert.ok(relay.includes("const n = clock.switchOffAlarm(h, m);"));
  assert.ok(relay.includes('`Switched off your ${hhmm(h, m)} alarm.`'));
  assert.ok(relay.includes('`You don’t have an alarm at ${hhmm(h, m)}.`'));
});
