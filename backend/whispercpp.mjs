// whisper.cpp on this computer, for someone who set it up by hand: Homebrew's whisper-cli and a model file.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as P from './platform.mjs';
import { samples, wav, tmp } from './pcm.mjs';

const BIN = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].find(f => fs.existsSync(f));
export const MODEL = process.env.BROK_WHISPER_MODEL || path.join(P.DATA, 'models/ggml-base.bin');

function run(file, language) {
  return new Promise(resolve => {
    const args = ['-m', MODEL, '-f', file, '-nt', '-np', '-t', '4', '-l', language && language !== 'auto' ? language.split('-')[0] : 'auto'];
    execFile(BIN, args, { timeout: 120_000 }, (err, out) => resolve(String(out || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim()));
  });
}

async function transcribe(buf, mimeType, language) {
  const file = tmp('.wav');
  fs.writeFileSync(file, wav(await samples(buf, mimeType)));
  try { return await run(file, language); } finally { fs.rmSync(file, { force: true }); }
}

export const hears = {
  id: 'whispercpp', name: 'whisper.cpp', logo: '', local: true, auto: true, byHand: true,
  gives: 'Words appear when you stop', needs: 'Needs whisper-cli from Homebrew and a model file',
  ready: () => !!BIN && fs.existsSync(MODEL), transcribe,
};
