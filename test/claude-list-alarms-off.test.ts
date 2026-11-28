// list_alarms also lists the alarms that are off, so switch_on_alarm can find their times (src/apps/claude/web/browser-relay.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const relay = read('apps/claude/web/browser-relay.ts');
const clock = read('apps/clock/web/index.ts');
const tablet = read('apps/claude/server/tablet.ts');

test('the Clock lists the alarms that are off, soonest first', () => {
  assert.ok(clock.includes('alarmsSwitchedOff(): { h: number; m: number; days: number[]; label: string }[] {'));
  assert.ok(clock.includes('.filter(a => !a.on && !a.snooze)'));
});

test('list_alarms adds the off alarms to its reply, and the description says so', () => {
  assert.ok(relay.includes('const off = clock.alarmsSwitchedOff();'));
  assert.ok(relay.includes('` Off: ${off.slice(0, MAX_ACTIVE)'));
  assert.ok(relay.includes('`No alarms are on.${offSay}`'));
  assert.ok(tablet.includes('lists the alarms that are off too'));
});
