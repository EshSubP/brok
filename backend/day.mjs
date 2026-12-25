import fs from 'node:fs';
import path from 'node:path';
import { db, save } from './store.mjs';
import * as P from './platform.mjs';
import { haiku } from './brain.mjs';

const DIR = path.join(P.DATA, 'day');
const DAY_STARTS_H = 4;
const AWAY_IDLE_S = 120;
const MERGE_GAP_MIN = 0.5;
const FOCUS_MIN = 25, FOCUS_BREAK_MIN = 1.5;
const STRETCH_GAP_MIN = 5, STRETCH_MIN = 10;
const NUDGE_EVERY_MS = 3600_000, NUDGE_SHOW_MS = 120_000;
const EVENING_H = 18;
const KEEP_DAYS = 90;

export const CATS = [
  { id: 'build', name: 'Building', focus: true },
  { id: 'watch', name: 'Watching' },
  { id: 'learn', name: 'Learning', focus: true },
  { id: 'admin', name: 'Admin' },
  { id: 'talk', name: 'Talking' },
  { id: 'social', name: 'Social' },
  { id: 'other', name: 'Other' },
];
const CAT_IDS = new Set(CATS.map((c) => c.id));
const BROWSERS = /^(Google Chrome|Brave Browser|Safari|Arc|Firefox|Microsoft Edge|Dia|Comet|Opera|Vivaldi|Orion|Zen)$/;
const BROWSER_TAIL = /\s+[-–—]\s+(Google Chrome|Brave|Safari|Arc|Mozilla Firefox|Microsoft​? Edge|Opera|Vivaldi|Orion|Zen Browser)$/;
const STATUS_TAIL = /(\s+[-–—]\s+(Audio playing|Audio muted|Camera or microphone recording|Camera recording|Microphone recording|Sharing screen|Network error|Bluetooth device connected|Using Bluetooth|Picture in picture))+$/i;
const AUDIO = /[-–—]\s+Audio playing|\s🔊$/i;
const SOUND_MARK = /\s*🔊$/;
const PRIVATE = /\b(Private Browsing|Incognito|Private Window)\b/i;
const RENAME = { Code: 'VS Code', 'zoom.us': 'Zoom', iTerm2: 'iTerm', 'Brave Browser': 'Brave' };
const MEETINGS = new Set(['Zoom', 'Microsoft Teams', 'FaceTime', 'Google Meet', 'Webex', 'Around', 'Tuple']);
const KNOWN = {
  build: ['VS Code', 'Cursor', 'Xcode', 'Terminal', 'iTerm', 'Warp', 'Ghostty', 'Figma', 'Zed', 'GitHub', 'Vercel', 'Claude', 'Linear', 'Sublime Text', 'Nova', 'Android Studio', 'DevTools', 'IntelliJ IDEA', 'PyCharm', 'WebStorm', 'Brok'],
  learn: ['Obsidian', 'Preview', 'Books', 'Kindle', 'Readwise', 'Wikipedia', 'Medium', 'Stack Overflow', 'MDN Web Docs'],
  talk: ['Slack', 'Discord', 'Messages', 'WhatsApp', 'Telegram', 'Zoom', 'Microsoft Teams', 'FaceTime', 'Google Meet', 'Signal', 'Mail', 'Gmail', 'Outlook', 'Superhuman'],
  admin: ['Calendar', 'Finder', 'System Settings', 'Reminders', 'Notes', 'Google Calendar', 'Google Drive', 'Numbers', 'Excel', 'Google Sheets', '1Password', 'Notion', 'Activity Monitor'],
  watch: ['YouTube', 'Netflix', 'Prime Video', 'Disney+', 'Twitch', 'IINA', 'VLC', 'QuickTime Player', 'TV', 'Spotify', 'Music'],
  social: ['X', 'Twitter', 'Instagram', 'Reddit', 'TikTok', 'Facebook', 'LinkedIn', 'Threads', 'Bluesky'],
};
const known = new Map(Object.entries(KNOWN).flatMap(([c, list]) => list.map((k) => [k.toLowerCase(), c])));
const NAMES = Object.values(KNOWN).flat().filter((k) => k.length > 3);

fs.mkdirSync(DIR, { recursive: true });
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dayOf = (t) => ymd(new Date(t - DAY_STARTS_H * 3600_000));
const midnight = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const fileOf = (day) => path.join(DIR, `${day}.jsonl`);
const cfg = () => {
  const c = (db.day ||= {});
  c.never ||= []; c.cats ||= {}; c.mine ||= {}; c.summaries ||= {}; c.ideas ||= {}; c.quiet ||= {}; c.displays ||= {}; c.seen ||= {};
  c.goal ||= 240; c.nudgeAfter ||= 50;
  if (c.paused === true) c.paused = { until: null };
  return c;
};
const pausedNow = () => { const p = cfg().paused; return !!p && (!p.until || p.until > Date.now()); };

export function siteOf(app, title) {
  if (!BROWSERS.test(app || '')) return RENAME[app] || app || '';
  const t = cleanTitle(app, title);
  if (/^DevTools\s+[-–—]\s/.test(t)) return 'DevTools';
  if (/ \/ X$/.test(t)) return 'X';
  const parts = t.split(/\s+[-–—|·•]\s+/).map((s) => s.trim()).filter(Boolean);
  const last = parts.length > 1 ? parts[parts.length - 1] : '';
  const site = last.replace(/^\(\d+\)\s*/, '');
  if (site && site.length <= 28 && !/[@()]/.test(site) && !/^\d/.test(site)) return site;
  for (const k of NAMES) if (t.toLowerCase().includes(k.toLowerCase())) return k;
  return RENAME[app] || app;
}
const cleanTitle = (app, title) => String(title || '').replace(SOUND_MARK, '').replace(BROWSER_TAIL, '').replace(STATUS_TAIL, '').trim();

export function categoryOf(key) {
  const c = cfg();
  return c.mine[key] || known.get(String(key).toLowerCase()) || c.cats[key] || 'other';
}
const catBy = (key) => (cfg().mine[key] ? 'user' : 'brok');

let live = null, lastEvening = 0;

const CAL_EVERY_MS = 10 * 60_000, SOON_MIN = 15;
const SWITCH_WINDOW_MS = 15 * 60_000, SWITCH_LIMIT = 40;
const cal = { day: '', at: 0, events: [], busy: false, error: '' };
async function refreshCalendar(force = false) {
  const c = cfg(), day = dayOf(Date.now());
  if (!c.calendar || cal.busy || (!force && cal.day === day && Date.now() - cal.at < CAL_EVERY_MS)) return;
  cal.busy = true;
  try {
    const { mascotPost } = await import('./mascotlink.mjs');
    const from = midnight(day), to = from + 86_400_000;
    const r = await mascotPost('/pim', { op: 'events', args: { from, to } }, { timeoutMs: 30_000 });
    const out = await r.json();
    if (out?.error) throw new Error(out.error);
    cal.events = (Array.isArray(out) ? out : []).filter((e) => !e.allDay && e.end > e.start).map((e) => ({ title: String(e.title || 'Meeting').slice(0, 80), start: +e.start, end: +e.end, who: (e.attendees || []).slice(0, 12), where: String(e.location || e.url || '').slice(0, 200) }));
    cal.day = day; cal.at = Date.now(); cal.error = '';
  } catch (e) { cal.error = e.message || 'Calendar not available'; cal.at = Date.now(); }
  finally { cal.busy = false; }
}
function calendarMeetings(day) {
  if (!cfg().calendar || cal.day !== day) return [];
  const m0 = midnight(day);
  return cal.events.map((e) => ({ start: r1((e.start - m0) / 60000), end: r1((e.end - m0) / 60000), title: e.title, calendar: true }));
}
function nextMeeting() {
  if (!cfg().calendar) return null;
  const t = Date.now(), e = cal.events.filter((x) => x.start > t && x.start - t <= SOON_MIN * 60_000).sort((a, b) => a.start - b.start)[0];
  return e ? { title: e.title, start: e.start } : null;
}
export function upcoming(startingNow = false) {
  if (!cfg().calendar) return null;
  const t = Date.now(), e = cal.events.filter((x) => x.end > t && (!startingNow || (x.start - t < SOON_MIN * 60_000 && t - x.start < SOON_MIN * 60_000))).sort((a, b) => a.start - b.start)[0];
  return e ? { ...e } : null;
}
export function addSamples(list) {
  const c = cfg();
  if (!Array.isArray(list)) return 0;
  const never = new Set(c.never);
  const paused = pausedNow();
  const lines = {};
  let moved = false;
  for (const s of list.slice(0, 2000)) {
    const t = Number(s.t);
    if (!t || Math.abs(Date.now() - t) > 3 * 86_400_000) continue;
    let row;
    if (paused) row = { t, p: 1 };
    else {
      const f = s.front || {};
      const hide = (app, title) => never.has(app) || never.has(siteOf(app, title)) || PRIVATE.test(title || '');
      for (const d of s.screens || []) if (d.name) moved = noteDisplay(c, d, t) || moved;
      row = {
        t, i: Math.round(Number(s.idle) || 0), l: s.locked ? 1 : 0,
        f: f.app ? (hide(f.app, f.title) ? ['Private', ''] : [f.app, f.secret ? '' : String(f.title || '').slice(0, 200)]) : null,
        s: (s.screens || []).slice(0, 4).map((d) => [d.name || `Display ${(d.display | 0) + 1}`, (d.windows || []).slice(0, 3).map((w) => (hide(w.app, w.title) ? ['Private', '', Number(w.share) || 0, w.front ? 1 : 0] : [w.app, String(w.title || '').slice(0, 200), Number(w.share) || 0, w.front ? 1 : 0]))]),
      };
      moved = watchLive(row) || moved;
    }
    (lines[dayOf(t)] ||= []).push(JSON.stringify(row));
  }
  let n = 0;
  for (const [day, rows] of Object.entries(lines)) { fs.appendFileSync(fileOf(day), rows.join('\n') + '\n'); n += rows.length; delete cache[day]; }
  if (moved) save();
  refreshCalendar().catch(() => {});
  if (Date.now() - lastEvening > 10 * 60_000) { lastEvening = Date.now(); evening().catch(() => {}); prune(); }
  return n;
}

function noteDisplay(c, d, t) {
  const was = c.displays[d.name], next = { name: d.name, builtIn: !!d.builtIn, main: !!d.main, w: d.w, h: d.h, seen: t };
  c.displays[d.name] = next;
  return !was || ['builtIn', 'main', 'w', 'h'].some((k) => was[k] !== next[k]);
}

function prune() {
  const cut = dayOf(Date.now() - KEEP_DAYS * 86_400_000);
  for (const f of fs.readdirSync(DIR)) if (f.endsWith('.jsonl') && f.slice(0, 10) < cut) try { fs.unlinkSync(path.join(DIR, f)); } catch {}
}

function read(day) {
  try { return fs.readFileSync(fileOf(day), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).sort((a, b) => a.t - b.t); } catch { return []; }
}

function stateOf(r) {
  if (r.p) return { app: null, cat: 'other', paused: true };
  const displayOf = (app) => (r.s || []).find(([, ws]) => ws.some((w) => w[0] === app && w[3]))?.[0] || null;
  const front = r.f ? { key: siteOf(r.f[0], r.f[1]), title: cleanTitle(r.f[0], r.f[1]), display: displayOf(r.f[0]) } : null;
  const side = (r.s || []).flatMap(([d, ws]) => ws.filter((w) => !w[3] && (w[2] >= 0.3 || AUDIO.test(w[1]))).map((w) => ({ key: siteOf(w[0], w[1]), title: cleanTitle(w[0], w[1]), display: d, audio: AUDIO.test(w[1]) })));
  const idle = r.l || r.i >= AWAY_IDLE_S || !front;
  if (!idle) return { app: front.key, cat: categoryOf(front.key), title: front.title, display: front.display };
  if (!r.l && front && categoryOf(front.key) === 'watch' && r.i < 3600) return { app: front.key, cat: 'watch', title: front.title, display: front.display };
  const watching = !r.l && r.i < 3600 && side.find((w) => categoryOf(w.key) === 'watch' && (w.audio || r.i < 1800));
  if (watching) return { app: watching.key, cat: 'watch', title: watching.title, display: watching.display, side: true };
  return { app: null, cat: 'away' };
}

const cache = {};
function segmentsOf(day) {
  if (cache[day]) return cache[day];
  const rows = read(day), base = midnight(day);
  const segs = [], lanes = {};
  const put = (list, s) => {
    const last = list[list.length - 1];
    if (last && last.app === s.app && last.cat === s.cat && !!last.paused === !!s.paused && !!last.onscreen === !!s.onscreen && s.start - last.end <= MERGE_GAP_MIN) { last.end = s.end; if (s.title) last.title = s.title; }
    else list.push(s);
  };
  for (let n = 0; n < rows.length; n++) {
    const r = rows[n];
    const start = (r.t - base) / 60000;
    const len = Math.min(0.5, n + 1 < rows.length ? (rows[n + 1].t - r.t) / 60000 : 1 / 6);
    if (len <= 0) continue;
    const st = stateOf(r);
    put(segs, { start, end: start + len, app: st.app, cat: st.cat, title: st.title || '', display: st.display || null, paused: st.paused || undefined });
    if (st.paused || st.cat === 'away') continue;
    for (const [d, ws] of r.s || []) {
      if (typeof d === 'number') continue;
      const front = ws.find((w) => w[3]);
      const top = front || ws.filter((w) => w[2] >= 0.15 || AUDIO.test(w[1])).sort((a, b) => b[2] - a[2])[0];
      if (!top) continue;
      const key = siteOf(top[0], top[1]);
      put((lanes[d] ||= []), { start, end: start + len, app: key, cat: categoryOf(key), title: cleanTitle(top[0], top[1]), display: d, onscreen: !(front && key === st.app) });
    }
  }
  return (cache[day] = { segs, lanes, rows: rows.length });
}

function totals(segs) {
  const byCat = {}, byApp = {}, pairs = {}, switchesByHour = Array(24).fill(0);
  let switches = 0, prev = null;
  for (const s of segs) {
    if (s.paused) continue;
    const d = s.end - s.start;
    byCat[s.cat] = (byCat[s.cat] || 0) + d;
    if (!s.app) continue;
    byApp[s.app] = (byApp[s.app] || 0) + d;
    if (prev && s.app !== prev) { switches++; switchesByHour[Math.floor(s.start / 60) % 24]++; const k = [prev, s.app].sort().join('\u0000'); pairs[k] = (pairs[k] || 0) + 1; }
    prev = s.app;
  }
  const away = byCat.away || 0;
  const active = Object.entries(byCat).filter(([k]) => k !== 'away').reduce((a, [, v]) => a + v, 0);
  return { byCat, byApp, switches, switchesByHour, pairs: Object.entries(pairs).map(([k, n]) => { const [a, b] = k.split('\u0000'); return { a, b, n }; }).sort((x, y) => y.n - x.n).slice(0, 5), active, away };
}

const isFocusCat = (cat) => !!CATS.find((c) => c.id === cat)?.focus;
function focusBlocks(segs) {
  const out = [];
  let cur = null;
  for (const s of segs) {
    const d = s.end - s.start;
    if (isFocusCat(s.cat)) {
      if (cur && s.start - cur.end <= FOCUS_BREAK_MIN + 0.01) { cur.end = s.end; cur.apps[s.app] = (cur.apps[s.app] || 0) + d; }
      else { if (cur) out.push(cur); cur = { start: s.start, end: s.end, apps: { [s.app]: d } }; }
    } else if (cur && d > FOCUS_BREAK_MIN) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.filter((b) => b.end - b.start >= FOCUS_MIN).map((b) => ({ start: r1(b.start), end: r1(b.end), main: Object.entries(b.apps).sort((x, y) => y[1] - x[1])[0][0], apps: Object.fromEntries(Object.entries(b.apps).map(([k, v]) => [k, r1(v)])) }));
}

function stretches(segs) {
  const out = [];
  let cur = null;
  for (const s of segs) {
    if (s.cat !== 'watch' && s.cat !== 'social') continue;
    if (cur && cur.app === s.app && s.start - cur.end <= STRETCH_GAP_MIN) cur.end = s.end;
    else { if (cur) out.push(cur); cur = { app: s.app, cat: s.cat, start: s.start, end: s.end }; }
  }
  if (cur) out.push(cur);
  return out.filter((x) => x.end - x.start >= STRETCH_MIN).map((x) => ({ ...x, start: r1(x.start), end: r1(x.end) }));
}

function bucket(segs, from, to, size) {
  const out = [];
  for (let t = from; t < to; t += size) {
    const w = {};
    for (const s of segs) { const o = Math.min(s.end, t + size) - Math.max(s.start, t); if (o > 0) w[s.paused ? 'paused' : s.cat] = (w[s.paused ? 'paused' : s.cat] || 0) + o; }
    const top = Object.entries(w).sort((a, b) => b[1] - a[1])[0];
    const filled = Object.values(w).reduce((a, b) => a + b, 0);
    out.push(top && filled >= size * 0.5 ? top[0] : null);
  }
  const runs = [];
  out.forEach((c, i) => {
    const s = from + i * size, last = runs[runs.length - 1];
    if (last && last.cat === c) last.end = s + size; else runs.push({ cat: c, start: s, end: s + size });
  });
  return runs.filter((r) => r.cat).map((r) => (r.cat === 'paused' ? { ...r, cat: 'other', paused: true } : r));
}

const r1 = (x) => Math.round(x * 10) / 10;
const onScreenOf = (lanes) => {
  const o = {};
  for (const list of Object.values(lanes)) for (const s of list) if (s.onscreen) o[s.app] = (o[s.app] || 0) + s.end - s.start;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]).filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]).slice(0, 20));
};

function videosOf(day) {
  if (!cfg().videoTitles) return [];
  const rows = read(day), mins = new Map();
  for (let n = 0; n < rows.length; n++) {
    const r = rows[n], f = r.f;
    if (!f || !f[1] || r.p || (r.i || 0) > 120) continue;
    const site = siteOf(f[0], f[1]);
    if (categoryOf(site) !== 'watch') continue;
    const name = cleanTitle(f[0], f[1]).split(/\s+[-–—|]\s+/).slice(0, -1).join(' - ').replace(/^\(\d+\)\s*/, '').trim();
    if (!name) continue;
    const len = Math.min(0.5, n + 1 < rows.length ? (rows[n + 1].t - r.t) / 60000 : 1 / 6);
    const k = `${site}\u0000${name}`;
    mins.set(k, (mins.get(k) || 0) + len);
  }
  return [...mins].filter(([, m]) => m >= 2).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, m]) => { const [site, title] = k.split('\u0000'); return { site, title, min: Math.round(m) }; });
}

export function aggregate(day = dayOf(Date.now()), { full = false } = {}) {
  const { segs, lanes, rows } = segmentsOf(day);
  const t = totals(segs), blocks = focusBlocks(segs);
  const isToday = day === dayOf(Date.now());
  const now = isToday ? r1((Date.now() - midnight(day)) / 60000) : null;
  const longest = blocks.slice().sort((a, b) => (b.end - b.start) - (a.end - a.start))[0] || null;
  const meetings = [];
  for (const s of segs) if (s.app && MEETINGS.has(s.app)) { const last = meetings[meetings.length - 1]; if (last && s.start - last.end < 5) last.end = r1(s.end); else meetings.push({ start: r1(s.start), end: r1(s.end), title: s.app }); }
  const first = segs.find((s) => s.cat !== 'away')?.start ?? null, last = segs.length ? segs[segs.length - 1].end : null;
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1]));
  const out = {
    date: day, rows, now, first: first == null ? null : r1(first), last: last == null ? null : r1(last),
    active: Math.round(t.active), away: Math.round(t.away), byCat: round(t.byCat), byApp: Object.fromEntries(Object.entries(round(t.byApp)).filter(([, v]) => v >= 1)),
    onScreen: onScreenOf(lanes), focus: Math.round(blocks.reduce((a, b) => a + b.end - b.start, 0)), focusGoal: cfg().goal,
    blocks, longest, switches: t.switches, switchesByHour: t.switchesByHour, pairs: t.pairs,
    videos: videosOf(day), meetings: [...meetings.filter((m) => m.end - m.start >= 5), ...calendarMeetings(day)].sort((a, b) => a.start - b.start), stretches: stretches(segs),
    paused: segs.filter((s) => s.paused).map((s) => ({ start: r1(s.start), end: r1(s.end) })),
    runs5: first == null ? [] : bucket(segs, Math.floor(first / 5) * 5, Math.ceil((now ?? last) / 5) * 5, 5),
  };
  if (full) {
    const apps = {};
    for (const s of [...segs, ...Object.values(lanes).flat()]) if (s.app && !apps[s.app]) apps[s.app] = { name: s.app, cat: categoryOf(s.app), catBy: catBy(s.app) };
    const trim = (s) => ({ start: r1(s.start), end: r1(s.end), app: s.app, cat: s.cat, title: s.title || undefined, display: s.display || undefined, onscreen: s.onscreen || undefined, paused: s.paused || undefined });
    out.segments = segs.map(trim);
    out.lanes = Object.entries(lanes).map(([id, list]) => ({ id, ...(cfg().displays[id] || { name: id }), segments: list.map(trim) }));
    out.apps = apps;
    out.runs3 = first == null ? [] : bucket(segs, Math.floor(first / 3) * 3, Math.ceil((now ?? last) / 3) * 3, 3);
    out.usual = usual(day);
  }
  return out;
}

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
function usual(day) {
  const base = midnight(day);
  const past = [1, 2, 3, 4].map((w) => dayOf(base + 12 * 3600_000 - w * 7 * 86_400_000)).filter((d) => fs.existsSync(fileOf(d))).map((d) => aggregate(d)).filter((a) => a.active >= 60);
  if (past.length < 2) return null;
  const byCat = {};
  for (const c of [...CATS.map((x) => x.id), 'away']) byCat[c] = median(past.map((a) => a.byCat[c] || 0));
  return { days: past.length, active: median(past.map((a) => a.active)), focus: median(past.map((a) => a.focus)), switches: median(past.map((a) => a.switches)), byCat };
}

export function week(end = Date.now()) {
  const days = Array.from({ length: 7 }, (_, n) => dayOf(end - (6 - n) * 86_400_000));
  const aggs = days.map((d) => aggregate(d));
  const focusByHour = aggs.map((a) => {
    const m = Array(14).fill(0);
    for (const b of a.blocks) for (let h = 7; h < 21; h++) m[h - 7] += Math.max(0, Math.min(b.end, (h + 1) * 60) - Math.max(b.start, h * 60));
    return { date: a.date, minutes: m.map(Math.round) };
  });
  const best = aggs.reduce((x, a) => (!x || a.focus > x.focus ? a : x), null);
  const longest = aggs.flatMap((a) => (a.longest ? [{ date: a.date, ...a.longest }] : [])).sort((x, y) => (y.end - y.start) - (x.end - x.start))[0] || null;
  const prev = Array.from({ length: 7 }, (_, n) => aggregate(dayOf(end - (13 - n) * 86_400_000)));
  const byCatLastWeek = {};
  for (const a of prev) for (const [k, v] of Object.entries(a.byCat)) byCatLastWeek[k] = (byCatLastWeek[k] || 0) + v;
  return { from: days[0], to: days[6], days: aggs.map((a) => ({ date: a.date, byCat: a.byCat, focus: a.focus, switches: a.switches, active: a.active, away: a.away })), focusByHour, byCatLastWeek, best: best && best.focus ? { date: best.date, focus: best.focus } : null, longest };
}

export async function learnCategories(day = dayOf(Date.now())) {
  const c = cfg();
  const a = aggregate(day, { full: true });
  const unknown = Object.keys(a.apps).filter((k) => k !== 'Private' && !c.mine[k] && !known.has(k.toLowerCase()) && !c.cats[k] && !BROWSERS.test(k)).slice(0, 40);
  if (!unknown.length) return 0;
  const raw = await haiku(`Sort each app or website name into one category id: build (making things: code, design, writing work), learn (reading, docs, courses), talk (chat, email, calls), admin (files, settings, calendars, money, planning), watch (video and music), social (feeds), other (unclear or general web). Reply with JSON only: {"name": "id"}.`, unknown.join('\n')).catch(() => '');
  let got = {};
  try { got = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch {}
  let n = 0;
  for (const k of unknown) if (CAT_IDS.has(got[k])) { c.cats[k] = got[k]; n++; }
  if (n) { save(); for (const d of Object.keys(cache)) delete cache[d]; }
  return n;
}

const mins = (m) => Math.round(m);
const hhmm = (x) => `${pad(Math.floor(x / 60) % 24)}:${pad(Math.round(x % 60) % 60)}`;
const dur = (m) => { m = Math.round(m); if (m < 60) return `${m}m`; const h = Math.floor(m / 60), r = m % 60; return r ? `${h}h ${r}m` : `${h}h`; };
const gainText = (m) => (m < 15 ? '' : m < 25 ? 'about 20m back' : m < 35 ? 'about 30m back' : m < 50 ? 'about 40m back' : m < 75 ? 'about 1h back' : m < 105 ? 'about 1h 30m back' : 'about 2h back');

function candidates(a, day) {
  const c = cfg(), out = [];
  const byApp = {};
  for (const s of a.stretches) (byApp[s.app] ||= []).push(s);
  for (const [app, list] of Object.entries(byApp)) {
    const total = list.reduce((x, s) => x + s.end - s.start, 0);
    if (list.length >= 2 && total >= 40) out.push({ id: `batch:${app}`, kind: 'batch', app, cat: list[0].cat, stretches: list.map((s) => `${hhmm(s.start)} to ${hhmm(s.end)}`), totalMin: mins(total), ranges: list.map((s) => [s.start, s.end]) });
  }
  for (const p of a.pairs) if (p.n >= 25) {
    const peak = a.switchesByHour.map((n, h) => [h, n]).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([h]) => `${pad(h)}:00`);
    out.push({ id: `checkin:${[p.a, p.b].sort().join('+')}`, kind: 'checkin', apps: [p.a, p.b], swaps: p.n, busiestHours: peak });
  }
  if (a.longest && a.longest.end - a.longest.start >= 60) out.push({ id: `protect:${Math.floor(a.longest.start / 60)}`, kind: 'protect', from: hhmm(a.longest.start), to: hhmm(a.longest.end), minutes: mins(a.longest.end - a.longest.start), on: a.longest.main, ranges: [[a.longest.start, a.longest.end]] });
  return out.filter((x) => c.ideas[x.id]?.state !== 'dismissed' && !(c.ideas[x.id]?.state === 'kept' && x.kind !== 'protect'));
}

function beforeAfter() {
  const c = cfg();
  const tried = Object.entries(c.ideas).filter(([, v]) => v.state === 'trying' && v.since && Date.now() - midnight(v.since) >= 3 * 86_400_000).sort((x, y) => (y[1].since > x[1].since ? 1 : -1))[0];
  if (!tried) return null;
  const [id, v] = tried, since = midnight(v.since);
  const span = (from, to) => { const ds = []; for (let t = from; t < to; t += 86_400_000) ds.push(aggregate(dayOf(t + 12 * 3600_000))); return ds.filter((x) => x.active >= 60); };
  const after = span(since, Date.now() - 86_400_000), before = span(since - 7 * 86_400_000, since);
  if (after.length < 2 || before.length < 2) return null;
  const avg = (xs, f) => Math.round(xs.reduce((s, x) => s + f(x), 0) / xs.length);
  const avgBlock = (x) => (x.blocks.length ? x.focus / x.blocks.length : 0);
  const app = id.split(':')[1]?.split('+')[0];
  const rows = [
    { label: 'Average focus stretch', sub: 'Building and Learning', before: avg(before, avgBlock), after: avg(after, avgBlock), unit: 'min' },
    { label: 'Switches a day', sub: 'Every app', before: avg(before, (x) => x.switches), after: avg(after, (x) => x.switches), unit: 'count' },
  ];
  if (app) rows.push({ label: `Time in ${app}`, sub: 'A day', before: avg(before, (x) => x.byApp[app] || 0), after: avg(after, (x) => x.byApp[app] || 0), unit: 'min' });
  return { ideaId: id, title: v.title || '', since: v.since, days: after.length, rows };
}

export async function summary(day = dayOf(Date.now()), { fresh = false } = {}) {
  const c = cfg();
  const cached = c.summaries[day];
  if (!fresh && cached && Date.now() - cached.at < 30 * 60_000) return withState(cached);
  await learnCategories(day).catch(() => {});
  const a = aggregate(day);
  if (a.active < 20) return { at: Date.now(), date: day, headline: 'Not much tracked yet today.', line: '', wins: [], ideas: [] };
  const cand = candidates(a, day);
  const facts = {
    from: a.first != null && hhmm(a.first), to: a.last != null && hhmm(a.last), onMac: dur(a.active), away: dur(a.away), focused: dur(a.focus), switches: a.switches,
    byCategory: Object.fromEntries(Object.entries(a.byCat).map(([k, v]) => [CATS.find((x) => x.id === k)?.name || 'Away', dur(v)])),
    topAppsAndSites: Object.entries(a.byApp).slice(0, 10).map(([k, v]) => `${k}: ${dur(v)}`),
    onOtherScreensNotInFront: Object.entries(a.onScreen).slice(0, 5).map(([k, v]) => `${k}: ${dur(v)}`),
    focusStretches: a.blocks.map((b) => `${hhmm(b.start)} to ${hhmm(b.end)} in ${b.main}`),
    usual: usual(day), candidates: cand.map(({ ranges, ...x }) => x),
  };
  const raw = await haiku(`You look at how someone spent their day on their Mac and write kind, specific notes. They are a person, not a machine: YouTube and scrolling are fine and never shameful. Never scold or moralise, never use the words wasted, too much or only. Say what happened, then what could change if they want time back, with the numbers and times you see. Name what went well. UK English. Never use dashes or hyphens as punctuation in the text. Times as 13:40. Durations as 1h 20m.
Reply with JSON only:
{"headline": "one or two sentences about the day, warm and plain",
 "line": "one short line for a glance, under 110 characters, the single most useful thing",
 "wins": ["up to 2 short lines about what went well"],
 "ideas": [{"id": "an id from candidates", "title": "short, a suggestion", "body": "one or two sentences: what happened and why it matters, with numbers", "gainMin": number, "why": ["2 or 3 short facts behind it"]}]}
Use at most 3 ideas, only from the candidates given, biggest gain first. A protect idea is a celebration with gainMin 0. If nothing stands out, give fewer.`, JSON.stringify(facts)).catch(() => '');
  let got = {};
  try { got = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch {}
  const byId = new Map(cand.map((x) => [x.id, x]));
  const ideas = (got.ideas || []).filter((i) => byId.has(i.id)).slice(0, 3).map((i) => {
    const k = byId.get(i.id), gain = Math.max(0, Math.round(Number(i.gainMin) || 0));
    return { id: i.id, kind: k.kind, title: String(i.title || '').slice(0, 80), body: String(i.body || '').slice(0, 320), gainMin: k.kind === 'protect' ? 0 : gain, gainText: k.kind === 'protect' ? 'keep this' : gainText(gain), why: (i.why || []).slice(0, 3).map((x) => String(x).slice(0, 140)), app: k.app || k.apps?.[0] || k.on, ranges: k.ranges || [] };
  });
  const out = { at: Date.now(), date: day, headline: String(got.headline || '').slice(0, 400), line: String(got.line || '').slice(0, 140), wins: (got.wins || []).slice(0, 2).map((x) => String(x).slice(0, 160)), ideas };
  c.summaries[day] = out;
  for (const d of Object.keys(c.summaries).sort().slice(0, -30)) delete c.summaries[d];
  save();
  return withState(out);
}
function withState(s) {
  const c = cfg();
  return { ...s, ideas: (s.ideas || []).map((i) => ({ ...i, state: c.ideas[i.id]?.state || 'new', since: c.ideas[i.id]?.since || null })), beforeAfter: beforeAfter() };
}

export function ideaAction(id, action) {
  const c = cfg();
  const title = Object.values(c.summaries).flatMap((s) => s.ideas || []).find((i) => i.id === id)?.title || '';
  if (action === 'try') c.ideas[id] = { state: 'trying', since: dayOf(Date.now()), title };
  else if (action === 'dismiss') c.ideas[id] = { state: 'dismissed', at: Date.now(), title };
  else if (action === 'keep') c.ideas[id] = { state: 'kept', at: Date.now(), title };
  else if (action === 'undo') delete c.ideas[id];
  else throw new Error('Unknown action');
  save();
  return c.ideas[id] || null;
}

async function evening() {
  const day = dayOf(Date.now()), h = new Date().getHours();
  const c = cfg();
  if (h < EVENING_H || c.seen[day] !== undefined) return;
  const a = aggregate(day);
  if (a.active < 120) return;
  await summary(day, { fresh: true });
  c.seen[day] = false;
  for (const d of Object.keys(c.seen).sort().slice(0, -14)) delete c.seen[d];
  save();
}
export function markSeen(day = dayOf(Date.now())) { const c = cfg(); if (c.seen[day] === false) { c.seen[day] = true; save(); } }

function watchLive(row) {
  const c = cfg(), st = stateOf(row), t = row.t;
  let moved = false;
  if (!live || t - live.lastAt > STRETCH_GAP_MIN * 60_000) live = { app: null, since: t, lastAt: t, focusSince: null, focusLast: t };
  live.lastAt = t;
  if (st.app && (st.cat === 'watch' || st.cat === 'social')) {
    if (live.app !== st.app) { live.app = st.app; live.since = t; }
  } else if (st.cat !== 'away') live.app = null;
  if (isFocusCat(st.cat)) { if (!live.focusSince) live.focusSince = t; live.focusLast = t; }
  else if (live.focusSince && t - live.focusLast > FOCUS_BREAK_MIN * 60_000) {
    const len = (live.focusLast - live.focusSince) / 60000;
    if (len >= 90) moved = nudge({ kind: 'focus', app: null, title: `That was ${dur(len)} of focus.`, sub: 'A good moment to stand up for a minute?', actions: [{ label: 'Take 5 minutes', do: 'ok' }, { label: 'Keep going', do: 'ok' }] });
    live.focusSince = null;
  }
  if (st.app && MEETINGS.has(st.app)) live.meetingAt = t;
  if (st.app && st.app !== live.front) { live.front = st.app; (live.switches ||= []).push(t); }
  live.switches = (live.switches || []).filter((x) => t - x <= SWITCH_WINDOW_MS);
  const inMeeting = live.meetingAt && t - live.meetingAt < 10 * 60_000;
  if (live.switches.length >= SWITCH_LIMIT && !c.switchNudgeOff && !(c.quiet.__switch > t) && !inMeeting) {
    nudge({ kind: 'switch', app: '__switch', title: `Lots of back and forth: ${live.switches.length} switches in 15 minutes.`, sub: 'Want to pick one thing for the next 25 minutes together?', actions: [{ label: 'Pick one thing', do: 'focus' }, { label: 'Leave me to it', do: 'quiet_today' }] });
    c.quiet.__switch = t + 45 * 60_000; live.switches = []; moved = true;
  }
  const watched = live.app ? (t - live.since) / 60000 : 0;
  const q = c.quiet[live.app];
  const chosen = !c.nudgeOnly?.length || c.nudgeOnly.includes(live.app);
  if (live.app && chosen && watched >= c.nudgeAfter && !(q && q > t) && !(live.meetingAt && t - live.meetingAt < 10 * 60_000)) {
    const at = new Date(t + 20 * 60_000);
    nudge({ kind: 'watch', app: live.app, after: Math.round(watched), title: `You have been on ${live.app} for ${dur(watched)}.`, sub: `All good. Want me to check in again in 20 minutes, or leave you to it?`, actions: [{ label: `Check in at ${pad(at.getHours())}:${pad(at.getMinutes())}`, do: 'snooze', min: 20 }, { label: 'Leave me to it', do: 'quiet_today' }] });
    c.quiet[live.app] = t + 20 * 60_000; moved = true;
  }
  return moved;
}

function nudge(n) {
  const c = cfg();
  if (c.nudgesOff || (c.lastNudge && Date.now() - c.lastNudge < NUDGE_EVERY_MS)) return false;
  c.lastNudge = Date.now();
  c.nudge = { id: `n${Date.now().toString(36)}`, at: Date.now(), ...n };
  return true;
}
export function nudgeAction(id, action) {
  const c = cfg(), n = c.nudge;
  if (!n || n.id !== id) return false;
  if (action === 'quiet_today' && n.app) { const e = new Date(); e.setHours(23, 59, 0, 0); c.quiet[n.app] = e.getTime(); }
  if (action === 'snooze' && n.app) c.quiet[n.app] = Date.now() + 20 * 60_000;
  if (action === 'never' && n.app) c.quiet[n.app] = Date.now() + 365 * 86_400_000;
  c.nudge = null; save();
  return true;
}

export function notchState() {
  const c = cfg(), day = dayOf(Date.now());
  if (c.off) return null;
  const a = aggregate(day);
  const s = c.summaries[day];
  const nudgeNow = c.nudge && Date.now() - c.nudge.at < NUDGE_SHOW_MS ? c.nudge : null;
  return {
    on: true, date: day, paused: pausedNow() ? { until: c.paused.until } : null, focus: a.focus, goal: c.goal, active: a.active, first: a.first, now: a.now,
    runs5: a.runs5, blocks: a.blocks.map((b) => ({ start: b.start, end: b.end })), longest: a.longest,
    top: Object.entries(a.byCat).filter(([k]) => k !== 'away').slice(0, 4), switches: a.switches,
    line: s?.line || '', summaryReady: c.seen[day] === false, nudge: nudgeNow, soon: nextMeeting(),
  };
}

export function setCategory(key, cat) {
  if (!CAT_IDS.has(cat)) throw new Error('Unknown category');
  cfg().mine[String(key)] = cat; save();
  for (const d of Object.keys(cache)) delete cache[d];
}
export function setPaused(p) {
  const c = cfg();
  if (!p) c.paused = null;
  else if (p === 'hour') c.paused = { until: Date.now() + 3600_000 };
  else if (p === 'tomorrow') { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(DAY_STARTS_H, 0, 0, 0); c.paused = { until: t.getTime() }; }
  else c.paused = { until: null };
  save();
  return c.paused;
}
export function setNever(list) { cfg().never = [...new Set((list || []).map(String).filter(Boolean))].slice(0, 100); save(); for (const d of Object.keys(cache)) delete cache[d]; return cfg().never; }
export function setGoal(min) { cfg().goal = Math.max(30, Math.min(720, Math.round(Number(min) || 240))); save(); return cfg().goal; }
export function forget(day = dayOf(Date.now())) {
  try { fs.unlinkSync(fileOf(day)); } catch {}
  const c = cfg(); delete c.summaries[day]; delete c.seen[day]; delete cache[day]; live = null; save();
}
export const settings = () => { const c = cfg(); return { paused: pausedNow() ? c.paused : null, never: c.never, mine: c.mine, goal: c.goal, nudgeAfter: c.nudgeAfter, nudgesOff: !!c.nudgesOff, nudgeOnly: c.nudgeOnly || [], switchNudgeOff: !!c.switchNudgeOff, calendar: !!c.calendar, calendarError: c.calendar ? cal.error : '', videoTitles: !!c.videoTitles, displays: Object.values(c.displays) }; };
export function setSettings(x = {}) {
  const c = cfg();
  if (x.nudgeAfter !== undefined) c.nudgeAfter = Math.max(15, Math.min(240, Number(x.nudgeAfter) || 50));
  if (x.nudgesOff !== undefined) c.nudgesOff = !!x.nudgesOff;
  if (x.goal !== undefined) setGoal(x.goal);
  if (Array.isArray(x.nudgeOnly)) c.nudgeOnly = [...new Set(x.nudgeOnly.map(String).filter(Boolean))].slice(0, 40);
  if (x.switchNudgeOff !== undefined) c.switchNudgeOff = !!x.switchNudgeOff;
  if (x.videoTitles !== undefined) { c.videoTitles = !!x.videoTitles; for (const d of Object.keys(cache)) delete cache[d]; }
  if (x.calendar !== undefined) { c.calendar = !!x.calendar; cal.day = ''; cal.events = []; cal.error = ''; if (c.calendar) refreshCalendar(true).catch(() => {}); }
  save();
  return settings();
}
export const firstDay = () => { const f = fs.readdirSync(DIR).filter((x) => x.endsWith('.jsonl')).sort()[0]; return f ? f.slice(0, 10) : null; };

export const TOOLS = [
  { name: 'my_day', description: "How the user spent their time on the Mac: today or another day (apps, sites, focus stretches, what sat on their other screens, switching, long stretches of watching or scrolling) plus kind ideas for where time could be won back. Use it when they ask how their day went, where their time went, how focused they were, or how to get time back. Never shame them for YouTube or scrolling. To show it, they can open Your day in the Brok window or hover the notch.",
    inputSchema: { type: 'object', properties: { day: { type: 'string', description: 'YYYY-MM-DD, default today' }, week: { type: 'boolean', description: 'Also include the last 7 days' } } },
    run: async (_agentId, x = {}) => {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(x.day || '') ? x.day : dayOf(Date.now());
      const a = aggregate(day), s = await summary(day);
      const fmt = { date: day, onMac: dur(a.active), away: dur(a.away), focused: dur(a.focus), switches: a.switches, byCategory: Object.fromEntries(Object.entries(a.byCat).map(([k, v]) => [k, dur(v)])), top: Object.entries(a.byApp).slice(0, 10).map(([k, v]) => `${k} ${dur(v)}`), onOtherScreens: Object.entries(a.onScreen).slice(0, 6).map(([k, v]) => `${k} ${dur(v)}`), focusStretches: a.blocks.map((b) => `${hhmm(b.start)} to ${hhmm(b.end)} ${b.main}`), longStretches: a.stretches.map((t) => `${t.app} ${hhmm(t.start)} to ${hhmm(t.end)}`), watched: a.videos.map((v) => `${v.title} (${v.site}) ${dur(v.min)}`), meetings: a.meetings.map((m) => `${hhmm(m.start)} to ${hhmm(m.end)} ${m.title}`), headline: s.headline, ideas: s.ideas?.map((i) => `${i.title}: ${i.body} (${i.gainText})`), paused: pausedNow() };
      if (x.week) fmt.week = week().days.map((d) => ({ date: d.date, onMac: dur(d.active), focused: dur(d.focus), switches: d.switches }));
      return JSON.stringify(fmt, null, 1);
    } },
];
