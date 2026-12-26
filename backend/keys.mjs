import { db, save } from './store.mjs';
import * as C from './config.mjs';
import * as KS from './keystore.mjs';
import * as AC from './accounts.mjs';
import * as M from './media.mjs';
import * as DG from './deepgram.mjs';
import * as H from './hearing.mjs';
import * as S from './speaking.mjs';
import { PROVIDERS, listModels } from './apiagent.mjs';

const SERVICE = 'Brok Keys';
export const SERVICES = [
  { id: 'anthropic', name: 'Anthropic', does: ['thinking'], url: 'https://console.anthropic.com/settings/keys' },
  { id: 'deepgram', name: 'Deepgram', does: ['voice'], url: 'https://console.deepgram.com' },
  { id: 'google', name: 'Google Gemini', does: ['thinking', 'pictures', 'video'], url: 'https://aistudio.google.com/apikey' },
  { id: 'openai', name: 'OpenAI', does: ['thinking', 'pictures', 'video'], url: 'https://platform.openai.com/api-keys' },
  { id: 'openrouter', name: 'OpenRouter', does: ['thinking'], url: 'https://openrouter.ai/settings/keys' },
  { id: 'groq', name: 'Groq', does: ['thinking'], url: 'https://console.groq.com/keys' },
  { id: 'xai', name: 'xAI', does: ['thinking'], url: 'https://console.x.ai' },
  { id: 'fal', name: 'fal', does: ['pictures', 'video'], url: 'https://fal.ai/dashboard/keys' },
  { id: 'replicate', name: 'Replicate', does: ['pictures', 'video'], url: 'https://replicate.com/account/api-tokens' },
];
const SHAPES = [[/^sk-ant-/, 'anthropic'], [/^sk-or-/, 'openrouter'], [/^AIza/, 'google'], [/^gsk_/, 'groq'], [/^xai-/, 'xai'], [/^r8_/, 'replicate'],
  [/^[0-9a-f]{32,}$/i, 'deepgram'], [/^[0-9a-f-]{20,}:/i, 'fal'], [/^sk-/, 'openai']];
const START = { anthropic: 'claude-haiku-5-5' };

const service = id => { const s = SERVICES.find(x => x.id === id); if (!s) throw new Error('Unknown service'); return s; };
export const whose = key => (SHAPES.find(([re]) => re.test(key)) ?? [])[1] ?? null;

const cache = new Map();
export function read(id) {
  const c = C.get();
  if (id === 'deepgram') return c.deepgramKey || '';
  if (c.apiProvider === id && c.apiKey) return c.apiKey;
  if (M.PROVIDERS[id]) return M.keyOf(id);
  if (!cache.has(id)) cache.set(id, KS.read(SERVICE, id));
  return cache.get(id);
}

function used(id) {
  const c = C.get(), bots = Object.values(db.agents), media = M.current();
  const thinks = (c.apiProvider === id && C.apiReady()) || bots.some(a => a.brain?.provider === id) || (id === 'anthropic' && bots.some(a => AC.isKey(a.account)));
  return { thinking: thinks, voice: H.chosen()?.id === id || S.chosen()?.id === id, pictures: media.image === id, video: media.video === id };
}

export function state() {
  return SERVICES.map(s => {
    const key = read(s.id), use = used(s.id);
    return { ...s, last4: key ? key.slice(-4) : '', uses: s.does.filter(j => key && use[j]), models: M.PROVIDERS[s.id] ? M.modelsOf(s.id) : null };
  });
}

async function check(id, key) {
  if (id === 'deepgram') return DG.check(key);
  if (PROVIDERS[id]) return listModels({ provider: id, key }).catch(e => { throw new Error(/\b(400|401|403)\b/.test(e.message) ? `${service(id).name} did not accept that key.` : `Could not reach ${service(id).name} to check the key. Try again.`); });
  return M.check(id, key);
}

export async function add(value, wanted) {
  const key = String(value || '').trim(), id = whose(key) || wanted;
  if (!id) throw new Error('Brok does not know this key. Press Add next to the service it is for.');
  await check(id, key);
  const c = C.get();
  if (id === 'anthropic') AC.swapKey(read(id), key);
  if (id === 'deepgram') C.set({ deepgramKey: key });
  else if (M.PROVIDERS[id]) M.storeKey(id, key);
  else { KS.write(SERVICE, id, key); cache.set(id, key); }
  if (c.apiProvider === id) C.set({ apiKey: key });
  else if (!C.apiReady() && START[id]) C.set({ apiProvider: id, apiModel: START[id], apiKey: key });
  return { id };
}

export function remove(id) {
  const s = service(id), c = C.get();
  const now = read(id), bots = Object.values(db.agents).filter(a => a.kind !== 2);
  const holds = bots.filter(a => a.brain?.provider === id || (id === 'anthropic' && !a.brain && a.id !== db.settings.mainAgentId && AC.usesKey(a.id, now))).map(a => a.name);
  if (c.routineBrain?.provider === id) holds.push('Routines');
  if (holds.length) throw new Error(`${holds.join(' and ')} ${holds.length > 1 ? 'think' : 'thinks'} with this key. Choose another model first.`);
  if (id === 'deepgram') C.set({ deepgramKey: '' });
  else if (M.PROVIDERS[id]) M.storeKey(id, '');
  else { KS.remove(SERVICE, id); cache.delete(id); }
  if (c.apiProvider === id) C.set({ apiKey: '' });
  if (id === 'anthropic') { AC.dropKey(now); if (c.planOut === 'key') C.set({ planOut: 'wait' }); }
  save();
  return { removed: s.name };
}

const listed = new Map();
export async function models(id) {
  const s = service(id), hit = listed.get(id);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.models;
  const key = read(id); if (!key) throw new Error(`Add a ${s.name} key first.`);
  const all = await listModels({ provider: id, key });
  const chat = all.filter(m => !/embed|whisper|tts|dall-e|image|audio|realtime|moderation|transcribe|sora|veo|guard|rerank|aqa/i.test(m));
  listed.set(id, { at: Date.now(), models: chat });
  return chat;
}
