// Settings, Voice: who listens and who speaks. The page asks only these, and they name no engine.
import * as H from './hearing.mjs';
import * as S from './speaking.mjs';

const state = () => ({ hearing: H.state(), speaking: S.state() });
const id = x => String(x.id || '');

export const OPS = {
  voice: () => state(),
  'voice-hear-with': x => { H.use(id(x)); return state(); },
  'voice-model': async x => { await H.model(id(x), String(x.action || ''), String(x.model || '')); return state(); },
  'voice-speak-with': x => { S.use(id(x)); return state(); },
  'voice-voices': async x => { const engine = S.get(id(x)) || S.chosen(); return { engine: engine?.id || null, voices: engine?.ready() ? await S.voices(engine.id) : [] }; },
  'voice-use': x => { S.setVoice(id(x), x.voice); S.use(id(x)); return state(); },
  'voice-speed': x => { S.setSpeed(id(x), x.speed); return state(); },
  'voice-answer': async x => { await S.answer(id(x), x.values); return state(); },
};
