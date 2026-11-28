// The approval cards for the ClaudeOS tools show plain details, not raw JSON (src/apps/claude/server/describe.ts).
// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askFor, describeTool } from '../src/apps/claude/server/describe.ts';

test('a timer card says its minutes and label, not the raw JSON', () => {
  assert.equal(askFor('mcp__claudeos_tablet__set_timer', { minutes: 10, label: 'pasta' }).detail, '10 minutes (pasta)');
  assert.equal(askFor('mcp__claudeos_tablet__set_timer', { minutes: 10 }).detail, '10 minutes');
});

test('an alarm card shows its time, and a forecast card its days', () => {
  assert.equal(askFor('mcp__claudeos_tablet__set_alarm', { time: '07:00', days: [1, 2, 3, 4, 5], label: 'gym' }).detail, '07:00 on weekdays (gym)');
  assert.equal(askFor('mcp__claudeos_weather__weather_forecast', { days: 7 }).detail, '7 days');
});

test('a ClaudeOS tool with nothing to show has an empty detail, not {}', () => {
  assert.equal(askFor('mcp__claudeos_tablet__tablet_status', {}).detail, '');
  assert.equal(describeTool('mcp__claudeos_tablet__clock_status', {}).detail, '');
});

test('other tools keep their JSON detail', () => {
  assert.equal(askFor('SomeOtherTool', { a: 1 }).detail, '{"a":1}');
});

test('a Home Assistant card names the device and the service, and the scene', () => {
  assert.equal(askFor('mcp__claudeos_ha__ha_call_service', { domain: 'light', service: 'turn_on', entity_id: 'light.kitchen' }).detail, 'light.turn_on on light.kitchen');
  assert.equal(askFor('mcp__claudeos_ha__ha_call_service', { domain: 'climate', service: 'set_temperature', entity_id: 'climate.hall', temperature: 21 }).detail, 'climate.set_temperature on climate.hall, 21°');
  assert.equal(askFor('mcp__claudeos_ha__ha_activate_scene', { scene: 'Movie night' }).detail, 'Movie night');
});

test('a write tool’s card says what will change: on or off, the level, the list, the new name, the minutes', () => {
  assert.equal(askFor('mcp__claudeos_tablet__set_dnd', { on: true }).detail, 'on');
  assert.equal(askFor('mcp__claudeos_tablet__set_volume', { level: 30 }).detail, 'to 30');
  assert.equal(askFor('mcp__claudeos_tablet__adjust_timer', { minutes: 5, label: 'pasta' }).detail, '+5 minutes (pasta)');
  assert.equal(askFor('mcp__claudeos_lists__lists_add', { list: 'shopping', text: 'milk' }).detail, 'milk to shopping');
  assert.equal(askFor('mcp__claudeos_lists__lists_rename', { list: 'Garden', name: 'Plants' }).detail, 'Garden to Plants');
  assert.equal(askFor('mcp__claudeos_lists__lists_clear_done', { list: 'shopping' }).detail, 'shopping, the ticked items, for good');
});

test('the lists and news topic cards name the list, the item and the topic', () => {
  assert.equal(askFor('mcp__claudeos_lists__lists_edit', { list: 'shopping', text: 'milk', to: 'oat milk' }).detail, '“milk” to “oat milk” on shopping');
  assert.equal(askFor('mcp__claudeos_lists__lists_tick', { list: 'shopping', text: 'milk', done: false }).detail, '“milk” on shopping, back on the list');
  assert.equal(askFor('mcp__claudeos_lists__lists_tick', { list: 'shopping', text: 'milk' }).detail, '“milk” on shopping, ticked off');
  assert.equal(askFor('mcp__claudeos_lists__lists_remove', { list: 'shopping', text: 'milk' }).detail, '“milk” from shopping, for good');
  assert.equal(askFor('mcp__claudeos_news__news_set_topic', { topic: 'BBC technology', on: true }).detail, 'BBC technology, on');
  assert.equal(askFor('mcp__claudeos_news__news_set_topic', { topic: 'AP', on: false }).detail, 'AP, off');
});

test('the calendar_edit card shows the new date, start, end and title, so a start-only move is not shown as no change', () => {
  const edit = (x: object) => askFor('mcp__claudeos_calendar__calendar_edit', { title: 'Dentist', date: '2026-12-02', ...x }).detail;
  assert.equal(edit({}), 'Dentist, 2026-12-02');
  assert.equal(edit({ newStart: '09:00' }), 'Dentist, 2026-12-02 at 09:00');
  assert.equal(edit({ newStart: '09:00', newEnd: '10:30' }), 'Dentist, 2026-12-02 at 09:00–10:30');
  assert.equal(edit({ newTitle: 'Check' }), 'Dentist, 2026-12-02 as “Check”');
  assert.equal(edit({ newDate: '2026-12-03', newStart: '09:00' }), 'Dentist, 2026-12-02 to 2026-12-03 at 09:00');
});

test('the calendar_add card names the end time when there is one', () => {
  const add = (x: object) => askFor('mcp__claudeos_calendar__calendar_add', { title: 'Dentist', date: '2026-12-01', ...x }).detail;
  assert.equal(add({ start: '09:00', end: '10:00' }), 'Dentist, 2026-12-01 at 09:00–10:00');
  assert.equal(add({ start: '09:00' }), 'Dentist, 2026-12-01 at 09:00');
  assert.equal(add({}), 'Dentist, 2026-12-01 (all day)');
});

test('the stopwatch card says which action Claude will run', () => {
  assert.equal(askFor('mcp__claudeos_tablet__stopwatch', { action: 'reset' }).detail, 'reset');
  assert.equal(askFor('mcp__claudeos_tablet__stopwatch', { action: 'start' }).detail, 'start');
  assert.equal(describeTool('mcp__claudeos_tablet__stopwatch', { action: 'lap' }).detail, 'lap');
});

test('an alarm or reminder card names its repeat days, and an off or one-time alarm stays the time', () => {
  assert.equal(askFor('mcp__claudeos_tablet__set_alarm', { time: '07:00' }).detail, '07:00');
  assert.equal(askFor('mcp__claudeos_tablet__set_reminder', { time: '07:00', text: 'Take the chicken out', days: [1, 2, 3, 4, 5] }).detail, '07:00 on weekdays: Take the chicken out');
  assert.equal(askFor('mcp__claudeos_tablet__switch_off_alarm', { time: '07:00' }).detail, '07:00');
});

test('the meals cards say next week when the night is next week, and a date needs no suffix', () => {
  assert.equal(askFor('mcp__claudeos_meals__meals_plan', { day: 'Thursday', dinner: 'lasagne', week: 1 }).detail, 'Thursday, next week: lasagne');
  assert.equal(askFor('mcp__claudeos_meals__meals_plan', { day: 'Thursday', dinner: 'lasagne' }).detail, 'Thursday: lasagne');
  assert.equal(askFor('mcp__claudeos_meals__meals_clear', { day: 'Thursday', week: 1 }).detail, 'Thursday, next week');
  assert.equal(askFor('mcp__claudeos_meals__meals_plan', { day: '2026-12-03', dinner: 'soup', week: 1 }).detail, '2026-12-03: soup');
});
