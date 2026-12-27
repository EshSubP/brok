// Boots a real backend on a data folder and a home of its own, with a stand-in for the claude CLI (fake-claude.mjs).
import { DATA } from './setup.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

const backend = path.resolve(import.meta.dirname, '..');
export const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function until(look, what, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const v = await look(); if (v) return v; }
  assert.fail(`timed out waiting for ${what}`);
}
let n = 0;
// Boot a backend. home may be one used before, to start again on the same data. Bots run on the Claude plan, as they do
// for a user with Claude Code installed, unless config says otherwise. entry is the file to run.
export async function boot(t, { home = path.join(DATA, `home-${++n}`), config = { agentMode: 'claude' }, entry = 'server.mjs', env = {} } = {}) {
  fs.mkdirSync(path.join(home, 'data'), { recursive: true });
  if (!fs.existsSync(path.join(home, 'data/config.json'))) fs.writeFileSync(path.join(home, 'data/config.json'), JSON.stringify(config));
  const claude = path.join(home, 'claude'), log = path.join(home, 'claude.log'), port = await freePort(), hook = await freePort();
  fs.writeFileSync(claude, `#!/bin/sh\nexec "${process.execPath}" "${path.join(backend, 'test/fake-claude.mjs')}" "$@"\n`, { mode: 0o755 });
  const child = spawn(process.execPath, ['--no-warnings', entry], { cwd: backend, stdio: 'ignore',
    env: { ...process.env, HOME: home, BROK_DATA: path.join(home, 'data'), BROK_KEYS_FILE: path.join(home, 'keys.json'), BROK_CLAUDE: claude, FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_GONE: path.join(home, 'gone.txt'), FAKE_CLAUDE_HEARD: path.join(home, 'heard.log'),
      BROK_PORT: String(port), BROK_HOOK_PORT: String(hook), BROK_LOG: path.join(home, 'calls.log'), ...env } });
  const stop = () => new Promise(res => { if (child.exitCode !== null || child.signalCode !== null) return res(); child.once('exit', res); child.kill(); });
  t.after(stop);
  const url = p => `http://127.0.0.1:${port}/brok/app/${p}`, get = p => fetch(url(p), { signal: AbortSignal.timeout(5000) }).then(r => r.json());
  const api = (op, body = {}) => fetch(url(op), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }).then(r => r.json());
  const state = await until(() => get('state').catch(() => null), 'the backend to start'), bot = state.main;
  const rows = async chat => (await get(`rows?agent=${encodeURIComponent(chat)}&limit=400`)).rows.map(r => r.b);
  const said = async chat => (await rows(chat)).filter(b => b.kind === 'message').map(b => `${b.role === 'user' ? 'user' : 'bot'}: ${b.content}`);
  const me = async () => (await get('state')).agents.find(a => a.id === bot);
  // Send a message and wait for the answer to it.
  const ask = async (text, thread) => { await api('send', { agentId: bot, text, thread }); await until(async () => (await said(thread || bot)).includes(`bot: echo: ${text}`), `an answer to "${text}"`); };
  const idle = () => until(async () => !(await get('state')).live.length, 'the Bot to finish');
  const runs = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
  const heard = () => fs.readFileSync(path.join(home, 'heard.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l).text);
  const lose = session => fs.appendFileSync(path.join(home, 'gone.txt'), session + '\n');
  // Call a Brok tool as the Bot does, on the address its last session was given.
  const tool = async (name, args = {}) => {
    const { url } = JSON.parse(runs().findLast(r => r.mcp).mcp).mcpServers.brok;
    const { result } = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }).then(r => r.json());
    return result.content[0].text;
  };
  return { home, bot, port, tool, api, rows, said, me, ask, idle, runs, heard, lose, stop };
}
