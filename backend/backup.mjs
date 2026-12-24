import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { db, save, now, rid, freeze } from './store.mjs';
import * as P from './platform.mjs';
import * as KS from './keystore.mjs';
import * as CDB from './chatdb.mjs';

const HOME = os.homedir();
const APP = path.relative(HOME, P.DATA);
const DIR = process.env.BROK_DATA ? path.join(P.DATA, 'Backups') : path.join(HOME, 'Brok/Backups');
const MAGIC = Buffer.from('BROKBAK1');
const KEEP = 7;
const DAY = 24 * 60 * 60_000;
const KEYCHAIN = 'Brok Backup';
const CHATS = path.basename(CDB.FILE);

function targets() {
  const rel = [`${APP}/brok-db.json`, `${APP}/${CHATS}`, `${APP}/config.json`, `${APP}/dictation.json`, `${APP}/bots`, `${APP}/uploads`, `${APP}/meetings`, 'Brok/library'];
  const acc = path.join(HOME, APP, 'claude-accounts');
  if (fs.existsSync(acc)) for (const a of fs.readdirSync(acc)) {
    const p = path.join(acc, a, 'projects');
    if (fs.existsSync(p)) for (const d of fs.readdirSync(p)) if (/Brok-bots-/.test(d)) rel.push(path.relative(HOME, path.join(p, d)));
  }
  return rel.filter(r => fs.existsSync(path.join(HOME, r)));
}

const keyFrom = (pass, salt) => crypto.scryptSync(String(pass), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

async function write(file, pass) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(pass, salt), iv);
  const tmp = file + '.part';
  const out = fs.createWriteStream(tmp);
  out.write(Buffer.concat([MAGIC, salt, iv]));
  // The chat database is packed as its one main file, so it is held whole and still until tar has read it.
  await CDB.whole(() => new Promise((res, rej) => {
    const tar = spawn('/usr/bin/tar', ['-czf', '-', '-C', HOME, ...targets()], { stdio: ['ignore', 'pipe', 'ignore'] });
    tar.on('error', rej); out.on('error', rej);
    tar.stdout.on('data', c => { if (!out.write(cipher.update(c))) { tar.stdout.pause(); out.once('drain', () => tar.stdout.resume()); } });
    tar.on('close', code => {
      if (code) return rej(new Error('Could not pack the backup.'));
      out.end(Buffer.concat([cipher.final(), cipher.getAuthTag()]), e => e ? rej(e) : res());
    });
  }));
  fs.renameSync(tmp, file);
  return { file, bytes: fs.statSync(file).size };
}

function decrypt(file, pass) {
  const buf = fs.readFileSync(file);
  if (!buf.subarray(0, 8).equals(MAGIC)) throw new Error('That is not a Brok backup file.');
  const salt = buf.subarray(8, 24), iv = buf.subarray(24, 36), tag = buf.subarray(buf.length - 16), body = buf.subarray(36, buf.length - 16);
  const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(pass, salt), iv); d.setAuthTag(tag);
  try { return Buffer.concat([d.update(body), d.final()]); } catch { throw new Error('Wrong password, or the file is damaged.'); }
}

function autoKey() {
  const had = KS.read(KEYCHAIN, 'auto'); if (had) return had;
  const k = crypto.randomBytes(32).toString('hex');
  KS.write(KEYCHAIN, 'auto', k);
  return k;
}

const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`; };

export async function exportTo(pass) {
  if (String(pass || '').length < 8) throw new Error('Use a password of at least 8 characters.');
  return write(path.join(HOME, 'Downloads', `Brok backup ${stamp()}.brokbackup`), pass);
}

export async function autoBackup() {
  const r = await write(path.join(DIR, `auto ${stamp()}.brokbackup`), autoKey());
  const files = list().filter(f => f.auto);
  for (const f of files.slice(KEEP)) fs.rmSync(f.path, { force: true });
  db.lastAutoBackup = now(); save();
  return r;
}

export function list() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter(f => f.endsWith('.brokbackup')).map(f => {
    const p = path.join(DIR, f); const st = fs.statSync(p);
    return { name: f, path: p, auto: f.startsWith('auto '), at: st.mtimeMs, bytes: st.size };
  }).sort((a, b) => b.at - a.at);
}

export async function restore({ file, pass, auto }) {
  const src = auto ? path.join(DIR, path.basename(String(file))) : String(file);
  if (!fs.existsSync(src)) throw new Error('Backup file not found.');
  const tgz = decrypt(src, auto ? autoKey() : pass);
  await autoBackup().catch(() => {});
  freeze();
  // The chats in the backup replace the ones here. A backup from before the chat database has them in brok-db.json,
  // and they are moved in on the next start.
  CDB.close(); for (const f of CDB.FILES) fs.rmSync(f, { force: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brok-restore-'));
  const tarFile = path.join(tmp, 'b.tgz'); fs.writeFileSync(tarFile, tgz);
  const out = path.join(tmp, 'x'); fs.mkdirSync(out);
  execFileSync('/usr/bin/tar', ['-xzf', tarFile, '-C', out]);
  for (const rel of walkTop(out)) {
    const dst = path.join(HOME, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.rmSync(dst, { recursive: true, force: true });
    fs.cpSync(path.join(out, rel), dst, { recursive: true });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 500);
  return { restored: true };
}

function walkTop(root) {
  const want = new Set(['brok-db.json', CHATS, 'config.json', 'dictation.json', 'bots', 'uploads', 'meetings', 'library']);
  const hits = [];
  const walk = (rel, depth) => {
    for (const d of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = path.join(rel, d.name);
      if (want.has(d.name) || /Brok-bots-/.test(d.name)) hits.push(r);
      else if (d.isDirectory() && depth < 8) walk(r, depth + 1);
    }
  };
  walk('', 0);
  return hits;
}

export function importMemories(text, agentId) {
  const lines = String(text || '').split('\n').map(l => l.replace(/^\s*([-*•]|\d+[.)])\s*/, '').trim()).filter(l => l.length > 3 && l.length < 400);
  const have = new Set(db.memories.map(m => m.text.trim().toLowerCase()));
  let added = 0;
  for (const l of lines) { if (have.has(l.toLowerCase())) continue; db.memories.push({ id: rid('mem_'), text: l, agentId, createdAt: now() }); have.add(l.toLowerCase()); added++; }
  save();
  return { added, skipped: lines.length - added };
}

export function startAuto() {
  const tick = () => { if (now() - (db.lastAutoBackup || 0) > DAY) autoBackup().catch(() => {}); };
  setTimeout(tick, 60_000); setInterval(tick, 60 * 60_000).unref();
}
