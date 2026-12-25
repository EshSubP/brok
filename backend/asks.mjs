// ask_user: a Bot pauses mid-turn and asks the user a question via an interactive card.
// The answer is a tapped option or the user next typed message.
import { db, now, rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as AT from './attention.mjs';

const waiting = new Map(); // agentId -> {entryId, resolve, row}

export function ask(agentId, { question, options = [], multi_select = false }) {
  waiting.get(agentId)?.resolve('(question superseded by a new one)');
  const row = T.append(TH.here(agentId), { id: rid('ask_'), kind: 'send-message', message: { type: 'widget', widget: {
    prompt: question, options: options.map(o => typeof o === 'string' ? { label: o } : { label: o.label, ...(o.description ? { description: o.description } : {}) }),
    ...(multi_select ? { multiSelect: true } : {}) } } });
  const nm = db.agents[agentId]?.name || 'Brok';
  AT.addPending({ id: row.entryId, botId: agentId, botName: nm, kind: 'question', summary: question });
  return new Promise(resolve => waiting.set(agentId, { entryId: row.entryId, row, resolve: v => { waiting.delete(agentId); AT.removePending(row.entryId); resolve(v); } }));
}
export const isWaiting = agentId => waiting.has(agentId);
// Returns true when the text was consumed as an answer.
export function answer(agentId, text, entryId) {
  const w = waiting.get(agentId); if (!w || (entryId && entryId !== w.entryId)) return false;
  w.resolve(text); return true;
}
export function cancel(agentId) { waiting.get(agentId)?.resolve('(the user did not answer)'); }
