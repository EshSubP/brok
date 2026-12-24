import { db, save, now, rid } from './store.mjs';
import * as T from './transcript.mjs';

const HISTORY = 30;
const PASS = /^\s*PASS\.?\s*$/i;
let runFresh = null;
export const wire = fn => { runFresh = fn; };

export const isRoom = id => db.agents[id]?.kind === 2;
const members = room => (room.memberAgentIds || []).filter(id => db.agents[id] && db.agents[id].kind !== 2);

function history(roomId) {
  return T.tail(roomId, HISTORY * 2).map(r => r.body).filter(b =>
    (b.kind === 'message' && b.role === 'user' && b.content) || (b.kind === 'send-message' && b.author && b.message?.type === 'text'))
    .slice(-HISTORY).map(b => b.author ? `${b.author.name}: ${b.message.content}` : `User: ${b.content}`).join('\n');
}

async function addressed(room, text) {
  const ids = members(room);
  const hit = ids.filter(id => new RegExp(`(^|[^\\w])@?${db.agents[id].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
  if (hit.length) return hit;
  return ids.length > 1 ? (await route(room, ids, text)) || ids : ids;
}

async function route(room, ids, text) {
  const C = await import('./config.mjs'); if (!C.apiReady()) return null;
  const API = await import('./apiagent.mjs');
  const roster = ids.map(id => `${id}: ${db.agents[id].name}, ${db.agents[id].purpose || 'general Bot'}`).join('\n');
  const ask = `You route messages in a group chat of AI Bots. Pick only the Bots whose job fits this message, most relevant first. Pick every Bot only if the user clearly asks everyone. If nobody fits, pick the single best one.\n\nBots:\n${roster}\n\nRecent chat:\n${history(room.id).slice(-1500)}\n\nNew message from the user: ${text}\n\nReply with JSON only: {"ids":["..."]}`;
  try {
    const out = await Promise.race([API.complete(ask), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 8000))]);
    const picked = (JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)).ids || []).filter(id => ids.includes(id));
    return picked.length ? [...new Set(picked)] : null;
  } catch { return null; }
}

function prompt(room, memberId, convo) {
  const peers = members(room).filter(id => id !== memberId).map(id => `${db.agents[id].name} (${db.agents[id].purpose || 'Bot'})`);
  return [`[Brok room “${room.name}”] You are in a group chat with the user${peers.length ? ' and these Bots: ' + peers.join(', ') : ''}.`,
    room.description ? `What this room is for: ${room.description}` : '',
    'This is a fresh session just for this message. Use your tools if the request needs real work, then reply to the room.',
    'Reply as yourself, briefly (one to four sentences or a short list), addressed to the room. Build on what others already said instead of repeating it. Only answer what fits your job. If you have nothing useful to add, reply with exactly PASS.',
    `Conversation so far (latest last):\n${convo}`].filter(Boolean).join('\n\n');
}

const busy = new Set(), again = new Map();
export async function onUserMessage(roomId, text) {
  const room = db.agents[roomId]; if (!room || !runFresh) return;
  const order = await addressed(room, text);
  if (!order.length) { T.append(roomId, { kind: 'notice', text: 'This room has no Bots yet. Add some members first.' }); return; }
  if (busy.has(roomId)) { again.set(roomId, text); return; }
  busy.add(roomId); T.setLive(roomId, true);
  try {
    for (const id of order) {
      const tid = `room:${roomId}:${id}`;
      const said = await new Promise(res => runFresh(id, prompt(room, id, history(roomId)), (ok, out) => res(ok ? String(out || '').trim() : ''), tid));
      T.drop(tid);
      if (!said || PASS.test(said)) continue;
      T.append(roomId, { id: rid('rm_'), kind: 'send-message', author: { id, name: db.agents[id].name }, message: { type: 'text', content: said }, timestampMs: now() });
    }
  } finally { busy.delete(roomId); T.setLive(roomId, false); }
  if (again.has(roomId)) { const next = again.get(roomId); again.delete(roomId); onUserMessage(roomId, next); }
}

export function create({ name, description, memberAgentIds }, createAgent) {
  const room = createAgent({ name: name || 'Room', description, purpose: description, title: name });
  room.kind = 2; room.memberAgentIds = [...new Set(memberAgentIds || [])].filter(id => db.agents[id]); save();
  return room;
}
export function setMembers(roomId, ids) {
  const room = db.agents[roomId]; if (!room) return null;
  room.memberAgentIds = [...new Set(ids || [])].filter(id => db.agents[id] && id !== roomId); room.updatedAtMs = now(); save();
  return room;
}
