import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import * as P from './platform.mjs';

const DIR = path.join(P.DATA, 'icons');
const TMP = path.join(DIR, 'tmp');
const MISS_MS = 6 * 3600_000;
const APP_DIRS = ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', path.join(P.HOME, 'Applications'), '/System/Library/CoreServices'];
const APP_NAMES = { 'VS Code': ['Visual Studio Code'], Brave: ['Brave Browser'], Zoom: ['zoom.us'], iTerm: ['iTerm', 'iTerm2'], TV: ['TV'], 'Microsoft Teams': ['Microsoft Teams', 'Microsoft Teams (work or school)'] };
const BROWSER_ROOTS = P.MAC
  ? ['BraveSoftware/Brave-Browser', 'Google/Chrome', 'Arc/User Data', 'Microsoft Edge', 'Vivaldi', 'Comet', 'Dia/User Data'].map((r) => path.join(P.HOME, 'Library/Application Support', r))
  : ['BraveSoftware/Brave-Browser', 'google-chrome', 'chromium', 'microsoft-edge', 'vivaldi'].map((r) => path.join(P.HOME, '.config', r));

const misses = new Map();
const pending = new Map();

try { for (const f of fs.readdirSync(TMP)) if (/-(History|Favicons)$/.test(f)) fs.rmSync(path.join(TMP, f), { force: true }); } catch {}

const run = (cmd, args, ms = 8000) => new Promise((resolve) => execFile(cmd, args, { timeout: ms, maxBuffer: 8 << 20, encoding: 'buffer' }, (err, out) => resolve(err ? null : out)));
const fileFor = (key) => path.join(DIR, crypto.createHash('sha1').update(key.toLowerCase()).digest('hex').slice(0, 20) + '.png');
const sq = (s) => String(s).replace(/'/g, "''");

export async function icon(key) {
  key = String(key || '').trim().slice(0, 120);
  if (!key) return null;
  const file = fileFor(key);
  if (fs.existsSync(file)) return file;
  const missed = misses.get(key.toLowerCase());
  if (missed && Date.now() - missed < MISS_MS) return null;
  if (!pending.has(file)) pending.set(file, find(key, file).catch(() => null).finally(() => pending.delete(file)));
  const got = await pending.get(file);
  if (!got) misses.set(key.toLowerCase(), Date.now());
  return got;
}

async function find(key, file) {
  fs.mkdirSync(TMP, { recursive: true });
  if (P.MAC) {
    const app = appPath(key);
    if (app && await appIcon(app, file)) return file;
  }
  return await siteIcon(key, file) ? file : null;
}

function appPath(key) {
  const names = [...(APP_NAMES[key] || []), key];
  for (const n of names) for (const d of APP_DIRS) {
    const p = path.join(d, n + '.app');
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function appIcon(app, file) {
  const plist = path.join(app, 'Contents/Info.plist');
  const out = await run('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleIconFile', plist], 3000);
  let name = out ? out.toString().trim() : '';
  if (name && !/\.icns$/i.test(name)) name += '.icns';
  const icns = name && path.join(app, 'Contents/Resources', name);
  if (icns && fs.existsSync(icns)) {
    await run('sips', ['-s', 'format', 'png', '-Z', '128', icns, '--out', file]);
    if (fs.existsSync(file)) return true;
  }
  const dir = fs.mkdtempSync(path.join(TMP, 'ql-'));
  await run('qlmanage', ['-t', '-s', '128', '-o', dir, app], 8000);
  const made = fs.readdirSync(dir).find((f) => f.endsWith('.png'));
  if (made) fs.renameSync(path.join(dir, made), file);
  fs.rmSync(dir, { recursive: true, force: true });
  return fs.existsSync(file);
}

function profiles() {
  const out = [];
  for (const root of BROWSER_ROOTS) {
    let names = [];
    try { names = fs.readdirSync(root); } catch { continue; }
    for (const n of names) if (n === 'Default' || /^Profile \d+$/.test(n)) {
      const dir = path.join(root, n);
      if (fs.existsSync(path.join(dir, 'History')) && fs.existsSync(path.join(dir, 'Favicons'))) out.push(dir);
    }
  }
  return out;
}

function isWal(db) {
  const head = Buffer.alloc(20);
  try {
    const fd = fs.openSync(db, 'r');
    try { fs.readSync(fd, head, 0, 20, 0); } finally { fs.closeSync(fd); }
  } catch { return false; }
  return head[18] === 2;
}

async function query(db, sql) {
  const uri = 'file:' + db.replace(/[%?#]/g, (c) => '%' + c.charCodeAt(0).toString(16));
  const read = (mode) => run('sqlite3', ['-readonly', '-separator', '\t', uri + '?' + mode, sql], 6000);
  const out = (isWal(db) && await read('mode=ro')) || await read('immutable=1');
  return out ? out.toString().split('\n').filter(Boolean).map((l) => l.split('\t')) : [];
}

async function hostOf(key, dir) {
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(key)) return key.toLowerCase();
  const db = path.join(dir, 'History');
  const k = sq(key);
  const tail = key === 'X' ? "title LIKE '% / X'" : `title LIKE '% - ${k}' OR title LIKE '% | ${k}' OR title LIKE '% · ${k}' OR title LIKE '% — ${k}' OR title = '${k}'`;
  const rows = await query(db, `SELECT url FROM urls WHERE ${tail} ORDER BY last_visit_time DESC LIMIT 40`);
  const count = new Map();
  for (const [u] of rows) {
    try { const h = new URL(u).hostname; if (h) count.set(h, (count.get(h) || 0) + 1); } catch {}
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

async function siteIcon(key, file) {
  for (const dir of profiles()) {
    const host = await hostOf(key, dir);
    if (!host) continue;
    const db = path.join(dir, 'Favicons');
    const h = sq(host.replace(/[%_]/g, ''));
    const rows = await query(db, `SELECT b.icon_id, b.width FROM icon_mapping m JOIN favicon_bitmaps b ON b.icon_id = m.icon_id WHERE (m.page_url LIKE 'https://${h}/%' OR m.page_url LIKE 'http://${h}/%') AND b.width <= 64 ORDER BY b.width DESC, b.last_updated DESC LIMIT 1`);
    if (!rows.length) continue;
    const id = Number(rows[0][0]), w = Number(rows[0][1]);
    const hex = await query(db, `SELECT hex(image_data) FROM favicon_bitmaps WHERE icon_id = ${id} AND width = ${w} LIMIT 1`);
    if (!hex.length || !hex[0][0]) continue;
    const buf = Buffer.from(hex[0][0], 'hex');
    if (buf.subarray(0, 4).toString('hex') !== '89504e47') continue;
    fs.writeFileSync(file, buf);
    return true;
  }
  return false;
}
