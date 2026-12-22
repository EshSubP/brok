import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { db, save, now, rid } from './store.mjs';
import * as P from './platform.mjs';

export const RATE = 16000;
const DIR = path.join(P.DATA, 'meetings'), AUDIO = path.join(P.DATA, 'meeting-audio');
const JOIN_GAP = 4, LONG_LINE = 420, ECHO_WINDOW = 4, ECHO_SHARE = .7, ECHO_WORDS = 3;
const bus = new EventEmitter();
bus.setMaxListeners(50);
export const onChange = fn => { bus.on('change', fn); return () => bus.off('change', fn); };
export const changed = () => bus.emit('change');

const fileOf = id => path.join(DIR, `${id}.json`);
export const all = () => Object.values(db.meetings ??= {}).sort((a, b) => b.at - a.at);
export function get(id) {
  const m = (db.meetings ??= {})[String(id)];
  if (!m || !Object.hasOwn(db.meetings, String(id))) throw new Error('That meeting is not here any more');
  return m;
}
export const settings = () => (db.meetingSettings ??= { auto: false, never: [], keepAudio: true });
export function setSettings({ auto, never, keepAudio }) {
  const s = settings();
  if (auto !== undefined) s.auto = !!auto;
  if (keepAudio !== undefined) s.keepAudio = !!keepAudio;
  if (Array.isArray(never)) s.never = never.map(String).slice(0, 30);
  save();
  return s;
}

export function create({ title = '', kind = 'meeting', app = '', host = 'window' }) {
  const m = { id: rid('meet_'), title: String(title).slice(0, 120), kind, app, host, at: now(), secs: 0, state: 'live', pad: '', marks: [], people: {}, notes: null };
  (db.meetings ??= {})[m.id] = m;
  save();
  return m;
}

export function readSegments(id) { try { return JSON.parse(fs.readFileSync(fileOf(id), 'utf8')); } catch { return []; } }
export function writeSegments(id, list) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const tmp = fileOf(id) + '.part';
  fs.writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 });
  fs.renameSync(tmp, fileOf(id));
}

const wordsOf = t => String(t).toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
const near = (a, b) => a.at < b.end + ECHO_WINDOW && b.at < a.end + ECHO_WINDOW;
export function isEcho(mic, calls) {
  const said = wordsOf(mic.text);
  if (said.length < ECHO_WORDS) return false;
  const heard = new Set(calls.filter(c => near(mic, c)).flatMap(c => wordsOf(c.text)));
  return said.filter(w => heard.has(w)).length / said.length >= ECHO_SHARE;
}

const keyOf = s => `${s.ch ? 'c' : 'm'}${s.sp}`;
export function linesOf(segments, m) {
  const calls = segments.filter(s => s.ch === 1), out = [];
  const spoken = segments.filter(s => s.ch === 1 || !isEcho(s, calls)).sort((a, b) => a.at - b.at);
  for (const s of spoken) {
    const last = out.at(-1), key = keyOf(s);
    if (last && last.key === key && s.at - last.end < JOIN_GAP && last.text.length < LONG_LINE) { last.text += ' ' + s.text; last.end = s.end; }
    else out.push({ key, at: s.at, end: s.end, text: s.text });
  }
  const name = nameFor(out, m);
  return out.map(l => ({ ...l, who: name(l.key) }));
}
function nameFor(lines, m) {
  const order = [...new Set(lines.map(l => l.key))], onCall = order.some(k => k[0] === 'c'), callers = order.filter(k => k[0] === 'c');
  return key => {
    if (m.people?.[key]) return m.people[key];
    if (onCall && key[0] === 'm') return 'You';
    if (onCall && new Set(callers.map(k => k.slice(1) % 100)).size === 1) return 'Them';
    return `Speaker ${(onCall ? callers : order).indexOf(key) + 1}`;
  };
}

export const audioFile = id => ['m4a', 'wav'].map(x => path.join(AUDIO, `${id}.${x}`)).find(f => fs.existsSync(f)) || '';
export const rawFile = id => path.join(AUDIO, `${id}.pcm`);
export const rawSecs = id => { try { return fs.statSync(rawFile(id)).size / (RATE * 2); } catch { return 0; } };
export const savedAt = id => { try { return fs.statSync(fileOf(id)).mtimeMs; } catch { return 0; } };
export function openRaw(id) { fs.mkdirSync(AUDIO, { recursive: true, mode: 0o700 }); return fs.createWriteStream(rawFile(id), { flags: 'a', mode: 0o600 }); }

function wavHeader(bytes) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + bytes, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(bytes, 40);
  return h;
}
const PART_SECS = 600, REPAIRED = 90;
export async function repair(m) {
  if (!m.gaps?.length || !fs.existsSync(rawFile(m.id))) return !m.gaps?.length;
  const list = readSegments(m.id), ch = list.some(s => s.ch === 1) ? 1 : 0, DG = await import('./deepgram.mjs'), file = await fs.promises.open(rawFile(m.id));
  try {
    while (m.gaps.length) {
      const [from, to] = m.gaps[0], end = Math.min(to, from + PART_SECS), at = Math.floor(from * RATE) * 2, buf = Buffer.alloc(Math.max(0, Math.floor((end - from) * RATE) * 2));
      const { bytesRead } = await file.read(buf, 0, buf.length, at);
      const found = bytesRead ? await DG.hearRaw(buf.subarray(0, bytesRead), RATE) : [];
      list.push(...found.map(s => ({ ch, sp: s.sp + REPAIRED, at: +(s.at + from).toFixed(2), end: +(s.end + from).toFixed(2), text: s.text })));
      if (end < to) m.gaps[0] = [end, to]; else m.gaps.shift();
      writeSegments(m.id, list); save();
    }
  } catch { return false; } finally { await file.close(); }
  delete m.gaps; save();
  return true;
}
export async function packAudio(id, whole = true) {
  const raw = rawFile(id), wav = path.join(AUDIO, `${id}.wav`);
  if (!fs.existsSync(raw)) return;
  if ((whole && !settings().keepAudio) || !fs.statSync(raw).size) return fs.rmSync(raw, { force: true });
  const out = fs.createWriteStream(wav, { mode: 0o600 });
  out.write(wavHeader(fs.statSync(raw).size));
  await new Promise((ok, bad) => { out.on('finish', ok); out.on('error', bad); fs.createReadStream(raw).on('error', bad).pipe(out); });
  if (whole) fs.rmSync(raw, { force: true });
  if (!P.MAC) return;
  const m4a = path.join(AUDIO, `${id}.m4a`);
  await new Promise(done => execFile('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '32000', wav, m4a], e => { if (e) fs.rmSync(m4a, { force: true }); else { fs.chmodSync(m4a, 0o600); fs.rmSync(wav, { force: true }); } done(); }));
}

export function dropAudio(id) { for (const x of ['pcm', 'wav', 'm4a']) fs.rmSync(path.join(AUDIO, `${id}.${x}`), { force: true }); }
export function remove(id) {
  get(id);
  delete db.meetings[id];
  fs.rmSync(fileOf(id), { force: true });
  dropAudio(id);
  save(); changed();
}
