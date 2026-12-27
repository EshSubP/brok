// Attachments: uploads from the composer land in <data>/uploads/<agent>/,
// and their absolute path is the attachment alias (Bots can open them directly). Files are served
// back to the app over /files/<token> for previews.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { now } from './store.mjs';
import * as P from './platform.mjs';
import { isOffLimits } from './offlimits.mjs';

export const UPLOADS = process.env.BROK_UPLOADS || path.join(P.DATA, 'uploads');
const pending = new Map(); // token -> {file, name, size}
const served = new Map();  // token -> absolute path

export function begin({ agentId, fileName, sizeBytes }, base) {
  const token = crypto.randomBytes(16).toString('hex');
  const dir = path.join(UPLOADS, agentId || 'shared', token.slice(0, 8)); fs.mkdirSync(dir, { recursive: true });
  const name = path.basename(fileName || 'file').replace(/[\0/]/g, '_');
  pending.set(token, { file: path.join(dir, name), name, size: Number(sizeBytes) });
  return { mode: 2, uploadToken: token, limitBytes: BigInt(2 * 1024 ** 3), sessionExpiresAtMs: BigInt(now() + 3600_000),
    put: { url: `${base}/upload/${token}`, headers: {}, expiresAtMs: BigInt(now() + 3600_000) } };
}
export function put(token, body) {
  const p = pending.get(token); if (!p) return false;
  fs.writeFileSync(p.file, body); return true;
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', heic: 'image/heic' };
export const mime = f => MIME[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream';
export function complete(token) {
  const p = pending.get(token); if (!p || !fs.existsSync(p.file)) return { refusal: 4 };
  pending.delete(token);
  return { alias: p.file, fileName: p.name, sizeBytes: BigInt(fs.statSync(p.file).size), contentType: mime(p.file) };
}
const realPath = f => { try { return fs.realpathSync(f); } catch { return ''; } };
export const isInside = (file, folder) => realPath(file).startsWith(realPath(folder) + path.sep);
// The real path of a file a Bot names: absolute, under ~ or in its own folder. Links are followed before the check that
// Bots may read it.
export function readable(file, folder) {
  const asked = path.resolve(folder, String(file).replace(/^~(?=\/)/, os.homedir())), real = realPath(asked);
  if (isOffLimits(asked) || isOffLimits(real)) throw new Error('Bots may not read that file.');
  if (!real || !fs.statSync(real).isFile()) throw new Error('No such file: ' + file);
  return real;
}
const itemsIn = dir => fs.readdirSync(dir).filter(n => !n.startsWith('.')).length;
export function folder(dir) {
  if (!path.isAbsolute(dir) || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Could not find that folder');
  try { return { path: dir, name: path.basename(dir) || dir, folder: true, items: itemsIn(dir) }; }
  catch { throw new Error('Brok is not allowed to open that folder. Turn it on in System Settings, Privacy & Security, Files & Folders.'); }
}
export function describe(file) {
  try {
    const stat = fs.statSync(file);
    if (stat.isDirectory()) return { folder: true, items: itemsIn(file) };
    const { width, height } = (/^image\//.test(mime(file)) && P.imageSize(file, { headerOnly: true })) || {};
    return { size: stat.size, ...(width ? { width, height } : {}) };
  } catch { return {}; }
}
export function attachedNote(paths) {
  const isFolder = p => !!fs.statSync(p, { throwIfNoEntry: false })?.isDirectory();
  const folders = paths.filter(isFolder), files = paths.filter(p => !isFolder(p));
  return (files.length ? '\n\nAttached files: ' + files.join(', ') : '')
    + (folders.length ? "\n\nAttached folders (the user's real folders, not copies, so look inside them and be careful when changing anything):\n" + folders.join('\n') : '');
}
export function chunk({ agentId, uploadId, fileName, offset, totalSize, data }) {
  const dir = path.join(UPLOADS, agentId || 'shared', String(uploadId).slice(0, 12)); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, path.basename(fileName || 'file'));
  const fd = fs.openSync(file, Number(offset) === 0 ? 'w' : 'r+'); fs.writeSync(fd, data, 0, data.length, Number(offset)); fs.closeSync(fd);
  return { receivedBytes: BigInt(Number(offset) + data.length), path: file };
}
// Resolve paths (absolute files on this Mac) into short-lived URLs the renderer can load.
export function readUrl(p, base) {
  const abs = p.startsWith('file://') ? decodeURIComponent(new URL(p).pathname) : p;
  if (!path.isAbsolute(abs) || !fs.existsSync(abs)) return { path: p, outcome: 2 };
  const token = crypto.randomBytes(16).toString('hex'); served.set(token, abs);
  const st = fs.statSync(abs);
  return { path: p, outcome: 1, url: `${base}/files/${token}/${encodeURIComponent(path.basename(abs))}`, expiresAtMs: BigInt(now() + 3600_000),
    contentType: mime(abs), sizeBytes: BigInt(st.size), etag: String(st.mtimeMs) };
}
// Files a Bot sends are copied into Brok's data folder and served from a stable link, so they keep
// loading after restarts and are never looked up on the Bot's own computer.
const SENT = path.join(UPLOADS, 'sent');
export function keepSent(abs) {
  const id = crypto.randomBytes(8).toString('hex'), dir = path.join(SENT, id);
  fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(abs, path.join(dir, path.basename(abs)));
  return `http://127.0.0.1:${process.env.BROK_PORT || 8799}/files/sent-${id}/${encodeURIComponent(path.basename(abs))}`;
}
// Images a Bot sends go inline as data: URLs: the app shows those directly instead of asking the
// Bot's computer for the file. Big images are scaled down first (max 2048px, JPEG) to keep chats light.
export function inlineImage(abs) {
  let src = abs;
  if (fs.statSync(abs).size > 1_500_000 || !/\.(png|jpe?g|gif|webp)$/i.test(abs)) {
    const out = path.join(os.tmpdir(), 'brok-img-' + crypto.randomBytes(6).toString('hex') + '.jpg');
    if (P.shrinkImage(abs, out, 2048, 85)) src = out;
  }
  const url = `data:${mime(src)};base64,${fs.readFileSync(src).toString('base64')}`;
  if (src !== abs) fs.rmSync(src, { force: true });
  return url;
}
export const servedPath = token => {
  if (served.has(token)) return served.get(token);
  const m = /^sent-([0-9a-f]{16})$/.exec(token); if (!m) return null;
  const dir = path.join(SENT, m[1]); const f = fs.existsSync(dir) && fs.readdirSync(dir)[0];
  return f ? path.join(dir, f) : null;
};
export function readChunk(p, offset, length) {
  const abs = p.startsWith('file://') ? decodeURIComponent(new URL(p).pathname) : p;
  const st = fs.statSync(abs); const len = Math.min(length || 1 << 20, st.size - Number(offset));
  const buf = Buffer.alloc(Math.max(0, len)); const fd = fs.openSync(abs, 'r'); fs.readSync(fd, buf, 0, buf.length, Number(offset)); fs.closeSync(fd);
  return { data: buf, totalSize: BigInt(st.size) };
}

export function stream(req, res, abs, headers = {}) {
  const size = fs.statSync(abs).size, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const base = { 'content-type': mime(abs), 'accept-ranges': 'bytes', ...headers };
  if (!m) { res.writeHead(200, { ...base, 'content-length': size }); return fs.createReadStream(abs).pipe(res); }
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
  res.writeHead(206, { ...base, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
  fs.createReadStream(abs, { start, end }).pipe(res);
}
