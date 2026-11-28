// Claude's Weather tool, as one in-process MCP server (claudeos_weather) that turns.ts adds to each session.
// Read-only: the forecast for the place set in Settings > Apps > Weather (weather.ts, the same read the Weather app uses).
// Each call is an ordinary tool call, so it goes through canUseTool (the approval card on the tablet) first.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { weather } from './weather.ts';
import { nowIndex } from '../web/now-index.ts';
import { airLine, pollenLine } from '../web/air.ts';

const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], ...(isError ? { isError: true } : {}) });

/** The clock time in a forecast's local time string ("2026-11-27T16:21"): "16:21". Empty when there is none. */
export function hourMinute(iso: string | undefined): string {
  return iso ? iso.slice(11, 16) : '';
}

// The sky words the Weather app shows for each WMO code (its table in web/art.ts, in lower case), so Claude says the same
// as the screen: "mostly clear" for 1, "cloudy" for 3, "freezing drizzle" for 56.
const SKY: Record<number, string> = {
  0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'cloudy', 45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'light showers', 81: 'showers', 82: 'heavy showers',
  85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorms', 96: 'thunderstorms, hail', 99: 'thunderstorms, hail',
};

/** One short phrase for a WMO weather code (what Open-Meteo sends), as the Weather app says it. */
export function skyWords(code: number): string {
  return SKY[code] ?? 'cloudy';
}

const dayShort = new Intl.DateTimeFormat([], { weekday: 'short', day: 'numeric', month: 'short' });

/** The weather_forecast reply. read defaults to weather; a throw counts as an error status. */
export async function weatherForecast({ days, hours }: { days?: number; hours?: number }, read: typeof weather = weather) {
  let r;
  try { r = await read(); } catch { r = { status: 'error' as const }; }
  if (r.status === 'no_location') return text('No place is set for the weather yet. The user can pick one in Settings > Apps > Weather.', true);
  if (r.status === 'not_found') return text(`There’s no place called “${r.city}”. The user can pick another in Settings > Apps > Weather.`, true);
  if (r.status !== 'ok') return text('The weather couldn’t be read just now. Try again in a little while.', true);
  const unit = r.units === 'fahrenheit' ? '°F' : '°C';
  const n = Math.min(days ?? 7, r.daily.time.length);
  const rows: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(`${r.daily.time[i]}T12:00:00`);
    rows.push(`${dayShort.format(d)}: high ${Math.round(r.daily.temperature_2m_max[i])}${unit}, low ${Math.round(r.daily.temperature_2m_min[i])}${unit}, `
      + `${skyWords(r.daily.weather_code[i])}, rain ${Math.round(r.daily.precipitation_probability_max[i])}%${r.daily.precipitation_sum?.[i] != null ? ` (${Math.round(r.daily.precipitation_sum[i] * 10) / 10} ${r.precip_unit})` : ''}, wind up to ${Math.round(r.daily.wind_speed_10m_max[i])} ${r.wind_unit}`
      + `, sunrise ${hourMinute(r.daily.sunrise?.[i])}, sunset ${hourMinute(r.daily.sunset?.[i])}, UV ${Math.round(r.daily.uv_index_max?.[i] ?? 0)}`);
  }
  // humidity and wind now, when the forecast has them; a missing number is left out, not shown as 0
  const hum = r.current.relative_humidity_2m;
  const wind = r.current.wind_speed_10m;
  const extra = [
    typeof hum === 'number' ? `humidity ${Math.round(hum)}%` : '',
    typeof wind === 'number' ? `wind ${Math.round(wind)} ${r.wind_unit}` : '',
  ].filter(Boolean);
  const now = `Now ${Math.round(r.current.temperature_2m)}${unit}, ${skyWords(r.current.weather_code)}, feels like ${Math.round(r.current.apparent_temperature)}${unit}`
    + `${extra.map((e) => `, ${e}`).join('')}.`;
  // a forecast kept from before the connection failed says when it was read, so Claude does not call it current
  const ageMin = r.updated ? (Date.now() - Date.parse(r.updated)) / 60000 : 0;
  const stale = ageMin >= 60
    ? `This forecast is from ${new Date(r.updated!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, `
      + `${Math.floor(ageMin / 60)} ${Math.floor(ageMin / 60) === 1 ? 'hour' : 'hours'} ago; the weather service could not be reached. `
    : '';
  // the next hours, from the hourly forecast, starting at the hour that is now (nowIndex, as the Weather app's strip does)
  let hourRows = '';
  if (hours && r.hourly && r.hourly.time?.length) {
    const first = nowIndex(r as never);
    const lines: string[] = [];
    const h = r.hourly;
    for (let i = first; i < Math.min(first + hours, h.time.length); i++) {
      lines.push(`${h.time[i].slice(11, 16)}: ${Math.round(h.temperature_2m[i])}${unit}, ${skyWords(h.weather_code[i])}, rain ${Math.round(h.precipitation_probability?.[i] ?? 0)}%, wind ${Math.round(h.wind_speed_10m?.[i] ?? 0)} ${r.wind_unit}`);
    }
    if (lines.length) {
      // fewer hours left in the forecast than were asked: say so, so the short list is not taken for all of it
      const note = lines.length < hours ? `\nOnly ${lines.length} ${lines.length === 1 ? 'hour is' : 'hours are'} in the forecast.` : '';
      hourRows = `\nNext hours:\n${lines.join('\n')}${note}`;
    }
  }
  // the air quality and the pollen, when the air request answered (airLine and pollenLine are the Weather app's words)
  const airSay = [airLine(r.air ?? null), pollenLine(r.air ?? null)].filter(Boolean).map(x => `${x}.`).join(' ');
  // fewer days in the forecast than were asked for: say so, so the short list is not taken for the whole week
  const dayNote = n < (days ?? 7) ? `\nOnly ${n} ${n === 1 ? 'day is' : 'days are'} in the forecast.` : '';
  return text(`${stale}Weather for ${r.place ?? 'the set place'}. ${now}${airSay ? ` ${airSay}` : ''}\n${rows.join('\n')}${dayNote}${hourRows}`);
}

export const weatherServer = createSdkMcpServer({
  name: 'claudeos_weather',
  version: '1.0.0',
  tools: [
    tool('weather_forecast',
      'Read the weather forecast for the place set in Settings > Apps > Weather on the ClaudeOS tablet: now, and the next days (highs, lows, '
        + 'chance of rain and how much, wind, sunrise and sunset, UV index, air quality and pollen). Read-only. days: how many days, 1 to 7 (the default is 7). '
        + 'hours: optional, how many of the next hours to list, 1 to 24 (for "will it rain this afternoon").',
      { days: z.number().int().min(1).max(7).optional(), hours: z.number().int().min(1).max(24).optional() },
      async (args) => weatherForecast(args)),
  ],
});
