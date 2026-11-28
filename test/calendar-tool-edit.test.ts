// Claude's calendar_edit tool renames, moves or re-times one ClaudeOS event (src/apps/calendar/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { calendarEditReply } from '../src/apps/calendar/server/tools.ts';

// the events on Thursday 3 December 2026
const ev = (id: string, title: string, h: number) => ({ id, title, start: new Date(2026, 11, 3, h).getTime(), end: new Date(2026, 11, 3, h + 1).getTime(), allDay: false, calendar: 'claudeos' });
const ok = { status: 'ok' } as never;
const recorder = (calls: any[]) => (input: unknown) => { calls.push(input); return ok; };

test('a rename keeps the day and the times', () => {
  const calls: any[] = [];
  const r = calendarEditReply({ title: 'Dentist', date: '2026-12-03', newTitle: 'Dentist check' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(r.isError, undefined);
  assert.equal(calls[0].title, 'Dentist check');
  assert.equal(calls[0].start, new Date(2026, 11, 3, 10).getTime());
  assert.equal(calls[0].end, new Date(2026, 11, 3, 11).getTime());
});

test('a move to another day keeps the times; new times on the same day change them', () => {
  const calls: any[] = [];
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', newDate: '2026-12-04' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(calls[0].start, new Date(2026, 11, 4, 10).getTime());
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', newStart: '15:00', newEnd: '16:00' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(calls[1].start, new Date(2026, 11, 3, 15).getTime());
  assert.equal(calls[1].end, new Date(2026, 11, 3, 16).getTime());
});

test('an end not after the start is refused, and nothing is changed', () => {
  const calls: any[] = [];
  const r = calendarEditReply({ title: 'Dentist', date: '2026-12-03', newStart: '11:00', newEnd: '10:00' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(r.isError, true);
  assert.equal(calls.length, 0);
});

test('a title not found names the day’s events; two of the same title need a start', () => {
  const calls: any[] = [];
  const none = calendarEditReply({ title: 'Gym', date: '2026-12-03', newTitle: 'Yoga' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /“Dentist”/);
  const two = [ev('a', 'Dentist', 10), ev('b', 'Dentist', 14)];
  const without = calendarEditReply({ title: 'Dentist', date: '2026-12-03', newTitle: 'Check' }, () => two as never, recorder(calls));
  assert.equal(without.isError, true);
  assert.equal(calls.length, 0);
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', start: '14:00', newTitle: 'Check' }, () => two as never, recorder(calls));
  assert.equal(calls[0].id, 'b');
});

test('an unreadable calendar is an error, and an edit error is passed through', () => {
  const unread = calendarEditReply({ title: 'Dentist', date: '2026-12-03', newTitle: 'X' }, () => null, recorder([]));
  assert.equal(unread.isError, true);
  const failed = calendarEditReply({ title: 'Dentist', date: '2026-12-03', newTitle: 'X' }, () => [ev('a', 'Dentist', 10)] as never, () => ({ status: 'error', error: 'Nope.' }) as never);
  assert.equal(failed.isError, true);
  assert.equal(failed.content[0].text, 'Nope.');
});

test('the tool is wired in, and its approval card and detail have plain words', () => {
  const tools = readFileSync(new URL('../src/apps/calendar/server/tools.ts', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../src/apps/claude/web/tools.ts', import.meta.url), 'utf8');
  const describe = readFileSync(new URL('../src/apps/claude/server/describe.ts', import.meta.url), 'utf8');
  assert.ok(tools.includes("tool('calendar_edit',"));
  assert.ok(cards.includes("'mcp__claudeos_calendar__calendar_edit': { now: 'Change an event on your calendar', past: 'Changed an event on your calendar', doing: 'Changing an event on your calendar' },"));
  assert.ok(describe.includes("if (n === 'calendar_edit' && typeof i.title === 'string' && typeof i.date === 'string')"));
});

test('a new start alone keeps the event’s length, and a late start stops at 23:59', () => {
  const calls: any[] = [];
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', newStart: '15:00' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(calls[0].start, new Date(2026, 11, 3, 15).getTime());
  assert.equal(calls[0].end, new Date(2026, 11, 3, 16).getTime());
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', newStart: '23:45' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(calls[1].end, new Date(2026, 11, 3, 23, 59).getTime());
});

test('an event that runs over more than one day is refused, and nothing is changed', () => {
  const calls: any[] = [];
  const trip = { id: 't', title: 'Trip', start: new Date(2026, 11, 3).getTime(), end: new Date(2026, 11, 6).getTime(), allDay: true, calendar: 'claudeos' };
  const r = calendarEditReply({ title: 'Trip', date: '2026-12-03', newTitle: 'Holiday' }, () => [trip] as never, recorder(calls));
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /runs over more than one day/);
  const night = { id: 'n', title: 'Late', start: new Date(2026, 11, 3, 22).getTime(), end: new Date(2026, 11, 4, 1).getTime(), allDay: false, calendar: 'claudeos' };
  const late = calendarEditReply({ title: 'Late', date: '2026-12-03', newTitle: 'Later' }, () => [night] as never, recorder(calls));
  assert.equal(late.isError, true);
  assert.equal(calls.length, 0);
});

test('new times make an all-day event timed; without a new start it is refused', () => {
  const calls: any[] = [];
  const dent = { id: 'd', title: 'Dentist', start: new Date(2026, 11, 3).getTime(), end: new Date(2026, 11, 4).getTime(), allDay: true, calendar: 'claudeos' };
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', newStart: '09:00' }, () => [dent] as never, recorder(calls));
  assert.equal(calls[0].allDay, false);
  assert.equal(calls[0].start, new Date(2026, 11, 3, 9).getTime());
  assert.equal(calls[0].end, new Date(2026, 11, 3, 9, 30).getTime());
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', newStart: '09:00', newEnd: '10:00' }, () => [dent] as never, recorder(calls));
  assert.equal(calls[1].end, new Date(2026, 11, 3, 10).getTime());
  const refused = calendarEditReply({ title: 'Dentist', date: '2026-12-03', allDay: false }, () => [dent] as never, recorder(calls));
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /Give newStart/);
  assert.equal(calls.length, 2);
});

test('a timed event made all day stays a whole day', () => {
  const calls: any[] = [];
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', allDay: true }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(calls[0].allDay, true);
});

test('an all-day and a timed event with the same title: "all day" edits the all-day one, a start time the timed one', () => {
  const allDay = { id: 'x', title: 'Dentist', start: new Date(2026, 11, 3).getTime(), end: new Date(2026, 11, 4).getTime(), allDay: true, calendar: 'claudeos' };
  const evs = [allDay, ev('y', 'Dentist', 9)];
  const calls: any[] = [];
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', start: 'all day', newTitle: 'Check' }, () => evs as never, recorder(calls));
  calendarEditReply({ title: 'Dentist', date: '2026-12-03', start: '09:00', newTitle: 'Check' }, () => evs as never, recorder(calls));
  assert.deepEqual(calls.map(c => c.id), ['x', 'y']);
  const none = calendarEditReply({ title: 'Dentist', date: '2026-12-03', newTitle: 'Check' }, () => evs as never, recorder(calls));
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /all day and 09:00/);
  assert.equal(calls.length, 2);
});

test('a title on that day at another time: the reply names the real time, and nothing is changed', () => {
  const calls: any[] = [];
  const wrong = calendarEditReply({ title: 'Dentist', date: '2026-12-03', start: '09:00', newTitle: 'Check' }, () => [ev('a', 'Dentist', 10)] as never, recorder(calls));
  assert.equal(wrong.isError, true);
  assert.match(wrong.content[0].text, /at 10:00, not 09:00/);
  assert.equal(calls.length, 0);
});
