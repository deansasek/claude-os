// Claude's calendar tools include the events the user added on the ClaudeOS calendar (src/apps/calendar/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarRangeReply, calendarTodayReply } from '../src/apps/calendar/server/tools.ts';

const now = new Date(2026, 10, 28, 9, 0);   // Saturday 28 November 2026, 09:00
const ev = (title: string, h: number, day = 0) => ({ id: title, title, start: new Date(2026, 10, 28 + day, h).getTime(), end: new Date(2026, 10, 28 + day, h + 1).getTime(), allDay: false, calendar: 'claudeos' });
const notSet = async () => ({ status: 'not_set', events: [], today: '2026-11-28' }) as never;

test('today shows a ClaudeOS event when no ICS calendar is set', async () => {
  const r = await calendarTodayReply('today', notSet, () => [ev('Dentist', 10)] as never, now);
  assert.match(r.content[0].text, /Dentist/);
  assert.doesNotMatch(r.content[0].text, /No calendar is set up yet/);
});

test('no calendar and no ClaudeOS events says no calendar is set up; an unreadable ClaudeOS calendar is said', async () => {
  const none = await calendarTodayReply('today', notSet, () => [] as never, now);
  assert.match(none.content[0].text, /No calendar is set up yet/);
  const unread = await calendarTodayReply('today', notSet, () => null, now);
  assert.match(unread.content[0].text, /ClaudeOS calendar couldn’t be read/);
});

test('a range includes the ClaudeOS events when no ICS calendar is set', async () => {
  const r = await calendarRangeReply({ days: 3 }, async () => ({ status: 'not_set', events: [] }) as never, () => [ev('Cinema', 19, 1)] as never, now);
  assert.match(r.content[0].text, /Cinema/);
  assert.doesNotMatch(r.content[0].text, /No calendar is set up yet/);
});

test('an empty range still says when the answer may be out of date', async () => {
  const r = await calendarRangeReply({ days: 2 }, async () => ({ status: 'ok', events: [], stale: true }) as never, () => [] as never, now);
  assert.match(r.content[0].text, /^Nothing on the calendar from /);
  assert.match(r.content[0].text, /may be a little out of date/);
});

test('an unreadable ClaudeOS calendar with no ICS address is not called "no calendar set up"', async () => {
  const r = await calendarRangeReply({ days: 2 }, async () => ({ status: 'not_set', events: [] }) as never, () => null, now);
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /couldn’t be read just now/);
  assert.doesNotMatch(r.content[0].text, /No calendar is set up yet/);
});

test('a failed ICS read still shows the ClaudeOS events for today, and says the ICS calendar is not included', async () => {
  const r = await calendarTodayReply('today', async () => ({ status: 'error', events: [], today: '2026-11-28', error: 'down' }) as never, () => [ev('Dentist', 10)] as never, now);
  assert.notEqual(r.isError, true);
  assert.match(r.content[0].text, /Dentist/);
  assert.match(r.content[0].text, /ICS calendar couldn’t be read just now/);
});

test('a failed ICS read with no ClaudeOS events is still an error', async () => {
  const r = await calendarTodayReply('today', async () => ({ status: 'error', events: [], today: '2026-11-28', error: 'down' }) as never, () => [] as never, now);
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /Couldn’t read the calendar: down/);
});

test('a range with the ICS calendar failing says its events are not included, not that they may be a little out of date', async () => {
  const r = await calendarRangeReply({ days: 2 }, async () => ({ status: 'error', events: [], error: 'down' }) as never, () => [ev('Cinema', 19, 1)] as never, now);
  assert.match(r.content[0].text, /Cinema/);
  assert.match(r.content[0].text, /The ICS calendar couldn’t be read just now, so its events are not included/);
  assert.doesNotMatch(r.content[0].text, /may be a little out of date/);
});

test('no ICS address: today includes the connector events from its cache, and the connector is not read otherwise', async () => {
  const cached = (day: string) => day === 'today'
    ? { status: 'ok', cached: true, events: [{ title: 'Standup', start: new Date(2026, 10, 28, 10).getTime(), end: new Date(2026, 10, 28, 10, 30).getTime(), allDay: false }] }
    : { status: 'miss' };
  const r = await calendarTodayReply('today', notSet, () => [] as never, now, (d) => cached(d) as never);
  assert.match(r.content[0].text, /Standup/);
  assert.doesNotMatch(r.content[0].text, /No calendar is set up yet/);
  let read = false;
  await calendarTodayReply('today', async () => ({ status: 'ok', events: [], today: '2026-11-28' }) as never, () => [] as never, now, () => { read = true; return { status: 'miss' }; });
  assert.equal(read, false);
  const miss = await calendarTodayReply('today', notSet, () => [] as never, now, () => ({ status: 'miss' }));
  assert.match(miss.content[0].text, /No calendar is set up yet/);
});
