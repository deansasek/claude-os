// Claude's calendar_remove tool takes one event off the ClaudeOS calendar (src/apps/calendar/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { calendarRemoveReply } from '../src/apps/calendar/server/tools.ts';

// the events on Thursday 3 December 2026
const ev = (id: string, title: string, h: number) => ({ id, title, start: new Date(2026, 11, 3, h).getTime(), end: new Date(2026, 11, 3, h + 1).getTime(), allDay: false, calendar: 'claudeos' });
const day = { status: 'ok' } as never;

test('a unique match is removed by its id, and the reply says only the ClaudeOS calendar changed', () => {
  let removed = '';
  const r = calendarRemoveReply({ title: 'dentist', date: '2026-12-03' }, () => [ev('a', 'Dentist', 10)] as never, (id: unknown) => { removed = String(id); return day; });
  assert.equal(removed, 'a');
  assert.equal(r.isError, undefined);
  assert.match(r.content[0].text, /^Removed “dentist” from Thursday/);
  assert.match(r.content[0].text, /ICS calendar is not touched/);
});

test('two events with the same title need a start, and the right one goes', () => {
  let removed = '';
  const two = [ev('a', 'Dentist', 10), ev('b', 'Dentist', 14)];
  const without = calendarRemoveReply({ title: 'Dentist', date: '2026-12-03' }, () => two as never, (id: unknown) => { removed = String(id); return day; });
  assert.equal(without.isError, true);
  assert.match(without.content[0].text, /10:00 and 14:00/);
  assert.equal(removed, '');
  const withStart = calendarRemoveReply({ title: 'Dentist', date: '2026-12-03', start: '14:00' }, () => two as never, (id: unknown) => { removed = String(id); return day; });
  assert.equal(withStart.isError, undefined);
  assert.equal(removed, 'b');
});

test('no match names the ClaudeOS events on that date, and nothing is removed', () => {
  let called = false;
  const r = calendarRemoveReply({ title: 'Gym', date: '2026-12-03' }, () => [ev('a', 'Dentist', 10)] as never, () => { called = true; return day; });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /“Dentist”/);
  assert.equal(called, false);
});

test('an unreadable calendar and an invalid date are errors, and nothing is removed', () => {
  let called = false;
  const unread = calendarRemoveReply({ title: 'Dentist', date: '2026-12-03' }, () => null, () => { called = true; return day; });
  assert.equal(unread.isError, true);
  const bad = calendarRemoveReply({ title: 'Dentist', date: '2026-02-30' }, () => [ev('a', 'Dentist', 10)] as never, () => { called = true; return day; });
  assert.equal(bad.isError, true);
  assert.equal(called, false);
});

test('the tool is wired in, and its approval card and detail have plain words', () => {
  const tools = readFileSync(new URL('../src/apps/calendar/server/tools.ts', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../src/apps/claude/web/tools.ts', import.meta.url), 'utf8');
  const describe = readFileSync(new URL('../src/apps/claude/server/describe.ts', import.meta.url), 'utf8');
  assert.ok(tools.includes("tool('calendar_remove',"));
  assert.ok(cards.includes("'mcp__claudeos_calendar__calendar_remove': { now: 'Remove from your calendar', past: 'Removed from your calendar', doing: 'Removing from your calendar' },"));
  assert.ok(describe.includes("if (n === 'calendar_remove' && typeof i.title === 'string' && typeof i.date === 'string') return `${i.title}, ${i.date}`;"));
});

test('an all-day and a timed event with the same title: "all day" removes the all-day one, a start time the timed one', () => {
  const allDay = { id: 'x', title: 'Dentist', start: new Date(2026, 11, 3).getTime(), end: new Date(2026, 11, 4).getTime(), allDay: true, calendar: 'claudeos' };
  const evs = [allDay, ev('y', 'Dentist', 9)];
  const removed: string[] = [];
  const del = (id: unknown) => { removed.push(String(id)); return { status: 'ok' } as never; };
  calendarRemoveReply({ title: 'Dentist', date: '2026-12-03', start: 'all day' }, () => evs as never, del);
  calendarRemoveReply({ title: 'Dentist', date: '2026-12-03', start: '09:00' }, () => evs as never, del);
  assert.deepEqual(removed, ['x', 'y']);
  const none = calendarRemoveReply({ title: 'Dentist', date: '2026-12-03' }, () => evs as never, del);
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /all day and 09:00/);
  assert.equal(removed.length, 2);
});

test('a title on that day at another time: the reply names the real time, and nothing is removed', () => {
  let called = false;
  const del = () => { called = true; return { status: 'ok' } as never; };
  const wrong = calendarRemoveReply({ title: 'Dentist', date: '2026-12-03', start: '09:00' }, () => [ev('a', 'Dentist', 10)] as never, del);
  assert.equal(wrong.isError, true);
  assert.match(wrong.content[0].text, /at 10:00, not 09:00/);
  const allDay = calendarRemoveReply({ title: 'Dentist', date: '2026-12-03', start: 'all day' }, () => [ev('a', 'Dentist', 10)] as never, del);
  assert.match(allDay.content[0].text, /at 10:00, not all day/);
  assert.equal(called, false);
});
