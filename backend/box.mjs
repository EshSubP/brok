// Bot computers: one local container per Bot (Linux desktop + Chromium), in whichever container app runtimes.mjs finds.
// Shown live in the Computer tab (noVNC) and driven by the Bot over CDP (browser tools).
// Optional: if no container app is running or boxes are off in setup, Bots simply work on this Mac.
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as C from './config.mjs';
import * as LG from './logins.mjs';
import * as RT from './runtimes.mjs';
import { db } from './store.mjs';

const IMAGE = process.env.BROK_BOX_IMAGE || 'brok-box:1';
const LIBRARY = process.env.BROK_LIBRARY || path.join(os.homedir(), 'Brok/library');
export const installed = () => !!RT.current();
export const runtime = () => RT.current()?.name || '';
// What has to be running for a Bot to have a computer, in words for the user.
export const needs = () => runtime() || RT.NAMES;
export const choices = RT.NAMES;
const lastUse = new Map();
const GB = 1024 ** 3;
let isBusy = () => [];
export const setBusy = fn => { isBusy = fn; };
const HELD_MS = 2 * 60_000, ROOM_WAIT_MS = 45_000;
const held = new Map();
export function hold(agentId) { const n = name(agentId); held.set(n, Date.now()); lastUse.set(n, Date.now()); }
function busyBoxes(except) {
  const using = [...held].filter(([, at]) => Date.now() - at < HELD_MS).map(([n]) => n);
  return new Set([...isBusy().filter(id => id !== except).map(name), ...using]);
}

export function budget() {
  const ram = Math.round(os.totalmem() / GB), pick = C.get().boxMax;
  const auto = ram <= 16 ? 1 : ram <= 32 ? 2 : 3;
  let free = 0; try { const s = fs.statfsSync(os.homedir()); free = s.bavail * s.bsize / GB; } catch {}
  return {
    ram, freeDisk: Math.round(free), auto,
    picked: Number(pick) > 0, max: Number(pick) > 0 ? Math.min(6, Number(pick)) : auto,
    memory: ram <= 8 ? '1g' : ram <= 16 ? '1536m' : '2g',
    shm: ram <= 16 ? '512m' : '1g',
    idleMs: (ram <= 16 ? 10 : 30) * 60_000,
  };
}
const name = agentId => 'brok-box-' + String(agentId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);
const cli = (args, timeout) => RT.run(RT.current(), args, timeout);

let avail = { at: 0, ok: false };
// Docker Desktop's image store sometimes can't inspect a short name it lists, so ask `image ls`.
async function hasImage(timeout) { const r = await cli(['image', 'ls', '-q', IMAGE], timeout); return r.ok && r.out.length > 0; }

export const up = (timeout = 4000) => RT.up(RT.current(), timeout);
// Ask the container app to start, without waiting for it. False when Brok cannot start it or it would not start.
export const start = () => { const rt = RT.current(); return rt?.start ? rt.start(rt).then(() => true, () => false) : Promise.resolve(false); };
let starting = null, gaveUp = 0;
const RETRY_MS = 10 * 60_000;
// Start the container app if it is not answering (e.g. after a reboot), so Bots can wake their computers unattended.
// Without one, or just after it failed to start, answer at once so the Bot works without a computer.
async function ensureRuntime() {
  if (C.get().boxes === false || !(await RT.choose())) return false;
  if (await up(5000)) { gaveUp = 0; return true; }
  if (!RT.current().start || Date.now() - gaveUp < RETRY_MS) return false;
  if (!starting) {
    starting = (async () => {
      let failed = false;
      start().then(ok => { failed = !ok; });
      for (let i = 0; i < 45 && !failed; i++) { await new Promise(r => setTimeout(r, 2000)); if (await up()) { avail = { at: 0, ok: false }; gaveUp = 0; return true; } }
      gaveUp = Date.now();
      return false;
    })().finally(() => { starting = null; });
  }
  return starting;
}

export async function available() {
  // (cache reset by setup changes via available.reset)
  if (C.get().boxes === false) return false;
  if (Date.now() - avail.at < 30_000) return avail.ok;
  const ok = await hasImage(10_000);
  avail = { at: Date.now(), ok };
  return ok;
}
async function ports(n) {
  const a = await cli(['port', n, '6080/tcp']), b = await cli(['port', n, '9223/tcp']);
  const p = s => Number(s.out.split('\n')[0]?.split(':').pop()) || null;
  return { novnc: p(a), cdp: p(b) };
}
async function liveBoxes() {
  const r = await cli(['ps', '--filter', 'label=brok.box=1', '--format', '{{.Names}}'], 10_000);
  return r.ok ? r.out.split('\n').filter(Boolean) : [];
}

const shares = n => Object.entries(db.agents).some(([id, a]) => name(id) === n && !a.privateLogins);
async function sharedBoxes(only) {
  const out = [];
  for (const n of only || await liveBoxes()) if (shares(n)) { const p = await ports(n); if (p.cdp) out.push({ name: n, cdp: p.cdp }); }
  return out;
}
export const syncLogins = async () => LG.sync(await sharedBoxes());

async function sleepBox(n) {
  await LG.sync(await sharedBoxes()); LG.forget(n);
  await cli(['exec', n, 'bash', '-c', 'rm -rf ~/.chrome/Default/Cache ~/.chrome/Default/"Code Cache" ~/.chrome/Default/"Service Worker"/CacheStorage ~/.chrome/GrShaderCache ~/.cache'], 20_000);
  if (busyBoxes().has(n)) return;
  await cli(['rm', '-f', n]);
  lastUse.delete(n);
}

async function makeRoom(agentId) {
  const b = budget(), until = Date.now() + ROOM_WAIT_MS;
  while (true) {
    const others = (await liveBoxes()).filter(n => n !== name(agentId));
    if (others.length < b.max) return true;
    const busy = busyBoxes(agentId);
    const idle = others.filter(n => !busy.has(n)).sort((x, y) => (lastUse.get(x) || 0) - (lastUse.get(y) || 0));
    if (idle.length) { await sleepBox(idle[0]); continue; }
    if (Date.now() > until) return false;
    await new Promise(r => setTimeout(r, 5000));
  }
}

async function running(n) { const r = await cli(['inspect', '-f', '{{.State.Running}}', n], 10_000); return r.ok ? r.out === 'true' : null; }

// Start (or reuse) the Bot's computer. Returns {novnc, cdp} or null.
export async function ensure(agentId) {
  await ensureRuntime();
  if (!(await available())) return null;
  const n = name(agentId); lastUse.set(n, Date.now());
  const st = await running(n);
  if (st !== true) {
    if (st === false) { LG.forget(n); await cli(['rm', '-f', n]); }
    if (!(await makeRoom(agentId))) return null;
    fs.mkdirSync(LIBRARY, { recursive: true });
    const b = budget();
    const r = await cli(['run', '-d', '--name', n, '--hostname', n, `--shm-size=${b.shm}`, `--memory=${b.memory}`, `--memory-swap=${b.memory}`, '--cpus=2', '--label', 'brok.box=1',
      ...(RT.current()?.extra || []), '-p', '127.0.0.1::6080', '-p', '127.0.0.1::9223', '-v', `${n}-home:/home/box`, '-v', `${LIBRARY}:/home/box/library`, IMAGE], 120_000);
    if (!r.ok) return null;
  }
  for (let i = 0; i < 40; i++) {
    const p = await ports(n);
    if (p.novnc && p.cdp) { const ok = await fetch(`http://127.0.0.1:${p.cdp}/json/version`).then(r => r.ok, () => false); if (ok) { if (shares(n)) await syncLogins(); return p; } }
    await new Promise(r => setTimeout(r, 500));
  }
  return ports(n);
}
const vncUrl = p => `http://127.0.0.1:${p}/vnc.html?autoconnect=1&resize=scale&reconnect=1&show_dot=1&path=websockify`;

// Sandbox status shape: {state, vncUrl}. null => works on this device.
export async function status(agentId, wake) {
  if (wake) await ensureRuntime();
  if (!(await available())) return null;
  const n = name(agentId);
  let st = await running(n);
  if (wake) { const p = await ensure(agentId); return p?.novnc ? { state: 'running', vncUrl: vncUrl(p.novnc) } : null; }
  if (!st) return { state: 'hibernated' };
  const p = await ports(n);
  return p.novnc ? { state: 'running', vncUrl: vncUrl(p.novnc) } : null;
}
export const shellPrefix = agentId => `${RT.current()?.bin || 'docker'} exec ${name(agentId)} bash -lc`;

// Sleep idle computers: remove the container (login and files live in the named volume), so the next
// wake is a fresh container with a clean /tmp and no stale X/Chromium locks.
async function sweep() {
  const idle = budget().idleMs, busy = busyBoxes(), live = await liveBoxes();
  for (const n of live) if (!lastUse.has(n) || busy.has(n)) lastUse.set(n, Date.now());
  for (const n of live) if (Date.now() - lastUse.get(n) > idle && !busy.has(n)) await sleepBox(n);
  const dead = await cli(['ps', '-a', '--filter', 'label=brok.box=1', '--filter', 'status=exited', '--format', '{{.Names}}'], 10_000);
  for (const n of dead.out.split('\n').filter(Boolean)) { LG.forget(n); await cli(['rm', '-f', n]); }
  await syncLogins();
}
setInterval(() => { if (C.get().boxes !== false && installed()) up(3000).then(ok => ok && sweep()).catch(() => {}); }, 60_000).unref();

export async function forgetBot(agentId) {
  const n = name(agentId); lastUse.delete(n); held.delete(n); LG.forget(n);
  await cli(['rm', '-f', n]); await cli(['volume', 'rm', n + '-home']);
}

// ---- setup helpers ---------------------------------------------------------------------------------------
let build = { state: 'idle', log: '' };
export async function info() {
  const rt = await RT.choose(), [running, image] = rt ? await Promise.all([up(8_000), hasImage(8_000)]) : [false, false];
  return { runtime: rt?.name || '', needs: needs(), installed: !!rt, running, imageReady: running && image, enabled: C.get().boxes !== false, build: build.state, budget: budget() };
}
export const building = () => build.state === 'building';
export function buildImage() {
  if (build.state === 'building') return build;
  const rt = RT.current();
  if (!rt) return build = { state: 'failed', log: '' };
  build = { state: 'building', log: '' };
  const dir = fileURLToPath(new URL('./box/', import.meta.url));
  const ch = execFile(rt.bin, ['build', '-t', IMAGE, dir], { timeout: 30 * 60_000, env: RT.env(rt), maxBuffer: 1 << 26 }, e => { build.state = e ? 'failed' : 'done'; avail.at = 0; if (!e) RT.keep(rt); });
  ch.stdout?.on('data', d => build.log = (build.log + d).slice(-4000)); ch.stderr?.on('data', d => build.log = (build.log + d).slice(-4000));
  return build;
}

available.reset = () => { avail.at = 0; gaveUp = 0; };
