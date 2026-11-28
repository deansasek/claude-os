// The scene-not-found reply names the first 30 scenes and says how many more there are (src/apps/home-assistant/server/ha.ts).
// Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const ha = readFileSync(new URL('../src/apps/home-assistant/server/ha.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('a scene that is not found names the first 30 and counts the rest', () => {
  assert.ok(ha.includes('const all = r.rows.map(x => `${x.name} (${x.entity_id})`);'));
  assert.ok(ha.includes("const names = all.slice(0, 30).join(', ') + (all.length > 30 ? `, and ${all.length - 30} more` : '');"));
  assert.ok(!ha.includes("const names = r.rows.map(x => `${x.name} (${x.entity_id})`).slice(0, 30).join(', ');"));
});
