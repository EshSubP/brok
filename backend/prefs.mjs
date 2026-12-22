import fs from 'node:fs';
import path from 'node:path';
import * as P from './platform.mjs';
import { mascotPost } from './mascotlink.mjs';

const FILE = path.join(P.DATA, 'prefs.json');
const STYLES = ['very casual', 'casual', 'formal'];
const FLAGS = ['polish', 'sounds', 'rightClick', 'dayTracking'];
const START = { polish: true, sounds: true, rightClick: true, dayTracking: true, styles: { messages: 'very casual', email: 'formal', other: 'very casual' } };

export function read() {
  try { const p = JSON.parse(fs.readFileSync(FILE, 'utf8')); return { ...START, ...p, styles: { ...START.styles, ...p.styles } }; } catch { return structuredClone(START); }
}

export async function set(patch) {
  const next = read();
  for (const k of FLAGS) if (typeof patch[k] === 'boolean') next[k] = patch[k];
  for (const [k, v] of Object.entries(patch.styles ?? {})) if (k in START.styles && STYLES.includes(v)) next.styles[k] = v;
  fs.mkdirSync(P.DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(next));
  await mascotPost('/prefs', next, { timeoutMs: 1500 }).catch(() => {});
  return next;
}
