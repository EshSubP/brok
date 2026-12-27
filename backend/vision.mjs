import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mascotGet } from './mascotlink.mjs';
import * as P from './platform.mjs';

// A tool shows a picture by putting a mark in its text. The mark holds a key made at every start, so words from a page, an
// email or a file cannot make one and have a file of their choice attached.
const KEY = crypto.randomBytes(12).toString('hex');
const MARK = new RegExp(`\\[\\[image:${KEY}:([^\\]]+)\\]\\]`, 'g');
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i;
const SCREENS = path.join(os.homedir(), 'Brok/screens');

export const imageMarker = (file) => `[[image:${KEY}:${file}]]`;

export function splitImages(text) {
  const files = [...String(text).matchAll(MARK)].map((m) => m[1]).filter((f) => fs.existsSync(f));
  return { text: String(text).replace(MARK, '').trim(), files };
}

export function attachedImages(text) {
  const line = /Attached files: (.+)$/m.exec(String(text));
  return line ? line[1].split(', ').map((f) => f.trim()).filter((f) => IMAGE_EXT.test(f) && fs.existsSync(f)) : [];
}

export function imageData(file) {
  const out = path.join(os.tmpdir(), `brok-vision-${process.pid}-${Date.now()}.jpg`);
  try {
    if (P.shrinkImage(file, out, 1568, 80)) return { mediaType: 'image/jpeg', data: fs.readFileSync(out).toString('base64') };
    const mt = { png: 'image/png', gif: 'image/gif', webp: 'image/webp' }[path.extname(file).slice(1).toLowerCase()] || 'image/jpeg';
    return { mediaType: mt, data: fs.readFileSync(file).toString('base64') };
  } finally { fs.rmSync(out, { force: true }); }
}

export const anthropicImage = (file) => { const d = imageData(file); return { type: 'image', source: { type: 'base64', media_type: d.mediaType, data: d.data } }; };
export const openaiImage = (file) => { const d = imageData(file); return { type: 'image_url', image_url: { url: `data:${d.mediaType};base64,${d.data}` } }; };

const placeholder = { type: 'text', text: '[an image was shown here earlier]' };
const stripBlock = (b) => b?.type === 'image' || b?.type === 'image_url' ? placeholder
  : b?.type === 'tool_result' && Array.isArray(b.content) ? { ...b, content: b.content.map(stripBlock) } : b;
export function stripImages(history) {
  for (const m of history) if (Array.isArray(m.content)) m.content = m.content.map(stripBlock);
}

function prune() {
  const files = fs.readdirSync(SCREENS).filter((f) => f.endsWith('.jpg')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 30))) fs.rmSync(path.join(SCREENS, f), { force: true });
}

export async function captureScreens() {
  const first = await shoot('');
  const out = [{ file: first.file, label: first.count > 1 ? `Display ${first.index + 1} of ${first.count}, where the mouse is` : 'The screen' }];
  for (let i = 0; i < Math.min(first.count, 4); i++) {
    if (i === first.index) continue;
    const s = await shoot(`?display=${i}`).catch(() => null);
    if (s) out.push({ file: s.file, label: `Display ${i + 1} of ${first.count}` });
  }
  return out;
}

export async function captureScreen() { return (await shoot('')).file; }

let shotCount = 0;
async function shoot(query) {
  const r = await mascotGet('/screen' + query, { forbidden: 'Screen Recording permission is needed. Ask the user to enable "Brok" in System Settings > Privacy & Security > Screen & System Audio Recording (the pane has been opened for them), then try again.' });
  fs.mkdirSync(SCREENS, { recursive: true });
  const file = path.join(SCREENS, `screen-${new Date().toISOString().replace(/[:.]/g, '-')}-${++shotCount}.jpg`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  prune();
  return { file, count: Number(r.headers.get('x-displays')) || 1, index: Number(r.headers.get('x-display')) || 0 };
}
