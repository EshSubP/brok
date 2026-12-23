import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import * as P from './platform.mjs';

const PLAIN = process.env.BROK_KEYS_FILE;
const FILE = PLAIN || path.join(P.DATA, 'keys.json');
const mac = P.MAC && !PLAIN;
const linuxSecret = !PLAIN && P.LINUX && P.has('secret-tool');

function fileAll() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } }
function fileSave(o) { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(o), { mode: 0o600 }); fs.chmodSync(FILE, 0o600); }

export function read(service, account) {
  try {
    if (mac) return execFileSync('/usr/bin/security', ['find-generic-password', '-s', service, '-a', account, '-w'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (linuxSecret) return execFileSync('secret-tool', ['lookup', 'service', service, 'account', account], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch { return ''; }
  return fileAll()[`${service}/${account}`] || '';
}

export class Locked extends Error {}
export function look(service, account) {
  if (!mac && !linuxSecret) {
    if (!fs.existsSync(FILE)) return '';
    try { return JSON.parse(fs.readFileSync(FILE, 'utf8'))[`${service}/${account}`] || ''; } catch { throw new Locked('Brok could not read its saved keys.'); }
  }
  const r = mac ? spawnSync('/usr/bin/security', ['find-generic-password', '-s', service, '-a', account, '-w'], { encoding: 'utf8' })
    : spawnSync('secret-tool', ['lookup', 'service', service, 'account', account], { encoding: 'utf8' });
  if (r.status === 0) return r.stdout.trim();
  if (mac ? r.status === 44 : r.status === 1 && !r.stderr.trim()) return '';
  throw new Locked(`Brok could not open ${mac ? 'the Keychain' : 'your password store'} just now. Unlock it and try again.`);
}

export function write(service, account, value) {
  const v = String(value || '');
  if (/[\n\r]/.test(v) || /["\n\\]/.test(service) || /["\n\\\s]/.test(account)) throw new Error('That key has characters that cannot be stored.');
  if (mac) spawnSync('/usr/bin/security', ['-i'], { input: `add-generic-password -U -s "${service}" -a ${account} -w "${v.replace(/["\\]/g, '\\$&')}"\n` });
  else if (linuxSecret) spawnSync('secret-tool', ['store', '--label', `${service} ${account}`, 'service', service, 'account', account], { input: v });
  else { const all = fileAll(); all[`${service}/${account}`] = v; fileSave(all); }
  if (read(service, account) !== v) throw new Error('Could not save the key.');
}

export function remove(service, account) {
  if (mac) spawnSync('/usr/bin/security', ['delete-generic-password', '-s', service, '-a', account], { stdio: 'ignore' });
  else if (linuxSecret) spawnSync('secret-tool', ['clear', 'service', service, 'account', account], { stdio: 'ignore' });
  else { const all = fileAll(); delete all[`${service}/${account}`]; fileSave(all); }
}
