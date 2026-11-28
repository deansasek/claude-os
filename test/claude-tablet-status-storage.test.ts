// tablet_status says the free storage, guarded by nativeHas('storage') like Settings (browser-relay.ts storageSay).
// Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p: string) => readFileSync(new URL(`../src/apps/claude/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const relay = read('web/browser-relay.ts');
const tablet = read('server/tablet.ts');

test('the storage sentence is read only when the app build has storage, and a failed read leaves only that sentence out', () => {
  assert.ok(relay.includes("import { browser, device, nativeHas } from '../../../core/web/device.ts';"));
  assert.ok(relay.includes("if (!nativeHas('storage')) return '';"));
  assert.ok(relay.includes("} catch { return ''; }\n}"));
});

test('tablet_status says the free of total storage in GB', () => {
  assert.ok(relay.includes('return `${gb(st.free)} free of ${gb(st.total)}. `;'));
});

test('the tool description mentions the free storage', () => {
  assert.ok(tablet.includes('the free storage, and whether Do Not Disturb is on'));
});
