// On-device speech-to-text with whisper.cpp: dictation (StreamStt, bidi) and one-shot TranscribeAudio.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as DG from './deepgram.mjs';
import * as P from './platform.mjs';

const BIN = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].find(f => fs.existsSync(f));
const FFMPEG = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(f => fs.existsSync(f));
export const MODEL = process.env.BROK_WHISPER_MODEL || path.join(P.DATA, 'models/ggml-base.bin');
const whisperOk = () => !!BIN && fs.existsSync(MODEL);
export const available = () => DG.enabled() || whisperOk();
const tmp = ext => path.join(os.tmpdir(), 'brok-stt-' + crypto.randomBytes(6).toString('hex') + ext);

function wav(pcm, rate = 16000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
function whisper(file, language) {
  return new Promise(resolve => {
    const args = ['-m', MODEL, '-f', file, '-nt', '-np', '-t', '4'];
    if (language && language !== 'auto') args.push('-l', language.split('-')[0]); else args.push('-l', 'auto');
    execFile(BIN, args, { timeout: 120_000 }, (err, out) => resolve(String(out || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim()));
  });
}
export async function transcribePcm(pcm, language, rate) {
  if (!available() || pcm.length < 3200) return '';
  if (DG.enabled()) return DG.transcribe(wav(pcm, rate), 'audio/wav', language).catch(() => '');
  const f = tmp('.wav'); fs.writeFileSync(f, wav(pcm, rate)); try { return await whisper(f, language); } finally { fs.rmSync(f, { force: true }); }
}
export async function transcribeFile(buf, mimeType, language) {
  if (!available()) throw new Error('Brok hears you, but needs a Deepgram key to write it down. Add one in Settings, Accounts and keys.');
  if (DG.enabled()) return DG.transcribe(buf, mimeType, language);
  const src = tmp('.' + ((mimeType || '').split('/')[1]?.split(';')[0] || 'bin')); const dst = tmp('.wav');
  fs.writeFileSync(src, buf);
  try {
    if (FFMPEG) await new Promise(r => execFile(FFMPEG, ['-y', '-loglevel', 'error', '-i', src, '-ar', '16000', '-ac', '1', dst], () => r()));
    return fs.existsSync(dst) ? await whisper(dst, language) : '';
  } finally { fs.rmSync(src, { force: true }); fs.rmSync(dst, { force: true }); }
}

// Bidi dictation session: feed(message) for each client message; emits partial/final texts via send().
function peak16(buf) {
  let max = 0;
  for (let i = 0; i + 1 < buf.length; i += 2) { const v = Math.abs(buf.readInt16LE(i)); if (v > max) max = v; }
  return max;
}

export function session(send) {
  let pcm = Buffer.alloc(0), lang = '', rate = 16000, lastLen = 0, busy = false, done = false, lastText = '', logged = 0;
  const partial = async () => {
    if (busy || done || pcm.length - lastLen < 16000) return; // >= 0.5 s of new audio
    busy = true; lastLen = pcm.length;
    const t = await transcribePcm(pcm, lang, rate); busy = false;
    if (!done && t && t !== lastText) { lastText = t; send({ text: t, isFinal: false, kind: 1 }); }
  };
  const timer = setInterval(partial, DG.enabled() ? 2000 : 1500);
  return {
    feed(m) {
      const p = m.payload;
      if (p.case === 'config') { lang = p.value.language; rate = p.value.sampleRateHz || 16000; send({ sessionStarted: true }); }
      else if (p.case === 'audio') {
        pcm = Buffer.concat([pcm, Buffer.from(p.value.pcm16)]);
        if (pcm.length - logged >= 32000) { logged = pcm.length; console.error(`[stt] bytes=${pcm.length} rate=${rate} peak=${peak16(pcm.subarray(-32000))}`); }
      }
      else if (p.case === 'control') return p.value.type === 2 ? 'cancel' : 'stop';
    },
    async finish(cancelled) {
      clearInterval(timer); if (cancelled) { done = true; return; }
      while (busy) await new Promise(r => setTimeout(r, 50));
      done = true; const t = await transcribePcm(pcm, lang, rate);
      send({ text: t || lastText, isFinal: true, kind: 3 });
    },
  };
}
