import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './browser.mjs';
const { unwav } = await import('../pcm.mjs');

// A microphone that is fed by hand: each `hears` is one frame the browser would have given.
function studio() {
  const made = [], win = load('tape.js');
  win.AudioContext = class {
    constructor(opts) { this.rate = opts.sampleRate; this.closed = false; made.push(this); }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { return this.tap = { connect() {}, disconnect() {}, onaudioprocess: null }; }
    close() { this.closed = true; return Promise.resolve(); }
  };
  const hears = samples => made[0].tap.onaudioprocess?.({ inputBuffer: { getChannelData: () => Float32Array.from(samples) } });
  return { T: win.BrokTape, made, hears };
}
const ints = buffer => [...new Int16Array(buffer)];

test('samples become 16-bit sound, loudest at the ends and never past them', () => {
  const { T } = studio();
  assert.deepEqual(ints(T.pcm16([0, 1, -1, 2, -2, .5])), [0, 32767, -32768, 32767, -32768, 16383]);
});

test('what was recorded is a WAV the backend reads back as the same sound', () => {
  const { T, made, hears } = studio(), tape = T.record({});
  hears([0, .5]); hears([-.5, 1]);
  const clip = tape.end(), read = unwav(Buffer.from(clip));
  assert.equal(made[0].rate, 16000);
  assert.equal(read.rate, 16000);
  assert.deepEqual(ints(read.pcm.buffer.slice(read.pcm.byteOffset, read.pcm.byteOffset + read.pcm.length)), [0, 16383, -16384, 32767]);
  assert.equal(T.seconds(clip), 4 / 16000);
});

test('whoever listens in is handed every frame, as samples and as sound', () => {
  const { T, hears } = studio(), got = [];
  T.record({}, (samples, sound) => got.push([[...samples], ints(sound)]));
  hears([1, 0]);
  assert.deepEqual(got, [[[1, 0], [32767, 0]]]);
});

test('ending stops the recording for good and gives the same clip each time', () => {
  const { T, made, hears } = studio(), tape = T.record({});
  hears([1]);
  const clip = tape.end();
  hears([1, 1, 1]);
  assert.equal(tape.end(), clip);
  assert.equal(T.seconds(clip), 1 / 16000);
  assert.equal(made[0].closed, true);
  assert.equal(T.seconds(T.wav([])), 0);
});
