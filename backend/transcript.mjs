// Per-chat transcript: rows {seq, updatedSeq, chat, entryId, kind, body(JSON)}.
// Rows are appended (new seq) or updated in place (same seq, new updatedSeq). Watchers get every change.
// Every other module reads and writes transcripts through this file. The rows are kept in the chat database (chatdb.mjs).
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { db, save, now, rid, FILE as STORE } from './store.mjs';
import * as C from './chatdb.mjs';

export const GENERATION = 1;
export const MOVED_DIR = 'moved-chats';
const bus = new EventEmitter(); bus.setMaxListeners(0);
const COLS = 'seq, updated_seq, chat, entry_id, kind, body';
const END = Number.MAX_SAFE_INTEGER;

// A row is one object for as long as anyone holds it, so a card kept by the code that waits on its answer shows a
// change made to it from anywhere else.
const held = new Map();
const letGo = new FinalizationRegistry(seq => { if (!held.get(seq)?.deref()) held.delete(seq); });
function hold(row) { held.set(row.seq, new WeakRef(row)); letGo.register(row, row.seq); return row; }
const rowOf = r => held.get(r.seq)?.deref() ?? hold({ seq: r.seq, updatedSeq: r.updated_seq, chat: r.chat, entryId: r.entry_id, kind: r.kind, body: JSON.parse(r.body) });
const read = (where, ...args) => { flush(); return C.all(`SELECT ${COLS} FROM rows WHERE ${where}`, ...args).map(rowOf); };

// Numbers only rise, also across a restart after the newest rows were dropped: a watcher asks for what changed after
// the last number it saw.
let globalSeq = Math.max(C.get('SELECT MAX(updated_seq) AS n FROM rows').n ?? 0, C.mark('seq'));
const put = row => C.run(`INSERT INTO rows (${COLS}, at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  row.seq, row.updatedSeq, row.chat, String(row.entryId), String(row.kind ?? ''), JSON.stringify(row.body), Number(row.body.timestampMs) || 0);

const write = row => C.run('UPDATE rows SET updated_seq = ?, body = ?, at = ? WHERE seq = ?', row.updatedSeq, JSON.stringify(row.body), Number(row.body.timestampMs) || 0, row.seq);
const SAVE_MS = 250;
const unsaved = new Map();
let saving = null;
// Text still waiting to be written is written as the process ends, also when it is told to stop, which then goes on
// as the signal would have.
process.prependListener('exit', () => flush());
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(signal, () => { flush(); process.kill(process.pid, signal); });

// ---- writing ----------------------------------------------------------------
export function append(id, body) {
  const seq = ++globalSeq;
  const entry = { id: body.id ?? rid('e_'), timestampMs: now(), ...body };
  const row = hold({ seq, updatedSeq: seq, chat: String(id), entryId: entry.id, kind: entry.kind, body: entry });
  put(row); bus.emit('rows', row.chat, [row]);
  return row;
}
// A row knows its chat, so watchers hear the change under the chat the row is in, whatever id the caller holds.
export function update(id, row, patch) {
  row.body = { ...row.body, ...patch }; row.updatedSeq = ++globalSeq;
  unsaved.delete(row.seq); write(row);
  bus.emit('rows', row.chat ?? id, [row]);
  return row;
}
// For text that grows a few characters at a time while a reply streams in. Watchers hear every change at once, but the
// row is written at most every SAVE_MS: writing the whole message on every few characters costs time that grows with
// the square of its length. Any other update, any read and the end of the process write it straight away.
export function grow(id, row, patch) {
  row.body = { ...row.body, ...patch }; row.updatedSeq = ++globalSeq;
  unsaved.set(row.seq, row);
  saving ??= setTimeout(flush, SAVE_MS).unref();
  bus.emit('rows', row.chat ?? id, [row]);
  return row;
}
export function flush() {
  clearTimeout(saving); saving = null;
  for (const row of unsaved.values()) write(row);
  unsaved.clear();
}
export function drop(id) { C.tx(() => { C.run('DELETE FROM rows WHERE chat = ?', id); C.setMark('seq', globalSeq); }); }

// ---- reading one chat -------------------------------------------------------
export function toWire(row) {
  return { seq: BigInt(row.seq), updatedSeq: BigInt(row.updatedSeq), entryId: row.entryId, entryKind: row.kind,
    body: Buffer.from(JSON.stringify({ ...row.body, seq: row.seq })) };
}
const before = (id, seq, n) => read('chat = ? AND seq < ? ORDER BY seq DESC LIMIT ?', id, seq, n);
export const list = (id, beforeSeq, limit) => before(id, beforeSeq || END, Math.max(1, Math.floor(limit) || 50)).reverse();
export const since = (id, afterUpdatedSeq) => read('chat = ? AND updated_seq > ? ORDER BY seq', id, afterUpdatedSeq);
export const find = (id, entryId) => read('chat = ? AND entry_id = ? LIMIT 1', id, entryId)[0] || null;
export const count = id => C.get('SELECT COUNT(*) AS n FROM rows WHERE chat = ?', id)?.n ?? 0;
export const lastAt = id => C.get('SELECT at FROM rows WHERE chat = ? ORDER BY seq DESC LIMIT 1', id)?.at || 0;
// Newest first, read a few rows at a time and then in larger steps, so a caller that only wants the end of a long
// chat never loads all of it.
export function* back(id) {
  for (let from = END, n = 16; ; n = Math.min(1024, n * 4)) {
    const page = before(id, from, n);
    yield* page;
    if (page.length < n) return;
    from = page.at(-1).seq;
  }
}
// The last n rows, oldest first. With pick, the last n rows that pick accepts.
export function tail(id, n, pick) {
  if (!(n > 0)) return [];
  if (!pick) return list(id, 0, n);
  const out = [];
  for (const r of back(id)) if (pick(r)) { out.push(r); if (out.length >= n) break; }
  return out.reverse();
}
export const latest = (id, pick) => tail(id, 1, pick)[0] || null;

// ---- reading across chats ---------------------------------------------------
export const entry = entryId => read('entry_id = ? LIMIT 1', entryId)[0] || null;
export const ids = () => C.all('SELECT DISTINCT chat FROM rows').map(r => r.chat);
// Every card of one type (an approval, an app's question), as [chat, row]. The caller may update rows as it goes.
export function* cards(type) {
  flush();
  for (let from = 0; ;) {
    const page = C.all(`SELECT ${COLS} FROM rows WHERE type = ? AND seq > ? ORDER BY seq LIMIT 500`, type, from);
    for (const r of page) yield [r.chat, rowOf(r)];
    if (page.length < 500) return;
    from = page.at(-1).seq;
  }
}
// Rows of one kind written after a moment, oldest first.
export const after = (ms, kind) => read('kind = ? AND at > ? ORDER BY at, seq', kind, ms);
// The words of a row: what was said, or the plain text kept with something a Bot showed.
export const words = b => (b.kind === 'message' ? b.content : b.kind === 'send-message' ? b.message?.content ?? b.message?.text : '') || '';
// The maker (message.by) of a card Brok made itself. A Bot's card has the Bot's id there.
export const BROK = 'brok';
const SAID = `CASE WHEN kind = 'message' THEN body ->> '$.content' ELSE COALESCE(body ->> '$.message.content', body ->> '$.message.text') END`;
// Messages holding the words, newest first: { id, row, text, at } where at is where the words start in text.
// chats limits the search to those chats; without it every chat is searched.
export function search(words, { chats, limit = 50 } = {}) {
  const q = String(words || '').trim().toLowerCase(), hits = [];
  if (!q || chats?.length === 0) return hits;
  flush();
  const where = `${chats ? `chat IN (${chats.map(() => '?').join(', ')}) AND ` : ''}seq > ? AND kind IN ('message', 'send-message')`, args = chats ?? [];
  for (let from = 0; ;) {
    const page = C.all(`SELECT seq, chat, at AS time, ${SAID} AS text FROM rows WHERE ${where} ORDER BY seq LIMIT 2000`, ...args, from);
    for (const r of page) { const at = typeof r.text === 'string' ? r.text.toLowerCase().indexOf(q) : -1; if (at >= 0) hits.push({ ...r, at }); }
    if (page.length < 2000) break;
    from = page.at(-1).seq;
  }
  return hits.sort((a, b) => b.time - a.time).slice(0, limit).map(h => ({ id: h.chat, row: read('seq = ?', h.seq)[0], text: h.text, at: h.at }));
}

// ---- chats that were kept in brok-db.json -------------------------------------
// Copy chats in the old shape ({ chat: [row] }) into the database, all or none, and say how many rows went in. A row
// already here is skipped, so a copy that was cut short can be run again. Rows keep their numbers when those are
// above every number here; otherwise they are numbered again, in their old order.
export function adopt(chats) {
  const rows = [];
  for (const [chat, list] of Object.entries(chats ?? {})) for (const r of Array.isArray(list) ? list : []) {
    const entryId = r?.entryId ?? r?.body?.id;
    if (r?.body && entryId && !C.get('SELECT 1 AS here FROM rows WHERE chat = ? AND entry_id = ?', chat, entryId)) rows.push([chat, { ...r, entryId, kind: r.kind ?? r.body.kind }]);
  }
  rows.sort((a, b) => (a[1].seq ?? 0) - (b[1].seq ?? 0));
  const seqs = new Set(rows.map(([, r]) => r.seq));
  const keep = seqs.size === rows.length && rows.every(([, r]) => Number.isSafeInteger(r.seq) && r.seq > globalSeq && Number.isSafeInteger(r.updatedSeq) && r.updatedSeq >= r.seq);
  let top = globalSeq;
  C.tx(() => {
    for (const [chat, r] of rows) {
      const seq = keep ? r.seq : ++top, updatedSeq = keep ? r.updatedSeq : seq;
      if (updatedSeq > top) top = updatedSeq;
      put({ ...r, chat, seq, updatedSeq });
    }
  });
  globalSeq = top;
  return rows.length;
}
// On start, move in whatever chats brok-db.json holds: the first start after chats moved here, a restore of an older
// backup, or a run of an older Brok in between. The file is copied aside first and the copy is left for the user.
function moveIn() {
  if (!Object.values(db.transcripts ?? {}).some(list => list?.length)) return;
  if (fs.existsSync(STORE)) {
    const dir = path.join(path.dirname(STORE), MOVED_DIR);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(STORE, path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')} ${path.basename(STORE)}`));
  }
  const n = adopt(db.transcripts);
  db.transcripts = {}; save();
  console.log(`moved ${n} chat rows from ${path.basename(STORE)} into ${path.basename(C.FILE)}`);
}
moveIn();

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
