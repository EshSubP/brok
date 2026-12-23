import fs from 'node:fs';
import path from 'node:path';
import * as P from './platform.mjs';
import * as DG from './deepgram.mjs';

const DIR = path.join(P.DATA, 'voice-faces');
const SIZE = 144;
const MISS_MS = 10 * 60_000;
const misses = new Map();
const pending = new Map();

export async function face(id) {
  if (!/^(aura-2|flux)-[a-z]+-en$/.test(id || '')) return null;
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
