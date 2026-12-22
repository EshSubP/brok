import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile, execFileSync, spawnSync } from 'node:child_process';
import { db, save, now, rid } from './store.mjs';
import * as C from './config.mjs';
import * as P from './platform.mjs';
import * as KS from './keystore.mjs';

const ROOT = path.join(P.DATA, 'claude-accounts');
const DEFAULT_DIR = path.join(os.homedir(), '.claude');
const BOT_DIRS = /Brok-bots-/;
fs.mkdirSync(ROOT, { recursive: true });

const env = dir => { const e = { ...process.env, CLAUDECODE: '' }; if (dir) e.CLAUDE_CONFIG_DIR = dir; else delete e.CLAUDE_CONFIG_DIR; return e; };
const KEYCHAIN = 'Brok Claude Key';
const keyMeta = () => (db.apiKeyAccounts ??= []);
export const isKey = id => keyMeta().some(k => k.id === id);
const own = () => fs.readdirSync(ROOT, { withFileTypes: true }).filter(d => d.isDirectory() && !isKey(d.name)).map(d => d.name);
const keyCache = new Map();
function readKey(id) {
  if (keyCache.has(id)) return keyCache.get(id);
  const k = KS.read(KEYCHAIN, id);
  if (k) keyCache.set(id, k);
  return k;
}
C.setEnvExtra(() => { const id = currentId(); const k = isKey(id) && readKey(id); return k ? { ANTHROPIC_API_KEY: k } : {}; });
const usable = id => id === 'default' || own().includes(id) || isKey(id) || (id === 'legacy' && currentId() === 'legacy');
export const accountFor = agentId => { const a = db.agents[agentId]?.account; return a && usable(a) ? a : currentId(); };
export const envFor = (agentId, account) => { const id = account || accountFor(agentId), d = dirOf(id), k = isKey(id) && readKey(id);
  return { ...(d ? { CLAUDE_CONFIG_DIR: d } : {}), ...(k ? { ANTHROPIC_API_KEY: k } : {}) }; };
export const planAccount = () => [currentId(), 'default', ...own()].find(id => !isKey(id));
export const isOut = id => { const l = (db.accountLimits ?? {})[id]; return !!l && now() - l.at < 3600_000; };
const dirOf = id => id === 'default' ? null : id === 'legacy' ? C.get().claudeConfigDir || null : path.join(ROOT, id);
export const currentId = () => {
  const d = C.get().claudeConfigDir; if (!d) return 'default';
  return d.startsWith(ROOT + path.sep) ? path.basename(d) : 'legacy';
};

const asking = new Map();
function askOnce(key, ask) {
  if (!asking.has(key)) asking.set(key, ask().finally(() => asking.delete(key)));
  return asking.get(key);
}

const statusCache = new Map();
export const recheck = () => statusCache.clear();
function authStatus(id) {
  const hit = statusCache.get(id); if (hit && now() - hit.at < 60_000) return Promise.resolve(hit.v);
  return askOnce(`status:${id}`, () => askAuthStatus(id));
}

function askAuthStatus(id) {
  const bin = C.claudeBin(); if (!bin) return Promise.resolve({ loggedIn: false });
  return new Promise(res => execFile(bin, ['auth', 'status', '--json'], { env: env(dirOf(id)), timeout: 15_000 }, (e, out) => {
    let v = { loggedIn: false }; try { v = JSON.parse(out); } catch {}
    const s = { loggedIn: !!v.loggedIn, email: v.email || null, org: v.orgName || null, plan: v.subscriptionType || null, method: v.authMethod || null };
    statusCache.set(id, { at: now(), v: s }); res(s);
  }));
}

const usageCache = new Map();
function planUsage(id) {
  const hit = usageCache.get(id); if (hit && now() - hit.at < 120_000) return Promise.resolve(hit.v);
  return askOnce(`usage:${id}`, () => askPlanUsage(id));
}

function askPlanUsage(id) {
  const bin = C.claudeBin(); if (!bin) return Promise.resolve(null);
  return new Promise(res => execFile(bin, ['-p', '/usage', '--output-format', 'json', '--no-session-persistence'], { env: env(dirOf(id)), cwd: os.tmpdir(), timeout: 30_000 }, (e, out) => {
    let text = ''; try { text = JSON.parse(out).result || ''; } catch {}
    const v = text.split('\n').map(l => l.match(/^(.+?):\s*(\d+)% used(.*)$/)).filter(Boolean)
      .map(m => ({ label: m[1].replace(/^Current /, '').replace(/^\w/, c => c.toUpperCase()), percent: +m[2], resets: ((m[3].match(/resets\s+(.+)$/) || [])[1] || '').replace(/\s*\([^)]*\)\s*$/, '') }));
    usageCache.set(id, { at: now(), v }); res(v);
  }));
}

function todayUsd(id) {
  const from = new Date(); from.setHours(0, 0, 0, 0);
  return (db.usage ?? []).filter(r => r.at >= +from && (r.account || 'default') === id).reduce((a, r) => a + r.costUsd, 0);
}

export async function list() {
  const cur = currentId();
  const ids = ['default', ...own(), ...(cur === 'legacy' ? ['legacy'] : [])];
  const rows = await Promise.all(ids.map(async id => {
    const label = (db.accountLabels ?? {})[id] || null;
    const base = { id, current: id === cur, label, usdToday: +todayUsd(id).toFixed(2), limit: (db.accountLimits ?? {})[id] || null };
    return { ...base, kind: id === 'default' ? 'default' : id === 'legacy' ? 'legacy' : 'brok', status: await authStatus(id) };
  }));
  for (const k of keyMeta()) rows.push({ id: k.id, current: k.id === cur, label: (db.accountLabels ?? {})[k.id] || k.label || null, usdToday: +todayUsd(k.id).toFixed(2), limit: (db.accountLimits ?? {})[k.id] || null,
    kind: 'key', last4: k.last4, status: { loggedIn: !!readKey(k.id), method: 'API key' } });
  return { accounts: rows, mode: C.mode(), plan: C.get().subscriptionKind || 'local', signingIn: [...signing.keys()] };
}

const signing = new Map();
export function add() {
  const bin = C.claudeBin(); if (!bin) throw new Error('Claude Code is not installed');
  const id = rid('acct_'); const dir = dirOf(id); fs.mkdirSync(dir, { recursive: true });
  const child = spawn(bin, ['auth', 'login', '--claudeai'], { env: env(dir), stdio: ['ignore', 'ignore', 'ignore'] });
  const timer = setTimeout(() => child.kill(), 10 * 60_000);
  signing.set(id, child);
  child.on('error', () => {});
  child.on('close', async () => {
    clearTimeout(timer); signing.delete(id); statusCache.delete(id);
    const st = await authStatus(id);
    const dup = st.loggedIn && st.email && (await Promise.all(own().filter(o => o !== id).map(async o => (await authStatus(o)).email))).includes(st.email);
    if (!st.loggedIn || dup) fs.rmSync(dir, { recursive: true, force: true });
  });
  return id;
}
export async function usage() {
  const ids = ['default', ...own(), ...(currentId() === 'legacy' ? ['legacy'] : [])];
  const out = await Promise.all(ids.map(async id => [id, (await authStatus(id)).loggedIn ? await planUsage(id) : null]));
  return Object.fromEntries(out);
}
export async function planOf(id) { const st = await authStatus(id); return { signedIn: !!st.loggedIn, limits: st.loggedIn ? (await planUsage(id)) || [] : [], out: isOut(id) }; }
export async function plan() {
  const id = currentId(), key = keyMeta().find(k => k.id === id);
  if (key) return { kind: 'key', limits: [] };
  const st = await authStatus(id);
  return { kind: 'plan', signedIn: !!st.loggedIn, limits: st.loggedIn ? (await planUsage(id)) || [] : [], out: isOut(id) };
}
export function menuStatus() {
  const id = currentId(), key = keyMeta().find(k => k.id === id);
  const st = statusCache.get(id)?.v, use = usageCache.get(id)?.v;
  if (!key) { if (!st || now() - statusCache.get(id).at > 60_000) authStatus(id).then(s => s.loggedIn && planUsage(id)).catch(() => {});
    else if (st.loggedIn && (!use || now() - usageCache.get(id).at > 120_000)) planUsage(id).catch(() => {}); }
  const name = (db.accountLabels ?? {})[id] || (key ? key.label || `API key ending ${key.last4}` : st?.email || (id === 'default' ? 'This computer' : 'Claude account'));
  const percent = key ? 0 : Math.max(0, ...(use || []).map(u => u.percent));
  const limit = (db.accountLimits ?? {})[id];
  return { name, percent: Math.min(100, percent), out: !!(limit && now() - limit.at < 3600_000) };
}
export function cancelSignIn(id) { signing.get(id)?.kill(); }

const projectKey = agentId => '-' + String(agentId).replace(/[^A-Za-z0-9]/g, '-');
function copySessions(fromDir, toDir, agentId) {
  const src = path.join(fromDir || DEFAULT_DIR, 'projects'), dst = path.join(toDir || DEFAULT_DIR, 'projects');
  if (!fs.existsSync(src) || src === dst) return 0;
  let n = 0;
  for (const d of fs.readdirSync(src).filter(d => BOT_DIRS.test(d) && (!agentId || d.endsWith(projectKey(agentId))))) {
    fs.cpSync(path.join(src, d), path.join(dst, d), { recursive: true, force: false, errorOnExist: false }); n++;
  }
  return n;
}

export function carrySession(agentId, sessionId, from, to) {
  if (!sessionId || from === to || !usable(from)) return;
  const src = path.join(dirOf(from) || DEFAULT_DIR, 'projects'), dst = path.join(dirOf(to) || DEFAULT_DIR, 'projects');
  const home = fs.existsSync(src) && fs.readdirSync(src).find(d => BOT_DIRS.test(d) && d.endsWith(projectKey(agentId)));
  if (!home) return;
  for (const part of [`${sessionId}.jsonl`, sessionId]) {
    const file = path.join(src, home, part);
    if (fs.existsSync(file)) fs.cpSync(file, path.join(dst, home, part), { recursive: true });
  }
}

export async function select(id) {
  if (id !== 'default' && !own().includes(id) && !isKey(id)) throw new Error('Unknown account');
  if (isKey(id) ? !readKey(id) : !(await authStatus(id)).loggedIn) throw new Error(isKey(id) ? 'That key is missing from the Keychain' : 'That account is not signed in');
  if (isKey(id)) fs.mkdirSync(dirOf(id), { recursive: true });
  const from = C.get().claudeConfigDir || null, to = dirOf(id);
  const copied = copySessions(from, to);
  C.set({ claudeConfigDir: to || '', agentMode: 'claude', subscriptionKind: 'local' });
  return { copied };
}

export async function remove(id) {
  if (currentId() === id) throw new Error('Switch the bots to another account first');
  for (const a of Object.values(db.agents)) if (a.account === id) delete a.account;
  if (isKey(id)) {
    KS.remove(KEYCHAIN, id);
    keyCache.delete(id); db.apiKeyAccounts = keyMeta().filter(k => k.id !== id); if (db.accountLabels) delete db.accountLabels[id]; save();
    fs.rmSync(dirOf(id), { recursive: true, force: true }); return;
  }
  if (!own().includes(id)) throw new Error('Only accounts added in Brok can be removed here');
  const bin = C.claudeBin();
  if (bin) await new Promise(res => execFile(bin, ['auth', 'logout'], { env: env(dirOf(id)), timeout: 15_000 }, () => res()));
  fs.rmSync(dirOf(id), { recursive: true, force: true });
  statusCache.delete(id); if (db.accountLabels) delete db.accountLabels[id]; save();
}
function keepKey(k, label) {
  const id = rid('key_');
  KS.write(KEYCHAIN, id, k);
  keyCache.delete(id);
  fs.mkdirSync(dirOf(id), { recursive: true });
  keyMeta().push({ id, label: String(label || '').trim().slice(0, 40) || null, last4: k.slice(-4), addedAt: now() }); save();
  return id;
}
export const accountForKey = k => keyMeta().find(m => readKey(m.id) === k)?.id || keepKey(k);
export const usesKey = (agentId, k) => { const id = accountFor(agentId); return !!k && isKey(id) && readKey(id) === k; };
export function swapKey(from, to) {
  for (const m of keyMeta()) if (from && from !== to && readKey(m.id) === from) { KS.write(KEYCHAIN, m.id, to); keyCache.delete(m.id); m.last4 = to.slice(-4); }
  save();
}
export function dropKey(k) { for (const m of [...keyMeta()]) if (k && readKey(m.id) === k && m.id !== currentId()) remove(m.id); }
export async function addKey(key, label) {
  const k = String(key || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k)) throw new Error('That does not look like an Anthropic API key. It starts with sk-ant-.');
  if (keyMeta().some(m => readKey(m.id) === k)) throw new Error('That key is already saved.');
  const r = await fetch('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r) throw new Error('Could not reach Anthropic to check the key. Try again.');
  if (r.status === 401 || r.status === 403) throw new Error('Anthropic did not accept that key.');
  return keepKey(k, label);
}
export async function setBot(agentId, id) {
  const a = db.agents[agentId]; if (!a) throw new Error('No such bot');
  if (id) {
    if (!usable(id)) throw new Error('Unknown account');
    if (isKey(id) ? !readKey(id) : !(await authStatus(id)).loggedIn) throw new Error(isKey(id) ? 'That key is missing from the Keychain' : 'That account is not signed in');
  }
  const from = dirOf(accountFor(agentId));
  a.account = id && id !== currentId() ? id : undefined;
  const to = dirOf(accountFor(agentId));
  if (to) fs.mkdirSync(to, { recursive: true });
  copySessions(from, to, agentId); save();
}
const shortName = r => (db.accountLabels ?? {})[r.id] || (r.kind === 'key' ? (r.label || `key ${r.last4}`) : r.status.email ? r.status.email.split('@')[0] : r.id === 'default' ? 'this Mac' : 'Claude');
export async function choices() {
  const { accounts } = await list();
  return accounts.filter(r => r.status.loggedIn).map(r => ({ id: r.id, current: r.current, short: shortName(r),
    name: r.kind === 'key' ? `API key ${r.label ? r.label + ' ' : ''}ending ${r.last4}` : `Subscription, ${r.status.email || shortName(r)}` }));
}
export function rename(id, label) { (db.accountLabels ??= {})[id] = String(label || '').slice(0, 40); save(); }

const LIMIT_REPLY = /^(you['’]ve (hit|reached)\b.*\blimit|claude( ai)? (usage )?limit reached|[\w-]+ limit reached|credit balance is too low)/i;
const LIMIT = /(hit|reached)[^.\n]*\blimit\b[^\n]*|[^.\n]*\blimit reached\b[^\n]*|credit balance is too low[^\n]*/i;
export function noteResult(text, ok, id = currentId()) {
  const lim = (db.accountLimits ??= {});
  const m = typeof text === 'string' && (!ok || LIMIT_REPLY.test(text.trim())) && text.match(LIMIT);
  if (m) { lim[id] = { message: m[0].trim().slice(0, 240), at: now() }; save(); return lim[id]; }
  if (ok && lim[id]) { delete lim[id]; save(); }
  return null;
}
