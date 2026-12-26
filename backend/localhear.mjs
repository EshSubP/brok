// Speech heard by a model on this Mac: the models (voicemodels.mjs), kept in Brok's data folder, run by the helper
// (hearhelper.mjs) one at a time.
import os from 'node:os';
import path from 'node:path';
import * as P from './platform.mjs';
import { createVoiceModels } from './voicemodels.mjs';
import { helper, installed, transcribe as heard } from './hearhelper.mjs';

const MACOS_14 = 23;
const WORDS = {
  'whisper-base': { name: 'Whisper Base', hint: 'Smallest and quickest to start' },
  'whisper-small': { name: 'Whisper Small', hint: 'A step more accurate than Base' },
  'whisper-medium': { name: 'Whisper Medium', hint: 'More accurate again and the slowest' },
  'whisper-large': { name: 'Whisper Large v3 Turbo', hint: 'The most accurate Whisper' },
  'parakeet-v3': { name: 'Parakeet v3', hint: 'Fast and for 25 European languages', credit: 'by NVIDIA, CC BY 4.0' },
};

export const models = createVoiceModels({ dir: path.join(P.DATA, 'models'), log: line => console.error('[hear] ' + line) });
const missing = () => !P.MAC || process.arch !== 'arm64' || Number(os.release().split('.')[0]) < MACOS_14 ? 'Needs a Mac with Apple silicon and macOS 14 or later'
  : !installed() ? 'Needs its helper, which this copy of Brok came without' : '';
export const supported = () => !missing();
const transcribe = (buf, mimeType, language) => heard(buf, mimeType, language, models.inUse());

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
