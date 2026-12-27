// A Bot holds many chats. Each one is a thread: its own rows (kept by transcript.mjs under the thread's id), its own
// model session, and its own place in the Bot's list. The Bot itself (name, memory, skills, files) is shared by all
// its threads. A Bot's first thread is its main chat and has the Bot's id, so a Bot's id still names its main chat.
//
// A thread is one object: { id, bot, title, kind, createdAt, activeAt, archivedAt, pinned } plus what its model
// sessions need (SESSION below). Change it, then keep() it. kind is 'main', 'chat' for one the user started, or
// 'routine' for the chat of something that runs by itself (ownChat).
import { db, save, now, rid } from './store.mjs';
import * as C from './chatdb.mjs';
import * as T from './transcript.mjs';

// What a model needs to carry on a chat. These lived on the Bot when a Bot had one chat.
export const SESSION = ['sessionId', 'localSession', 'cliSessions', 'contextTokens', 'handover', 'pastSessions', 'wantsFresh', 'handoverTriedAt', 'lane', 'laneSeen', 'sessionHome', 'routineNotes'];
// The lanes that keep their own message history here, by the key the old store used after the Bot's id.
const HISTORY_LANES = { '': 'api', ':open': 'api:open' };
const TITLE_CHARS = 60;

const threads = new Map(), histories = new Map(), at = new Map();
const fromRow = r => ({ ...JSON.parse(r.state), id: r.id, bot: r.bot, title: r.title, kind: r.kind, createdAt: r.created_at, activeAt: r.active_at, archivedAt: r.archived_at, pinned: !!r.pinned });
const known = r => threads.get(r.id) ?? (threads.set(r.id, fromRow(r)), threads.get(r.id));
const changed = bot => T.emitStateChanged(bot, ['threads']);

// Write a changed thread. A thread that was deleted meanwhile stays deleted, whoever still holds it.
export function keep(t) {
  const { id, bot, title, kind, createdAt, activeAt, archivedAt, pinned, ...state } = t;
  C.run('UPDATE threads SET title = ?, active_at = ?, archived_at = ?, pinned = ?, state = ? WHERE id = ?', title, activeAt, archivedAt, pinned ? 1 : 0, JSON.stringify(state), id);
  return t;
}
function make(id, bot, kind, title, createdAt) {
  const t = { id, bot, title, kind, createdAt, activeAt: createdAt, archivedAt: 0, pinned: false };
  C.run('INSERT OR IGNORE INTO threads (id, bot, title, kind, created_at, active_at) VALUES (?, ?, ?, ?, ?, ?)', id, bot, title, kind, createdAt, createdAt);
  threads.set(id, t);
  return t;
}
// The thread with this id. A Bot's id gives its main chat, made the first time it is asked for.
export function get(id) {
  if (threads.has(id)) return threads.get(id);
  const r = C.get('SELECT * FROM threads WHERE id = ?', id);
  if (r) return known(r);
  const bot = db.agents[id];
  return bot ? make(id, id, 'main', '', bot.createdAtMs || now()) : null;
}
export const botOf = id => get(id)?.bot ?? null;
// A Bot's main chat, or null when the id is not a Bot's: get() also knows threads by their own ids.
const mainOf = bot => db.agents[bot] ? get(bot) : null;
const isMain = t => t.id === t.bot;
const titleOf = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_CHARS);

// ---- a Bot's list of threads --------------------------------------------------
// What the list shows of a thread: no session state.
export const outline = ({ id, bot, title, kind, createdAt, activeAt, archivedAt, pinned }) => ({ id, bot, title, kind, createdAt, activeAt, archivedAt, pinned });
// Main chat first, then pinned, then the most recently used.
export function list(bot) {
  if (!mainOf(bot)) return [];
  const rank = t => isMain(t) ? 2 : t.pinned ? 1 : 0;
  return C.all('SELECT * FROM threads WHERE bot = ?', bot).map(known).sort((a, b) => rank(b) - rank(a) || b.activeAt - a.activeAt);
}
export function create(bot, { title = '', kind = 'chat' } = {}) {
  if (!mainOf(bot) || db.agents[bot].kind === 2) return null;
  const t = make(rid('th_'), bot, kind, titleOf(title), now());
  changed(bot);
  return t;
}
// A routine (routines.mjs) and a watch (watch.mjs) show in a chat of their own under their Bot, named after them and made
// the first time there is something to show. x is { agentId, name, thread }, and thread is set here. If that chat was
// deleted, or x has gone to another Bot, a new one is made. A room has no chats but its own.
export function ownChat(x) {
  let t = x.thread ? get(x.thread) : null;
  if (t?.bot !== x.agentId) { t = create(x.agentId, { title: x.name, kind: 'routine' }); x.thread = t?.id; save(); }
  else if (t.title !== titleOf(x.name)) rename(t.id, x.name);
  return t?.id ?? x.agentId;
}
function edit(id, change, { main = false } = {}) {
  const t = get(id);
  if (!t || (isMain(t) && !main)) return null;
  change(t); keep(t); changed(t.bot);
  return t;
}
export const rename = (id, title) => edit(id, t => { t.title = titleOf(title); });
export const pin = (id, on) => edit(id, t => { t.pinned = !!on; });
export const archive = (id, on) => edit(id, t => { t.archivedAt = on ? now() : 0; if (on) t.pinned = false; });
// A thread without a title takes it from the first thing said in it.
export const titleFrom = (id, text) => { const t = get(id); return t && !isMain(t) && !t.title && titleOf(text) ? rename(id, text) : t; };
export const touch = id => edit(id, t => { t.activeAt = now(); }, { main: true });
function erase(t) {
  T.drop(t.id); C.run('DELETE FROM histories WHERE thread = ?', t.id); C.run('DELETE FROM threads WHERE id = ?', t.id);
  threads.delete(t.id); for (const lane of Object.values(HISTORY_LANES)) histories.delete(t.id + '\n' + lane);
}
// Delete a thread and its messages. The main chat goes only with its Bot.
export function remove(id) {
  const t = get(id);
  if (!t || isMain(t) || at.get(t.bot) === id) return false;
  erase(t); changed(t.bot);
  return true;
}
// Give a thread to another Bot. Its messages go with it. What the first Bot's model remembered of it does not: a
// session belongs to the Bot that made it. Only a chat the user started moves, and not while its Bot is in it.
export function move(id, bot) {
  const t = get(id), from = t?.bot;
  if (t?.kind !== 'chat' || from === bot || !mainOf(bot) || db.agents[bot].kind === 2 || at.get(from) === id) return null;
  forget(id);
  for (const k of SESSION) delete t[k];
  Object.assign(t, { bot, activeAt: now(), archivedAt: 0, pinned: false });
  C.run('UPDATE threads SET bot = ? WHERE id = ?', bot, id);
  keep(t); changed(from); changed(bot);
  return t;
}
// Put away the threads nobody has used for this long. Pinned ones stay, and so does one a Bot is working in.
export function archiveIdle(ms) {
  const idle = C.all("SELECT * FROM threads WHERE kind = 'chat' AND pinned = 0 AND archived_at = 0 AND active_at < ?", now() - ms).map(known).filter(t => at.get(t.bot) !== t.id);
  for (const t of idle) archive(t.id, true);
  return idle.length;
}
export function removeBot(bot) {
  for (const r of C.all('SELECT * FROM threads WHERE bot = ?', bot)) erase(known(r));
  T.drop(bot); at.delete(bot);
}

// ---- where a Bot is talking right now -------------------------------------------
// A Bot runs one turn at a time. While that turn runs in a thread, what the Bot shows or asks (a card, a file, a
// question) belongs in that thread; the rest of the time it belongs in the main chat.
export const here = bot => at.get(bot) ?? bot;
export const enter = (bot, id) => { if (id && id !== bot) at.set(bot, id); else at.delete(bot); };
export const leave = bot => { at.delete(bot); };
// A row by its entry id, in any thread of this Bot.
export function find(bot, entryId) {
  const row = T.entry(entryId);
  return row && (row.chat === bot || botOf(row.chat) === bot) ? row : null;
}

// ---- what the model remembers of a thread ----------------------------------------
// The message history of a lane that keeps it here (API-key models). Change the list in place, then keepHistory().
export function history(id, lane) {
  const key = id + '\n' + lane;
  if (!histories.has(key)) histories.set(key, JSON.parse(C.get('SELECT body FROM histories WHERE thread = ? AND lane = ?', id, lane)?.body ?? '[]'));
  return histories.get(key);
}
export const keepHistory = (id, lane) => C.run('INSERT INTO histories (thread, lane, body) VALUES (?, ?, ?) ON CONFLICT(thread, lane) DO UPDATE SET body = excluded.body', id, lane, JSON.stringify(history(id, lane)));
// Start the model afresh in a thread: its sessions and histories go, its messages stay. With keepSession the Claude
// session is left for a hand-over to close.
export function forget(id, { keepSession = false } = {}) {
  const t = get(id); if (!t) return null;
  for (const k of ['localSession', 'cliSessions', 'laneSeen', ...(keepSession ? [] : ['sessionId', 'contextTokens'])]) delete t[k];
  // A turn still running keeps the list it holds; what it adds from here on is not kept.
  for (const lane of Object.values(HISTORY_LANES)) histories.delete(id + '\n' + lane);
  C.run('DELETE FROM histories WHERE thread = ?', id);
  return keep(t);
}

// ---- session state that was kept on the Bot ---------------------------------------
// Move it to the Bot's main chat. Runs on every start, so it also picks up what an older Brok wrote in between.
export function moveIn(agents = db.agents, apiHistory = db.apiHistory) {
  let moved = 0;
  for (const a of Object.values(agents ?? {})) {
    const had = SESSION.filter(k => a[k] !== undefined); if (!had.length) continue;
    const t = get(a.id); if (!t) continue;
    for (const k of had) { t[k] = a[k]; delete a[k]; }
    keep(t); moved++;
  }
  for (const [key, list] of Object.entries(apiHistory ?? {})) {
    const tail = Object.keys(HISTORY_LANES).filter(Boolean).find(s => key.endsWith(s)) ?? '', id = tail ? key.slice(0, -tail.length) : key;
    if (get(id) && Array.isArray(list) && list.length) { const h = history(id, HISTORY_LANES[tail]); h.length = 0; h.push(...list); keepHistory(id, HISTORY_LANES[tail]); moved++; }
    delete apiHistory[key];
  }
  return moved;
}
if (moveIn()) save();
