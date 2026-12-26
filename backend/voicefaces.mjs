// A voice's face, at /brok/voice-face?id=<voice id>: Deepgram's photo of the voice, downloaded once, or for any other
// voice (and any photo that cannot be had) a face drawn from its id by DiceBear, the same face every time.
import fs from 'node:fs';
import path from 'node:path';
import * as P from './platform.mjs';
import * as DG from './deepgram.mjs';

const DIR = path.join(P.DATA, 'voice-faces');
const SIZE = 144;
const MISS_MS = 10 * 60_000;
const LONGEST_ID = 200;
// The Deepgram voices that have a photo.
const PHOTOGRAPHED = /^(aura-2|flux)-[a-z]+-en$/;
// Soft grounds behind the drawn faces, one picked by each voice's id.
const GROUNDS = ['e8e4dc', 'd9e3ea', 'e6dcea', 'dfe8d9', 'eadcdc'];
const misses = new Map();
const pending = new Map();

export const url = id => `/brok/voice-face?id=${encodeURIComponent(id)}`;

// { type, body, keep } for the voice, or null when the id cannot be a voice's. keep: the face will not change, so the
// window may hold on to it. A Deepgram voice drawn for want of its photo is asked for again, for when the photo comes.
export async function face(id) {
  if (!id || id.length > LONGEST_ID) return null;
  const file = await photo(id);
  return file ? { type: 'image/jpeg', body: fs.readFileSync(file), keep: true } : { type: 'image/svg+xml', body: await drawn(id), keep: !PHOTOGRAPHED.test(id) };
}

// DiceBear is loaded only once a face is drawn, so it costs nothing until the Voice settings are opened.
export async function drawn(id) {
  const [{ createAvatar }, style] = await Promise.all([import('@dicebear/core'), import('@dicebear/notionists')]);
  return Buffer.from(createAvatar(style, { seed: id, backgroundColor: GROUNDS }).toString());
}

async function photo(id) {
  if (!PHOTOGRAPHED.test(id)) return null;
  const file = path.join(DIR, id + '.jpg');
  if (fs.existsSync(file)) return file;
  if (Date.now() - (misses.get(id) || 0) < MISS_MS) return null;
  if (!pending.has(id)) pending.set(id, download(id, file).catch(() => null).finally(() => pending.delete(id)));
  const got = await pending.get(id);
  if (!got) misses.set(id, Date.now());
  return got;
}

async function download(id, file) {
  const url = new URL(await DG.pictureOf(id));
  if (url.protocol !== 'https:' || url.host !== 'cdn.sanity.io') return null;
  url.search = `?w=${SIZE}&h=${SIZE}&fit=crop&fm=jpg&q=85`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!r.ok || !r.headers.get('content-type')?.startsWith('image/jpeg')) return null;
  const bytes = Buffer.from(await r.arrayBuffer());
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(file + '.part', bytes);
  fs.renameSync(file + '.part', file);
  return file;
}
