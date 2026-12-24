// Agent CLIs that speak the Agent Client Protocol over stdio. One process per turn; the session is loaded again by its id.
// The CLI runs its own tools, so on a Mac it is started inside a sandbox that cannot read Brok's keys or saved logins,
// and everything it asks permission for goes through Brok's approvals.
import { spawn, execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import * as C from './config.mjs';
import * as P from './platform.mjs';
import { hidden } from './codex.mjs';

const HOME = os.homedir();
const SANDBOX = '/usr/bin/sandbox-exec';
const real = f => { try { return fs.realpathSync(f); } catch { try { return path.join(fs.realpathSync(path.dirname(f)), path.basename(f)); } catch { return f; } } };
const mcpId = name => name.replace(/[^\w-]/g, '_');

export const CLIS = {
  opencode: {
    name: 'opencode', args: ['acp'], instructs: true, bin: () => process.env.BROK_OPENCODE || C.agents().opencode,
    own: [path.join(HOME, '.local/share/opencode/auth.json')],
    env(o) {
      const all = [...hidden(o.hide), ...this.own], rule = (action, resource, effect) => ({ action, resource, effect });
      const file = path.join(P.DATA, 'acp', `${o.id || 'bot'}.md`);
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${o.system || ''}\n\nIn this app your tools from other servers are reached through your execute tool. A tool these notes call mcp__brok__name is tools.brok.name(...) there.`); } catch {}
      return { OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_CONFIG_CONTENT: JSON.stringify({ instructions: o.system ? [file] : [], permissions: [
        ...['shell', 'edit', 'webfetch', 'external_directory'].map(a => rule(a, '*', 'ask')),
        ...Object.keys(o.mcp || {}).filter(n => n !== 'brok').map(n => rule(`${mcpId(n)}_*`, '*', 'ask')),
        ...all.flatMap(f => ['read', 'edit', 'external_directory'].flatMap(a => [rule(a, f, 'deny'), rule(a, `${f}/*`, 'deny')])),
        rule('brok_approve', '*', 'deny'),
        ...(o.blocked || []).filter(t => t.startsWith('mcp__')).map(t => rule(t.slice(5).replace('__', '_'), '*', 'deny')),
      ] }) };
    },
    models: out => out.split('\n').map(l => l.trim()).filter(l => /^[\w.-]+\/[\w.:@-]+$/.test(l)).map(id => ({ id, name: id, note: id.startsWith('ollama/') ? 'On this computer' : '' })),
  },
};
export const known = id => Object.hasOwn(CLIS, id);
export const bin = id => CLIS[id]?.bin() || null;

const toolPath = b => `${path.dirname(b)}:${process.env.PATH || '/usr/bin:/bin'}`;
const run = (id, args, ms = 20_000) => new Promise(res => {
  const b = bin(id); if (!b) return res({ ok: false, out: '' });
  execFile(b, args, { timeout: ms, env: { ...process.env, PATH: toolPath(b) } }, (e, out, err) => res({ ok: !e, out: String(out || '') + String(err || '') }));
});

const seen = new Map();
export async function status(id) {
  if (!bin(id)) return { installed: false, version: '', models: [] };
  const had = seen.get(id); if (had && Date.now() - had.at < 300_000) return had.v;
  const [ver, list] = await Promise.all([run(id, ['--version']), CLIS[id].models ? run(id, ['models']) : { ok: false, out: '' }]);
  const v = { installed: true, version: (ver.out.match(/\d+\.\d+\.\d+/) || [''])[0], models: list.ok ? CLIS[id].models(list.out) : [] };
  seen.set(id, { at: Date.now(), v });
  return v;
}
export const all = async () => Object.fromEntries(await Promise.all(Object.entries(CLIS).map(async ([id, c]) => [id, { name: c.name, ...await status(id) }])));

// Whole-process sandbox: reads and writes are open except for the files a Bot may never see.
const jail = files => `(version 1)(allow default)${files.map(f => `(deny file-read* file-write* (subpath ${JSON.stringify(real(f))}))`).join('')}`;
export const guarded = () => process.platform === 'darwin' && fs.existsSync(SANDBOX);

function servers(list, can = {}) {
  const out = [];
  for (const [name, s] of Object.entries(list || {})) {
    if (s.url && can.http) out.push({ type: 'http', name: mcpId(name), url: s.url, headers: Object.entries(s.headers || {}).map(([k, v]) => ({ name: k, value: String(v) })) });
    else if (s.command) out.push({ name: mcpId(name), command: s.command, args: s.args || [], env: Object.entries(s.env || {}).map(([k, v]) => ({ name: k, value: String(v) })) });
  }
  return out;
}

const text = v => typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
const shown = c => (c.content || []).map(x => x?.content?.text ?? x?.text ?? (x?.type === 'diff' ? `changed ${x.path}` : '')).filter(Boolean).join('\n');

// The CLI's own description of a tool call, as the tool name and input Brok's approvals understand.
function toolOf(call, names) {
  const raw = call.rawInput && typeof call.rawInput === 'object' ? call.rawInput : {}, at = call.locations?.[0]?.path || raw.filePath || raw.file_path || raw.path || '';
  const title = String(call.title || ''), name = String(call.name || title), server = names.find(n => name.startsWith(`${n}_`));
  if (server) return [`mcp__${server}__${name.slice(server.length + 1)}`, raw];
  const used = [...new Set([...String(raw.code || '').matchAll(/\btools\.([\w$]+)\.([\w$]+)\s*\(/g)].map(m => `mcp__${m[1]}__${m[2]}`))];
  if (name === 'execute' && used.length === 1 && names.includes(used[0].split('__')[1])) return [used[0], raw];
  if (call.kind === 'execute') return ['Bash', { command: raw.command || raw.cmd || title, description: raw.description || '' }];
  if (['edit', 'delete', 'move'].includes(call.kind)) return ['Edit', { file_path: at }];
  if (call.kind === 'read') return ['Read', { file_path: at || title }];
  if (call.kind === 'search') return ['Grep', { pattern: raw.pattern || raw.query || title, path: raw.path || '' }];
  if (call.kind === 'fetch') return raw.url ? ['WebFetch', { url: raw.url }] : ['WebSearch', { query: raw.query || title }];
  return [title.split(/\s/)[0] || 'Tool', raw];
}

// h: { onThread(id), onText(delta), onTextEnd(), onTool(id, name, input), onToolDone(id, ok, out), approve(tool, input) -> { behavior }, onUsage(model, usage) }
// Resolves { ok, stopped, error }.
export function turn(id, o, h) {
  const cli = CLIS[id], b = bin(id);
  let child, next = 1, buf = '', session = '', loading = false, over = false, stopped = false, finish;
  const waiting = new Map(), calls = new Map(), told = new Set(), names = Object.keys(o.mcp || {}).map(mcpId);
  const done = new Promise(res => { finish = res; });
  const end = result => { if (over) return; over = true; try { child?.stdin.end(); } catch {} setTimeout(() => { try { child?.kill(); } catch {} }, 1500).unref(); finish({ stopped, ...result }); };
  if (!cli || !b) { end({ ok: false, error: `${cli?.name || id} is not installed on this computer.` }); return { done, stop() {}, steer: () => false, pid: 0 }; }

  const env = { ...process.env, ...o.env, ...cli.env(o), PATH: o.path ? `${path.dirname(b)}:${o.path}` : toolPath(b) };
  const files = [...hidden(o.hide)];
  child = guarded() ? spawn(SANDBOX, ['-p', jail(files), b, ...cli.args], { cwd: o.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    : spawn(b, cli.args, { cwd: o.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const send = msg => { try { child.stdin.write(JSON.stringify(msg) + '\n'); } catch {} };
  const ask = (method, params) => new Promise((res, rej) => { const n = next++; waiting.set(n, { res, rej }); send({ jsonrpc: '2.0', id: n, method, params }); });
  const allowed = async (tool, input) => { try { return (await h.approve(tool, input)).behavior === 'allow'; } catch { return false; } };

  const merge = c => { const had = calls.get(c.toolCallId) || {}; const now = { ...had, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length && had))) }; calls.set(c.toolCallId, now); return now; };
  const tell = c => { if (told.has(c.toolCallId)) return; told.add(c.toolCallId); h.onTextEnd(); const [tool, input] = toolOf(c, names); h.onTool(c.toolCallId, tool, input); };
  const update = u => {
    const c = merge(u);
    if (c.status === 'completed' || c.status === 'failed') { tell(c); h.onToolDone(c.toolCallId, c.status === 'completed', text(c.rawOutput?.output ?? c.rawOutput?.error) || shown(c) || text(c.rawOutput)); calls.delete(c.toolCallId); }
    else if (c.status && c.status !== 'pending') tell(c);
  };

  const requests = {
    'session/request_permission': async p => {
      const c = merge(p.toolCall || {}); tell(c);
      const ok = await allowed(...toolOf(c, names)), pick = kinds => kinds.map(k => (p.options || []).find(x => x.kind === k)).find(Boolean);
      const opt = ok ? pick(['allow_once', 'allow_always']) : pick(['reject_once', 'reject_always']);
      return opt ? { outcome: { outcome: 'selected', optionId: opt.optionId } } : { outcome: { outcome: 'cancelled' } };
    },
  };
  const events = {
    'session/update': p => {
      if (loading) return;
      const u = p.update || {};
      if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') h.onText(u.content.text || '');
      else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') update(u);
    },
  };

  const onLine = line => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.id !== undefined && m.method) {
      const fn = requests[m.method];
      if (!fn) return send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Brok does not handle this request.' } });
      return fn(m.params || {}).then(r => send({ jsonrpc: '2.0', id: m.id, result: r }), () => send({ jsonrpc: '2.0', id: m.id, result: { outcome: { outcome: 'cancelled' } } }));
    }
    if (m.id !== undefined) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.rej(new Error(m.error.data?.message || m.error.message || 'refused')) : w.res(m.result || {}); return; }
    events[m.method]?.(m.params || {});
  };
  child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) onLine(line); } });
  let err = ''; child.stderr.on('data', d => { err = (err + d).slice(-2000); });
  child.on('error', e => end({ ok: false, error: `${cli.name} could not start (${e.code || e.message}).` }));
  child.on('close', () => { for (const w of waiting.values()) w.rej(new Error('closed')); end({ ok: stopped, error: stopped ? '' : `${cli.name} stopped early. ${err.trim().split('\n').slice(-1)[0] || ''}`.trim() }); });

  (async () => {
    const init = await ask('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'brok', title: 'Brok', version: o.version || '0' } });
    const can = init.agentCapabilities || {}, mcpServers = servers(o.mcp, can.mcpCapabilities);
    if (o.thread && can.loadSession) { loading = true; if (await ask('session/load', { sessionId: o.thread, cwd: o.cwd, mcpServers }).then(() => true, () => false)) session = o.thread; loading = false; }
    const fresh = !session;
    if (fresh) session = (await ask('session/new', { cwd: o.cwd, mcpServers })).sessionId;
    h.onThread(session, !fresh);
    if (o.model) await ask('session/set_config_option', { sessionId: session, configId: 'model', value: o.model }).catch(() => ask('session/set_model', { sessionId: session, modelId: o.model }).catch(() => {}));
    const lead = fresh && o.system && !cli.instructs ? `${o.system}\n\n---\n\n` : '';
    const r = await ask('session/prompt', { sessionId: session, prompt: [{ type: 'text', text: lead + o.text }] });
    h.onTextEnd();
    const u = r.usage || r._meta?.usage; if (u) h.onUsage(o.model || '', { input_tokens: u.inputTokens || 0, cache_read_input_tokens: u.cachedReadTokens || 0, output_tokens: u.outputTokens || 0 });
    end(r.stopReason === 'refusal' ? { ok: false, error: `${cli.name} declined to answer.` } : { ok: true, stopped: stopped || r.stopReason === 'cancelled' });
  })().catch(e => end({ ok: false, error: e.message === 'closed' ? '' : `${cli.name}: ${e.message}` }));

  return {
    done, get pid() { return child.pid; }, steer: () => false,
    stop() { stopped = true; if (session) send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: session } }); setTimeout(() => end({ ok: true }), 4000).unref(); },
  };
}
