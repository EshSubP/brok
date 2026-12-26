import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const P = await import('../pcm.mjs');

const pcm16 = values => { const b = Buffer.alloc(values.length * 2); values.forEach((v, i) => b.writeInt16LE(v, i * 2)); return b; };
const values = b => Array.from({ length: b.length / 2 }, (_, i) => b.readInt16LE(i * 2));
function wavOf({ format = 1, channels = 1, rate = 16000, bits = 16, data, size = data.length, before = Buffer.alloc(0) }) {
  const h = Buffer.alloc(12), fmt = Buffer.alloc(24), d = Buffer.alloc(8);
  h.write('RIFF', 0); h.writeUInt32LE(0, 4); h.write('WAVE', 8);
  fmt.write('fmt ', 0); fmt.writeUInt32LE(16, 4); fmt.writeUInt16LE(format, 8); fmt.writeUInt16LE(channels, 10); fmt.writeUInt32LE(rate, 12); fmt.writeUInt16LE(bits, 22);
  d.write('data', 0); d.writeUInt32LE(size, 4);
  return Buffer.concat([h, before, fmt, d, data]);
}

test('a WAV Brok writes reads back as the same sound', () => {
  const pcm = pcm16([0, 1000, -1000, 32767, -32768]);
  assert.deepEqual(P.unwav(P.wav(pcm, 24000)), { pcm, rate: 24000 });
});

test('two channels are mixed into one, and other chunks before the sound are skipped', () => {
  const junk = Buffer.alloc(8 + 5 + 1); junk.write('JUNK', 0); junk.writeUInt32LE(5, 4);
  const sound = P.unwav(wavOf({ channels: 2, rate: 48000, data: pcm16([100, 300, -200, -400]), before: junk }));
  assert.equal(sound.rate, 48000);
  assert.deepEqual(values(sound.pcm), [200, -300]);
});

test('floats are read, and a WAV that does not know its own length runs to the end', () => {
  const data = Buffer.alloc(8); data.writeFloatLE(0.5, 0); data.writeFloatLE(-1, 4);
  assert.deepEqual(values(P.unwav(wavOf({ format: 3, bits: 32, data, size: 0xffffffff })).pcm), [16384, -32767]);
  assert.deepEqual(values(P.unwav(wavOf({ data: pcm16([7, 8, 9]), size: 0 })).pcm), [7, 8, 9]);
});

test('what is not a WAV Brok reads is not read as one', () => {
  for (const bytes of [Buffer.alloc(0), Buffer.from('not a wav at all, just words'), wavOf({ bits: 8, data: Buffer.alloc(4) }), wavOf({ format: 85, data: Buffer.alloc(4) })]) assert.equal(P.unwav(bytes), null);
});

test('a sound keeps its level and its length in time at another rate', () => {
  const steady = pcm16(Array(4800).fill(1234));
  for (const to of [16000, 24000, 48000, 8000]) {
    const out = P.resample(steady, 48000, to);
    assert.equal(out.length / 2, 4800 * to / 48000);
    assert.ok(values(out).every(v => v === 1234), `to ${to}`);
  }
  assert.equal(P.resample(steady, 16000, 16000), steady);
  assert.deepEqual(values(P.resample(pcm16([0, 100]), 8000, 16000)), [0, 50, 100, 100]);
});

test('floats are the same samples between -1 and 1', () => {
  const f = P.floats(pcm16([0, 16384, -32768]));
  assert.deepEqual([f.readFloatLE(0), f.readFloatLE(4), f.readFloatLE(8)], [0, 0.5, -1]);
});

test('any WAV becomes samples at the rate asked for, and what cannot be read says so', async () => {
  const out = await P.samples(P.wav(pcm16(Array(480).fill(-50)), 48000), 'audio/wav');
  assert.equal(out.length / 2, 160);
  assert.ok(values(out).every(v => v === -50));
  await assert.rejects(P.samples(Buffer.from('these bytes are no recording'), 'audio/webm'), P.Unreadable);
});
