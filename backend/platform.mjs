import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawnSync } from 'node:child_process';

export const MAC = process.platform === 'darwin';
export const LINUX = process.platform === 'linux';
export const HOME = os.homedir();
export const DATA = process.env.BROK_DATA || (MAC ? path.join(HOME, 'Library/Application Support/Brok') : path.join(process.env.XDG_DATA_HOME || path.join(HOME, '.local/share'), 'brok'));
export const LOGS = MAC ? path.join(HOME, 'Library/Logs/Brok') : path.join(DATA, 'logs');

const found = new Map();
export function has(bin) {
  if (!found.has(bin)) found.set(bin, (process.env.PATH || '/usr/bin:/bin').split(':').some(d => { try { return fs.statSync(path.join(d, bin)).isFile(); } catch { return false; } }));
  return found.get(bin);
}

export function open(target) {
  if (MAC) execFile('/usr/bin/open', [target], () => {});
  else if (has('xdg-open')) execFile('xdg-open', [target], () => {});
}

export function reveal(file) {
  if (MAC) return execFile('/usr/bin/open', ['-R', file], () => {});
  const uri = 'file://' + encodeURI(file);
  if (has('dbus-send')) {
    const r = spawnSync('dbus-send', ['--session', '--dest=org.freedesktop.FileManager1', '--type=method_call', '/org/freedesktop/FileManager1', 'org.freedesktop.FileManager1.ShowItems', `array:string:${uri}`, 'string:'], { stdio: 'ignore', timeout: 3000 });
    if (r.status === 0) return;
  }
  open(fs.existsSync(file) && fs.statSync(file).isDirectory() ? file : path.dirname(file));
}

export function trash(file) {
  const r = MAC ? spawnSync('/usr/bin/trash', [file]) : spawnSync('gio', ['trash', file]);
  if (r.status !== 0) throw new Error('It could not be moved to the Trash');
}
export function notify(title, message) {
  const esc = s => String(s).replace(/["\\]/g, '\\$&').slice(0, 240);
  if (MAC) execFile('osascript', ['-e', `display notification "${esc(message)}" with title "${esc(title)}"`], () => {});
  else if (has('notify-send')) execFile('notify-send', ['-a', 'Brok', String(title).slice(0, 120), String(message).slice(0, 400)], () => {});
}

export function pickFile(prompt) {
  return new Promise(res => {
    if (MAC) return execFile('/usr/bin/osascript', ['-e', `POSIX path of (choose file with prompt "${prompt.replace(/"/g, '')}" of type {"brokbackup", "public.data"})`], { timeout: 300_000 }, (e, out) => res(e ? null : out.trim()));
    if (has('zenity')) return execFile('zenity', ['--file-selection', `--title=${prompt}`], { timeout: 300_000 }, (e, out) => res(e ? null : out.trim()));
    if (has('kdialog')) return execFile('kdialog', ['--getopenfilename', HOME, '--title', prompt], { timeout: 300_000 }, (e, out) => res(e ? null : out.trim()));
    res(null);
  });
}

export function cpuName() {
  try { if (MAC) return execFileSync('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string']).toString().trim(); } catch {}
  return os.cpus()[0]?.model || '';
}

export function imageSize(file, { headerOnly = false } = {}) {
  try {
    const fd = fs.openSync(file, 'r'), b = Buffer.alloc(256 * 1024), n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd);
    if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (b.toString('ascii', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const k = b.toString('ascii', 12, 16);
      if (k === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (k === 'VP8L') { const v = b.readUInt32LE(21); return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
      if (k === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i < n - 9;) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1], len = b.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
        i += 2 + len;
      }
    }
  } catch {}
  if (MAC && !headerOnly) try { const o = execFileSync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]).toString(); return { width: Number(o.match(/pixelWidth: (\d+)/)?.[1]), height: Number(o.match(/pixelHeight: (\d+)/)?.[1]) }; } catch {}
  return null;
}

export function shrinkImage(file, out, max, quality = 80) {
  try {
    if (MAC) { execFileSync('/usr/bin/sips', ['-Z', String(max), '-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), file, '--out', out], { stdio: 'ignore' }); return fs.existsSync(out); }
    const bin = has('magick') ? 'magick' : has('convert') ? 'convert' : null;
    if (bin) { execFileSync(bin, [file + '[0]', '-resize', `${max}x${max}>`, '-quality', String(quality), out], { stdio: 'ignore' }); return fs.existsSync(out); }
  } catch {}
  return false;
}
