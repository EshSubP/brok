// Agent CLIs that speak the Agent Client Protocol over stdio. One process per turn, the session loaded again by its id.
// The CLI runs its own tools, so on a Mac it is started inside a sandbox that cannot read the off-limits files,
// and everything it asks permission for goes through Brok's approvals.
// To add a CLI, add an entry to CLIS. Nothing else in Brok names one.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import * as C from './config.mjs';
import * as P from './platform.mjs';
import { connect, CLOSED } from './jsonrpc.mjs';
import { toolPath, text, run, turnOf, noTurn } from './agentproc.mjs';
import { offLimits } from './offlimits.mjs';

const SANDBOX = '/usr/bin/sandbox-exec';
const CLIENT = { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'brok', title: 'Brok', version: '0' } };
const mcpId = name => name.replace(/[^\w-]/g, '_');
const pairs = o => Object.entries(o || {}).map(([name, value]) => ({ name, value: String(value) }));

// ---- the CLIs ----------------------------------------------------------------------------------------------------
// name, logo: for Settings.  bin(), args: how to start it in ACP mode.
// env(o): what it needs in its environment, where its own permission rules and instructions go if it has any.
// instructs: true when env() hands it Brok's instructions. Otherwise they lead the first message of a session.
// models(out): its model list, from the output of `<bin> models`.

const opencodeRules = (o, own) => {
  const rule = (action, resource, effect) => ({ action, resource, effect });
  return [
    ...['shell', 'edit', 'webfetch', 'external_directory'].map(a => rule(a, '*', 'ask')),
    ...Object.keys(o.mcp || {}).filter(n => n !== 'brok').map(n => rule(`${mcpId(n)}_*`, '*', 'ask')),
    ...[...offLimits(o.hide), ...own].flatMap(f => ['read', 'edit', 'external_directory'].flatMap(a => [rule(a, f, 'deny'), rule(a, `${f}/*`, 'deny')])),
    rule('brok_approve', '*', 'deny'),
    ...(o.blocked || []).filter(t => t.startsWith('mcp__')).map(t => rule(t.slice(5).replace('__', '_'), '*', 'deny')),
  ];
};
const OPENCODE_TOOLS = 'In this app your tools from other servers are reached through your execute tool. A tool these notes call mcp__brok__name is tools.brok.name(...) there.';

export const CLIS = {
  opencode: {
    name: 'opencode', logo: '', args: ['acp'], instructs: true,
    bin: () => process.env.BROK_OPENCODE || C.agents().opencode,
    env(o) {
      const notes = path.join(P.DATA, 'acp', `${o.id || 'bot'}.md`);
      try { fs.mkdirSync(path.dirname(notes), { recursive: true }); fs.writeFileSync(notes, `${o.system || ''}\n\n${OPENCODE_TOOLS}`); } catch {}
      const own = [path.join(os.homedir(), '.local/share/opencode/auth.json')];
      return { OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_CONFIG_CONTENT: JSON.stringify({ instructions: [notes], permissions: opencodeRules(o, own) }) };
    },
    models: out => out.split('\n').map(l => l.trim()).filter(l => /^[\w.-]+\/[\w.:@-]+$/.test(l)).map(id => ({ id, name: id, note: id.startsWith('ollama/') ? 'On this computer' : '' })),
  },
};

// ---- the sandbox -------------------------------------------------------------------------------------------------

const real = f => { try { return fs.realpathSync(f); } catch { try { return path.join(fs.realpathSync(path.dirname(f)), path.basename(f)); } catch { return f; } } };
export const jail = files => `(version 1)(allow default)${files.map(f => `(deny file-read* file-write* (subpath ${JSON.stringify(real(f))}))`).join('')}`;
export const guarded = () => process.platform === 'darwin' && fs.existsSync(SANDBOX);

function start(cli, b, o) {
  const opts = { cwd: o.cwd, env: { ...process.env, ...o.env, ...cli.env(o), PATH: o.path ? toolPath(b, o.path) : toolPath(b) }, stdio: ['pipe', 'pipe', 'pipe'] };
  return guarded() ? spawn(SANDBOX, ['-p', jail(offLimits(o.hide)), b, ...cli.args], opts) : spawn(b, cli.args, opts);
}

// ---- ACP's words, in Brok's --------------------------------------------------------------------------------------

export function servers(list, can = {}) {
  const out = [];
  for (const [name, s] of Object.entries(list || {})) {
    if (s.url && can.http) out.push({ type: 'http', name: mcpId(name), url: s.url, headers: pairs(s.headers) });
    else if (s.command) out.push({ name: mcpId(name), command: s.command, args: s.args || [], env: pairs(s.env) });
  }
  return out;
}

// A tool call as the tool name and input Brok shows and judges. `names` are the tool servers mounted for this turn.
export function toolOf(call, names = []) {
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
  return [name.split(/\s/)[0] || 'Tool', raw];
}

const said = call => (call.content || []).map(x => x?.content?.text ?? x?.text ?? (x?.type === 'diff' ? `changed ${x.path}` : '')).filter(Boolean).join('\n');
const outputOf = call => text(call.rawOutput?.output ?? call.rawOutput?.error) || said(call) || text(call.rawOutput);

// ---- one turn ----------------------------------------------------------------------------------------------------

// The options and hooks are the ones every harness takes. See harnesses.mjs.
function turn(cli, o, h) {
  const b = cli.bin(); if (!b) return noTurn(`${cli.name} is not installed on this computer.`);
  const t = turnOf(cli.name), calls = new Map(), told = new Set(), names = Object.keys(o.mcp || {}).map(mcpId);
  let session = '', loading = false;
  const allowed = async (tool, input) => { try { return (await h.approve(tool, input)).behavior === 'allow'; } catch { return false; } };

  // A call arrives in pieces: first a bare title, then its input, then its result.
  function merge(piece) {
    const call = { ...calls.get(piece.toolCallId), ...Object.fromEntries(Object.entries(piece).filter(([, v]) => v != null)) };
    calls.set(piece.toolCallId, call);
    return call;
  }
  function show(call) {
    if (told.has(call.toolCallId)) return;
    told.add(call.toolCallId); h.onTextEnd(); h.onTool(call.toolCallId, ...toolOf(call, names));
  }
  function update(piece) {
    const call = merge(piece), over = call.status === 'completed' || call.status === 'failed';
    if (over || call.status === 'in_progress') show(call);
    if (over) { h.onToolDone(call.toolCallId, call.status === 'completed', outputOf(call)); calls.delete(call.toolCallId); }
  }

  const requests = {
    'session/request_permission': async p => {
      const call = merge(p.toolCall || {}); show(call);
      const ok = await allowed(...toolOf(call, names)), pick = kinds => kinds.map(k => (p.options || []).find(x => x.kind === k)).find(Boolean);
      const option = ok ? pick(['allow_once', 'allow_always']) : pick(['reject_once', 'reject_always']);
      return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } };
    },
  };
  const events = {
    'session/update': p => {
      const u = p.update || {}; if (loading) return;
      if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') h.onText(u.content.text || '');
      else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') update(u);
    },
  };

  const rpc = connect(t.watch(start(cli, b, o)), { requests, events });
  (async () => {
    const can = (await rpc.ask('initialize', CLIENT)).agentCapabilities || {}, mcpServers = servers(o.mcp, can.mcpCapabilities);
    if (o.thread && can.loadSession) {
      loading = true;
      if (await rpc.ask('session/load', { sessionId: o.thread, cwd: o.cwd, mcpServers }).then(() => true, () => false)) session = o.thread;
      loading = false;
    }
    const fresh = !session;
    if (fresh) session = (await rpc.ask('session/new', { cwd: o.cwd, mcpServers })).sessionId;
    h.onThread(session);
    if (o.model) await rpc.ask('session/set_config_option', { sessionId: session, configId: 'model', value: o.model }).catch(() => rpc.ask('session/set_model', { sessionId: session, modelId: o.model }).catch(() => {}));
    const lead = fresh && o.system && !cli.instructs ? `${o.system}\n\n---\n\n` : '';
    const r = await rpc.ask('session/prompt', { sessionId: session, prompt: [{ type: 'text', text: lead + o.text }] });
    h.onTextEnd();
    const u = r.usage || r._meta?.usage; if (u) h.onUsage(o.model || '', { input_tokens: u.inputTokens || 0, cache_read_input_tokens: u.cachedReadTokens || 0, output_tokens: u.outputTokens || 0 });
    t.end(r.stopReason === 'refusal' ? { ok: false, error: `${cli.name} declined to answer.` } : { ok: true, stopped: t.stopped || r.stopReason === 'cancelled' });
  })().catch(e => t.end({ ok: false, error: e.message === CLOSED ? '' : `${cli.name}: ${e.message}` }));

  return {
    done: t.done, get pid() { return t.pid; }, steer: () => false,
    stop() { t.stopping(); if (session) rpc.tell('session/cancel', { sessionId: session }); },
  };
}

// ---- what Settings shows -----------------------------------------------------------------------------------------

const seen = new Map();
async function status(id, cli) {
  const b = cli.bin(); if (!b) return { installed: false, ready: false, version: '', note: '', problem: `${cli.name} is not installed on this computer`, fix: 'Install it', models: [] };
  const had = seen.get(id); if (had && Date.now() - had.at < 300_000) return had.v;
  const [ver, list] = await Promise.all([run(b, ['--version']), cli.models ? run(b, ['models'], 20_000) : { ok: false, out: '' }]);
  const v = { installed: true, ready: true, version: (ver.out.match(/\d+\.\d+\.\d+/) || [''])[0], note: 'Its own models', problem: '', fix: '', models: list.ok ? cli.models(list.out) : [] };
  seen.set(id, { at: Date.now(), v });
  return v;
}

export const harnesses = Object.fromEntries(Object.entries(CLIS).map(([id, cli]) => [id, { name: cli.name, logo: cli.logo, bin: cli.bin, status: () => status(id, cli), turn: (o, h) => turn(cli, o, h) }]));
