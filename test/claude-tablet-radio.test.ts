// Claude's radio_play tool plays a saved station on the tablet (src/apps/claude/web/browser-relay.ts runRadio). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../src/apps/claude/server/tablet.ts';

const read = (p: string) => readFileSync(new URL(`../src/apps/claude/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const relay = read('web/browser-relay.ts');
const tablet = read('server/tablet.ts');

test('radio_play takes an optional station name, and no name means the last station', () => {
  assert.deepEqual(check('radio', { station: '  Radio 2 ' }), { ok: true, op: 'radio', args: { station: 'Radio 2' } });
  assert.deepEqual(check('radio', {}), { ok: true, op: 'radio', args: {} });
});

test('the tool is wired in, and the tablet plays the saved station through the Radio app’s own event', () => {
  assert.ok(tablet.includes("tool('radio_play',"));
  assert.ok(relay.includes("if (job.op === 'radio') return runRadio(job.args || {});"));
  assert.ok(relay.includes("dispatchEvent(new CustomEvent('hub:radio-play', { detail: hit }));"));
});

test('the answers: nothing played yet, no saved station with that name, and the one that plays', () => {
  assert.ok(relay.includes("'No radio station has played yet.'"));
  assert.ok(relay.includes('`No saved station is called ${name}.`'));
  assert.ok(relay.includes('`Playing ${hit.name}.`'));
});

test('radio_stop pauses the radio that plays, and says when none plays', () => {
  assert.ok(tablet.includes("tool('radio_stop',"));
  assert.ok(relay.includes("if (job.op === 'radio_stop') return runRadioStop();"));
  assert.ok(relay.includes("'The radio isn’t playing.'"));
  assert.ok(relay.includes("'Stopped.'"));
});

test('radio_saved lists the saved stations and what plays now, with no arguments', () => {
  assert.deepEqual(check('radio_saved', {}), { ok: true, op: 'radio_saved', args: {} });
  assert.ok(tablet.includes("tool('radio_saved',"));
  assert.ok(relay.includes("if (job.op === 'radio_saved') return runRadioSaved();"));
  assert.ok(relay.includes("'No radio stations are saved yet.'"));
  assert.ok(relay.includes('`Saved stations: ${names.join', ));
  assert.ok(relay.includes('playingSay(nowPlaying(), mediaState())'));
});

test('radio_play with no name does not restart a station that already plays', () => {
  const start = relay.indexOf('  if (!name) {');
  const block = relay.slice(start, relay.indexOf("hub:radio-play", start));
  assert.ok(block.includes('alreadyPlayingSay(nowPlaying(), mediaState())'));
  assert.ok(block.indexOf('alreadyPlayingSay') < block.length);
});
