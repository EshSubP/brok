// Sound as Brok passes it between the microphone, the engines and the speaker: 16-bit samples, one channel.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// What Brok's speaker plays, and so what every voice is turned into.
export const SPEECH_RATE = 24000;
// What every engine that listens is given.
export const HEAR_RATE = 16000;
const FLOAT = 3, EXTENSIBLE = 0xfffe;
const ffmpeg = () => ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(f => fs.existsSync(f));
export const tmp = ext => path.join(os.tmpdir(), 'brok-sound-' + crypto.randomBytes(6).toString('hex') + ext);

export function wav(pcm, rate = HEAR_RATE) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const clamp16 = v => Math.max(-32768, Math.min(32767, Math.round(v)));
const READ = {
  16: (b, at) => b.readInt16LE(at),
  24: (b, at) => b.readIntLE(at, 3) / 256,
  32: (b, at, float) => float ? b.readFloatLE(at) * 32767 : b.readInt32LE(at) / 65536,
};

// A WAV file as { pcm, rate }, its channels mixed into one. Null when the bytes are not a WAV, or not one Brok reads.
export function unwav(buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return null;
  let fmt = null;
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString('latin1', at, at + 4), size = buf.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    if (id === 'data') {
      const read = fmt && [1, FLOAT, EXTENSIBLE].includes(fmt.format) && READ[fmt.bits];
      if (!read || !fmt.channels || !fmt.rate) return null;
      // A WAV written as it is made does not know its own length: the sound runs to the end of the bytes.
      const end = Math.min(buf.length, size && size !== 0xffffffff ? body + size : buf.length), step = fmt.bits / 8, frame = step * fmt.channels;
      const frames = Math.floor((end - body) / frame), pcm = Buffer.alloc(frames * 2), float = fmt.format === FLOAT || (fmt.format === EXTENSIBLE && fmt.bits === 32);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < fmt.channels; c++) sum += read(buf, body + i * frame + c * step, float);
        pcm.writeInt16LE(clamp16(sum / fmt.channels), i * 2);
      }
      return { pcm, rate: fmt.rate };
    }
    at = body + size + (size % 2);
  }
  return null;
}

// The same sound at another rate. Going down, each new sample is the mean of the ones it replaces; going up, it lies
// on the line between its two neighbours.
export function resample(pcm, from, to) {
  if (from === to) return pcm;
  const n = pcm.length >> 1, count = Math.floor(n * to / from), out = Buffer.alloc(count * 2), step = from / to;
  for (let i = 0; i < count; i++) {
    const at = i * step, first = Math.floor(at);
    if (step > 1) {
      const last = Math.min(n, Math.max(first + 1, Math.floor(at + step)));
      let sum = 0;
      for (let k = first; k < last; k++) sum += pcm.readInt16LE(k * 2);
      out.writeInt16LE(clamp16(sum / (last - first)), i * 2);
    } else {
      const a = pcm.readInt16LE(first * 2), b = pcm.readInt16LE(Math.min(n - 1, first + 1) * 2);
      out.writeInt16LE(clamp16(a + (b - a) * (at - first)), i * 2);
    }
  }
  return out;
}

// The same samples as 32-bit floats between -1 and 1, which is what a model on this Mac is given.
export function floats(pcm) {
  const out = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i + 1 < pcm.length; i += 2) out.writeFloatLE(pcm.readInt16LE(i) / 32768, i * 2);
  return out;
}

export class Unreadable extends Error { constructor() { super('Brok could not read that recording. Install ffmpeg so it can read every kind.'); } }

// Any recording as samples at the given rate. A WAV is read here; anything else needs ffmpeg on this computer.
export async function samples(buf, mimeType, rate = HEAR_RATE) {
  let sound = unwav(buf);
  const bin = !sound && ffmpeg();
  if (bin) {
    const src = tmp('.' + ((mimeType || '').split('/')[1]?.split(';')[0] || 'bin')), dst = tmp('.wav');
    fs.writeFileSync(src, buf);
    try {
      await new Promise(r => execFile(bin, ['-y', '-loglevel', 'error', '-i', src, '-ar', String(rate), '-ac', '1', dst], () => r()));
      if (fs.existsSync(dst)) sound = unwav(fs.readFileSync(dst));
    } finally { fs.rmSync(src, { force: true }); fs.rmSync(dst, { force: true }); }
  }
  if (!sound) throw new Unreadable();
  return resample(sound.pcm, sound.rate, rate);
}
