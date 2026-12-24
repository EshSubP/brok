// Per-chat transcript: rows {seq, updatedSeq, entryId, kind, body(JSON)}.
// Rows are appended (new seq) or updated in place (same seq, new updatedSeq). Watchers get every change.
// Every other module reads and writes transcripts through this file, so where the rows are kept is decided here alone.
import { EventEmitter } from 'node:events';
import { db, save, now, rid } from './store.mjs';

export const GENERATION = 1;
const bus = new EventEmitter(); bus.setMaxListeners(0);
const kept = id => db.transcripts[id] ?? [];
const rows = id => (db.transcripts[id] ??= []);
let globalSeq = 0;
for (const list of Object.values(db.transcripts)) for (const r of list) if (r.updatedSeq > globalSeq) globalSeq = r.updatedSeq;

// ---- writing ----------------------------------------------------------------
export function append(id, body) {
  const seq = ++globalSeq;
  const entry = { id: body.id ?? rid('e_'), timestampMs: now(), ...body };
  const row = { seq, updatedSeq: seq, entryId: entry.id, kind: entry.kind, body: entry };
  rows(id).push(row); save(); bus.emit('rows', id, [row]);
  return row;
}
export function update(id, row, patch) {
  row.body = { ...row.body, ...patch }; row.updatedSeq = ++globalSeq; save(); bus.emit('rows', id, [row]);
  return row;
}
export function drop(id) { delete db.transcripts[id]; save(); }

// ---- reading one chat -------------------------------------------------------
export function toWire(row) {
  return { seq: BigInt(row.seq), updatedSeq: BigInt(row.updatedSeq), entryId: row.entryId, entryKind: row.kind,
    body: Buffer.from(JSON.stringify({ ...row.body, seq: row.seq })) };
}
export function list(id, beforeSeq, limit) {
  const all = kept(id).filter(r => !beforeSeq || r.seq < beforeSeq);
  return all.slice(-Math.max(1, limit || 50));
}
export function since(id, afterUpdatedSeq) { return kept(id).filter(r => r.updatedSeq > afterUpdatedSeq); }
export const find = (id, entryId) => kept(id).find(r => r.entryId === entryId) || null;
export const count = id => kept(id).length;
export const lastAt = id => kept(id).at(-1)?.body?.timestampMs || 0;
// Newest first, one row at a time, so a caller that only wants the end of a long chat never walks all of it.
export function* back(id) { const all = kept(id); for (let i = all.length - 1; i >= 0; i--) yield all[i]; }
// The last n rows, oldest first. With pick, the last n rows that pick accepts.
export function tail(id, n, pick) {
  const out = [];
  if (n > 0) for (const r of back(id)) if (!pick || pick(r)) { out.push(r); if (out.length >= n) break; }
  return out.reverse();
}
export const latest = (id, pick) => tail(id, 1, pick)[0] || null;

// ---- reading across chats ---------------------------------------------------
export const ids = () => Object.keys(db.transcripts);
export function* every(kind) {
  for (const [id, list] of Object.entries(db.transcripts)) for (const row of [...list]) if (row.kind === kind) yield [id, row];
}
// Rows of one kind written after a moment, oldest first.
export function after(ms, kind) {
  return [...every(kind)].map(([, row]) => row).filter(r => r.body.timestampMs > ms).sort((a, b) => a.body.timestampMs - b.body.timestampMs);
}
const said = b => b.kind === 'message' ? b.content : b.kind === 'send-message' && b.message?.type === 'text' ? b.message.content : '';
// Messages holding the words, newest first: { id, row, text, at } where at is where the words start in text.
export function search(words, { id, limit = 50 } = {}) {
  const q = String(words || '').trim().toLowerCase(), out = [];
  if (!q) return out;
  for (const chat of id ? [id] : ids()) for (const row of kept(chat)) {
    const text = said(row.body); if (!text) continue;
    const at = text.toLowerCase().indexOf(q); if (at >= 0) out.push({ id: chat, row, text, at });
  }
  return out.sort((a, b) => (b.row.body.timestampMs ?? 0) - (a.row.body.timestampMs ?? 0)).slice(0, limit);
}

export const onRows = fn => { bus.on('rows', fn); return () => bus.off('rows', fn); };

// live "agent is working" state per agent
const live = new Map();
export function setLive(agentId, running) { if (running) live.set(agentId, now()); else live.delete(agentId); bus.emit('live', agentId, running); }
export const isLive = id => live.has(id);
export const liveIds = () => [...live.keys()];
export const onLive = fn => { bus.on('live', fn); return () => bus.off('live', fn); };
export const onRoster = fn => { bus.on('roster', fn); return () => bus.off('roster', fn); };
export const emitRoster = (agentId, kind, agent) => bus.emit('roster', agentId, kind, agent);
export const onStateChanged = fn => { bus.on('state', fn); return () => bus.off('state', fn); };
export const emitStateChanged = (agentId, families) => bus.emit('state', agentId, families);
