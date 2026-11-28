// Claude control on the tablet: runs the jobs that sessions ask for and sends each answer back.
//   browser jobs (server/browser.ts)   through the Browser's native bridge (core/web/device.ts)
//   tablet jobs  (server/tablet.ts)    timers, alarms and reminders in the Clock app (its ClockApi), notices (system.ts)
// When it runs: the Claude app mounts at boot with every other app, on the one page that is always loaded, and starts
// the relay then. It stops after IDLE_MS with no job, so the PIN unlock can lapse again. It starts again (and the idle
// time restarts) when a job comes in, when the Claude page is shown, and whenever the Claude app's usage check (every
// 3 to 10 seconds, on screen or off) sees a reply running or waiting for approval: every tool call happens inside such
// a turn, and its approval card comes first, so the relay is listening by the time a call needs it.
import { browser, device, nativeHas } from '../../../core/web/device.ts';
import { store } from '../../../core/web/dom.ts';
import { mediaState, nowPlaying, pauseMedia } from '../../../core/web/media.ts';
import { alreadyPlayingSay, isSameStation, matchStation, playingSay, radioStopHeard } from '../../../core/web/voice-radio.ts';
import type { Station } from '../../../apps/radio/api.ts';
import { batterySay } from '../../../core/web/voice-battery.ts';
import { wifiSay } from '../../../core/web/voice-wifi.ts';
import { autoBrightness, notify, prefs, quietNow } from '../../../core/web/system.ts';
import { setThemeMode, themeMode, type ThemeMode } from '../../../core/web/theme.ts';
import { getClock, getRoutines } from '../../../core/web/voice-commands.ts';
import { articleFor, daysText, sayDuration } from '../../../core/web/voice-parse.ts';
import { call } from './sessions/pin.ts';
import { cur, getControl } from '../../browser/web/state.ts';

type Op = 'read' | 'click' | 'type' | 'screenshot' | 'open' | 'back' | 'timer' | 'alarm' | 'reminder' | 'notify' | 'routine' | 'clock_status' | 'cancel_timer' | 'cancel_alarms' | 'tablet_status' | 'dnd' | 'pause_timer' | 'resume_timer' | 'adjust_timer' | 'list_alarms' | 'volume' | 'theme' | 'switch_off_alarm' | 'radio' | 'radio_stop' | 'radio_saved' | 'stopwatch' | 'switch_on_alarm' | 'brightness';
interface Job { id: string; op: Op; ref?: string; text?: string; args?: Record<string, unknown> }
interface NextReply { ok: boolean; job?: Job | null; error?: string }
type Answer = { ok: boolean; data: string };

const IDLE_MS = 3 * 60e3;      // no job (and no running turn) for this long: stop polling
const RETRY_MS = 5e3;          // locked or offline: try again this often
const MAX_ACTIVE = 20;         // timers and alarms on, in total (the server checks the same with the count sent below)

let running = false;
let lastJobAt = 0;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Start polling for jobs, or keep it going: either way the idle time starts again from now. */
export function startBrowserRelay(): void {
  lastJobAt = Date.now();
  if (running) return;
  running = true;
  void loop();
}

async function loop(): Promise<void> {
  while (running) {
    if (Date.now() - lastJobAt > IDLE_MS) { running = false; return; }
    let r: NextReply;
    try { r = await call<NextReply>('browser/next', { active: getClock()?.active() ?? null }); }
    catch { await sleep(RETRY_MS); continue; }   // locked (the PIN is needed) or no connection: try later
    if (!r.ok) { await sleep(RETRY_MS); continue; }   // the Hub refused (not the PIN): wait, do not spin
    if (!r.job) continue;                        // nothing yet: poll again (the Hub held the request already)
    lastJobAt = Date.now();
    const answer = await run(r.job);
    lastJobAt = Date.now();
    await call('browser/result', { id: r.job.id, ok: answer.ok, data: answer.data }).catch(() => undefined);
  }
}

/** radio_saved: the saved stations (the favourites, then the recent ones not already listed) and what plays now. */
function runRadioSaved(): Answer {
  let favs: Station[] = [], recent: Station[] = [];
  try { favs = JSON.parse(store.get('radio.favs') || '[]') as Station[]; } catch { /* none kept */ }
  try { recent = JSON.parse(store.get('radio.recent') || '[]') as Station[]; } catch { /* none kept */ }
  const seen = new Set<string>();
  const names: string[] = [];
  for (const s of [...favs, ...recent]) {
    const name = (s?.name ?? '').trim();
    if (name && !seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); names.push(name); }
  }
  const list = names.length ? `Saved stations: ${names.join(', ')}.` : 'No radio stations are saved yet.';
  return { ok: true, data: `${list} ${playingSay(nowPlaying(), mediaState())}` };
}

/** stopwatch: start, stop, reset or lap the Clock's stopwatch, with the voice's words (voice-commands.ts). */
function runStopwatch(a: Record<string, unknown>): Answer {
  const clock = getClock();
  if (!clock) return { ok: false, data: 'The tablet’s Clock isn’t ready. Try again in a moment.' };
  const action = str(a.action);
  if (action === 'reset') { clock.stopwatchReset(); return { ok: true, data: 'Stopwatch reset.' }; }
  if (action === 'lap') {
    const n = clock.stopwatchLap();
    return { ok: true, data: n === null ? 'The stopwatch isn’t running.' : `Lap ${n}.` };
  }
  if (action === 'start') return { ok: true, data: clock.stopwatch(true) ? 'Started the stopwatch.' : 'The stopwatch is already running.' };
  // stop: a running stopwatch is stopped; one that is not says where it is
  if (clock.stopwatchRunning()) { clock.stopwatch(false); return { ok: true, data: 'Stopped.' }; }
  const left = clock.stopwatchTime();
  return { ok: true, data: left < 1000 ? 'The stopwatch isn’t running.' : `The stopwatch is already stopped at ${sayDuration(Math.floor(left / 1000) * 1000)}.` };
}

/** radio_stop: pauses the radio that plays, as "stop the radio" does by voice (voice-commands.ts). Says so when no radio is playing. */
function runRadioStop(): Answer {
  if (!radioStopHeard(mediaState())) return { ok: true, data: 'The radio isn’t playing.' };
  pauseMedia();
  return { ok: true, data: 'Stopped.' };
}

/** radio_play: a saved station plays by its name (a favourite, or a recent one), or the last station that played with no name. The Radio app plays it, as "play Radio 2" does. */
function runRadio(a: Record<string, unknown>): Answer {
  let favs: Station[] = [], recent: Station[] = [];
  try { favs = JSON.parse(store.get('radio.favs') || '[]') as Station[]; } catch { /* none kept */ }
  try { recent = JSON.parse(store.get('radio.recent') || '[]') as Station[]; } catch { /* none kept */ }
  const name = str(a.station);
  if (!name) {
    const last = recent[0];
    if (!last) return { ok: true, data: 'No radio station has played yet.' };
    // a station already playing is not restarted (that would drop the stream), as the voice says it
    const already = alreadyPlayingSay(nowPlaying(), mediaState());
    if (already) return { ok: true, data: already };
    dispatchEvent(new CustomEvent('hub:radio-play', { detail: last }));
    return { ok: true, data: `Playing ${last.name}.` };
  }
  const hit = matchStation(name, [...favs, ...recent]);
  if (!hit) return { ok: true, data: `No saved station is called ${name}.` };
  // the same station already playing is said, not restarted (as the voice says it)
  const np = nowPlaying();
  const already = isSameStation(np?.title, hit) ? alreadyPlayingSay(np, mediaState()) : null;
  if (already) return { ok: true, data: already };
  dispatchEvent(new CustomEvent('hub:radio-play', { detail: hit }));
  return { ok: true, data: `Playing ${hit.name}.` };
}

function run(job: Job): Promise<Answer> | Answer {
  if (job.op === 'routine') return runRoutine(job.args || {});
  if (job.op === 'clock_status' || job.op === 'cancel_timer' || job.op === 'cancel_alarms' || job.op === 'pause_timer' || job.op === 'resume_timer' || job.op === 'adjust_timer' || job.op === 'list_alarms' || job.op === 'switch_off_alarm' || job.op === 'switch_on_alarm') return runClock(job.op, job.args || {});
  if (job.op === 'radio') return runRadio(job.args || {});
  if (job.op === 'radio_stop') return runRadioStop();
  if (job.op === 'radio_saved') return runRadioSaved();
  if (job.op === 'stopwatch') return runStopwatch(job.args || {});
  if (job.op === 'tablet_status') return runStatus();
  if (job.op === 'dnd') return runDnd(job.args || {});
  if (job.op === 'volume') return runVolume(job.args || {});
  if (job.op === 'brightness') return runBrightness(job.args || {});
  if (job.op === 'theme') return runTheme(job.args || {});
  if (job.op === 'timer' || job.op === 'alarm' || job.op === 'reminder' || job.op === 'notify') return runTablet(job.op, job.args || {});
  return runBrowser(job);
}

/** The free space on the tablet’s data partition, when the app build reports it: "31.4 GB free of 58.0 GB. ". Empty when it does not. */
function storageSay(): string {
  if (!nativeHas('storage')) return '';
  try {
    const st = device.storage();
    if (!st || !st.total) return '';
    const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;
    return `${gb(st.free)} free of ${gb(st.total)}. `;
  } catch { return ''; }
}

/** The tablet's status for Claude: battery, Wi-Fi, free storage and Do Not Disturb, with the words the voice gives (batterySay, wifiSay). Read only. */
function runStatus(): Answer {
  try {
    // Do Not Disturb is the same flag the Control Center tile and the voice set (prefs.dnd), read here so Claude can tell
    // quiet hours mute chimes and speech too, so say them when Do Not Disturb is off and they are on now
    const quietSay = !prefs.dnd && quietNow() ? 'Quiet hours are on now, so chimes and speech are muted. ' : '';
    return { ok: true, data: `${batterySay(device.battery())} ${wifiSay(device.wifi())} ${storageSay()}${quietSay}Do Not Disturb is ${prefs.dnd ? 'on' : 'off'}.` };
  } catch { return { ok: false, data: 'I can’t read the tablet’s status right now.' }; }
}

/** The screen's mode for Claude: the same modes Settings and the voice set (theme.ts). With none, it says the current mode. */
const THEME_NAMES: Record<ThemeMode, string> = { light: 'light', dark: 'dark', time: 'automatic, by the time of day', system: 'automatic, following the tablet' };
function runTheme(a: Record<string, unknown>): Answer {
  const want = str(a.mode);
  if (!want) return { ok: true, data: `The screen is in ${THEME_NAMES[themeMode()]} mode.` };
  if (!(want in THEME_NAMES)) return { ok: false, data: 'The mode is light, dark, time or system.' };
  const mode = want as ThemeMode;
  if (themeMode() === mode) return { ok: true, data: `It’s already in ${THEME_NAMES[mode]} mode.` };
  setThemeMode(mode);
  return { ok: true, data: `Now in ${THEME_NAMES[mode]} mode.` };
}

/** The media volume for Claude: the voice's steps and words (voice-commands.ts volume and volumeLevel). Read when there is no input. */
function runVolume(a: Record<string, unknown>): Answer {
  let cur: number;
  try { cur = device.volume().media; } catch { return { ok: false, data: 'I can’t check the volume right now.' }; }
  const action = str(a.action), hasLevel = typeof a.level === 'number';
  if (!hasLevel && !action) return { ok: true, data: cur === 0 ? 'The tablet is muted.' : `The volume is at ${Math.round(cur * 100)} percent.` };
  const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
  const v = hasLevel ? clamp01(num(a.level) / 100) : action === 'up' ? clamp01(cur + .15) : action === 'down' ? clamp01(cur - .15) : action === 'mute' ? 0 : action === 'unmute' ? (cur > 0 ? cur : .5) : cur;
  try { device.setVolume('media', v); } catch { return { ok: false, data: 'I can’t change the volume right now.' }; }
  if (v === 0) return { ok: true, data: 'Muted.' };
  if (action === 'up') return { ok: true, data: v >= 1 ? 'That’s as loud as it goes.' : 'Louder.' };
  if (action === 'down') return { ok: true, data: 'Quieter.' };
  return { ok: true, data: `Volume ${Math.round(v * 100)} percent.` };
}

/** The screen's brightness for Claude: the same words and 5 percent floor as the voice (voice-commands.ts brightness). */
function runBrightness(a: Record<string, unknown>): Answer {
  // with Android's auto-brightness on, the backlight is Android's to set: say so, and change nothing
  if (autoBrightness.on) return { ok: true, data: 'Auto-brightness is on, so the screen sets its own brightness.' };
  const cur = prefs.brightness;
  const hasLevel = typeof a.level === 'number', action = str(a.action);
  if (!hasLevel && !action) return { ok: true, data: `The brightness is at ${Math.round(cur * 100)} percent.` };
  const clamp = (x: number) => Math.max(0.05, Math.min(1, x));
  const v = hasLevel ? clamp(num(a.level) / 100) : action === 'up' ? clamp(cur + .25) : clamp(cur - .25);
  prefs.brightness = v;
  if (action === 'up') return { ok: true, data: v >= 1 ? 'That’s as bright as it goes.' : 'Brighter.' };
  if (action === 'down') return { ok: true, data: v <= .05 ? 'That’s as dim as it goes.' : 'Dimmer.' };
  return { ok: true, data: `Brightness ${Math.round(v * 100)} percent.` };
}

/** Do Not Disturb for Claude: the same flag the Control Center tile and the voice set (prefs.dnd). Checked on the server; checked again here. */
function runDnd(a: Record<string, unknown>): Answer {
  if (typeof a.on !== 'boolean') return { ok: false, data: 'Say whether Do Not Disturb is on or off.' };
  if (prefs.dnd === a.on) return { ok: true, data: `Do Not Disturb is already ${a.on ? 'on' : 'off'}.` };
  prefs.dnd = a.on;
  return { ok: true, data: `Do Not Disturb is ${a.on ? 'on' : 'off'}.` };
}

/** The Clock's status and cancels for Claude: the Clock's own state, read or changed here on the tablet. */
function runClock(op: 'clock_status' | 'cancel_timer' | 'cancel_alarms' | 'pause_timer' | 'resume_timer' | 'adjust_timer' | 'list_alarms' | 'switch_off_alarm' | 'switch_on_alarm', args: Record<string, unknown> = {}): Answer {
  const clock = getClock();
  if (!clock) return { ok: false, data: 'The tablet’s Clock isn’t ready. Try again in a moment.' };
  if (op === 'cancel_timer') {
    const label = str(args.label);
    // the named timer's words as the voice says them: the capital first, "You don’t have a pasta timer." when there is none
    if (label) return { ok: true, data: clock.cancelNamedTimer(label) ? `${cap(label)} timer cancelled.` : `You don’t have ${articleFor(label)} ${label} timer.` };
    // the timer in front, named as the voice names it, and how many others stay set (actionTimerName, timerCount)
    const name = clock.actionTimerName(), others = clock.timerCount() - 1;
    if (!clock.cancelTimer()) return { ok: true, data: 'There’s no timer running.' };
    const shown = name ? `${name.charAt(0).toUpperCase()}${name.slice(1)} timer cancelled.` : 'Timer cancelled.';
    return { ok: true, data: `${shown}${others > 0 ? ` ${others} more ${others === 1 ? 'is' : 'are'} still set.` : ''}` };
  }
  if (op === 'adjust_timer') {
    // the same change the voice makes (nudgeTimer on the Clock: the timer in front, capped at an hour)
    const m = typeof args.minutes === 'number' ? args.minutes : 0;
    const label = str(args.label);
    if (label) {
      // a named timer: its words first ("You don’t have a pasta timer."), then the change and the time it has left
      if (!clock.namedTimerLeft(label)) return { ok: true, data: `You don’t have ${articleFor(label)} ${label} timer.` };
      if (!m || !clock.nudgeNamedTimer(label, m)) return { ok: true, data: `The ${label} timer can’t be changed.` };
      const after = clock.namedTimerLeft(label);
      const mins = after ? Math.ceil(after.ms / 60e3) : 0;
      // "to" the timer when adding, "from" it when taking off; the same amount words as the timer in front (below)
      const n = Math.abs(m), amount = n === 60 ? 'an hour' : n === 30 ? 'half an hour' : `${n} minute${n === 1 ? '' : 's'}`;
      return { ok: true, data: `${m > 0 ? 'Added' : 'Took off'} ${amount} ${m > 0 ? 'to' : 'from'} the ${label} timer. It has ${mins} minute${mins === 1 ? '' : 's'} left.` };
    }
    if (!m || !clock.nudgeTimer(m)) return { ok: true, data: 'There’s no timer running.' };
    const n = Math.abs(m), amount = n === 60 ? 'an hour' : n === 30 ? 'half an hour' : `${n} minute${n === 1 ? '' : 's'}`;
    const left = clock.timerLeft();
    const now = left == null ? '' : ` A timer has ${Math.ceil(left / 60e3)} minute${Math.ceil(left / 60e3) === 1 ? '' : 's'} left.`;
    return { ok: true, data: `${m > 0 ? 'Added' : 'Took off'} ${amount}.${now}` };
  }
  if (op === 'pause_timer' || op === 'resume_timer') {
    // the same replies the voice gives (voice-commands.ts), named timer first, then the one in front
    const label = str(args.label), pausing = op === 'pause_timer';
    if (label) {
      // the timer's own state first, as the voice does: "already paused", "already running", or no such timer
      const left = clock.namedTimerLeft(label);
      if (!left) return { ok: true, data: `You don’t have ${articleFor(label)} ${label} timer.` };
      if (pausing && left.paused) return { ok: true, data: `The ${label} timer is already paused.` };
      if (!pausing && !left.paused) return { ok: true, data: `The ${label} timer is already running.` };
      const done = pausing ? clock.pauseNamedTimer(label) : clock.resumeNamedTimer(label);
      return { ok: true, data: done ? `${cap(label)} timer ${pausing ? 'paused' : 'resumed'}.` : `The ${label} timer ${pausing ? 'isn’t running' : 'isn’t paused'}.` };
    }
    if (pausing) return { ok: true, data: clock.pauseTimer() ? 'Timer paused.' : clock.timerPaused() ? 'The timer is already paused.' : 'There’s no timer running.' };
    if (clock.resumeTimer()) return { ok: true, data: 'Timer resumed.' };
    return { ok: true, data: clock.timerLeft() != null && !clock.timerPaused() ? 'The timer is already running.' : 'There’s no paused timer.' };
  }
  if (op === 'list_alarms') {
    // the alarms that are on, soonest first, with their labels and which ones Claude set: up to MAX_ACTIVE, then "and N more"; 24-hour times
    const all = clock.alarmsOn();
    const off = clock.alarmsSwitchedOff();
    // the alarms that are off come after the ones on, so their times are known for switch_on_alarm
    const offSay = off.length ? ` Off: ${off.slice(0, MAX_ACTIVE).map(a => `${hhmm(a.h, a.m)}${a.days.length ? daysText(a.days) : ''}${a.label ? ` (${a.label})` : ''}`).join('; ')}.` : '';
    if (!all.length) return { ok: true, data: `No alarms are on.${offSay}` };
    const parts = all.slice(0, MAX_ACTIVE).map(a => `${hhmm(a.h, a.m)}${a.days.length ? daysText(a.days) : ` ${a.when}`}${a.label ? ` (${a.label})` : ''}${a.claude ? ' (set by Claude)' : ''}`);
    const more = all.length - parts.length;
    const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join('; ')}; and ${parts[parts.length - 1]}`;
    return { ok: true, data: `${all.length} alarm${all.length === 1 ? '' : 's'} on: ${joined}${more ? `, and ${more} more` : ''}.${offSay}` };
  }
  // one alarm by its time (the Clock keeps it in the list, off); the same words as the voice's "turn off my 7 am alarm"
  if (op === 'switch_off_alarm') {
    const h = Number(args.h), m = Number(args.m);
    const n = clock.switchOffAlarm(h, m);
    return { ok: true, data: n === 0 ? `You don’t have an alarm at ${hhmm(h, m)}.` : n === 1 ? `Switched off your ${hhmm(h, m)} alarm.` : `Switched off ${n} alarms at ${hhmm(h, m)}.` };
  }
  if (op === 'switch_on_alarm') {
    const h = Number(args.h), m = Number(args.m);
    const n = clock.switchOnAlarm(h, m);
    return { ok: true, data: n < 0 ? `You don’t have an alarm at ${hhmm(h, m)}.` : n === 0 ? `Your ${hhmm(h, m)} alarm is already on.` : n === 1 ? `Switched on your ${hhmm(h, m)} alarm.` : `Switched on ${n} alarms at ${hhmm(h, m)}.` };
  }
  if (op === 'cancel_alarms') {
    const n = clock.cancelClaudeAlarms();
    return { ok: true, data: n ? `Switched off ${n} ${n === 1 ? 'alarm or reminder' : 'alarms or reminders'} that Claude set. Your own alarms are unchanged.` : 'Claude has no alarms or reminders on.' };
  }
  const left = clock.timerLeft();
  const mins = left == null ? 0 : Math.ceil(left / 60e3);
  // a paused timer keeps its time left, so say it is paused, not counting down (timerPaused on the Clock)
  const timer = left == null ? 'No timer is running.' : `A timer has ${mins} minute${mins === 1 ? '' : 's'} left${clock.timerPaused() ? ', and it is paused' : ''}.`;
  const on = clock.active();
  // the next alarm, with its time and whether it is today, tomorrow or a weekday (nextAlarm on the Clock)
  const next = clock.nextAlarm();
  const alarmSay = next ? ` Next alarm: ${hhmm(next.h, next.m)} ${next.when}.` : '';
  // the stopwatch's time and whether it runs, as the voice says it; nothing when it is at zero
  // the names of the named timers, so a label can be given to pause, resume, cancel or adjust
  const names = clock.timerNames();
  // each named timer with its time left (namedTimerLeft), and "paused" when it is; the voice's words (sayDuration)
  const nameSay = names.length ? ` Named timers: ${names.map(n => { const l = clock.namedTimerLeft(n); return l ? `${n} (${l.paused ? 'paused, ' : ''}${sayDuration(Math.floor(l.ms / 1000) * 1000)} left)` : n; }).join(', ')}.` : '';
  const sw = clock.stopwatchTime();
  const swSay = sw >= 1000 ? ` The stopwatch is ${clock.stopwatchRunning() ? 'running' : 'stopped'} at ${sayDuration(Math.floor(sw / 1000) * 1000)}.` : '';
  return { ok: true, data: `${timer} ${on ? `${on} timer${on === 1 ? '' : 's'} or alarm${on === 1 ? '' : 's'} on.` : 'No timers or alarms are on.'}${alarmSay}${swSay}${nameSay}` };
}

/** "17:05" for the answer, as Claude gave it (24-hour). */
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** The first letter in capitals, for the start of a reply ("Pasta timer paused."). */
const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/** A tablet job: the arguments were checked on the server; checked again here where the Clock's state lives. */
function runTablet(op: 'timer' | 'alarm' | 'reminder' | 'notify', a: Record<string, unknown>): Answer {
  if (op === 'notify') {
    const title = str(a.title).slice(0, 80), body = str(a.body).slice(0, 80);
    if (!title) return { ok: false, data: 'The notification needs a title.' };
    // a ClaudeOS banner, kept in the notification list; with Do Not Disturb on it only goes in the list
    notify({ title, ...(body ? { body } : {}), app: 'claude' }, prefs.dnd);
    return { ok: true, data: prefs.dnd ? 'The notification is in the tablet’s list; Do Not Disturb is on, so no banner showed.' : 'Notification shown on the tablet.' };
  }
  const clock = getClock();
  if (!clock) return { ok: false, data: 'The tablet’s Clock isn’t ready. Try again in a moment.' };
  if (clock.active() >= MAX_ACTIVE) return { ok: false, data: `There are already ${clock.active()} timers and alarms on (the most is ${MAX_ACTIVE}). Ask the user to turn one off in the Clock first.` };
  const label = str(a.label).slice(0, 80);
  if (op === 'timer') {
    const ms = num(a.ms);
    if (!(ms >= 60e3 && ms <= 720 * 60e3)) return { ok: false, data: 'A timer can be from 1 to 720 minutes.' };
    if (!clock.startTimer(ms, label)) return { ok: false, data: 'The timer list is full. Stop a timer first.' };
    const ends = new Date(Date.now() + ms);
    return { ok: true, data: `Timer set for ${str(a.words) || `${Math.round(ms / 60e3)} minutes`}${label ? ` (${label})` : ''}. It rings at ${hhmm(ends.getHours(), ends.getMinutes())}.` };
  }
  const h = num(a.h), m = num(a.m);
  if (!(Number.isInteger(h) && h >= 0 && h <= 23 && Number.isInteger(m) && m >= 0 && m <= 59)) return { ok: false, data: 'That isn’t a time the Clock can use.' };
  if (op === 'reminder' && !label) return { ok: false, data: 'The reminder needs some text to show.' };
  const days = Array.isArray(a.days) ? (a.days as number[]) : [];
  const set = clock.addLabelled(h, m, label, days);
  if (!set) return { ok: false, data: 'The tablet’s Clock is full (20 alarms). Ask the user to delete one in the Clock first.' };
  return op === 'reminder'
    // the repeat days when there are some, else when it rings (as the voice and list_alarms say it)
    ? { ok: true, data: `Reminder set for ${hhmm(h, m)}${days.length ? daysText(days) : ` ${set.when}`}: “${label}”. The Clock will ring and show it then.` }
    : { ok: true, data: `Alarm set for ${hhmm(h, m)}${days.length ? daysText(days) : ` ${set.when}`}${label ? ` (${label})` : ''}.` };
}

/** run_routine (routines/server/tools.ts): the Routines app's runner starts it by id (it reads the routine from the
 *  PC again, so only a saved routine runs) and the answer comes as soon as it has started. */
async function runRoutine(a: Record<string, unknown>): Promise<Answer> {
  const r = a.routine && typeof a.routine === 'object' ? a.routine as { id?: unknown; name?: unknown } : {};
  const id = str(r.id), name = str(r.name).slice(0, 40);
  const api = getRoutines();
  if (!api) return { ok: false, data: 'Routines aren’t ready on the tablet. Try again in a moment.' };
  if (!id) return { ok: false, data: `The tablet couldn’t find the routine ${name || id}.` };
  const res = await api.run(id);
  if (res === 'empty') return { ok: false, data: 'That routine has no steps yet.' };
  if (res === 'offline') return { ok: false, data: 'The PC isn’t answering, so that routine can’t start.' };
  if (res !== 'started') return { ok: false, data: `The tablet couldn’t find the routine ${name || id}.` };
  return { ok: true, data: `Started ${name || 'the routine'} on the tablet.` };
}

/** One browser job through the Browser: the tab on screen (the Browser's current tab) and its native calls.
 *  open and back go through the Browser app's own functions (state.ts BrowserControl); open makes its new tab the
 *  current one, so the read, click, type and screenshot that follow work on it. */
async function runBrowser(job: Job): Promise<Answer> {
  if (job.op === 'open' || job.op === 'back') {
    const control = getControl();
    if (!control) return { ok: false, data: 'The Browser isn’t ready on the tablet. Try again in a moment.' };
    try { return job.op === 'open' ? await control.open(job.text ?? '') : await control.back(); }
    catch (e) { return { ok: false, data: (e as Error).message || 'The Browser could not do that.' }; }
  }
  const tab = cur()?.id;
  if (!tab || !cur().url) return { ok: false, data: 'The Browser has no page open. Open one with browser_open first.' };
  try {
    if (job.op === 'read') return { ok: true, data: JSON.stringify(await browser.readPage(tab)) };
    if (job.op === 'screenshot') return { ok: true, data: await browser.screenshot(tab) };
    if (job.op === 'click') {
      const out = await browser.click(tab, job.ref ?? '');
      return out === 'ok' ? { ok: true, data: 'Clicked.' } : { ok: false, data: 'That element is no longer on the page. Read the page again.' };
    }
    const out = await browser.type(tab, job.ref ?? '', job.text ?? '');
    return out === 'ok' ? { ok: true, data: 'Typed.' } : { ok: false, data: 'That field is no longer on the page. Read the page again.' };
  } catch (e) {
    return { ok: false, data: (e as Error).message || 'The Browser could not run that.' };
  }
}
