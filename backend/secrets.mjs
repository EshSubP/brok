// Secrets a Bot asked for: stored in <bot folder>/.secrets.env (mode 0600), never shown to the model.
// Bots use them as env vars ($NAME): injected at spawn, or `set -a; . ./.secrets.env; set +a` mid-turn.
import fs from 'node:fs';
import path from 'node:path';
import { WORK } from './skills.mjs';
import { db, rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as AT from './attention.mjs';

const file = agentId => path.join(WORK, agentId, '.secrets.env');
const waiting = new Map(); // entryId -> {agentId, name, resolve, row}
export const validName = n => /^[A-Z_][A-Z0-9_]{0,63}$/.test(n);

export function load(agentId) {
  const f = file(agentId); if (!fs.existsSync(f)) return {};
  return Object.fromEntries(fs.readFileSync(f, 'utf8').split('\n').map(l => l.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)).filter(Boolean).map(m => [m[1], JSON.parse(m[2])]));
}
function store(agentId, name, value) {
  const all = { ...load(agentId), [name]: value };
  fs.mkdirSync(path.dirname(file(agentId)), { recursive: true });
  fs.writeFileSync(file(agentId), Object.entries(all).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join('\n') + '\n', { mode: 0o600 });
  fs.chmodSync(file(agentId), 0o600);
}
export function request(agentId, { name, label, help }) {
  if (!validName(name)) throw new Error('Secret name must look like MY_API_KEY');
  const row = T.append(TH.here(agentId), { id: rid('sec_'), kind: 'send-message', message: { type: 'secret-request',
    secretRequest: { label: label || name, ...(help ? { description: help } : {}), target: { kind: 'bot-secret', name, varName: name } } } });
  const nm = db.agents[agentId]?.name || 'Brok';
  AT.addPending({ id: row.entryId, botId: agentId, botName: nm, kind: 'secret', summary: label || name });
  return new Promise(resolve => waiting.set(row.entryId, { agentId, name, row, resolve }));
}
export function submit(entryId, value) {
  const w = waiting.get(entryId); if (!w) return false;
  waiting.delete(entryId); AT.removePending(entryId); store(w.agentId, w.name, value);
  T.update(w.agentId, w.row, { secretProvided: true });
  w.resolve('The user provided ' + w.name + '. It is saved privately; use it as $' + w.name +
    ' (in this turn run `set -a; . ./.secrets.env; set +a` first). Never print it.');
  return true;
}
export function cancel(agentId) { for (const [id, w] of waiting) if (w.agentId === agentId) { waiting.delete(id); AT.removePending(id); w.resolve('The user did not provide the secret.'); } }
export const names = agentId => Object.keys(load(agentId));
