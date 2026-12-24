import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile, execFileSync, spawnSync } from 'node:child_process';
import { db, save, now, rid } from './store.mjs';
import * as C from './config.mjs';
import * as P from './platform.mjs';
import * as KS from './keystore.mjs';
import { parseReset } from './resets.mjs';

const ROOT = path.join(P.DATA, 'claude-accounts');
const DEFAULT_DIR = path.join(os.homedir(), '.claude');
const BOT_DIRS = /Brok-bots-/;
fs.mkdirSync(ROOT, { recursive: true });

const env = dir => { const e = { ...process.env, CLAUDECODE: '' }; if (dir) e.CLAUDE_CONFIG_DIR = dir; else delete e.CLAUDE_CONFIG_DIR; return e; };
const KEYCHAIN = 'Brok Claude Key';
const keyMeta = () => (db.apiKeyAccounts ??= []);
export const isKey = id => keyMeta().some(k => k.id === id);
const own = () => fs.readdirSync(ROOT, { withFileTypes: true }).filter(d => d.isDirectory() && !isKey(d.name)).map(d => d.name);
const linkMeta = () => (db.linkedAccounts ??= []);
const linkOf = id => linkMeta().find(l => l.id === id);
const linked = () => linkMeta().map(l => l.id);
export const folders = () => linkMeta().map(l => l.dir);
const keyCache = new Map();
function readKey(id) {
  if (keyCache.has(id)) return keyCache.get(id);
  const k = KS.read(KEYCHAIN, id);
  if (k) keyCache.set(id, k);
  return k;
}
C.setEnvExtra(() => { const id = spare(), k = isKey(id) && readKey(id);
  return { ...(id === currentId() ? {} : { CLAUDE_CONFIG_DIR: dirOf(id) || undefined }), ...(k ? { ANTHROPIC_API_KEY: k } : {}) }; });
const usable = id => id === 'default' || own().includes(id) || !!linkOf(id) || isKey(id) || (id === 'legacy' && currentId() === 'legacy');
export const accountFor = agentId => { const a = db.agents[agentId]?.account; return a && usable(a) ? a : currentId(); };
export const envFor = (agentId, account) => { const id = account || accountFor(agentId), d = dirOf(id), k = isKey(id) && readKey(id);
  return { CLAUDE_CONFIG_DIR: d || undefined, ...(k ? { ANTHROPIC_API_KEY: k } : {}) }; };
export const planAccount = () => [currentId(), 'default', ...own(), ...linked()].find(id => !isKey(id));
export const isOut = id => { const l = (db.accountLimits ?? {})[id]; return !!l && now() < (l.until ? l.until + 60_000 : l.at + 3600_000); };
const isPlan = id => !isKey(id) && id !== 'legacy' && usable(id);
const covers = () => (C.get().planOut === 'account' ? C.get().planOutAccounts || [] : []).filter(isPlan);
const signedOut = id => { const hit = statusCache.get(id); if (!hit || now() - hit.at > 60_000) authStatus(id).catch(() => {}); return !!hit && !hit.v.loggedIn; };
export const cover = out => covers().find(id => id !== out && !isOut(id) && !signedOut(id)) || null;
export async function coverReady(out) {
  for (const id of covers()) if (id !== out && !isOut(id) && (await authStatus(id)).loggedIn) return id;
  return null;
}
const spare = () => { const cur = currentId(); return isOut(cur) ? cover(cur) || cur : cur; };
const dirOf = id => id === 'default' ? null : id === 'legacy' ? C.get().claudeConfigDir || null : linkOf(id)?.dir || path.join(ROOT, id);
export const currentId = () => {
  const d = C.get().claudeConfigDir; if (!d) return 'default';
  return d.startsWith(ROOT + path.sep) ? path.basename(d) : linkMeta().find(l => l.dir === d)?.id || 'legacy';
};

const asking = new Map();
function askOnce(key, ask) {
  if (!asking.has(key)) asking.set(key, ask().finally(() => asking.delete(key)));
  return asking.get(key);
}

const statusCache = new Map();
export const recheck = () => statusCache.clear();
const authStatus = id => statusAt(id, () => dirOf(id));
const folderStatus = dir => statusAt('folder:' + dir, () => dir);
function statusAt(key, dir) {
  const hit = statusCache.get(key); if (hit && now() - hit.at < 60_000) return Promise.resolve(hit.v);
  return askOnce(`status:${key}`, () => askAuthStatus(key, dir()));
}

function askAuthStatus(key, dir) {
  const bin = C.claudeBin(); if (!bin) return Promise.resolve({ loggedIn: false });
  return new Promise(res => execFile(bin, ['auth', 'status', '--json'], { env: env(dir), timeout: 15_000 }, (e, out) => {
    let v = { loggedIn: false }; try { v = JSON.parse(out); } catch {}
    const s = { loggedIn: !!v.loggedIn, email: v.email || null, org: v.orgName || null, plan: v.subscriptionType || null, method: v.authMethod || null };
    statusCache.set(key, { at: now(), v: s }); res(s);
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

const HOME_FOLDER = /^\.claude(-[\w.-]+)?$/;
const tilde = dir => dir === os.homedir() || dir.startsWith(os.homedir() + path.sep) ? '~' + dir.slice(os.homedir().length) : dir;
const real = dir => { try { return fs.realpathSync(dir); } catch { return path.resolve(dir); } };
const isFolder = dir => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };
const taken = () => [DEFAULT_DIR, ...own().map(o => path.join(ROOT, o)), ...folders()].map(real);
const planIds = () => ['default', ...own(), ...linked(), ...(currentId() === 'legacy' ? ['legacy'] : [])];

async function found(emails) {
  const have = taken();
  let names = []; try { names = fs.readdirSync(os.homedir()).filter(n => HOME_FOLDER.test(n)); } catch {}
  const dirs = names.map(n => path.join(os.homedir(), n)).filter(d => isFolder(d) && !have.includes(real(d))).slice(0, 8);
  const rows = await Promise.all(dirs.map(async dir => ({ dir, status: await folderStatus(dir) })));
  return rows.filter(r => r.status.loggedIn && !(r.status.email && emails.includes(r.status.email)))
    .map(r => ({ dir: r.dir, where: tilde(r.dir), email: r.status.email, org: r.status.org, plan: r.status.plan }));
}

export async function link(folder) {
  if (!C.claudeBin()) throw new Error('Claude Code is not installed');
  const dir = String(folder || '').trim().replace(/^~(?=\/|$)/, os.homedir()).replace(/(?!^)\/+$/, '');
  if (!path.isAbsolute(dir)) throw new Error('Give the full path of the folder, or one that starts with ~/');
  if (!isFolder(dir)) throw new Error('There is no folder at that path.');
  const at = real(dir);
  if (at === real(P.DATA) || at.startsWith(real(P.DATA) + path.sep)) throw new Error('That folder belongs to Brok. Use Add an account to sign in here.');
  if (taken().includes(at)) throw new Error('That Claude login is already in the list.');
  const older = currentId() === 'legacy' && real(C.get().claudeConfigDir) === at ? C.get().claudeConfigDir : '';
  statusCache.delete('folder:' + dir);
  const st = await folderStatus(dir);
  if (!st.loggedIn) throw new Error('Nobody is signed in to Claude in that folder. Sign in there first, or use Add an account.');
  const rest = planIds().filter(id => !(older && id === 'legacy'));
  const twin = st.email && (await Promise.all(rest.map(async id => (await authStatus(id)).email))).includes(st.email);
  if (twin) throw new Error(`${st.email} is already in the list.`);
  const id = rid('dir_');
  linkMeta().push({ id, dir: older || dir, addedAt: now() }); save();
  statusCache.set(id, { at: now(), v: st });
  return id;
}

export async function list() {
  const cur = currentId();
  const ids = planIds();
  const rows = await Promise.all(ids.map(async id => {
    const label = (db.accountLabels ?? {})[id] || null, folder = linkOf(id);
    const base = { id, current: id === cur, label, usdToday: +todayUsd(id).toFixed(2), limit: isOut(id) ? db.accountLimits[id] : null, ...(folder ? { where: tilde(folder.dir) } : {}) };
    return { ...base, kind: id === 'default' ? 'default' : id === 'legacy' ? 'legacy' : folder ? 'folder' : 'brok', status: await authStatus(id) };
  }));
  const here = await found(rows.map(r => r.status.email).filter(Boolean));
  for (const k of keyMeta()) rows.push({ id: k.id, current: k.id === cur, label: (db.accountLabels ?? {})[k.id] || k.label || null, usdToday: +todayUsd(k.id).toFixed(2), limit: (db.accountLimits ?? {})[k.id] || null,
    kind: 'key', last4: k.last4, status: { loggedIn: !!readKey(k.id), method: 'API key' } });
  return { accounts: rows, found: here, mode: C.mode(), plan: C.get().subscriptionKind || 'local', signingIn: [...signing.keys()], signInNotes: signNotes() };
}

const signing = new Map();
const signNote = new Map();
const NOTE_MS = 10 * 60_000;
function signNotes() {
  for (const [id, n] of signNote) if (now() - n.at > NOTE_MS) signNote.delete(id);
  return Object.fromEntries([...signNote].map(([id, n]) => [id, n.text]));
}
export function add() {
  const bin = C.claudeBin(); if (!bin) throw new Error('Claude Code is not installed');
  const id = rid('acct_'); const dir = dirOf(id); fs.mkdirSync(dir, { recursive: true });
  const child = spawn(bin, ['auth', 'login', '--claudeai'], { env: env(dir), stdio: ['ignore', 'ignore', 'ignore'] });
  const run = { child, stopped: false, late: false, broken: false, settled: false };
  const timer = setTimeout(() => { run.late = true; child.kill(); }, NOTE_MS);
  signing.set(id, run);
  const settle = async () => {
    if (run.settled) return; run.settled = true;
    clearTimeout(timer); statusCache.delete(id);
    const st = await authStatus(id);
    const others = [...own(), ...linked()].filter(o => o !== id);
    const twin = st.loggedIn && st.email && (await Promise.all(others.map(async o => (await authStatus(o)).email))).includes(st.email);
    if (!st.loggedIn || twin) {
      fs.rmSync(dir, { recursive: true, force: true }); statusCache.delete(id);
      if (!run.stopped) signNote.set(id, { at: now(), text: twin ? `You signed in as ${st.email}, which is already in the list, so nothing was added. To add a different account, switch to it at claude.ai in your browser first, then try again.`
        : run.broken ? 'Claude Code could not start, so nobody was signed in.' : run.late ? 'Signing in took longer than ten minutes, so it was stopped. Try again.' : 'Signing in was not finished, so nothing was added.' });
    }
    signing.delete(id);
  };
  child.on('error', () => { run.broken = true; settle(); });
  child.on('close', settle);
  return id;
}
export async function usage() {
  const ids = planIds();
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
  return { name, percent: Math.min(100, percent), out: !!limit && isOut(id) };
}
export function cancelSignIn(id) { const run = signing.get(id); if (run) { run.stopped = true; run.child.kill(); } }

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

const projectsOf = id => path.join(dirOf(id) || DEFAULT_DIR, 'projects');
function sessionFolder(id, agentId, sessionId) {
  let dirs = []; try { dirs = fs.readdirSync(projectsOf(id)); } catch {}
  return dirs.find(d => d.endsWith(projectKey(agentId)) && fs.existsSync(path.join(projectsOf(id), d, `${sessionId}.jsonl`))) || '';
}
export function carrySession(agentId, sessionId, to, last) {
  if (!sessionId || last === to) return;
  const has = id => usable(id) && sessionFolder(id, agentId, sessionId);
  const from = last && has(last) ? last : has(to) ? '' : planIds().find(id => id !== to && has(id));
  if (!from) return;
  for (const part of [`${sessionId}.jsonl`, sessionId]) {
    const file = path.join(projectsOf(from), has(from), part);
    if (fs.existsSync(file)) fs.cpSync(file, path.join(projectsOf(to), has(from), part), { recursive: true });
  }
}

export async function select(id) {
  if (id !== 'default' && !own().includes(id) && !linkOf(id) && !isKey(id)) throw new Error('Unknown account');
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
  if (C.get().planOutAccounts?.includes(id)) C.set({ planOutAccounts: C.get().planOutAccounts.filter(x => x !== id) });
  if (isKey(id)) {
    KS.remove(KEYCHAIN, id);
    keyCache.delete(id); db.apiKeyAccounts = keyMeta().filter(k => k.id !== id); if (db.accountLabels) delete db.accountLabels[id]; save();
    fs.rmSync(dirOf(id), { recursive: true, force: true }); return;
  }
  if (linkOf(id)) {
    copySessions(dirOf(id), dirOf(currentId()));
    db.linkedAccounts = linkMeta().filter(l => l.id !== id);
    statusCache.delete(id); usageCache.delete(id); if (db.accountLabels) delete db.accountLabels[id]; if (db.accountLimits) delete db.accountLimits[id]; save();
    return;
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
async function mustWork(id) {
  if (!usable(id)) throw new Error('Unknown account');
  if (isKey(id) ? !readKey(id) : !(await authStatus(id)).loggedIn) throw new Error(isKey(id) ? 'That key is missing from the Keychain' : 'That account is not signed in');
}
export async function mustBePlan(id) { if (!isPlan(id)) throw new Error('Unknown account'); await mustWork(id); }
export async function setBot(agentId, id) {
  const a = db.agents[agentId]; if (!a) throw new Error('No such bot');
  if (id) await mustWork(id);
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
export const nameOf = id => (db.accountLabels ?? {})[id] || statusCache.get(id)?.v.email || '';
const profileFile = id => path.join(dirOf(id) || os.homedir(), '.claude.json');
// Whether a login has usage credits turned on, as Claude Code last heard: true, false, or null when it has not said.
export function creditsOf(id) {
  try { const on = JSON.parse(fs.readFileSync(profileFile(id), 'utf8')).oauthAccount?.hasExtraUsageEnabled; return typeof on === 'boolean' ? on : null; } catch { return null; }
}
export async function logins() {
  const cur = currentId(), rows = await Promise.all(planIds().filter(isPlan).map(async id => ({ id, status: await authStatus(id) })));
  return rows.filter(r => r.status.loggedIn).map(r => ({ id: r.id, current: r.id === cur, short: shortName(r), plan: r.status.plan || '', out: isOut(r.id), credits: creditsOf(r.id),
    name: (db.accountLabels ?? {})[r.id] || r.status.email || (r.id === 'default' ? "This computer's Claude login" : 'Claude account') }));
}
export async function coverChoices() {
  const on = C.get().planOutAccounts || [];
  return (await logins()).map(({ id, current, name }) => ({ id, current, on: on.includes(id), name }));
}
export async function setCovers(ids) {
  const can = (await coverChoices()).map(c => c.id), keep = [...new Set(ids)].filter(id => can.includes(id));
  C.set({ planOutAccounts: keep });
  return keep;
}

const LIMIT_REPLY = /^(you['’]ve (hit|reached)\b.*\blimit|claude( ai)? (usage )?limit reached|[\w-]+ limit reached|credit balance is too low)/i;
const LIMIT = /(hit|reached)[^.\n]*\blimit\b[^\n]*|[^.\n]*\blimit reached\b[^\n]*|credit balance is too low[^\n]*/i;
export function noteResult(text, ok, id = currentId()) {
  const lim = (db.accountLimits ??= {});
  const m = typeof text === 'string' && (!ok || LIMIT_REPLY.test(text.trim())) && text.match(LIMIT);
  if (m) { const message = m[0].trim().slice(0, 240); lim[id] = { message, at: now(), until: resetIn(message) }; save(); learnReset(id); return lim[id]; }
  if (ok && lim[id]) { delete lim[id]; save(); }
  return null;
}

const WEEK_MS = 8 * 24 * 3600_000;
const ONE_MODEL = /\b(opus|sonnet|haiku|fable|mythos)\b/i;
function resetIn(message) {
  if (ONE_MODEL.test(message)) return 0;
  const at = parseReset(message);
  return at > now() && at < now() + WEEK_MS ? at : 0;
}
function learnReset(id) {
  if (isKey(id)) return;
  usageCache.delete(id);
  planUsage(id).then(limits => {
    const l = (db.accountLimits ?? {})[id]; if (!l) return;
    const full = (limits || []).filter(u => u.percent >= 100 && /session|week.*all/i.test(u.label)).map(u => parseReset(u.resets)).filter(at => at > now() && at < now() + WEEK_MS);
    if (full.length) { l.until = Math.max(...full); save(); }
  }).catch(() => {});
}
