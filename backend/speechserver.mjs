// From OpenMausBot's server/tts/chatterbox.ts, Copyright 2026 Supamaus Software Private Limited and OpenMausBot
// contributors, under the Apache License, Version 2.0 (third_party/openmausbot). Changed for Brok: one of
// speaking.mjs's engines, whose sound is turned into what Brok's speaker plays.
//
// A speech server the person runs themselves, such as Chatterbox or Kokoro: anything that answers the way OpenAI's
// /v1/audio/speech does. Its address and model are settings, not secrets.
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import * as C from './config.mjs';
import { SPEECH_RATE, unwav, resample } from './pcm.mjs';

export const DEFAULT_MODEL = 'chatterbox-turbo';
// Most of these servers speak with one built-in voice unless told otherwise.
const FALLBACK_VOICES = [{ id: 'default', name: 'Default', accent: 'The server’s own voice' }];
const LIST_MS = 10_000, SPEAK_MS = 60_000, CLIP_MAX = 32 * 1024 * 1024;
// A server may make one clip at a time and answer the rest 429 or 503, while the speaker asks for several ahead.
const BUSY = new Set([429, 503]), BUSY_BACKOFF_MS = [250, 500, 1000], MAX_BUSY_DELAY_MS = 60_000;

const address = () => String(C.get().speechServerUrl || '').trim();
const model = () => String(C.get().speechServerModel || '').trim() || DEFAULT_MODEL;
const saved = () => C.get().speechServerVoice || '';
export function apiRoot(baseUrl) {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return /\/v1$/i.test(trimmed) ? trimmed : `${trimmed}/v1`;
}
export const onThisComputer = url => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url);

function message(status, what, body) {
  const theirs = [body?.error, body?.error?.message, body?.detail, body?.message].find(x => typeof x === 'string' && x.trim());
  return theirs ? `${what} failed: ${theirs.trim()}` : `${what} failed (${status})`;
}
async function request(url, init, what) {
  try { return await fetch(url, init); } catch (e) {
    throw new Error(['TimeoutError', 'AbortError'].includes(e?.name) ? `${what} timed out. The speech server at ${address()} did not answer.` : `Brok could not reach the speech server at ${address()}. Check that it is running.`);
  }
}
async function listed(url, read) {
  try {
    const res = await request(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(LIST_MS) }, 'Listing voices');
    return res.ok ? read(await res.json().catch(() => null)).filter(v => v.id) : [];
  } catch { return []; }
}

let known = [];
// /audio/voices names real voices; /models names models (Kokoro-FastAPI answers both), so it is only a fallback.
async function voices() {
  const root = apiRoot(address());
  // Chatterbox-TTS-Server returns filename strings; its docs describe { filename, display_name } objects.
  const real = await listed(`${root}/audio/voices`, body => (body?.voices ?? []).map(v => typeof v === 'string' ? { id: v, name: v } : { id: String(v?.filename ?? v?.id ?? ''), name: String(v?.display_name ?? v?.name ?? v?.filename ?? v?.id ?? '') }));
  const found = real.length ? real : await listed(`${root}/models`, body => (body?.data ?? []).map(m => ({ id: String(m?.id ?? ''), name: String(m?.id ?? '') })));
  known = (found.length ? found : FALLBACK_VOICES).map(v => ({ accent: '', ...v }));
  return known;
}
const voiceOf = id => known.some(v => v.id === id) ? id : saved() || FALLBACK_VOICES[0].id;

export function retryAfterDelayMs(res, attempt) {
  const raw = res.headers.get('retry-after')?.trim(), seconds = Number(raw), when = Date.parse(raw);
  const ms = raw && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : raw && Number.isFinite(when) ? Math.max(0, when - Date.now()) : BUSY_BACKOFF_MS[Math.min(attempt, BUSY_BACKOFF_MS.length - 1)];
  return Math.min(ms, MAX_BUSY_DELAY_MS);
}

// WAV: every one of these servers makes it. The server's own content type wins.
async function speak(text, voiceId) {
  const url = `${apiRoot(address())}/audio/speech`, deadline = AbortSignal.timeout(SPEAK_MS);
  const init = { method: 'POST', headers: { 'content-type': 'application/json', accept: 'audio/wav' }, signal: deadline,
    body: JSON.stringify({ model: model(), input: String(text || ''), voice: voiceOf(voiceId), response_format: 'wav' }) };
  let res = await request(url, init, 'Speaking');
  for (let attempt = 0; BUSY.has(res.status); attempt++) {
    await res.body?.cancel().catch(() => {});
    try { await delay(retryAfterDelayMs(res, attempt), undefined, { signal: deadline }); } catch { throw new Error(`Speaking timed out. The speech server at ${address()} stayed busy.`); }
    res = await request(url, init, 'Speaking');
  }
  if (!res.ok) throw new Error(message(res.status, 'Speaking', await res.json().catch(() => null)));
  if (Number(res.headers.get('content-length')) > CLIP_MAX) throw new Error('The speech server sent more sound than Brok takes in one go.');
  const audio = Buffer.from(await res.arrayBuffer()), type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (audio.length > CLIP_MAX) throw new Error('The speech server sent more sound than Brok takes in one go.');
  return { audio, mimeType: ['audio/mpeg', 'audio/mp3'].includes(type) ? 'audio/mpeg' : type.startsWith('audio/') && type !== 'audio/x-wav' ? type : 'audio/wav' };
}

async function stream(text, voiceId) {
  const sound = unwav((await speak(text, voiceId)).audio);
  if (!sound) throw new Error('The speech server did not send a WAV, which is what Brok’s speaker needs from it.');
  return Readable.from([resample(sound.pcm, sound.rate, SPEECH_RATE)]);
}

function answer({ url, model: modelId }) {
  const next = String(url || '').trim();
  if (next && !/^https?:\/\/[^\s/]+/i.test(next)) throw new Error('The address must start with http:// or https://');
  C.set({ speechServerUrl: next, speechServerModel: String(modelId || '').trim() });
  known = [];
}

export const speaks = {
  id: 'server', name: 'Your own speech server', logo: '', auto: false,
  get local() { return onThisComputer(address()); },
  gives: 'Chatterbox, Kokoro, or any server that answers the way OpenAI’s does', needs: 'Needs the server’s address',
  ready: () => !!address(),
  asks: [{ id: 'url', label: 'Address', hint: 'http://127.0.0.1:8004' }, { id: 'model', label: 'Model', hint: DEFAULT_MODEL }],
  answers: () => ({ url: address(), model: String(C.get().speechServerModel || '') }), answer,
  voices, voice: saved, setVoice: id => C.set({ speechServerVoice: id }),
  speak, stream,
};
