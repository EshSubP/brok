// Codex, driven through `codex app-server`: one process per turn, the thread picked up again by its id.
// The Bot's commands run in Codex's own sandbox. Anything beyond it comes back as a request Brok answers.
import { spawn } from 'node:child_process';
import * as C from './config.mjs';
import { connect, CLOSED } from './jsonrpc.mjs';
import { toolPath, text, run, turnOf, noTurn } from './agentproc.mjs';
import { offLimits } from './offlimits.mjs';

const NAME = 'Codex';
const CLIENT = { clientInfo: { name: 'brok', title: 'Brok', version: '0' } };
const LIMITS = new Set(['usageLimitExceeded', 'sessionBudgetExceeded', 'apiKeySpendLimitExceeded', 'projectSpendLimitExceeded', 'organizationSpendLimitExceeded', 'gatewaySpendLimitExceeded']);

const bin = () => process.env.BROK_CODEX || C.agents().codex;
const serve = (b, o = {}) => spawn(b, ['app-server'], { cwd: o.cwd, env: { ...process.env, ...o.env, PATH: o.path ? toolPath(b, o.path) : toolPath(b) }, stdio: ['pipe', 'pipe', 'pipe'] });

// ---- what Codex is told before a turn ----------------------------------------------------------------------------

// Reads are open except for the off-limits files. Writes stay in the Bot's folder and the temp folders.
export const profile = hide => ({ default_permissions: 'brok', permissions: { brok: { extends: ':workspace', filesystem: { ':root': 'read', ...Object.fromEntries(offLimits(hide).map(f => [f, 'deny'])) } } } });

// Brok's list of tool servers, in Codex's shape. Brok's own tools run without asking; every other server asks first.
export function servers(list, blocked = []) {
  const out = {};
  for (const [name, s] of Object.entries(list || {})) {
    const id = name.replace(/[^\w-]/g, '_'), off = blocked.filter(t => t.startsWith(`mcp__${name}__`)).map(t => t.slice(name.length + 7));
    if (s.url) out[id] = { url: s.url, ...(s.headers ? { http_headers: s.headers } : {}) };
    else if (s.command) out[id] = { command: s.command, args: s.args || [], ...(s.env ? { env: s.env } : {}) };
    else continue;
    Object.assign(out[id], name === 'brok' ? { default_tools_approval_mode: 'approve', disabled_tools: ['approve', ...off], tool_timeout_sec: 86_400 }
      : { default_tools_approval_mode: 'prompt', ...(off.length ? { disabled_tools: off } : {}) });
  }
  return out;
}

// ---- Codex's words, in Brok's ------------------------------------------------------------------------------------

// Codex wraps each command as `/bin/zsh -lc '…'`. Approvals, rules and the chat need the command itself.
export function bare(command) {
  const m = /^(?:\/(?:usr\/)?bin\/)?(?:zsh|bash|sh) -l?c (?:(['"])([\s\S]*)\1|(\S+))$/.exec(String(command || '').trim());
  if (!m) return String(command || '');
  if (m[3]) return m[3];
  return m[1] === "'" ? m[2].replace(/'\\''/g, "'") : m[2].replace(/\\(["\\$`])/g, '$1');
}

// A Codex item as the tool name and input Brok shows and judges, or null for items that are not tool calls.
export function toolOf(item) {
  if (item.type === 'commandExecution') return ['Bash', { command: bare(item.command) }];
  if (item.type === 'fileChange') return ['Edit', { file_path: item.changes?.[0]?.path || '', files: (item.changes || []).map(c => c.path) }];
  if (item.type === 'mcpToolCall') return [`mcp__${item.server}__${item.tool}`, item.arguments || {}];
  if (item.type === 'webSearch') return ['WebSearch', { query: item.query || '' }];
  return null;
}

export function outcome(item) {
  const ok = item.status === 'completed' && !item.error && (item.type !== 'commandExecution' || !item.exitCode);
  if (item.status === 'declined') return [ok, 'Not allowed.'];
  if (item.type === 'commandExecution') return [ok, `${item.aggregatedOutput || ''}\n[exit ${item.exitCode ?? '?'}]`];
  if (item.type === 'mcpToolCall') return [ok, item.error?.message || (item.result?.content || []).map(c => c?.text ?? '').join('') || text(item.result?.structuredContent)];
  if (item.type === 'fileChange') return [ok, (item.changes || []).map(c => `${c.kind?.type || c.kind || 'changed'} ${c.path}`).join('\n')];
  return [ok, ''];
}

// ---- one turn ----------------------------------------------------------------------------------------------------

// The options and hooks are the ones every harness takes. See harnesses.mjs.
function turn(o, h) {
  const b = bin(); if (!b) return noTurn(`${NAME} is not installed on this computer.`);
  const t = turnOf(NAME), items = new Map(), spoke = new Set();
  let thread = o.thread || '', turnId = '', model = o.model || '';
  const allowed = async (tool, input) => { try { return (await h.approve(tool, input)).behavior === 'allow'; } catch { return false; } };
  const each = async (files, ok, no) => { for (const file of files) if (!await allowed('Edit', { file_path: file })) return no; return ok; };

  function started(item) {
    const tool = !items.has(item.id) && toolOf(item); if (!tool) return;
    items.set(item.id, item); h.onTool(item.id, ...tool);
  }
  function completed(item) {
    if (item.type === 'agentMessage') { if (!spoke.has(item.id) && item.text) h.onText(item.text); return h.onTextEnd(); }
    started(item);
    if (items.delete(item.id)) h.onToolDone(item.id, ...outcome(item));
  }

  const requests = {
    'item/commandExecution/requestApproval': async p => ({ decision: await allowed('Bash', { command: bare(p.command || items.get(p.itemId)?.command), description: p.reason || '' }) ? 'accept' : 'decline' }),
    'item/fileChange/requestApproval': async p => { const files = (items.get(p.itemId)?.changes || []).map(c => c.path); return { decision: await each(files.length ? files : [p.grantRoot || o.cwd], 'accept', 'decline') }; },
    'item/permissions/requestApproval': async p => {
      const want = p.permissions || {}, files = [...(want.fileSystem?.write || []), ...(want.fileSystem?.read || [])].map(text);
      const ok = await allowed('Bash', { command: `# wider access${want.network?.enabled ? ', with the internet' : ''}${files.length ? `: ${files.join(' ')}` : ''}`, description: p.reason || 'Work outside its own folder' });
      return ok ? { permissions: want, scope: 'turn' } : { permissions: {} };
    },
    'mcpServer/elicitation/request': async p => {
      const meta = p._meta || {}; if (meta.codex_approval_kind !== 'mcp_tool_call') return { action: 'decline' };
      const item = [...items.values()].reverse().find(i => i.type === 'mcpToolCall');
      const ok = await allowed(`mcp__${p.serverName || item?.server || 'tool'}__${meta.tool_name || item?.tool || 'call'}`, meta.tool_params || item?.arguments || {});
      return { action: ok ? 'accept' : 'decline' };
    },
    'item/tool/requestUserInput': async () => ({ answers: {} }),
    execCommandApproval: async p => ({ decision: await allowed('Bash', { command: (p.command || []).join(' '), description: p.reason || '' }) ? 'approved' : 'denied' }),
    applyPatchApproval: async p => ({ decision: await each(Object.keys(p.fileChanges || {}), 'approved', 'denied') }),
  };
  const events = {
    'item/started': p => started(p.item),
    'item/completed': p => completed(p.item),
    'item/agentMessage/delta': p => { spoke.add(p.itemId); h.onText(p.delta || ''); },
    'thread/tokenUsage/updated': p => { const u = p.tokenUsage?.last; if (u) h.onUsage(model, { input_tokens: Math.max(0, (u.inputTokens || 0) - (u.cachedInputTokens || 0)), cache_read_input_tokens: u.cachedInputTokens || 0, output_tokens: u.outputTokens || 0 }); },
    'model/rerouted': p => { model = p.toModel || p.model || model; },
    'turn/started': p => { turnId = p.turn?.id || turnId; },
    'turn/completed': p => {
      const done = p.turn || {};
      if (done.status === 'failed') return t.end({ ok: false, error: done.error?.message || `${NAME} stopped with an error.`, limit: LIMITS.has(done.error?.codexErrorInfo) });
      t.end({ ok: true, stopped: t.stopped || done.status === 'interrupted' });
    },
  };

  const rpc = connect(t.watch(serve(b, o)), { requests, events });
  (async () => {
    await rpc.ask('initialize', CLIENT);
    rpc.tell('initialized');
    const setup = { cwd: o.cwd, approvalPolicy: 'on-request', developerInstructions: o.system || null, ...(o.model ? { model: o.model } : {}), config: { ...profile(o.hide), mcp_servers: servers(o.mcp, o.blocked) } };
    const got = (thread && await rpc.ask('thread/resume', { threadId: thread, ...setup }).catch(() => null)) || await rpc.ask('thread/start', setup);
    thread = got.thread?.id || thread; model = got.model || model;
    h.onThread(thread);
    turnId = (await rpc.ask('turn/start', { threadId: thread, input: [{ type: 'text', text: o.text }] })).turn?.id || turnId;
  })().catch(e => t.end({ ok: false, error: e.message === CLOSED ? '' : `${NAME}: ${e.message}` }));

  return {
    done: t.done, get pid() { return t.pid; },
    stop() { t.stopping(); if (thread && turnId) rpc.ask('turn/interrupt', { threadId: thread, turnId }).catch(() => {}); },
    steer(more) { if (t.over || !thread || !turnId) return false; rpc.ask('turn/steer', { threadId: thread, expectedTurnId: turnId, input: [{ type: 'text', text: more }] }).catch(() => {}); return true; },
  };
}

// ---- what Settings shows -----------------------------------------------------------------------------------------

async function models(b) {
  const child = serve(b), rpc = connect(child);
  child.on('error', () => {});
  const list = (async () => { await rpc.ask('initialize', CLIENT); rpc.tell('initialized'); return (await rpc.ask('model/list', {})).data || []; })();
  const found = await Promise.race([list, new Promise(res => setTimeout(() => res([]), 15_000).unref())]).catch(() => []);
  try { child.kill(); } catch {}
  return found.filter(m => !m.hidden).map(m => ({ id: m.model || m.id, name: m.displayName || m.model || m.id, note: m.description || '' }));
}

let seen = { at: 0, v: null };
async function status(fresh = false) {
  const b = bin(); if (!b) return { installed: false, ready: false, version: '', note: '', problem: `${NAME} is not installed on this computer`, fix: 'Install it', models: [] };
  if (!fresh && seen.v && Date.now() - seen.at < 60_000) return seen.v;
  const [ver, login] = await Promise.all([run(b, ['--version']), run(b, ['login', 'status'])]);
  const ready = login.ok && /logged in/i.test(login.out), how = /chatgpt/i.test(login.out) ? 'ChatGPT plan' : /api key/i.test(login.out) ? 'API key' : 'Signed in';
  const list = !ready ? [] : seen.v?.models.length ? seen.v.models : await models(b);
  seen = { at: Date.now(), v: { installed: true, ready, version: (ver.out.match(/\d+\.\d+\.\d+/) || [''])[0], note: ready ? how : 'Not signed in',
    problem: ready ? '' : `${NAME} is not signed in`, fix: ready ? '' : 'Run codex login in a terminal', models: list } };
  return seen.v;
}

export const harness = { name: NAME, logo: 'OpenAI', bin, status, turn };
