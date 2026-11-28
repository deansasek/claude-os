// Claude's news_set_topic tool switches one News topic on or off, by its name or id (src/apps/news/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { newsSetTopicReply } from '../src/apps/news/server/tools.ts';

const view = () => ({ topics: [{ id: 'bbc-technology', name: 'BBC technology', on: true }, { id: 'ap', name: 'AP', on: false }] });

test('a topic is switched on or off by its name, and the reply says the new state', () => {
  const calls: unknown[] = [];
  const r = newsSetTopicReply({ topic: 'bbc technology', on: false }, view, (b) => { calls.push(b); return { ok: true }; });
  assert.equal(r.content[0].text, 'BBC technology is off.');
  assert.deepEqual(calls, [{ id: 'bbc-technology', on: false }]);
});

test('an unknown topic names the topics; a save that fails says so', () => {
  const unknown = newsSetTopicReply({ topic: 'Weather', on: true }, view, () => ({ ok: true }));
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0].text, /no News topic called “Weather”/);
  const failed = newsSetTopicReply({ topic: 'AP', on: true }, view, () => ({ ok: false, error: 'save_failed' }));
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /couldn’t be saved just now/);
});

test('the tool is wired in and its approval card has plain words', () => {
  const tools = readFileSync(new URL('../src/apps/news/server/tools.ts', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../src/apps/claude/web/tools.ts', import.meta.url), 'utf8');
  assert.ok(tools.includes("tool('news_set_topic',"));
  assert.ok(cards.includes("'mcp__claudeos_news__news_set_topic': { now: 'Turn a news topic on or off', past: 'Turned a news topic on or off', doing: 'Turning a news topic on or off' },"));
});

test('a News topics read that throws says it could not be read, and nothing is saved', () => {
  let saved = false;
  const r = newsSetTopicReply({ topic: 'AP', on: true }, () => { throw new Error('down'); }, () => { saved = true; return { ok: true }; });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /couldn’t be read just now/);
  assert.equal(saved, false);
});
