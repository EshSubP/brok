import path from 'node:path';
import { db, save, now } from './store.mjs';
import * as C from './config.mjs';
import * as P from './platform.mjs';
import * as AC from './accounts.mjs';
import * as KEYS from './keys.mjs';
import * as OL from './ollama.mjs';
import * as HV from './handover.mjs';
import { CLAUDE, PROVIDERS, listModels } from './apiagent.mjs';
import * as CX from './codex.mjs';
import * as AX from './acp.mjs';

export const NAMES = { opus: 'Opus 5.6', sonnet: 'Sonnet 5.6', haiku: 'Haiku 5.5' };
export const PLAN_OUT = ['wait', 'key', 'local', 'account'];
const LOCAL_DIR = path.join(P.DATA, 'claude-local');
const isMain = id => id === db.settings.mainAgentId;
const known = m => (NAMES[m] ? m : '');
const familyOf = id => Object.keys(CLAUDE).find(k => String(id).includes(k)) || '';

function mainChoice(a) {
  const c = C.get();
  if (a?.brain) return a.brain;
  if (!C.apiReady()) return { via: 'plan', model: known(a?.model) || 'sonnet' };
  if (c.apiProvider === 'anthropic') return { via: 'key', provider: 'anthropic', model: known(a?.model) || c.apiModel };
  if (c.apiProvider === 'ollama') return { via: 'local', model: c.apiModel };
  return { via: c.apiProvider === 'custom' ? 'server' : 'key', provider: c.apiProvider, model: c.apiModel };
}
function workerChoice(a) {
  if (a.brain) return a.brain;
  if (C.mode() === 'api') return mainChoice(null);
  const model = known(a.model) || known(C.get().botModel) || 'opus', account = AC.accountFor(a.id);
  return AC.isKey(account) ? { via: 'key', provider: 'anthropic', model, account } : { via: 'plan', model, account };
}
export const choiceOf = id => (isMain(id) ? mainChoice(db.agents[id]) : workerChoice(db.agents[id]));

function standIn(id, wish, account) {
  const how = C.get().planOut;
  if (how === 'account') { const other = account === undefined ? AC.cover(payer(id, wish)) : account; return other ? { via: 'plan', model: known(wish.model) || 'opus', account: other, cover: true } : null; }
  if (how === 'key' && KEYS.read('anthropic')) return { via: 'key', provider: 'anthropic', model: known(C.get().planOutKeyModel) || 'sonnet' };
  if (how === 'local' && C.get().planOutModel) return { via: 'local', model: C.get().planOutModel };
  return null;
}
const wishOf = (id, routine) => (routine && !isMain(id) && C.get().routineBrain) || choiceOf(id);
export const covered = (id, { routine = false } = {}) => { const c = wishOf(id, routine); return c.via !== 'plan' || !AC.isOut(payer(id, c)) || !!standIn(id, c); };

const label = c => c.via === 'codex' || c.via === 'acp' ? c.model || 'Its usual model' : c.via === 'plan' || c.provider === 'anthropic' ? NAMES[known(c.model) || familyOf(c.model)] || c.model : String(c.model).split('/').pop();
const VIA = { codex: 'with Codex', plan: 'on your plan', key: 'on a key', local: P.MAC ? 'on this Mac' : 'on this computer', server: 'on your server' };
const otherAccount = id => { const name = AC.nameOf(id); return `on your other Claude account${name ? ` (${name})` : ''}`; };
export const describe = c => ({ via: c.via, model: c.model, provider: c.provider || '', account: c.account || '', name: label(c), where: c.cover ? otherAccount(c.account) : c.via === 'acp' ? `with ${AX.CLIS[c.provider]?.name || c.provider}` : VIA[c.via] });

const asApi = (provider, model, key = '', baseUrl) => ({ kind: 'api', brain: { apiProvider: provider, apiModel: model, apiKey: key, apiBaseUrl: baseUrl } });
async function localEnv(model) {
  const name = await OL.withRoom(model);
  return { model: name, env: { CLAUDE_CONFIG_DIR: LOCAL_DIR, ANTHROPIC_BASE_URL: OL.BASE, ANTHROPIC_AUTH_TOKEN: 'ollama', ANTHROPIC_API_KEY: '', ANTHROPIC_DEFAULT_OPUS_MODEL: name, ANTHROPIC_DEFAULT_SONNET_MODEL: name, ANTHROPIC_DEFAULT_HAIKU_MODEL: name,
    CLAUDE_CODE_SUBAGENT_MODEL: name, CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(OL.contextFor(model)), CLAUDE_CODE_ATTRIBUTION_HEADER: '0', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } };
}

const payer = (id, c) => { const a = c.account || AC.accountFor(id); return c.via === 'plan' && AC.isKey(a) ? AC.planAccount() : a; };

async function ready(id, c) {
  if (c.via === 'codex') {
    const st = await CX.status();
    if (!st.installed) throw new Error('Codex is not installed on this computer. Install it, or choose another model in Settings, Models.');
    if (!st.signedIn) throw new Error('Codex is not signed in. Run codex login in a terminal, or choose another model in Settings, Models.');
    return { kind: 'codex', lane: 'codex', model: c.model || '' };
  }
  if (c.via === 'acp') {
    if (!AX.bin(c.provider)) throw new Error(`${AX.CLIS[c.provider]?.name || 'That agent'} is not installed on this computer. Install it, or choose another model in Settings, Models.`);
    return { kind: 'acp', cli: c.provider, lane: `acp:${c.provider}`, model: c.model || '' };
  }
  if (c.via === 'server') return { ...asApi('custom', c.model, C.get().serverKey || '', C.get().serverUrl || C.get().apiBaseUrl), lane: 'api:open' };
  if (c.via === 'local') {
    if (!(await OL.look()).running) throw new Error('Ollama is not running, so this model cannot answer. Open Ollama, or choose another model in Settings, Models.');
    if (isMain(id) || C.mode() === 'api') return { ...asApi('ollama', await OL.withRoom(c.model)), lane: 'api:open' };
    return { kind: 'claude', lane: 'local', slim: true, ...(await localEnv(c.model)) };
  }
  if (c.via === 'key' && c.provider !== 'anthropic') {
    const key = KEYS.read(c.provider);
    if (!key) throw new Error(`The ${PROVIDERS[c.provider]?.name || c.provider} key is missing. Add it in Settings, Accounts and keys.`);
    return { ...asApi(c.provider, c.model, key), lane: 'api:open' };
  }
  if (c.via === 'key' && (isMain(id) || C.mode() === 'api')) return { ...asApi('anthropic', CLAUDE[c.model] || c.model, KEYS.read('anthropic')), lane: 'api' };
  const account = c.via === 'key' ? c.account || AC.accountForKey(KEYS.read('anthropic')) : payer(id, c);
  return { kind: 'claude', lane: 'claude', account, model: known(c.model) || 'opus', env: AC.envFor(id, account) };
}

export async function resolve(id, { routine = false } = {}) {
  const wish = wishOf(id, routine);
  const spent = wish.via === 'plan' && AC.isOut(payer(id, wish));
  const out = spent ? standIn(id, wish, C.get().planOut === 'account' ? await AC.coverReady(payer(id, wish)) : undefined) : null;
  const c = out || wish;
  const run = await ready(id, c), { model, account, ...about } = describe(c);
  return { ...about, ...run, standIn: !!out };
}

function clean(c) {
  if (!c) return null;
  const model = String(c.model || '').trim().slice(0, 120);
  if (c.via === 'acp') { if (!AX.known(c.provider) || !AX.bin(c.provider)) throw new Error('That agent is not installed on this computer.'); return { via: 'acp', provider: c.provider, model: /^[\w.:@\/-]{1,120}$/.test(model) ? model : '' }; }
  if (c.via === 'codex') { if (!CX.bin()) throw new Error('Codex is not installed on this computer.'); return { via: 'codex', model: /^[\w.:-]{1,80}$/.test(model) ? model : '' }; }
  if (!['plan', 'key', 'local', 'server'].includes(c.via) || !model) throw new Error('Unknown model');
  if (c.via === 'plan' && !known(model)) throw new Error('Unknown model');
  if (c.via === 'key' && !KEYS.read(c.provider)) throw new Error('Add a key for that service first.');
  if (c.via === 'server' && !C.get().serverUrl) throw new Error('Connect the model server first.');
  return { via: c.via, model, ...(c.via === 'key' ? { provider: c.provider } : {}), ...(c.account ? { account: c.account } : {}) };
}

export function quick(id) {
  const c = choiceOf(id);
  if (c.via === 'plan' || c.provider === 'anthropic') return c;
  return isMain(id) && KEYS.read('anthropic') ? { via: 'key', provider: 'anthropic' } : isMain(id) ? null : { via: 'plan' };
}

export const quickModel = id => { const c = choiceOf(id); return c.via === 'plan' || c.provider === 'anthropic' ? c.model : ''; };

export async function choose(id, wish) {
  const a = db.agents[id]; if (!a) throw new Error('No such Bot');
  const c = clean(wish);
  if (c?.via === 'local' && !(await OL.look(true)).models.find(m => m.id === c.model)?.tools) throw new Error('That model is not on this computer, or it cannot use tools.');
  delete a.brain;
  if (isMain(id)) {
    if (c.via === 'key' && c.provider === 'anthropic' && C.get().apiProvider === 'anthropic') a.model = familyOf(c.model) || c.model;
    else { a.brain = c; if (known(c.model)) a.model = c.model; }
  } else if (c.via === 'plan' || (c.via === 'key' && c.provider === 'anthropic')) {
    const account = c.account || (c.via === 'key' ? AC.accountForKey(KEYS.read('anthropic')) : AC.isKey(AC.accountFor(id)) ? AC.planAccount() : AC.accountFor(id));
    await AC.setBot(id, account);
    a.model = c.model;
  } else a.brain = c;
  a.updatedAtMs = now(); save();
  return describe(choiceOf(id));
}

export const setRoutines = wish => { const c = clean(wish); C.set({ routineBrain: c }); return c && describe(c); };

export async function setPlanOut({ how, model, accounts }) {
  if (!PLAN_OUT.includes(how)) throw new Error('Unknown setting');
  if (how === 'account') {
    const can = await AC.coverChoices(), others = can.filter(c => !c.current);
    if (!others.length) throw new Error('Add another Claude account first, in Accounts and keys.');
    const chosen = accounts || (can.some(c => c.on) ? can.filter(c => c.on).map(c => c.id) : others.length === 1 ? [others[0].id] : []);
    C.set({ planOut: how });
    return { how, model: '', accounts: await AC.setCovers(chosen) };
  }
  if (how === 'key' && !KEYS.read('anthropic')) throw new Error('Add an Anthropic key first.');
  const local = OL.last().models.filter(m => m.tools);
  const pick = model || C.get().planOutModel || local[0]?.id;
  if (how === 'local' && !local.some(m => m.id === pick)) throw new Error('Download an open model first.');
  C.set({ planOut: how, ...(how === 'local' ? { planOutModel: pick } : {}) });
  return { how, model: how === 'local' ? pick : '', accounts: C.get().planOutAccounts || [] };
}

export async function connectServer(address, key) {
  const url = String(address || '').trim().replace(/\/+$/, '');
  if (!url) { C.set({ serverUrl: '', serverModels: [], serverKey: '' }); return { url: '', models: [] }; }
  if (!/^https?:\/\/[\w.:[\]-]+(\/.*)?$/.test(url)) throw new Error('Enter the address with http:// at the start.');
  let models;
  const pass = key || (url === C.get().serverUrl ? C.get().serverKey : '') || '';
  try { models = await listModels({ provider: 'custom', baseUrl: url, key: pass }); } catch (e) { throw new Error(/\b40[13]\b/.test(e.message) ? 'That server wants a key. Paste it in the second box.' : 'Nothing answered at that address. Check that the server is running, and that the address ends in /v1.'); }
  C.set({ serverUrl: url, serverModels: models.slice(0, 60), serverKey: pass });
  return { url, models };
}

export async function state() {
  const c = C.get(), [ollama, plan, covers, cx, clis] = await Promise.all([OL.state(), Promise.resolve(AC.menuStatus()), AC.coverChoices(), CX.status(), AX.all()]);
  const codex = { ...cx, models: cx.installed && cx.signedIn ? await CX.models().catch(() => []) : [] };
  const bots = Object.values(db.agents).filter(a => a.kind !== 2);
  return {
    ollama, plan, codex, clis, claude: !!C.claudeBin(), mode: C.mode(),
    bots: bots.map(a => ({ id: a.id, name: a.name, purpose: a.purpose || '', color: a.faceColor || a.avatarColor || '', shape: a.avatarShape || '', main: isMain(a.id), brain: describe(choiceOf(a.id)) })),
    defaultModel: known(c.botModel) || 'opus', routines: c.routineBrain ? describe(c.routineBrain) : null,
    planOut: { how: c.planOut || 'wait', model: c.planOutModel || '', accounts: c.planOutAccounts || [] }, covers, server: { url: c.serverUrl || '', models: c.serverModels || [] },
    keys: KEYS.SERVICES.filter(s => s.does.includes('thinking') && KEYS.read(s.id)).map(s => ({ id: s.id, name: s.name })), names: NAMES,
  };
}

export function catchUp(agent, lane, text) {
  const before = agent.lane ?? (isMain(agent.id) ? 'api' : agent.sessionId ? 'claude' : lane);
  agent.lane = lane;
  if (before === lane) return text;
  const since = agent.laneSeen?.[lane] || 0, rows = HV.recentMessages(agent.id);
  while (rows.length && rows.at(-1).from === 'User') rows.pop();
  const missed = rows.filter(m => m.at > since);
  if (!missed.length) return text;
  return '[Brok system] You have moved to another model and you are still the same Bot. These are the latest messages of your chat with the user, for context only. They are already dealt with, so do not answer them again:\n' +
    missed.map(m => `${m.from} (${new Date(m.at).toLocaleString()}): ${m.text}`).join('\n\n') + '\n\n[Brok system] The new message starts here:\n' + text;
}
export const markLane = (agent, lane) => { (agent.laneSeen ??= {})[lane] = now(); };
