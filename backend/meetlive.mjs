import { WebSocketServer } from 'ws';
import { save, now } from './store.mjs';
import * as C from './config.mjs';
import * as G from './guard.mjs';
import { bySpeaker } from './deepgram.mjs';
import * as M from './meetings.mjs';

const LIVE = process.env.BROK_DEEPGRAM_LIVE || 'wss://api.deepgram.com/v1/listen';
const FLUSH_MS = 4000, KEEPALIVE_MS = 4000, LAST_WORDS_MS = 2500, REDIAL_MS = 1500, REDIAL_MAX_MS = 30_000, SHORT_GAP = 1, PER_LINE = 100, NOTCH_FRESH_MS = 5000, TELL_MS = 200, WAITING_MAX = 1500;
const wss = new WebSocketServer({ noServer: true });
let live = null, notchSeen = 0, telling = null;

export const sawNotch = () => { notchSeen = Date.now(); };
export const current = () => live;
const tell = () => { telling ??= setTimeout(() => { telling = null; M.changed(); }, TELL_MS); };

export function start(options) {
  if (live) throw new Error('A meeting is already being written down');
  if (!C.get().deepgramKey) throw new Error('Add a Deepgram key in Settings, Accounts and keys, so Brok can listen');
  const host = Date.now() - notchSeen < NOTCH_FRESH_MS ? 'notch' : 'window';
  return run(M.create({ ...options, host }), []);
}
export function resume(m) {
  m.secs = M.rawSecs(m.id);
  return run(m, M.readSegments(m.id));
}
function run(m, segments) {
  live = { m, segments, soft: {}, paused: !!m.paused, mic: m.mic !== false, call: m.call !== false, hears: { mic: null, call: null }, host: m.host, channels: 1, raw: M.openRaw(m.id), up: null, client: null, waiting: [], fails: 0,
    conn: segments.reduce((n, s) => Math.max(n, Math.floor(s.sp / PER_LINE) + 1), 0), heardTo: segments.reduce((n, s) => Math.max(n, s.end), 0), heardAt: now(), audioAt: now() };
  missed(live, live.heardTo, m.secs);
  live.raw.on('error', () => { live && (live.trouble = 'Brok cannot save the recording. Check that this computer has free space.'); tell(); });
  live.flush = setInterval(() => { try { M.writeSegments(m.id, live.segments); save(); } catch { live.trouble = 'Brok cannot save this meeting. Check that this computer has free space.'; tell(); } }, FLUSH_MS);
  live.beat = setInterval(() => { if (live?.up?.readyState === 1) live.up.send('{"type":"KeepAlive"}'); }, KEEPALIVE_MS);
  M.writeSegments(m.id, segments);
  M.changed();
  return m;
}
function missed(L, from, to) {
  if (to - from < SHORT_GAP) return;
  const list = L.m.gaps ??= [], last = list.at(-1);
  if (last && from - last[1] < SHORT_GAP) last[1] = Math.max(last[1], to); else list.push([from, to]);
}
const lengthOf = (L, bufs) => bufs.reduce((n, b) => n + b.length, 0) / (M.RATE * 2 * L.channels);
export const lostFor = () => (!live || live.paused || (live.hears.mic === false && !live.hears.call) ? 0 : now() - live.audioAt);

function address(L, terms) {
  const q = new URLSearchParams({ model: 'nova-3', language: 'en', encoding: 'linear16', sample_rate: String(M.RATE), channels: String(L.channels), interim_results: 'true', smart_format: 'true', punctuate: 'true', diarize: 'true' });
  if (L.channels > 1) q.set('multichannel', 'true');
  for (const t of terms) q.append('keyterm', t);
  return `${LIVE}?${q}`;
}
async function dial(L) {
  const terms = (await import('./vocab.mjs')).terms('');
  if (live !== L || L.stopping || L.up) return;
  const line = { base: L.m.secs - lengthOf(L, L.waiting), conn: L.conn++, channels: L.channels };
  const up = L.up = new WebSocket(address(L, terms), ['token', C.get().deepgramKey]);
  up.onopen = () => { L.trouble = ''; L.fails = 0; L.heardTo = Math.max(L.heardTo, line.base); L.waiting.splice(0).forEach(b => up.send(b)); };
  up.onmessage = e => take(L, line, e.data);
  up.onclose = up.onerror = () => { if (L.up === up) cut(L); };
}
function cut(L) {
  const opened = !L.fails && !L.waiting.length;
  L.up = null; L.settled?.();
  if (opened) missed(L, L.heardTo, L.m.secs);
  L.soft = {};
  if (live !== L || L.stopping) return;
  L.fails++;
  L.trouble = L.fails > 2 ? 'Brok cannot reach Deepgram. It is still recording, and writes down the rest when you stop.' : 'Brok lost the line for a moment. It is still recording.';
  tell();
  setTimeout(() => { if (live === L && !L.up) dial(L); }, Math.min(REDIAL_MAX_MS, REDIAL_MS * 2 ** (L.fails - 1)));
}

function take(L, line, data) {
  let r; try { r = JSON.parse(data); } catch { return; }
  if (r.type !== 'Results') return;
  const ch = line.channels > 1 ? r.channel_index?.[0] ?? 0 : 0, alt = r.channel?.alternatives?.[0];
  const runs = alt?.words?.length ? bySpeaker(alt.words) : alt?.transcript ? [{ sp: 0, at: r.start, end: r.start + r.duration, text: alt.transcript }] : [];
  if (runs.length) L.heardAt = now();
  const found = runs.map(s => ({ ch, ...s, sp: s.sp + line.conn * PER_LINE, at: +(s.at + line.base).toFixed(2), end: +(s.end + line.base).toFixed(2) }));
  if (r.is_final) { L.heardTo = Math.max(L.heardTo, line.base + r.start + r.duration); L.segments.push(...found); L.soft[ch] = []; } else L.soft[ch] = found;
  if (r.from_finalize) L.settled?.();
  tell();
}

function mono(buf, channels) {
  if (channels === 1) return buf;
  const out = Buffer.alloc(buf.length / 2);
  for (let i = 0, j = 0; i + 3 < buf.length; i += 4, j += 2) out.writeInt16LE(Math.max(-32768, Math.min(32767, buf.readInt16LE(i) + buf.readInt16LE(i + 2))), j);
  return out;
}
function hear(L, buf) {
  if (L.paused || L.stopping || buf.length % (2 * L.channels)) return;
  L.audioAt = now();
  L.raw.write(mono(buf, L.channels));
  L.m.secs += buf.length / (M.RATE * 2 * L.channels);
  if (L.up?.readyState === 1) L.up.send(buf); else { L.waiting.push(buf); if (L.waiting.length > WAITING_MAX) { const from = L.m.secs - lengthOf(L, L.waiting); missed(L, from, from + lengthOf(L, [L.waiting.shift()])); } }
}

export function upgrade(req, sock, head) {
  const q = new URL(req.url, 'http://x').searchParams, L = live;
  if (!G.allowed(req) || !L || L.m.id !== q.get('id') || L.stopping) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  wss.handleUpgrade(req, sock, head, client => {
    const channels = q.get('channels') === '2' ? 2 : 1, old = L.client;
    L.client = client; old?.close(4000);
    if (L.channels !== channels || !L.up) { const up = L.up; L.up = null; missed(L, up ? L.heardTo : L.m.secs - lengthOf(L, L.waiting), L.m.secs); L.soft = {}; L.channels = channels; L.waiting = []; up?.close(); dial(L); }
    client.on('message', (data, binary) => { if (binary && L.client === client) hear(L, data); });
    client.on('error', () => client.close());
  });
}

export function set(x) {
  const L = live; if (!L) throw new Error('No meeting is running');
  if (x.pad !== undefined) L.m.pad = String(x.pad).slice(0, 20_000);
  if (x.title !== undefined) L.m.title = String(x.title).trim().slice(0, 120);
  if (['meeting', 'one', 'interview'].includes(x.kind)) L.m.kind = x.kind;
  if (x.paused === false && L.paused) L.audioAt = L.heardAt = now();
  for (const k of ['mic', 'call', 'paused']) if (x[k] !== undefined) L.m[k] = L[k] = !!x[k];
  if (x.hears) L.hears = { ...L.hears, ...x.hears };
  save(); M.changed();
}
export function mark() {
  if (!live) return;
  live.m.marks.push(Math.floor(live.m.secs)); save(); M.changed();
}

export const liveLines = () => (live ? M.linesOf([...live.segments, ...Object.values(live.soft).flat()], live.m) : []);
export function view(tail = 0) {
  if (!live) return null;
  const { m, paused, mic, call, hears, host, trouble = '', channels } = live, lines = liveLines(), from = tail ? Math.max(0, lines.length - tail) : 0;
  return { id: m.id, title: m.title, kind: m.kind, app: m.app, at: m.at, secs: m.secs, marks: m.marks, pad: m.pad, paused, mic, call, hears, host, trouble, channels, recorder: live.client?.readyState === 1, from, total: lines.length, lines: lines.slice(from) };
}

export async function stop() {
  const L = live; if (!L) throw new Error('No meeting is running');
  L.stopping = true;
  if (L.up?.readyState === 1) await new Promise(done => { L.settled = done; L.up.send('{"type":"Finalize"}'); setTimeout(done, LAST_WORDS_MS); });
  if (L.waiting.length) missed(L, L.m.secs - lengthOf(L, L.waiting), L.m.secs);
  clearInterval(L.flush); clearInterval(L.beat);
  L.client?.close(4000);
  const up = L.up; L.up = null;
  try { up?.send('{"type":"CloseStream"}'); up?.close(); } catch {}
  L.segments.push(...Object.values(L.soft).flat());
  M.writeSegments(L.m.id, L.segments);
  if (!L.raw.destroyed) await new Promise(done => { L.raw.once('error', done); L.raw.end(done); });
  Object.assign(L.m, { secs: Math.round(L.m.secs), state: 'writing', endedAt: now() });
  live = null;
  save(); M.changed();
  return L.m;
}
