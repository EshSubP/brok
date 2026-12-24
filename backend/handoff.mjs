import { db, rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as AT from './attention.mjs';

const WAIT_MS = 20 * 60_000;
const open = new Map();

export const current = agentId => { const h = open.get(agentId); return h ? { requestId: h.requestId, instruction: h.instruction } : null; };

export function request(agentId, instruction) {
  open.get(agentId)?.finish('superseded');
  const requestId = rid('ho_');
  const row = T.append(TH.here(agentId), { id: rid('box_'), kind: 'send-message', boxRequestId: requestId, boxInstruction: instruction, message: { type: 'text', content: instruction } });
  const name = db.agents[agentId]?.name || 'Brok';
  AT.pushAlert({ botId: agentId, botName: name, title: 'Your turn on my computer', message: `I need a hand on my computer: ${instruction} Open my chat, press Open computer, and press Done when you're finished. If the browser offers to save a password, click Save so I can log in by myself next time.` });
  return new Promise(resolve => {
    const timer = setTimeout(() => finish('timeout'), WAIT_MS);
    const finish = how => {
      if (open.get(agentId)?.requestId !== requestId) return;
      open.delete(agentId); clearTimeout(timer);
      T.update(agentId, row, { boxResolution: how === 'dismissed' ? 'dismissed' : 'handed_back' });
      T.setLive(agentId, T.isLive(agentId));
      resolve(how);
    };
    open.set(agentId, { requestId, instruction, finish });
    T.setLive(agentId, true);
  });
}

export function end(agentId, requestId, trigger) {
  const h = open.get(agentId); if (!h || (requestId && requestId !== h.requestId)) return false;
  h.finish(trigger === 3 || trigger === 'dismissed' ? 'dismissed' : 'handed_back');
  return true;
}
export function cancel(agentId) { open.get(agentId)?.finish('cancelled'); }
