// The program that drives a Bot's browser, wherever that browser runs: agent-browser
// (github.com/vercel-labs/agent-browser, Apache-2.0). Brok downloads it once, pinned and checked, the first time a
// Bot needs it. A Bot reaches it through browsergate.mjs, as its `browser` MCP server.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as P from './platform.mjs';
import { WORK } from './skills.mjs';

// The release Brok runs, with the size and SHA-256 its maker published for each file. To move to a newer one, change
// all three together: a file that does not match is not kept.
export const VERSION = '0.45.0';
const ASSETS = {
  'darwin-arm64': { file: 'agent-browser-darwin-arm64', bytes: 20087232, sha256: 'bdd665cddefcc61488e0ffe383d7aee33d47b7a6b5b36dc75ae10d1e827826f7' },
  'darwin-x64': { file: 'agent-browser-darwin-x64', bytes: 22157960, sha256: '4696167af4c90394c1cd1da78d461f39bd074d3e0d686ac57cf67b29e28b2171' },
  'linux-arm64': { file: 'agent-browser-linux-arm64', bytes: 20192928, sha256: 'dcdab91ae7ce8ee3bd6a189e3e5ce41b8f713e4b07c25cb18506b984960cd224' },
  'linux-x64': { file: 'agent-browser-linux-x64', bytes: 23180784, sha256: '5eff2baaabb337ec728e4571ccfb228ad1fb6babce529fcaf7a6062fcdec6087' },
};
export const asset = (platform = process.platform, arch = process.arch) => ASSETS[`${platform}-${arch}`] || null;
const urlOf = a => `https://github.com/vercel-labs/agent-browser/releases/download/v${VERSION}/${a.file}`;

export const DIR = path.join(P.DATA, 'browser');
const BIN = path.join(DIR, `agent-browser-${VERSION}`);
const CONFIG = path.join(DIR, 'config.json');
const GATE = fileURLToPath(new URL('./browsergate.mjs', import.meta.url));
const IDLE_MS = 10 * 60_000, MAX_PAGE_CHARS = 60_000;
export const safe = agentId => String(agentId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);

// ---- having it --------------------------------------------------------------------------------------------
export const installed = () => fs.existsSync(BIN);
export function matches(buf, a) { return buf.length === a.bytes && crypto.createHash('sha256').update(buf).digest('hex') === a.sha256; }
let job = null;
// Download it unless it is here or on its way. Resolves true once it is in place.
export function install({ get = fetch, a = asset() } = {}) {
  if (!a) return Promise.resolve(false);
  if (installed()) return Promise.resolve(true);
  if (job?.state === 'downloading') return job.done;
  const done = (async () => {
    const r = await get(urlOf(a), { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) });
    if (!r.ok) throw new Error(`The download answered ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (!matches(buf, a)) throw new Error('The download is not the file its maker published, so Brok did not keep it');
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(BIN + '.part', buf, { mode: 0o755 }); fs.renameSync(BIN + '.part', BIN);
    job = null;
    return true;
  })().catch(e => { job = { state: 'failed', error: e.message, done: Promise.resolve(false) }; return false; });
  job = { state: 'downloading', done };
  return done;
}
// For Settings: { supported, engine: ready | downloading | failed | missing, error }.
export const state = () => ({ supported: !!asset(), engine: installed() ? 'ready' : job?.state || 'missing', error: job?.state === 'failed' ? job.error : '' });
// Whether a Bot can be given it now. Not here yet, this starts the download. A download that failed is not tried
// again by itself: install() is, from Settings, and so is a fresh start of Brok.
export function want() {
  if (installed()) return true;
  if (job?.state !== 'failed') install();
  return false;
}

// ---- one Bot's browser ------------------------------------------------------------------------------------
// A session is one Bot's hold on one browser, among Brok's own (the namespace). `where` tells apart the browsers a
// Bot may have had. The name is kept short: it becomes a socket's file name, and the whole path has 103 bytes.
const sessionOf = (agentId, where) => [safe(agentId), where].filter(Boolean).join('-');
// Everything about how a Bot's browser runs is fixed here, in the environment of its MCP server, with `env` saying
// which browser it is. The gate keeps the Bot from changing any of it from a tool call, and `locked` names further
// arguments that mean nothing for this browser. --config names the only settings file the engine reads, so neither
// the user's own agent-browser settings nor a file a Bot writes into its folder can change how it runs.
export function server(agentId, { where = '', env = {}, locked = [] } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  if (!fs.existsSync(CONFIG)) fs.writeFileSync(CONFIG, '{}');
  return { command: process.execPath, args: [GATE, BIN, 'mcp', '--config', CONFIG], env: {
    ELECTRON_RUN_AS_NODE: '1', BROWSERGATE_MAX_CHARS: String(MAX_PAGE_CHARS), ...(locked.length ? { BROWSERGATE_LOCKED: locked.join(',') } : {}),
    AGENT_BROWSER_SESSION: sessionOf(agentId, where), AGENT_BROWSER_NAMESPACE: 'brok', AGENT_BROWSER_IDLE_TIMEOUT_MS: String(IDLE_MS),
    AGENT_BROWSER_SCREENSHOT_DIR: path.join(WORK, agentId, 'screenshots'),
    // Pages may not offer the Bot tools of their own, and the engine does not phone out to compare Chrome versions.
    AGENT_BROWSER_NO_WEBMCP: '1', AGENT_BROWSER_NO_VERSION_CHECK: '1', ...env } };
}
// Let go of a Bot's browser, then call done. A browser the engine started is closed with it.
export function close(agentId, where, done) {
  if (!installed()) return done();
  const { env } = server(agentId, { where });
  try { execFile(BIN, ['close', '--config', CONFIG], { timeout: 20_000, env: { ...process.env, ...env } }, () => done()); } catch { done(); }
}

// Give the engine one command for a Bot's browser, as Brok itself, with no Bot and no gate. Resolves what the engine
// answered, { success, data, error }, and never rejects.
export function run(agentId, { where = '', env = {} }, command) {
  const own = server(agentId, { where, env }).env;
  return new Promise(done => {
    try { execFile(BIN, ['--json', '--config', CONFIG, ...command], { maxBuffer: 64e6, env: { ...process.env, ...own } }, (e, out) => { try { done(JSON.parse(out)); } catch { done({ success: false, error: e?.message || 'No answer' }); } }); }
    catch (e) { done({ success: false, error: e.message }); }
  });
}
// Whether a Bot's session is open. When the engine cannot say, it counts as open.
export const isOpen = async (agentId, where = '') => (await run(agentId, { where }, ['session', 'list'])).data?.sessions?.includes(sessionOf(agentId, where)) ?? true;

// What a Bot is told about the tools, whichever browser they drive.
export const HOWTO = 'agent_browser_open opens a page. agent_browser_snapshot lists what can be used on it, each with a ref such as @e12 that the other tools take; take a new one after the page changes. agent_browser_read gives the page as text, which is the way to read an article. ';
