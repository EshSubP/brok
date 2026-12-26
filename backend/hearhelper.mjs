// brok-hear (native/hear), the helper that writes speech down on this Mac, as the engines that use it share it: one
// process, started when there is something to hear and gone after a while with nothing, which gives a model's memory
// back. localhear.mjs runs the models Brok keeps through it, applehear.mjs Apple's own recognizer. Sound never leaves
// this Mac, and each recording is deleted once it is written down.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import * as P from './platform.mjs';
import { samples, floats, tmp } from './pcm.mjs';

export const BIN = process.env.BROK_HEAR || path.join(P.HOME, 'Brok/bin/brok-hear');
const IDLE_MS = 10 * 60_000, WAIT_MS = 120_000, ASK_MS = 5000;

// The helper as { hear(file, model, language) -> text, load(model), unload(), stop() }. `start` makes its process.
// A model is { engine, folder }, the folder empty for an engine that keeps none.
export function createHelper({ start = () => spawn(BIN, [], { stdio: ['pipe', 'pipe', 'ignore'] }), idleMs = IDLE_MS, waitMs = WAIT_MS } = {}) {
  let child = null, jobs = 0, idle = null;
  const waiting = new Map();
  const gone = mine => { if (child !== mine) return; child = null; for (const done of waiting.values()) done(new Error('The model on this Mac stopped before it finished.')); };
  function running() {
    if (child) return child;
    const mine = child = start();
    readline.createInterface({ input: mine.stdout }).on('line', line => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.type === 'transcript') waiting.get(m.job)?.(null, String(m.text || ''));
      if (m.type === 'failed') waiting.get(m.job)?.(new Error('The model on this Mac could not write that down.'));
    });
    mine.on('error', () => gone(mine)); mine.on('exit', () => gone(mine)); mine.stdin.on('error', () => {});
    return mine;
  }
  function send(message) {
    running().stdin.write(JSON.stringify(message) + '\n');
    clearTimeout(idle); idle = setTimeout(stop, idleMs); idle.unref?.();
  }
  function stop() { clearTimeout(idle); const mine = child; if (mine) { gone(mine); mine.kill(); } }
  const named = model => ({ engine: model.engine, ...(model.folder ? { folder: model.folder } : {}) });
  function hear(file, model, language) {
    const job = ++jobs;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(new Error('The model on this Mac took too long.')), waitMs);
      const done = (err, text) => { clearTimeout(timer); waiting.delete(job); err ? reject(err) : resolve(text); };
      waiting.set(job, done);
      send({ type: 'transcribe', job, file, ...named(model), ...(language ? { language } : {}) });
    });
  }
  return { hear, load: model => send({ type: 'load', ...named(model) }), unload: () => { if (child) send({ type: 'unload' }); }, stop };
}

// The engines the helper can run on this Mac, from what it says when asked: none when there is no helper, or it is one
// from before it could say. Asked again only when the helper file changes, as it does when a newer one is installed.
export function createEngines({ bin = BIN, ask = () => spawnSync(bin, ['--engines'], { input: '', timeout: ASK_MS, encoding: 'utf8' }).stdout || '' } = {}) {
  let known = { at: null, engines: [] };
  return () => {
    const at = fs.statSync(bin, { throwIfNoEntry: false })?.mtimeMs ?? null;
    if (at === known.at) return known.engines;
    const said = at === null ? [] : ask().split('\n').map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
    known = { at, engines: (said.find(m => m.type === 'engines')?.engines || []).map(String) };
    return known.engines;
  };
}

export const helper = createHelper();
export const engines = createEngines();
export const installed = () => fs.existsSync(BIN);

// The language spoken as the helper takes it, a two-letter code, or nothing when it is left to the engine.
const spoken = language => language && language !== 'auto' ? language.split('-')[0] : '';

// A recording, in whatever format the window sent, written down by the model given.
export async function transcribe(buf, mimeType, language, model) {
  const file = tmp('.pcm');
  fs.writeFileSync(file, floats(await samples(buf, mimeType)), { mode: 0o600 });
  try { return await helper.hear(file, model, spoken(language)); } finally { fs.rmSync(file, { force: true }); }
}
