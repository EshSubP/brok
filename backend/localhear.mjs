// Speech heard by a model on this Mac: the models (voicemodels.mjs) and brok-hear (native/hear), the helper that runs
// the one in use. The helper starts when there is something to hear and goes after a while with nothing, which gives
// the model's memory back. Sound never leaves this Mac, and each recording is deleted once it is written down.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import * as P from './platform.mjs';
import { createVoiceModels } from './voicemodels.mjs';
import { samples, floats, tmp } from './pcm.mjs';

const BIN = process.env.BROK_HEAR || path.join(P.HOME, 'Brok/bin/brok-hear');
const IDLE_MS = 10 * 60_000, WAIT_MS = 120_000, MACOS_14 = 23;
const WORDS = {
  'whisper-base': { name: 'Whisper Base', hint: 'Smallest and quickest to start' },
  'whisper-small': { name: 'Whisper Small', hint: 'A step more accurate than Base' },
  'whisper-medium': { name: 'Whisper Medium', hint: 'More accurate again and the slowest' },
  'whisper-large': { name: 'Whisper Large v3 Turbo', hint: 'The most accurate Whisper' },
  'parakeet-v3': { name: 'Parakeet v3', hint: 'Fast and for 25 European languages', credit: 'by NVIDIA, CC BY 4.0' },
};

// The helper as { hear(file, model, language) -> text, load(model), unload(), stop() }. `start` makes its process.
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
  const named = model => ({ engine: model.engine, folder: model.folder });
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

export const models = createVoiceModels({ dir: path.join(P.DATA, 'models'), log: line => console.error('[hear] ' + line) });
const helper = createHelper();

const missing = () => !P.MAC || process.arch !== 'arm64' || Number(os.release().split('.')[0]) < MACOS_14 ? 'Needs a Mac with Apple silicon and macOS 14 or later'
  : !fs.existsSync(BIN) ? 'Needs its helper, which this copy of Brok came without' : '';
export const supported = () => !missing();
const spoken = language => language && language !== 'auto' ? language.split('-')[0] : '';

async function transcribe(buf, mimeType, language) {
  const model = models.inUse(), file = tmp('.pcm');
  fs.writeFileSync(file, floats(await samples(buf, mimeType)), { mode: 0o600 });
  try { return await helper.hear(file, model, spoken(language)); } finally { fs.rmSync(file, { force: true }); }
}

const state = () => { const s = models.state(); return { supported: supported(), inUse: s.inUse, models: s.models.map(m => ({ ...m, ...WORDS[m.id] })) }; };

// Settings' buttons on a model: install, cancel, remove, use. Gives true once the model is in use, for install and use.
async function act(action, id) {
  if (!supported()) throw new Error(missing() + '.');
  if (action === 'install') return models.install(id, { use: true });
  if (action === 'cancel') await models.cancel(id);
  else if (action === 'remove') { await models.remove(id); helper.unload(); }
  else if (action === 'use') { models.use(id); helper.unload(); return models.inUse()?.id === id; }
  else throw new Error('Brok does not know what to do with that model.');
  return false;
}

export const hears = {
  id: 'local', name: 'A model on this Mac', logo: '', local: true, auto: true,
  gives: 'Words appear when you stop. Your voice never leaves this Mac',
  get needs() { return missing() || 'Install a model'; },
  ready: () => supported() && !!models.inUse(),
  warm: () => { const model = models.inUse(); if (model) helper.load(model); },
  transcribe, models: state, act,
};
