// Claude's weather_forecast says when the forecast has fewer days than were asked for (src/apps/weather/server/tools.ts). Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { weatherForecast } from '../src/apps/weather/server/tools.ts';

const daily = (n: number) => {
  const t = Array.from({ length: n }, (_, i) => `2026-11-${String(28 + i).padStart(2, '0')}`);
  return { time: t, temperature_2m_max: t.map(() => 10), temperature_2m_min: t.map(() => 4), weather_code: t.map(() => 3),
    precipitation_probability_max: t.map(() => 20), wind_speed_10m_max: t.map(() => 12), sunrise: t.map(d => `${d}T07:10`),
    sunset: t.map(d => `${d}T16:20`), uv_index_max: t.map(() => 1) };
};
const fresh = (n: number) => ({ status: 'ok', place: 'Testville', units: 'celsius', wind_unit: 'km/h', daily: daily(n),
  current: { time: '2026-11-28T09:30', temperature_2m: 8, weather_code: 3, apparent_temperature: 6 }, updated: new Date().toISOString() }) as never;

test('fewer days in the forecast than asked: the reply says how many are in it', async () => {
  const r = await weatherForecast({ days: 7 }, async () => fresh(3));
  assert.match(r.content[0].text, /\nOnly 3 days are in the forecast\.$/);
  const one = await weatherForecast({ days: 7 }, async () => fresh(1));
  assert.match(one.content[0].text, /\nOnly 1 day is in the forecast\.$/);
});

test('the days asked are all there: no note', async () => {
  const r = await weatherForecast({ days: 2 }, async () => fresh(3));
  assert.doesNotMatch(r.content[0].text, /Only/);
});
