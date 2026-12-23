// API-key mode: Brok's own agent loop for people without Claude Code. Any provider, any model the user picks.
// Speaks the OpenAI chat-completions format (OpenAI, OpenRouter, xAI, Google, Groq, DeepSeek, Ollama, custom)
// and Anthropic's Messages API natively. Tools: shell, files, web fetch, plus all Brok tools.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as C from './config.mjs';
import * as V from './vision.mjs';

export const PROVIDERS = {
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1' },
  anthropic: { name: 'Anthropic', base: 'https://api.anthropic.com/v1', anthropic: true },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1' },
  xai: { name: 'xAI', base: 'https://api.x.ai/v1' },
  google: { name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1' },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com/v1' },
  mistral: { name: 'Mistral', base: 'https://api.mistral.ai/v1' },
  ollama: { name: 'Ollama (local)', base: 'http://127.0.0.1:11434/v1', noKey: true },
  custom: { name: 'Custom (OpenAI-compatible)', base: '', noKey: true },
};
export const prov = (c = C.get()) => ({ ...PROVIDERS[c.apiProvider || 'openai'], base: (c.apiProvider === 'custom' ? c.apiBaseUrl : PROVIDERS[c.apiProvider || 'openai']?.base) || c.apiBaseUrl });
export const hdrs = (p, key) => p.anthropic ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : (key ? { authorization: `Bearer ${key}` } : {});

export async function listModels({ provider, key, baseUrl }) {
  const p = { ...PROVIDERS[provider], ...(provider === 'custom' ? { base: baseUrl } : {}) };
  const r = await fetch(p.base.replace(/\/$/, '') + '/models', { headers: hdrs(p, key) });
  if (!r.ok) throw new Error(`${p.name} said ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return (j.data ?? j.models ?? []).map(m => String(m.id ?? m.name).replace(/^models\//, '')).filter(Boolean).sort();
}

// ---- built-in tools -------------------------------------------------------------------------------------
const RUN_MS = Number(process.env.BROK_RUN_MS) || 10 * 60_000;
const run = (cmd, cwd, env) => new Promise(res => {
  const ch = spawn(fs.existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash', ['-lc', cmd], { cwd, env: { ...process.env, ...env }, detached: true }); let out = '';
  const killAll = signal => { try { process.kill(-ch.pid, signal); } catch {} };
  const onExit = () => killAll('SIGTERM');
  const finish = note => { clearTimeout(t); process.off('exit', onExit); res(`${out.slice(-20000)}\n[${note}]`); };
  process.once('exit', onExit);
  ch.stdout.on('data', d => out += d); ch.stderr.on('data', d => out += d);
  const t = setTimeout(() => {
    killAll('SIGTERM'); setTimeout(() => killAll('SIGKILL'), 3000);
    finish(`stopped after ${Math.round(RUN_MS / 60_000)} minutes because it was still running. Try a narrower command, for example leave out .git and build folders.`);
  }, RUN_MS);
  ch.on('error', e => finish(`could not start: ${e.message}`));
  ch.on('close', code => finish(`exit ${code}`));
});
const abs = (p, cwd) => path.isAbsolute(p) ? p : path.join(cwd, p.replace(/^~(?=\/)/, process.env.HOME));
const BUILTIN = [
  { name: 'Bash', description: `Run a shell command (${process.platform === 'darwin' ? 'zsh' : 'bash'}) on this ${process.platform === 'darwin' ? 'Mac' : 'computer'}. Returns stdout/stderr and exit code.`,
    inputSchema: { type: 'object', required: ['command'], properties: { command: { type: 'string' }, description: { type: 'string', description: 'What it does, in a few words' } } },
    run: (x, ctx) => run(x.command, ctx.cwd, ctx.env) },
  { name: 'Read', description: 'Read a text file.', inputSchema: { type: 'object', required: ['file_path'], properties: { file_path: { type: 'string' } } },
    run: (x, ctx) => fs.readFileSync(abs(x.file_path, ctx.cwd), 'utf8').slice(0, 100000) },
  { name: 'Write', description: 'Create or overwrite a file.', inputSchema: { type: 'object', required: ['file_path', 'content'], properties: { file_path: { type: 'string' }, content: { type: 'string' } } },
    run: (x, ctx) => { const f = abs(x.file_path, ctx.cwd); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, x.content); return 'Wrote ' + f; } },
  { name: 'Edit', description: 'Replace an exact string in a file.', inputSchema: { type: 'object', required: ['file_path', 'old_string', 'new_string'], properties: { file_path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' } } },
    run: (x, ctx) => { const f = abs(x.file_path, ctx.cwd); const s = fs.readFileSync(f, 'utf8'); if (!s.includes(x.old_string)) throw new Error('old_string not found'); fs.writeFileSync(f, s.replace(x.old_string, x.new_string)); return 'Edited ' + f; } },
  { name: 'WebFetch', description: 'Fetch a web page or API URL (GET) and return its text.', inputSchema: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } },
    run: async x => { const r = await fetch(x.url, { headers: { 'user-agent': 'Mozilla/5.0 Brok' } }); const t = await r.text(); return `[${r.status}]\n` + t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 30000); } },
];

// One-shot completion (used by the auto-review safety check in API mode).
export async function complete(prompt) {
  const c = C.get(), p = prov(c);
  if (p.anthropic) {
    const r = await fetch(p.base + '/messages', { method: 'POST', headers: { ...hdrs(p, c.apiKey), 'content-type': 'application/json' },
      body: JSON.stringify({ model: c.apiModel, max_tokens: 400, messages: [{ role: 'user', content: prompt }] }) });
    const j = await r.json(); return (j.content ?? []).map(b => b.text ?? '').join('');
  }
  const r = await fetch(p.base + '/chat/completions', { method: 'POST', headers: { ...hdrs(p, c.apiKey), 'content-type': 'application/json' },
    body: JSON.stringify({ model: c.apiModel, messages: [{ role: 'user', content: prompt }] }) });
  const j = await r.json(); return j.choices?.[0]?.message?.content ?? '';
}

// ---- the loop ---------------------------------------------------------------------------------------------
// hooks: { system, history (array, mutated), cwd, env, onText(delta), onTextEnd(), onTool(name,input)->handle, onToolDone(handle,ok,out),
//          approve(tool,input)->{behavior}, brokTools, callBrok(name,args), signal }
const CUT = 'This step was interrupted (Brok restarted or the step was stopped) and has no result.';
export function heal(history) {
  for (let i = 0; i < history.length; i++) {
    const m = history[i];
    if (m.role !== 'assistant') continue;
    if (Array.isArray(m.content)) {
      const ids = m.content.filter(b => b?.type === 'tool_use').map(b => b.id);
      if (!ids.length) continue;
      const isResult = b => b?.type === 'tool_result';
      const found = new Map(), rest = [];
      let end = i + 1;
      while (history[end]?.role === 'user' && Array.isArray(history[end].content) && history[end].content.some(isResult)) {
        for (const b of history[end].content) {
          if (!isResult(b)) rest.push(b);
          else if (ids.includes(b.tool_use_id) && (!found.has(b.tool_use_id) || found.get(b.tool_use_id).content === CUT)) found.set(b.tool_use_id, b);
        }
        end++;
      }
      const results = ids.map(id => found.get(id) || { type: 'tool_result', tool_use_id: id, content: CUT, is_error: true });
      history.splice(i + 1, end - i - 1, { role: 'user', content: [...results, ...rest] });
    } else if (m.tool_calls?.length) {
      let j = i + 1;
      const have = new Set();
      while (history[j]?.role === 'tool') have.add(history[j++].tool_call_id);
      const missing = m.tool_calls.filter(t => !have.has(t.id)).map(t => ({ role: 'tool', tool_call_id: t.id, content: CUT }));
      if (missing.length) history.splice(j, 0, ...missing);
    }
  }
  return history;
}

export const CLAUDE = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' };
export const canChoose = () => !!prov(C.get()).anthropic;
const ownThoughts = b => b.type === 'thinking' || b.type === 'redacted_thinking';
function forgetThoughts(history) {
  for (const m of history) if (m.role === 'assistant' && Array.isArray(m.content) && m.content.some(ownThoughts)) m.content = m.content.filter(b => !ownThoughts(b));
  for (let i = history.length - 1; i >= 0; i--) if (history[i].role === 'assistant' && Array.isArray(history[i].content) && !history[i].content.length) history.splice(i, 1);
}

export async function turn(userText, h) {
  const c = { ...C.get(), ...h.brain }, p = prov(c);
  if (/-(opus|sonnet)-5-6$/.test(c.apiModel)) h.request = { max_tokens: 32000, output_config: { effort: 'low' } };
  h.keepThoughts = true;
  if (!c.apiModel || (!c.apiKey && !p.noKey)) throw new Error('Pick a provider, paste a key and choose a model in Brok setup.');
  const tools = [...BUILTIN, ...h.brokTools.map(t => ({ ...t, name: 'brok_' + t.name, brok: true }))];
  forgetThoughts(h.history); heal(h.history);
  const pics = V.attachedImages(userText);
  h.history.push({ role: 'user', content: pics.length ? [{ type: 'text', text: userText }, ...pics.map(p.anthropic ? V.anthropicImage : V.openaiImage)] : userText });
  try { return await loop(p, c, h, tools); } finally { V.stripImages(h.history); forgetThoughts(h.history); }
}

export function step(h, tools) {
  const c = { ...C.get(), ...h.brain, ...(h.model ? { apiModel: h.model } : {}) }, p = prov(c);
  return p.anthropic ? stepAnthropic(p, c, h, tools) : stepOpenAI(p, c, h, tools);
}

async function loop(p, c, h, tools) {
  for (let step = 0; step < 60 && !h.signal.aborted; step++) {
    const { text, calls } = p.anthropic ? await stepAnthropic(p, c, h, tools) : await stepOpenAI(p, c, h, tools);
    if (!calls.length) return text;
    let answers = null;
    for (const call of calls) {
      const t = tools.find(t => t.name === call.name); let out, ok = true;
      const handle = h.onTool(t?.brok ? call.name.slice(5) : call.name, call.args);
      try {
        if (!t) throw new Error('No such tool');
        if (!t.brok) { const d = await h.approve(call.name, call.args); if (d.behavior !== 'allow') throw new Error(d.message || 'Denied'); }
        out = t.brok ? await h.callBrok(call.name.slice(5), call.args) : String(await t.run(call.args, h));
      } catch (e) { ok = false; out = 'Error: ' + e.message; }
      const { text: said, files } = V.splitImages(out);
      h.onToolDone(handle, ok, said || out);
      const body = (said || 'Done.').slice(0, 30000);
      if (p.anthropic) {
        if (!answers) h.history.push(answers = { role: 'user', content: [] });
        answers.content.push({ type: 'tool_result', tool_use_id: call.id, content: files.length ? [{ type: 'text', text: body }, ...files.map(V.anthropicImage)] : body, is_error: !ok });
      } else h.history.push({ role: 'tool', tool_call_id: call.id, content: body + (files.length ? '\n(Images are not supported for this provider.)' : '') });
    }
  }
}

async function* sse(res) {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line.startsWith('data:')) { const d = line.slice(5).trim(); if (d && d !== '[DONE]') try { yield JSON.parse(d); } catch {} } }
  }
}

async function stepOpenAI(p, c, h, tools) {
  const res = await fetch(p.base + '/chat/completions', { method: 'POST', signal: h.signal, headers: { ...hdrs(p, c.apiKey), 'content-type': 'application/json' },
    body: JSON.stringify({ model: c.apiModel, stream: true, messages: [{ role: 'system', content: h.system }, ...h.history],
      tools: tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })) }) });
  if (!res.ok) throw new Error(`${p.name} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  let text = ''; const calls = [];
  for await (const ev of sse(res)) {
    const d = ev.choices?.[0]?.delta; if (!d) continue;
    if (d.content) { text += d.content; h.onText(d.content); }
    for (const tc of d.tool_calls ?? []) {
      const i = tc.index ?? 0; calls[i] ??= { id: tc.id, name: '', argText: '' };
      if (tc.id) calls[i].id = tc.id; if (tc.function?.name) calls[i].name += tc.function.name; if (tc.function?.arguments) calls[i].argText += tc.function.arguments;
    }
  }
  h.onTextEnd();
  const list = calls.filter(Boolean).map(x => ({ id: x.id || 'call_' + Math.random().toString(36).slice(2), name: x.name, args: safeJson(x.argText) }));
  h.history.push({ role: 'assistant', content: text || null, ...(list.length ? { tool_calls: list.map(x => ({ id: x.id, type: 'function', function: { name: x.name, arguments: JSON.stringify(x.args) } })) } : {}) });
  return { text, calls: list };
}

const BUSY = new Set([404, 429, 500, 503, 529]);
const fallbackFor = m => /haiku/.test(m) ? 'claude-sonnet-5-5' : /^claude-/.test(m) ? 'claude-haiku-5-5' : '';
async function stepAnthropic(p, c, h, tools) {
  const ask = (model, extra = h.request) => fetch(p.base + '/messages', { method: 'POST', signal: h.signal, headers: { ...hdrs(p, c.apiKey), 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 8192, stream: true, ...(extra || {}), system: h.system, messages: h.history,
      tools: tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema })) }) });
  let res = await ask(c.apiModel);
  const other = fallbackFor(c.apiModel);
  if (!res.ok && BUSY.has(res.status) && other && !h.signal?.aborted) {
    const why = (await res.text()).slice(0, 300);
    if (res.status !== 404 || /model/i.test(why)) { console.log(`model ${c.apiModel} ${res.status}, answering on ${other}`); c = { ...c, apiModel: other }; res = await ask(other, h.keepThoughts ? null : h.request); }
    else throw new Error(`Anthropic ${res.status}: ${why}`);
  }
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
  let text = '', refused = false; const blocks = [];
  for await (const ev of sse(res)) {
    if (ev.type === 'message_start') h.onUsage?.(ev.message?.model || c.apiModel, ev.message?.usage || {});
    if (ev.type === 'message_delta' && ev.usage) h.onUsage?.(c.apiModel, { output_tokens: ev.usage.output_tokens || 0 });
    if (ev.type === 'message_delta' && ev.delta?.stop_reason === 'refusal') refused = true;
    if (ev.type === 'content_block_start') blocks[ev.index] = { ...ev.content_block, json: '' };
    if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { text += ev.delta.text; blocks[ev.index].text = (blocks[ev.index].text || '') + ev.delta.text; h.onText(ev.delta.text); }
    if (ev.type === 'content_block_delta' && ev.delta.type === 'thinking_delta') blocks[ev.index].thinking = (blocks[ev.index].thinking || '') + ev.delta.thinking;
    if (ev.type === 'content_block_delta' && ev.delta.type === 'signature_delta') blocks[ev.index].signature = (blocks[ev.index].signature || '') + ev.delta.signature;
    if (ev.type === 'content_block_delta' && ev.delta.type === 'input_json_delta') blocks[ev.index].json += ev.delta.partial_json;
  }
  h.onTextEnd();
  if (refused) throw new Error('The model declined this one. Try another model from the menu next to the microphone, or ask in a different way.');
  const content = blocks.filter(b => b && (h.keepThoughts || !ownThoughts(b))).map(b => ownThoughts(b) ? (({ json, ...rest }) => rest)(b) : b.type === 'tool_use' ? { type: 'tool_use', id: b.id, name: b.name, input: safeJson(b.json) } : { type: 'text', text: b.text || '' }).filter(b => b.type !== 'text' || b.text);
  h.history.push({ role: 'assistant', content });
  return { text, calls: content.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, args: b.input })) };
}
const safeJson = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
