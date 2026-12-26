import https from 'node:https';
import { WebSocketServer } from 'ws';
import * as C from './config.mjs';
import * as G from './guard.mjs';
import { SPEECH_RATE } from './pcm.mjs';

const API = process.env.BROK_DEEPGRAM_API || 'https://api.deepgram.com';
const LIVE = 'wss://api.deepgram.com/v1/listen';
export const DEFAULT_VOICE = 'flux-cole-en';
const COLE_PICTURE = 'https://cdn.sanity.io/images/zf5tfwjf/production/bf5bfe1f89eae1609d91a6eb076575fd7dd280c4-486x486.png';
const SPEAK_MAX = 2000;
const agent = new https.Agent({ keepAlive: true, keepAliveMsecs: 20_000, maxSockets: 4 });
const key = () => C.get().deepgramKey;
export const enabled = () => !!key();

async function call(pathname, init = {}, k) {
  const r = await fetch(API + pathname, { ...init, headers: { authorization: 'Token ' + (k ?? key()), ...(init.headers || {}) } });
  if (r.status === 401 || r.status === 403) throw new Error('Deepgram did not accept this key. Check it in Settings, Accounts and keys.');
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(`Deepgram ${r.status}: ${t.slice(0, 200)}`); }
  return r;
}

export async function reach() {
  if (!enabled()) return 'none';
  try {
    const r = await fetch(API + '/v1/projects', { headers: { authorization: 'Token ' + key() }, signal: AbortSignal.timeout(6000) });
    return r.ok ? 'ok' : r.status === 401 || r.status === 403 ? 'refused' : 'down';
  } catch { return 'offline'; }
}

let pictures = null;
const properName = n => n.charAt(0).toUpperCase() + n.slice(1);

async function models(k) {
  const j = await call('/v1/models', {}, k).then(r => r.json(), () => ({}));
  const tts = j.tts || [];
  if (tts.length) pictures = new Map(tts.map(m => [m.canonical_name, m.metadata?.image]));
  return tts;
}

export async function pictureOf(id) {
  if (id === DEFAULT_VOICE) return COLE_PICTURE;
  if (!pictures) await models();
  return pictures?.get(id);
}

export async function check(k) {
  if (!k) throw new Error('Paste a Deepgram API key first.');
  await call('/v1/projects', {}, k);
  const voices = (await models(k)).filter(m => /^(aura-2|flux)-/.test(m.canonical_name) && m.languages?.some(l => l.startsWith('en')))
    .map(m => ({ id: m.canonical_name, name: `${properName(m.name || m.canonical_name.split('-')[2])} (${m.metadata?.accent || 'English'})`, accent: m.metadata?.accent || '' }))
    .sort((a, b) => (b.id === DEFAULT_VOICE) - (a.id === DEFAULT_VOICE) || (b.accent === 'British') - (a.accent === 'British') || a.name.localeCompare(b.name));
  if (!voices.some(v => v.id === DEFAULT_VOICE)) voices.unshift({ id: DEFAULT_VOICE, name: 'Cole (fastest)', accent: '' });
  return { voices };
}

const saved = () => C.get().deepgramVoice || DEFAULT_VOICE;
const voiceOf = v => /^(aura|flux)-[\w-]+$/.test(v || '') ? v : saved();
const speedNow = () => C.get().deepgramSpeed ?? 1.1;

function speakPath(voiceId, encoding) {
  const model = voiceOf(voiceId), flux = model.startsWith('flux-');
  const q = new URLSearchParams({ model, ...encoding });
  if (flux) q.set('speed', String(speedNow()));
  return `/${flux ? 'v2' : 'v1'}/speak?${q}`;
}

export async function speak(text, voiceId) {
  const r = await call(speakPath(voiceId, { encoding: 'mp3' }), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, SPEAK_MAX) }) });
  return { audio: Buffer.from(await r.arrayBuffer()), mimeType: 'audio/mpeg', charStartMs: [], charEndMs: [] };
}

export function speakStream(text, voiceId) {
  warm(20_000);
  const body = JSON.stringify({ text: String(text).slice(0, SPEAK_MAX) });
  return new Promise((resolve, reject) => {
    const req = https.request({ host: 'api.deepgram.com', path: speakPath(voiceId, { encoding: 'linear16', sample_rate: String(SPEECH_RATE), container: 'none' }), method: 'POST', agent,
      headers: { authorization: 'Token ' + key(), 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, res => {
      if (res.statusCode === 200) return resolve(res);
      let t = ''; res.on('data', c => { t += c; }); res.on('end', () => reject(new Error(`Deepgram ${res.statusCode}: ${t.slice(0, 200)}`)));
    });
    req.on('error', reject);
    req.end(body);
  });
}

let warmUntil = 0, warmTimer = null;
const ping = () => https.get({ host: 'api.deepgram.com', path: '/v1/projects', agent, headers: { authorization: 'Token ' + key() } }, res => res.resume()).on('error', () => {});
export function warm(ms = 60_000) {
  if (!enabled()) return;
  warmUntil = Math.max(warmUntil, Date.now() + ms);
  if (warmTimer) return;
  ping();
  warmTimer = setInterval(() => { if (Date.now() > warmUntil) { clearInterval(warmTimer); warmTimer = null; } else ping(); }, 4000);
}

export async function transcribe(buf, mimeType, language) {
  const q = new URLSearchParams({ model: 'nova-3', smart_format: 'true' });
  const lang = language && language !== 'auto' ? language.split('-')[0] : '';
  if (lang) q.set('language', lang); else q.set('detect_language', 'true');
  if (!lang || lang === 'en') for (const term of (await import('./vocab.mjs')).terms('')) q.append('keyterm', term);
  const r = await call(`/v1/listen?${q}`, { method: 'POST', headers: { 'content-type': (mimeType || 'audio/wav').split(';')[0] }, body: buf });
  const j = await r.json();
  return String(j.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '').replace(/\s+/g, ' ').trim();
}

export function bySpeaker(words) {
  const runs = [];
  for (const w of words) {
    const sp = w.speaker ?? 0, last = runs.at(-1), text = w.punctuated_word || w.word;
    if (last?.sp === sp) { last.text += ' ' + text; last.end = w.end; } else runs.push({ sp, at: w.start, end: w.end, text });
  }
  return runs;
}
export async function hearRaw(buf, rate) {
  const q = new URLSearchParams({ model: 'nova-3', language: 'en', smart_format: 'true', diarize: 'true', encoding: 'linear16', sample_rate: String(rate), channels: '1' });
  const r = await call(`/v1/listen?${q}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf, signal: AbortSignal.timeout(180_000) });
  return bySpeaker((await r.json()).results?.channels?.[0]?.alternatives?.[0]?.words ?? []);
}

function liveUrl(keyterms) {
  const q = new URLSearchParams({ model: 'nova-3', encoding: 'linear16', sample_rate: '16000', channels: '1', language: 'en', interim_results: 'true', smart_format: 'true', punctuate: 'true' });
  for (const term of keyterms) q.append('keyterm', term);
  return `${LIVE}?${q}`;
}

const wss = new WebSocketServer({ noServer: true });

export async function upgrade(req, sock, head) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/brok/stt-live' || !G.allowed(req) || !enabled()) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  warm();
  const keyterms = (await import('./vocab.mjs')).terms(url.searchParams.get('agent') || '');
  wss.handleUpgrade(req, sock, head, client => {
    const upstream = new WebSocket(liveUrl(keyterms), ['token', key()]);
    upstream.binaryType = 'arraybuffer';
    const waiting = [];
    const end = () => { try { client.close(); } catch {} try { if (upstream.readyState < 2) upstream.close(); } catch {} };
    upstream.onopen = () => waiting.splice(0).forEach(m => upstream.send(m));
    upstream.onmessage = e => { if (client.readyState === 1) client.send(typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString()); };
    upstream.onerror = () => { if (client.readyState === 1) client.send(JSON.stringify({ type: 'Error' })); end(); };
    upstream.onclose = end;
    client.on('message', (data, binary) => {
      const m = binary ? data : data.toString();
      if (upstream.readyState === 1) upstream.send(m); else if (upstream.readyState === 0) waiting.push(m);
    });
    client.on('close', () => { if (upstream.readyState === 1) upstream.send(JSON.stringify({ type: 'CloseStream' })); setTimeout(end, 1000); });
    client.on('error', end);
  });
}

export const hears = {
  id: 'deepgram', name: 'Deepgram', logo: 'Deepgram', local: false, auto: true, live: true, keyed: true,
  gives: 'Live words as you speak', needs: 'Needs a key', ready: enabled, reach, transcribe, upgrade,
};
export const speaks = {
  id: 'deepgram', name: 'Deepgram', logo: 'Deepgram', local: false, auto: true, keyed: true,
  gives: 'Starts speaking fastest', needs: 'Needs a key', ready: enabled,
  voices: async () => (await check(key())).voices.map(v => ({ ...v, name: v.name.replace(/ \(.*\)$/, ''), pic: `/brok/voice-face?id=${encodeURIComponent(v.id)}` })), voice: saved, setVoice: id => C.set({ deepgramVoice: voiceOf(id) }),
  speeds: id => voiceOf(id).startsWith('flux-'), speed: speedNow, setSpeed: x => C.set({ deepgramSpeed: x }),
  speak, stream: speakStream, warm,
};
