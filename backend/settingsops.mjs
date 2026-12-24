import { db, save } from './store.mjs';
import * as C from './config.mjs';
import * as U from './usage.mjs';
import * as BM from './models.mjs';
import * as CM from './claudemodels.mjs';
import * as KEYS from './keys.mjs';
import * as OL from './ollama.mjs';
import * as PR from './prefs.mjs';
import * as W from './usageweek.mjs';
import * as H from './harnesses.mjs';

const paid = days => {
  const from = Date.now() - days * 86400_000, sum = {};
  for (const r of db.usage ?? []) if (r.at >= from) { const k = r.via === 'local' ? 'local' : r.via === 'cli' ? `cli:${r.account}` : r.account === 'api' || r.via === 'key' ? `key:${r.provider || 'anthropic'}` : 'plan'; (sum[k] ??= { usd: 0, bots: {} }).usd += r.costUsd; sum[k].bots[r.agentId] = 1; }
  return Object.entries(sum).map(([id, s]) => ({ id, usd: +s.usd.toFixed(2), bots: Object.keys(s.bots), ...(id.startsWith('cli:') ? { name: H.nameOf(id.slice(4)), logo: H.get(id.slice(4))?.logo || '' } : {}) }));
};

export const OPS = {
  models: () => BM.state(),
  'model-choose': async x => ({ brain: await BM.choose(x.agentId, x.brain) }),
  'model-default': x => { if (!CM.forEveryBot(x.model)) throw new Error('Unknown model'); C.set({ botModel: x.model }); return { ok: true }; },
  'model-routines': x => ({ routines: BM.setRoutines(x.brain) }),
  'plan-out': x => BM.setPlanOut(x),
  'server-connect': x => BM.connectServer(x.url, x.key),
  'agent-mode': x => { if (!['claude', 'api'].includes(x.mode)) throw new Error('Unknown setting'); if (x.mode === 'api' && !C.apiReady()) throw new Error('Add a key for thinking first.'); C.set({ agentMode: x.mode }); return { ok: true }; },
  'ollama-get': x => OL.download(x.id),
  'ollama-stop': () => { OL.stopDownload(); return { ok: true }; },
  keys: () => ({ keys: KEYS.state() }),
  'key-add': x => KEYS.add(x.key, x.service),
  'key-remove': x => KEYS.remove(x.id),
  'key-models': async x => ({ models: await KEYS.models(x.id) }),
  prefs: x => (Object.keys(x).length ? PR.set(x) : PR.read()),
  'usage-week': () => W.week(),
  'usage-paid': () => ({ paid: paid(30), spike: !C.get().spikeOff }),
  spike: x => { C.set({ spikeOff: !x.on }); save(); return { ok: true }; },
};
