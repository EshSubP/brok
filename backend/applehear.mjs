// Speech heard by Apple's own recognizer, built into macOS 26 and later, run by the helper (hearhelper.mjs). macOS
// downloads the language it needs the first time and keeps it: Brok keeps nothing, so there is nothing to install.
import os from 'node:os';
import * as P from './platform.mjs';
import { helper, installed, engines, transcribe as heard } from './hearhelper.mjs';

const MACOS_26 = 25, MODEL = { engine: 'apple', folder: '' };

const missing = () => !P.MAC || Number(os.release().split('.')[0]) < MACOS_26 ? 'Needs macOS 26 or later'
  : !installed() ? 'Needs its helper, which this copy of Brok came without'
  : !engines().includes('apple') ? 'Needs a newer copy of its helper' : '';

export const hears = {
  id: 'apple', name: 'Apple’s recognizer', logo: '', local: true, auto: true,
  gives: 'Built into macOS. Words appear when you stop, and your voice never leaves this Mac',
  get needs() { return missing(); },
  ready: () => !missing(),
  warm: () => helper.load(MODEL),
  transcribe: (buf, mimeType, language) => heard(buf, mimeType, language, MODEL),
};
