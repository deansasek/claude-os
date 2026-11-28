// Claude's meals_clear tool takes one night's dinner off the ClaudeOS calendar (src/apps/meals/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mealsClearReply } from '../src/apps/meals/server/tools.ts';
import { dinnerTitle, mondayOf, weekDays } from '../src/apps/meals/web/week.ts';

// Saturday 28 November 2026: this week is Monday 23 to Sunday 29; Thursday is days[3]
const now = new Date(2026, 10, 28, 9, 0);
const days = weekDays(mondayOf(now));
const thu = days[3];
const dinnerOn = (d: { start: number; end: number }, id: string, dish: string) => ({ id, title: dinnerTitle(dish), start: d.start, end: d.end, allDay: true });
const ok = { status: 'ok', removed: 1 } as never;

test('removing by weekday takes off that night’s dinner and says which', () => {
  let removed = '';
  const r = mealsClearReply({ day: 'Thursday' }, now, () => [dinnerOn(thu, 'd1', 'lasagne')] as never, (id: unknown) => { removed = String(id); return ok; });
  assert.equal(removed, 'd1');
  assert.equal(r.isError, undefined);
  assert.equal(r.content[0].text, 'Removed Thursday 26 November’s dinner: lasagne.');
});

test('removing by a date in next week takes off that night’s dinner', () => {
  let removed = '';
  const nextWeekThu = { start: new Date(2026, 11, 3).getTime(), end: new Date(2026, 11, 4).getTime() };
  const r = mealsClearReply({ day: '2026-12-03' }, now, () => [dinnerOn(nextWeekThu, 'n1', 'soup')] as never, (id: unknown) => { removed = String(id); return ok; });
  assert.equal(removed, 'n1');
  assert.match(r.content[0].text, /^Removed Thursday 3 December’s dinner: soup\.$/);
});

test('a night with no dinner says so, and nothing is removed', () => {
  let called = false;
  const r = mealsClearReply({ day: 'Thursday' }, now, () => [] as never, () => { called = true; return ok; });
  assert.equal(called, false);
  assert.equal(r.isError, undefined);
  assert.equal(r.content[0].text, 'No dinner is planned for Thursday 26 November, so nothing was removed.');
});

test('a day outside the week, an unreadable calendar and a failed delete are errors', () => {
  const bad = mealsClearReply({ day: 'Funday' }, now, () => [] as never, () => ok);
  assert.equal(bad.isError, true);
  const unread = mealsClearReply({ day: 'Thursday' }, now, () => null, () => ok);
  assert.equal(unread.isError, true);
  assert.match(unread.content[0].text, /couldn’t be read/);
  const failed = mealsClearReply({ day: 'Thursday' }, now, () => [dinnerOn(thu, 'd1', 'lasagne')] as never, () => ({ status: 'error', error: 'Nope.' }) as never);
  assert.equal(failed.isError, true);
  assert.equal(failed.content[0].text, 'Nope.');
});

test('the tool is wired in, and its approval card and detail have plain words', () => {
  const turns = readFileSync(new URL('../src/apps/claude/server/turns.ts', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../src/apps/claude/web/tools.ts', import.meta.url), 'utf8');
  const describe = readFileSync(new URL('../src/apps/claude/server/describe.ts', import.meta.url), 'utf8');
  const tools = readFileSync(new URL('../src/apps/meals/server/tools.ts', import.meta.url), 'utf8');
  assert.ok(turns.includes('claudeos_meals: mealsServer'));
  assert.ok(tools.includes("tool('meals_clear',"));
  assert.ok(cards.includes("'mcp__claudeos_meals__meals_clear': { now: 'Remove a dinner', past: 'Removed a dinner', doing: 'Removing a dinner' },"));
  assert.ok(describe.includes("if (n === 'meals_clear' && typeof i.day === 'string') return `${i.day}"));
});
