// What gives Brok a voice. The rest of Brok only ever goes through this file, so a new engine is added in a file of
// its own and listed here: nothing in the speaker, the voice check or Settings names one.
//
// An engine is engines.mjs's, with:
//   voices() -> [{ id, name, accent }], voice() -> the one in use, setVoice(id)
//   speak(text, voiceId) -> { audio, mimeType }: a whole clip
//   stream(text, voiceId) -> a stream of sound at RATE, 16-bit, one channel, for the speaker to play as it arrives
//   speeds(voiceId), speed(), setSpeed(x): only when its voices can speak faster or slower
//   warm(): only when it is slow to start after a pause
//   a voice may carry pic, the address of a picture of it
// A voiceId an engine does not know, such as a Bot's voice from another engine, speaks in the engine's own voice.
import { registry } from './engines.mjs';
import { SPEECH_RATE } from './pcm.mjs';
import { speaks as deepgram } from './deepgram.mjs';
import { speaks as mac } from './macvoices.mjs';
import { speaks as server } from './speechserver.mjs';
import { url as faceOf } from './voicefaces.mjs';

const pace = e => e.speed ? { speed: e.speed(), speeds: !!e.speeds(e.voice()) } : { speeds: false };
const R = registry({ all: { deepgram, mac, server }, setting: 'speakWith', job: 'speaking', shows: e => ({ voice: e.voice(), ...pace(e) }) });
export const RATE = SPEECH_RATE;
export const SLOWEST = 0.8, FASTEST = 1.4;
export const NOTHING = 'Brok has no voice yet. Add a Deepgram key or choose a voice in Settings, Voice.';
export class NoVoice extends Error { constructor() { super(NOTHING); this.connectCode = 'permission_denied'; } }

export const { get, chosen, state, answer } = R;
export const ready = () => !!chosen();
export const use = id => { R.use(id); return state(); };
function named(id) { const e = get(id); if (!e) throw new Error('Brok does not know that way of speaking.'); return e; }
function inUse() { const e = chosen(); if (!e) throw new NoVoice(); return e; }

// An engine's voices, each with a face: Deepgram's photo of it, or one drawn for it (voicefaces.mjs), a man's or a
// woman's for a voice the engine says is one.
export const voices = async id => (await named(id).voices()).map(v => ({ ...v, pic: faceOf(v.id, v.gender) }));
export function setVoice(id, voice) { named(id).setVoice(String(voice || '')); return state(); }
export function setSpeed(id, speed) {
  const e = named(id), x = Number(speed);
  if (!e.setSpeed || !(x >= SLOWEST && x <= FASTEST)) throw new Error(`${e.name} cannot speak at that speed.`);
  e.setSpeed(x);
  return state();
}
export const speak = (text, voiceId) => inUse().speak(text, voiceId);
export const stream = (text, voiceId) => inUse().stream(text, voiceId);
export const warm = () => chosen()?.warm?.();
