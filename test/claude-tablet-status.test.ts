// Claude's tablet_status tool reads the tablet's battery and Wi-Fi with the words the voice uses (src/apps/claude/...).
// The tools run in the SDK and on the tablet, so their wiring is read as source. Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p: string) => readFileSync(new URL(`../src/apps/claude/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tablet = read('server/tablet.ts');
const relay = read('web/browser-relay.ts');
const cards = read('web/tools.ts');

test('tablet_status is a read-only tool, passed to the tablet with no arguments', () => {
  assert.ok(tablet.includes("tool('tablet_status',"));
  assert.ok(tablet.includes("if (op === 'clock_status' || op === 'cancel_alarms' || op === 'tablet_status' || op === 'list_alarms' || op === 'radio_stop' || op === 'radio_saved') return { ok: true, op, args: {} };"));
  assert.ok(read('server/browser.ts').includes("| 'tablet_status' | 'dnd' | 'pause_timer' | 'resume_timer' | 'adjust_timer' | 'list_alarms' | 'volume' | 'theme' | 'switch_off_alarm' | 'radio' | 'radio_stop' | 'radio_saved' | 'stopwatch' | 'switch_on_alarm' | 'brightness';"));
});

test('the tablet answers with the battery and Wi-Fi words the voice uses', () => {
  assert.ok(relay.includes("if (job.op === 'tablet_status') return runStatus();"));
  assert.ok(relay.includes("`${batterySay(device.battery())} ${wifiSay(device.wifi())} ${storageSay()}${quietSay}Do Not Disturb is ${prefs.dnd ? 'on' : 'off'}.`"));
  assert.ok(relay.includes("import { batterySay } from '../../../core/web/voice-battery.ts';"));
});

test('the approval card names the tablet_status tool', () => {
  assert.ok(cards.includes("'mcp__claudeos_tablet__tablet_status': { now: 'Check the tablet’s status', past: 'Checked the tablet’s status', doing: 'Checking the tablet’s status' },"));
});

test('tablet_status also says whether Do Not Disturb is on, read from prefs.dnd', () => {
  const relay = read('web/browser-relay.ts');
  const tablet = read('server/tablet.ts');
  assert.ok(relay.includes("Do Not Disturb is ${prefs.dnd ? 'on' : 'off'}.` };"));
  assert.ok(tablet.includes("the Wi-Fi it is on, the free storage, and whether Do Not Disturb is on. Read-only."));
});

test('tablet_status says quiet hours are on now, with Do Not Disturb off, as they mute chimes and speech', () => {
  const relay = read('web/browser-relay.ts');
  assert.ok(relay.includes("const quietSay = !prefs.dnd && quietNow() ? 'Quiet hours are on now, so chimes and speech are muted. ' : '';"));
  assert.ok(relay.includes("import { autoBrightness, notify, prefs, quietNow } from '../../../core/web/system.ts';"));
});

test('a failed status read says the tablet status, not only battery or Wi-Fi', () => {
  assert.ok(relay.includes("I can’t read the tablet’s status right now."));
  assert.ok(!relay.includes("I can’t read the tablet’s battery or Wi-Fi right now."));
});
