// What writes down what is said. The rest of Brok only ever goes through this file, so a new engine is added in a
// file of its own and listed here: nothing in dictation, the voice check or Settings names one.
//
// An engine is engines.mjs's, with { transcribe(buf, mimeType, language) -> text } and, when it has them:
//   live, upgrade(req, sock, head): words arrive while the person is still speaking, over a socket the page opens.
//   warm(): only when it is slow to start, so it can get ready while the person begins to speak.
//   reach() -> 'ok' | 'none' | 'refused' | 'offline' | 'down': for an engine that is not on this computer.
//   byHand: set up outside Brok, so Settings only shows it once it is ready.
//   models() -> { supported, inUse, models: [{ id, name, hint, bytes, installed, installing, error }] }, act(action, modelId):
//     for an engine that runs models kept on this computer. act gives true once the model is in use.
import { registry } from './engines.mjs';
import { hears as deepgram } from './deepgram.mjs';
import { hears as apple } from './applehear.mjs';
import { hears as local } from './localhear.mjs';
import { hears as whispercpp } from './whispercpp.mjs';

const R = registry({ all: { deepgram, apple, local, whispercpp }, setting: 'hearWith', job: 'listening', shows: e => ({ live: !!e.live, byHand: !!e.byHand, ...(e.models ? { models: e.models() } : {}) }) });
export const NOTHING = 'Brok hears you, but has nothing to write your words down with. Add a Deepgram key or install a model in Settings, Voice.';

export const { get, chosen, state } = R;
export const available = () => !!chosen();
export const live = () => !!chosen()?.live;
export const onThisComputer = () => !!chosen()?.local;
export const warm = () => chosen()?.warm?.();
export const use = id => { R.use(id); return state(); };
export async function transcribe(buf, mimeType, language) {
  const e = chosen();
  if (!e) throw new Error(NOTHING);
  return e.transcribe(buf, mimeType, language);
}
// A button on one of an engine's models. A model that has just come into use is what listens from then on. Install
// answers at once and goes on behind the answer.
export async function model(id, action, modelId) {
  const e = get(id);
  if (!e?.act) throw new Error('Brok does not know that way of listening.');
  const doing = e.act(action, modelId), listen = inUse => { if (inUse) use(id); };
  if (action === 'install') doing.then(listen, () => {}); else listen(await doing);
  return state();
}
export const reach = async () => { const e = chosen(); return e ? (await e.reach?.()) ?? 'ok' : 'none'; };
export function upgrade(req, sock, head) {
  const e = chosen();
  return e?.upgrade ? e.upgrade(req, sock, head) : sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
}
