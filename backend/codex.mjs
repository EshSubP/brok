// Codex as a second agent CLI. One `codex app-server` per turn, spoken to over JSON lines on stdio.
// The Bot's commands run in Codex's own sandbox; anything beyond it comes back as a request Brok answers.
import { spawn, execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import * as C from './config.mjs';
import * as P from './platform.mjs';

export const bin = () => process.env.BROK_CODEX || C.agents().codex;

const run = (args, ms = 15_000) => new Promise(res => {
  const b = bin(); if (!b) return res({ ok: false, out: '' });
  execFile(b, args, { timeout: ms, env: { ...process.env, PATH: toolPath(b) } }, (e, out, err) => res({ ok: !e, out: String(out || '') + String(err || '') }));
});
const toolPath = b => `${path.dirname(b)}:${process.env.PATH || '/usr/bin:/bin'}`;

let seen = { at: 0, v: null };
export async function status(fresh = false) {
  if (!bin()) return { installed: false, signedIn: false, version: '', how: '' };
  if (!fresh && seen.v && Date.now() - seen.at < 60_000) return seen.v;
  const [ver, login] = await Promise.all([run(['--version']), run(['login', 'status'])]);
  const how = /chatgpt/i.test(login.out) ? 'ChatGPT plan' : /api key/i.test(login.out) ? 'API key' : '';
  seen = { at: Date.now(), v: { installed: true, signedIn: login.ok && /logged in/i.test(login.out), version: (ver.out.match(/\d+\.\d+\.\d+/) || [''])[0], how } };
  return seen.v;
}

// Files a Bot may never read, as a Codex permission profile. Reads are open elsewhere, writes stay in the Bot's own folder.
const HOME = os.homedir();
export function hidden(extra = []) {
  const data = ['config.json', 'brok-db.json', 'keys.json', 'team.key', 'mascot.token', 'logins.enc', 'apps.enc', 'claude-accounts', 'claude-local', 'day', 'meetings', 'meeting-audio'].map(f => path.join(P.DATA, f));
  let logins = []; try { logins = fs.readdirSync(HOME).filter(n => /^\.claude(-[\w.-]+)?$/.test(n)).map(n => path.join(HOME, n, '.credentials.json')); } catch {}
  const own = ['.codex/auth.json', '.ssh', '.aws/credentials', '.netrc', '.git-credentials', '.config/gh/hosts.yml', 'Library/Keychains'].map(f => path.join(HOME, f));
  return [...new Set([...data, ...logins, ...own, ...extra])];
}
const profile = extra => ({ default_permissions: 'brok', permissions: { brok: { extends: ':workspace', filesystem: { ':root': 'read', ...Object.fromEntries(hidden(extra).map(f => [f, 'deny'])) } } } });

// Brok's MCP server list (Claude's shape) in Codex's shape. Brok's own tools run without asking; every other server asks first.
export function servers(list, blocked = []) {
  const out = {};
  for (const [name, s] of Object.entries(list || {})) {
    const id = name.replace(/[^\w-]/g, '_'), off = blocked.filter(t => t.startsWith(`mcp__${name}__`)).map(t => t.slice(name.length + 7));
    if (s.url) out[id] = { url: s.url, ...(s.headers ? { http_headers: s.headers } : {}) };
    else if (s.command) out[id] = { command: s.command, args: s.args || [], ...(s.env ? { env: s.env } : {}) };
    else continue;
    Object.assign(out[id], name === 'brok' ? { default_tools_approval_mode: 'approve', disabled_tools: ['approve', ...off], tool_timeout_sec: 86_400 } : { default_tools_approval_mode: 'prompt', ...(off.length ? { disabled_tools: off } : {}) });
  }
  return out;
}

const text = v => typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
// Codex wraps each command as `/bin/zsh -lc '…'`. Approvals, rules and the chat need the command itself.
export function bare(command) {
  const m = /^(?:\/(?:usr\/)?bin\/)?(?:zsh|bash|sh) -l?c (?:(['"])([\s\S]*)\1|(\S+))$/.exec(String(command || '').trim());
  if (!m) return String(command || '');
  if (m[3]) return m[3];
  return m[1] === "'" ? m[2].replace(/'\\''/g, "'") : m[2].replace(/\\(["\\$`])/g, '$1');
}
const mcpOut = r => (r?.content || []).map(c => c?.text ?? '').join('') || text(r?.structuredContent);
const LIMITS = new Set(['usageLimitExceeded', 'sessionBudgetExceeded', 'apiKeySpendLimitExceeded', 'projectSpendLimitExceeded', 'organizationSpendLimitExceeded', 'gatewaySpendLimitExceeded']);

// h: { onThread(id), onText(delta), onTextEnd(), onTool(id, name, input), onToolDone(id, ok, out), approve(tool, input) -> { behavior, message }, onUsage(model, usage) }
// Resolves { ok, stopped, error, limit }.
export function turn(o, h) {
  const b = bin();
  let child, next = 1, buf = '', thread = o.thread || '', turnId = '', model = o.model || '', over = false, stopped = false, finish;
  const waiting = new Map(), items = new Map(), spoke = new Set();
  const done = new Promise(res => { finish = res; });
  const end = result => { if (over) return; over = true; try { child?.stdin.end(); } catch {} setTimeout(() => { try { child?.kill(); } catch {} }, 1500).unref(); finish({ stopped, ...result }); };
  if (!b) { end({ ok: false, error: 'Codex is not installed on this computer.' }); return { done, stop() {}, steer: () => false, pid: 0 }; }

  child = spawn(b, ['app-server'], { cwd: o.cwd, env: { ...process.env, ...o.env, PATH: o.path || toolPath(b) }, stdio: ['pipe', 'pipe', 'pipe'] });
  const send = msg => { try { child.stdin.write(JSON.stringify(msg) + '\n'); } catch {} };
  const ask = (method, params) => new Promise((res, rej) => { const id = next++; waiting.set(id, { res, rej }); send({ jsonrpc: '2.0', id, method, params }); });
  const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
  const refuse = (id, message) => send({ jsonrpc: '2.0', id, error: { code: -32601, message } });
  const allowed = async (tool, input) => { try { return (await h.approve(tool, input)).behavior === 'allow'; } catch { return false; } };

  const started = item => {
    if (items.has(item.id)) return;
    const row = item.type === 'commandExecution' ? ['Bash', { command: bare(item.command) }]
      : item.type === 'fileChange' ? ['Edit', { file_path: item.changes?.[0]?.path || '', files: (item.changes || []).map(c => c.path) }]
      : item.type === 'mcpToolCall' ? [`mcp__${item.server}__${item.tool}`, item.arguments || {}]
      : item.type === 'webSearch' ? ['WebSearch', { query: item.query || '' }] : null;
    if (!row) return;
    items.set(item.id, item); h.onTool(item.id, row[0], row[1]);
  };
  const completed = item => {
    if (item.type === 'agentMessage') { if (!spoke.has(item.id) && item.text) h.onText(item.text); h.onTextEnd(); return; }
    if (!items.has(item.id)) started(item);
    if (!items.has(item.id)) return;
    items.delete(item.id);
    const good = item.status === 'completed' && !item.error && (item.type !== 'commandExecution' || !item.exitCode);
    const out = item.type === 'commandExecution' ? `${item.aggregatedOutput || ''}\n[exit ${item.exitCode ?? '?'}]` : item.type === 'mcpToolCall' ? item.error?.message || mcpOut(item.result)
      : item.type === 'fileChange' ? (item.changes || []).map(c => `${c.kind?.type || c.kind || 'changed'} ${c.path}`).join('\n') : '';
    h.onToolDone(item.id, good, item.status === 'declined' ? 'Not allowed.' : out);
  };

  const requests = {
    'item/commandExecution/requestApproval': async p => ({ decision: await allowed('Bash', { command: bare(p.command || items.get(p.itemId)?.command), description: p.reason || '' }) ? 'accept' : 'decline' }),
    'item/fileChange/requestApproval': async p => {
      const files = (items.get(p.itemId)?.changes || []).map(c => c.path);
      for (const file of files.length ? files : [p.grantRoot || o.cwd]) if (!await allowed('Edit', { file_path: file })) return { decision: 'decline' };
      return { decision: 'accept' };
    },
    'item/permissions/requestApproval': async p => {
      const want = p.permissions || {}, files = [...(want.fileSystem?.write || []), ...(want.fileSystem?.read || [])].map(text);
      const ok = await allowed('Bash', { command: `# wider access${want.network?.enabled ? ', with the internet' : ''}${files.length ? `: ${files.join(' ')}` : ''}`, description: p.reason || 'Work outside its own folder' });
      return ok ? { permissions: want, scope: 'turn' } : { permissions: {} };
    },
    'mcpServer/elicitation/request': async p => {
      const meta = p._meta || {}, call = meta.codex_approval_kind === 'mcp_tool_call';
      if (!call) return { action: 'decline' };
      const item = [...items.values()].reverse().find(i => i.type === 'mcpToolCall');
      const server = p.serverName || item?.server || 'tool', tool = meta.tool_name || item?.tool || 'call';
      return { action: await allowed(`mcp__${server}__${tool}`, meta.tool_params || item?.arguments || {}) ? 'accept' : 'decline' };
    },
    'item/tool/requestUserInput': async () => ({ answers: {} }),
    execCommandApproval: async p => ({ decision: await allowed('Bash', { command: (p.command || []).join(' '), description: p.reason || '' }) ? 'approved' : 'denied' }),
    applyPatchApproval: async p => {
      for (const file of Object.keys(p.fileChanges || {})) if (!await allowed('Edit', { file_path: file })) return { decision: 'denied' };
      return { decision: 'approved' };
    },
  };

  const events = {
    'item/started': p => started(p.item),
    'item/completed': p => completed(p.item),
    'item/agentMessage/delta': p => { spoke.add(p.itemId); h.onText(p.delta || ''); },
    'thread/tokenUsage/updated': p => { const u = p.tokenUsage?.last; if (u) h.onUsage(model, { input_tokens: Math.max(0, (u.inputTokens || 0) - (u.cachedInputTokens || 0)), cache_read_input_tokens: u.cachedInputTokens || 0, output_tokens: u.outputTokens || 0 }); },
    'model/rerouted': p => { model = p.toModel || p.model || model; },
    'turn/started': p => { turnId = p.turn?.id || turnId; },
    'turn/completed': p => {
      const t = p.turn || {}, info = t.error?.codexErrorInfo;
      if (t.status === 'failed') return end({ ok: false, error: t.error?.message || 'Codex stopped with an error.', limit: LIMITS.has(info) });
      end({ ok: true, stopped: stopped || t.status === 'interrupted' });
    },
  };

  const onLine = line => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.id !== undefined && m.method) {
      const fn = requests[m.method];
      if (!fn) return refuse(m.id, 'Brok does not handle this request.');
      return fn(m.params || {}).then(r => reply(m.id, r), () => refuse(m.id, 'Brok could not answer.'));
    }
    if (m.id !== undefined) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.rej(new Error(m.error.message || 'Codex refused')) : w.res(m.result); return; }
    events[m.method]?.(m.params || {});
  };
  child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) onLine(line); } });
  let err = ''; child.stderr.on('data', d => { err = (err + d).slice(-2000); });
  child.on('error', e => end({ ok: false, error: `Codex could not start (${e.code || e.message}).` }));
  child.on('close', () => { for (const w of waiting.values()) w.rej(new Error('Codex closed')); end({ ok: stopped, error: stopped ? '' : `Codex stopped early. ${err.trim().split('\n').slice(-1)[0] || ''}`.trim() }); });

  (async () => {
    await ask('initialize', { clientInfo: { name: 'brok', title: 'Brok', version: o.version || '0' } });
    send({ jsonrpc: '2.0', method: 'initialized' });
    const setup = { cwd: o.cwd, approvalPolicy: 'on-request', developerInstructions: o.system || null, ...(o.model ? { model: o.model } : {}), config: { ...profile(o.hide), mcp_servers: servers(o.mcp, o.blocked) } };
    let got = null;
    if (thread) got = await ask('thread/resume', { threadId: thread, ...setup }).catch(() => null);
    if (!got) got = await ask('thread/start', setup);
    thread = got.thread?.id || thread; model = got.model || model;
    h.onThread(thread, !!o.thread && got.thread?.id === o.thread);
    const t = await ask('turn/start', { threadId: thread, input: [{ type: 'text', text: o.text }] });
    turnId = t.turn?.id || turnId;
  })().catch(e => end({ ok: false, error: /closed/.test(e.message) ? '' : `Codex: ${e.message}` }));

  return {
    done, get pid() { return child.pid; },
    stop() { stopped = true; if (thread && turnId) ask('turn/interrupt', { threadId: thread, turnId }).catch(() => {}); setTimeout(() => end({ ok: true }), 4000).unref(); },
    steer(more) { if (over || !thread || !turnId) return false; ask('turn/steer', { threadId: thread, expectedTurnId: turnId, input: [{ type: 'text', text: more }] }).catch(() => {}); return true; },
  };
}

let listed = { at: 0, v: [] };
export async function models() {
  if (listed.v.length && Date.now() - listed.at < 600_000) return listed.v;
  const b = bin(); if (!b) return [];
  const child = spawn(b, ['app-server'], { env: { ...process.env, PATH: toolPath(b) }, stdio: ['pipe', 'pipe', 'ignore'] });
  const found = await new Promise(res => {
    let buf = ''; const stop = setTimeout(() => res([]), 15_000);
    child.on('error', () => res([]));
    child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { let m; try { m = JSON.parse(buf.slice(0, i)); } catch {} buf = buf.slice(i + 1);
      if (m?.id === 1) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n' + JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'model/list', params: {} }) + '\n'); }
      if (m?.id === 2) { clearTimeout(stop); res((m.result?.data || []).filter(x => !x.hidden).map(x => ({ id: x.model || x.id, name: x.displayName || x.model || x.id, note: x.description || '', first: !!x.isDefault }))); } } });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'brok', title: 'Brok', version: '0' } } }) + '\n');
  });
  try { child.kill(); } catch {}
  if (found.length) listed = { at: Date.now(), v: found };
  return found;
}
