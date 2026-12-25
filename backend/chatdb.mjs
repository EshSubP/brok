// The chat database: one SQLite file beside brok-db.json that holds every chat row, so a change to one message writes
// one row and not the whole store. SQLite ships inside Node, so this adds no package. Only transcript.mjs (rows) and
// threads.mjs (threads, histories) run SQL here.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FILE as STORE } from './store.mjs';

export const FILE = path.join(path.dirname(STORE), 'brok-chats.db');
// The file and the two that SQLite keeps beside it while it is open.
export const FILES = [FILE, FILE + '-wal', FILE + '-shm'];
const VERSION = 2;
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS rows (
    seq INTEGER PRIMARY KEY, updated_seq INTEGER NOT NULL, chat TEXT NOT NULL, entry_id TEXT NOT NULL,
    kind TEXT NOT NULL, at INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL,
    type TEXT GENERATED ALWAYS AS (body ->> '$.message.type') VIRTUAL);
  CREATE INDEX IF NOT EXISTS rows_chat ON rows(chat, seq);
  CREATE INDEX IF NOT EXISTS rows_changed ON rows(chat, updated_seq);
  CREATE INDEX IF NOT EXISTS rows_entry ON rows(entry_id);
  CREATE INDEX IF NOT EXISTS rows_kind ON rows(kind, at);
  CREATE INDEX IF NOT EXISTS rows_type ON rows(type, seq) WHERE type IS NOT NULL;
  CREATE TABLE IF NOT EXISTS marks (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY, bot TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'chat',
    created_at INTEGER NOT NULL, active_at INTEGER NOT NULL, archived_at INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT '{}');
  CREATE INDEX IF NOT EXISTS threads_bot ON threads(bot, active_at);
  CREATE TABLE IF NOT EXISTS histories (thread TEXT NOT NULL, lane TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (thread, lane));`;
const CHECKPOINT_PAGES = 1000;

const made = new Map();
let sql = open(), still = 0;

function open() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const d = new DatabaseSync(FILE);
  d.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  const found = d.prepare('PRAGMA user_version').get().user_version;
  if (found > VERSION) { d.close(); throw new Error(`${path.basename(FILE)} was written by a newer Brok (format ${found}, this one reads ${VERSION}). Update Brok to open it.`); }
  d.exec(SCHEMA); d.exec(`PRAGMA user_version = ${VERSION}`);
  return d;
}

const q = text => made.get(text) ?? (made.set(text, sql.prepare(text)), made.get(text));
const bind = args => args.map(v => v === undefined ? null : v);
// After close (a restore is replacing the file) reads find nothing and writes do nothing, as store.mjs does once frozen.
export const all = (text, ...args) => sql ? q(text).all(...bind(args)) : [];
export const get = (text, ...args) => sql ? q(text).get(...bind(args)) : undefined;
export const run = (text, ...args) => { if (sql) q(text).run(...bind(args)); };
export function tx(fn) {
  if (!sql) return;
  sql.exec('BEGIN IMMEDIATE');
  try { fn(); sql.exec('COMMIT'); } catch (e) { sql.exec('ROLLBACK'); throw e; }
}
export const mark = name => get('SELECT value FROM marks WHERE name = ?', name)?.value ?? 0;
export const setMark = (name, value) => run('INSERT INTO marks (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value', name, value);
// Run fn while the main file is whole and does not change, so a backup can copy that one file. Rows written
// meanwhile wait in the log beside it and are folded in afterwards.
export async function whole(fn) {
  if (!sql) return fn();
  if (!still++) sql.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA wal_autocheckpoint = 0;');
  try { return await fn(); } finally { if (!--still) sql?.exec(`PRAGMA wal_autocheckpoint = ${CHECKPOINT_PAGES};`); }
}
export function close() { made.clear(); try { sql?.close(); } catch {} sql = null; }
process.on('exit', close);
