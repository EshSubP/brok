import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as P from './platform.mjs';
import * as KS from './keystore.mjs';

const FILE = path.join(P.DATA, 'logins.enc');
const SERVICE = 'Brok Logins';

function key() {
  let k = KS.look(SERVICE, 'jar');
  if (!/^[0-9a-f]{64}$/.test(k)) { k = crypto.randomBytes(32).toString('hex'); KS.write(SERVICE, 'jar', k); fs.rmSync(FILE, { force: true }); }
  return Buffer.from(k, 'hex');
}

let shut = false;
function load() {
  shut = false;
  try {
    const b = fs.readFileSync(FILE), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(b.length - 16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString());
  } catch (e) { shut = e instanceof KS.Locked; return {}; }
}

function store() {
  if (shut) { const old = load(); if (shut) return; for (const [k, c] of Object.entries(old.cookies || {})) jar[k] ??= c; }
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify({ cookies: jar, seen: [...seen] })), c.final()]);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE + '.tmp', Buffer.concat([iv, data, c.getAuthTag()]), { mode: 0o600 });
  fs.renameSync(FILE + '.tmp', FILE);
}

const saved = load();
const jar = saved.cookies || (saved.seen ? {} : saved);
const seen = new Map(saved.seen || []);

const id = c => `${c.name}\t${c.domain}\t${c.path}`;
const sig = c => `${c.value}\t${c.session ? 0 : Math.round(c.expires || 0)}`;
const live = c => (c.session || !(c.expires > 0) || c.expires * 1000 > Date.now()) && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(c.domain.replace(/^\./, ''));
const param = c => {
  const o = { name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly };
  if (c.sameSite) o.sameSite = c.sameSite;
  if (c.priority) o.priority = c.priority;
  if (!c.session && c.expires > 0) o.expires = c.expires;
  if (c.partitionKey) o.partitionKey = c.partitionKey;
  return o;
};

async function cdp(port, method, params = {}) {
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(5000) })).json();
  const ws = new WebSocket(String(v.webSocketDebuggerUrl).replace(/^ws:\/\/[^/]+/, `ws://127.0.0.1:${port}`));
  try {
    const result = await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 10_000);
      ws.onerror = () => { clearTimeout(t); rej(new Error('cdp')); };
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id !== 1) return; clearTimeout(t); m.error ? rej(new Error(m.error.message)) : res(m.result); };
    });
    return { ...result, browser: String(v.webSocketDebuggerUrl).split('/').pop() };
  } finally { ws.close(); }
}

const read = async port => { const r = await cdp(port, 'Storage.getCookies'); return { browser: r.browser, cookies: r.cookies.filter(live) }; };
const write = (port, cookies) => cookies.length ? cdp(port, 'Storage.setCookies', { cookies: cookies.map(param) }) : null;
const gone = c => ({ ...c, value: '', session: false, expires: 1 });

async function put(box, cookies) {
  if (!cookies.length) return new Map();
  try { await write(box.cdp, cookies); } catch { for (const c of cookies) await write(box.cdp, [c]).catch(() => {}); }
  const there = new Map((await read(box.cdp)).cookies.map(c => [id(c), sig(c)]));
  return new Map(cookies.map(c => [id(c), there.get(id(c))]));
}

// One pass over the running shared computers: take each one's new or changed logins into the jar,
// then hand every change to the others. A browser seen for the first time gets the jar first.
let chain = Promise.resolve();
export function sync(boxes) { return chain = chain.then(() => pass(boxes)).catch(() => {}); }

async function pass(boxes) {
  const changed = new Map(), removed = new Map(), before = JSON.stringify([...seen]);
  let dirty = false;
  const take = (k, c, from) => { jar[k] = c; changed.set(k, from); removed.delete(k); dirty = true; };
  for (const b of boxes) {
    let now;
    try { now = await read(b.cdp); } catch { continue; }
    const cur = new Map(now.cookies.map(c => [id(c), c])), last = seen.get(b.name);
    const prev = last?.browser === now.browser ? new Map(last.cookies) : null;
    const snap = new Map([...cur].map(([k, c]) => [k, sig(c)]));
    if (!prev) {
      const missing = Object.entries(jar).filter(([k, c]) => live(c) && snap.get(k) !== sig(c)).map(([, c]) => c);
      for (const [k, c] of cur) if (!jar[k]) take(k, c, b.name);
      const landed = await put(b, missing).catch(() => new Map());
      for (const [k, s] of landed) if (s) snap.set(k, s);
    } else {
      for (const [k, c] of cur) if (prev.get(k) !== sig(c) && (!jar[k] || sig(jar[k]) !== sig(c))) take(k, c, b.name);
      for (const [k, s] of prev) if (!cur.has(k) && jar[k] && !jar[k].session && live(jar[k]) && sig(jar[k]) === s) { removed.set(k, jar[k]); delete jar[k]; changed.delete(k); dirty = true; }
    }
    seen.set(b.name, { browser: now.browser, cookies: [...snap] });
  }
  if (dirty) for (const b of boxes) {
    const at = seen.get(b.name); if (!at) continue;
    const snap = new Map(at.cookies);
    const fresh = [...changed].filter(([, from]) => from !== b.name).map(([k]) => jar[k]);
    const landed = await put(b, fresh).catch(() => new Map());
    for (const [k, s] of landed) if (s) snap.set(k, s);
    const out = [...removed].filter(([k]) => snap.has(k));
    try { await write(b.cdp, out.map(([, c]) => gone(c))); for (const [k] of out) snap.delete(k); } catch {}
    at.cookies = [...snap];
  }
  if (dirty || JSON.stringify([...seen]) !== before) store();
}

export const forget = boxName => seen.delete(boxName);
export const count = () => new Set(Object.values(jar).map(c => c.domain.replace(/^\./, ''))).size;
