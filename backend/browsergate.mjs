// Stands between a Bot and agent-browser's MCP server, as the Bot's own `browser` MCP server.
// Run as its own process: node browsergate.mjs <agent-browser> [its arguments]
//
// Every message passes through as it is, except that the gate
//   hides the tools a Bot has no use for, and answers a call to one itself
//   hides the arguments that would let a Bot leave its own browser, and drops them from a call. BROWSERGATE_LOCKED
//   names more of them, for a browser where they mean nothing
//   drops structuredContent from results. Claude Code gives the model that copy in place of the text, and it is
//   about twice the size of the same page as text
//   keeps a call waiting while Brok itself has the Bot's browser open, which the file BROWSERGATE_HOLD says
//   cuts a result longer than BROWSERGATE_MAX_CHARS, and says so, so one huge page cannot fill the Bot's memory.
// It imports nothing of Brok's, so starting it reads no settings and opens no data.
import fs from 'node:fs';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Saved flows replay recorded steps without the Bot looking at the page, and the profile list is about the gate's own choice.
export const HIDDEN = new Set(['agent_browser_tools_profiles', 'agent_browser_flow_list', 'agent_browser_flow_run', 'agent_browser_flow_steps', 'agent_browser_flow_save']);
// By argument name, in whichever tool it appears. session, restore and capture choose or record another browser's
// state, and all closes every Bot's browser; extraArgs passes flags straight to the command; path and screenshotDir
// write a file anywhere on this computer; the rest change how the browser is launched, which Brok decides.
export const LOCKED = new Set(['session', 'all', 'extraArgs', 'capture', 'restore', 'allowedDomains', 'webgpu', 'webmcp', 'path', 'screenshotDir']);

function unlocked(schema, locked) {
  if (!schema?.properties) return schema;
  const properties = Object.fromEntries(Object.entries(schema.properties).filter(([k]) => !locked.has(k)));
  return { ...schema, properties, ...(schema.required ? { required: schema.required.filter(k => !locked.has(k)) } : {}) };
}
export const shownTools = (tools, locked = LOCKED) => tools.filter(t => !HIDDEN.has(t.name)).map(t => ({ ...t, inputSchema: unlocked(t.inputSchema, locked) }));
export const cleanArgs = (args, locked = LOCKED) => Object.fromEntries(Object.entries(args || {}).filter(([k]) => !locked.has(k)));
// The text is what the Bot reads. A result that has none keeps its structured copy, as text.
export function shapeResult(result) {
  if (!result || !('structuredContent' in result)) return result;
  const { structuredContent, ...rest } = result;
  const said = (rest.content || []).some(c => c.type !== 'text' || c.text);
  return said ? rest : { ...rest, content: [{ type: 'text', text: JSON.stringify(structuredContent) }] };
}

// Whole lines up to max characters in all, then a line saying how much was left out and how to ask for less.
const CUT = left => `(cut here, ${left} more characters. Ask for a part instead: selector or depth on agent_browser_snapshot, filter or outline on agent_browser_read.)`;
export function capped(result, max) {
  if (!max || !Array.isArray(result?.content)) return result;
  let room = max;
  const content = result.content.map(c => {
    if (c.type !== 'text' || typeof c.text !== 'string') return c;
    if (c.text.length <= room) { room -= c.text.length; return c; }
    const end = c.text.lastIndexOf('\n', room), kept = c.text.slice(0, end > 0 ? end : room);
    room = 0;
    return { ...c, text: `${kept}\n${CUT(c.text.length - kept.length)}` };
  });
  return { ...result, content };
}

// A look at a page is over well within this, so an older file was left behind by a Brok that stopped halfway.
const HOLD_MS = 90_000;
const held = file => { try { return Date.now() - fs.statSync(file).mtimeMs < HOLD_MS; } catch { return false; } };
export async function released(file) { while (file && held(file)) await new Promise(r => setTimeout(r, 100)); }

const parse = line => { try { const m = JSON.parse(line); return m && typeof m === 'object' ? m : null; } catch { return null; } };

// One gate per connection. Each side's lines go in, and what comes out is either the line to pass on or, from the
// Bot's side, an answer to give straight back.
export function makeGate({ maxChars = 0, locked = [] } = {}) {
  const asked = new Map(), lock = new Set([...LOCKED, ...locked]);
  return {
    fromBot(line) {
      const m = parse(line);
      if (!m?.method || m.id === undefined) return { forward: line };
      if (m.method === 'tools/call' && HIDDEN.has(m.params?.name))
        return { answer: JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: `${m.params.name} is not one of your browser tools.` }] } }) };
      asked.set(m.id, m.method);
      if (m.method !== 'tools/call') return { forward: line };
      return { drives: true, forward: JSON.stringify({ ...m, params: { ...m.params, arguments: cleanArgs(m.params?.arguments, lock) } }) };
    },
    fromEngine(line) {
      const m = parse(line);
      if (!m || m.id === undefined || m.method || !asked.has(m.id)) return line;
      const method = asked.get(m.id); asked.delete(m.id);
      if (!m.result) return line;
      if (method === 'tools/list' && Array.isArray(m.result.tools)) return JSON.stringify({ ...m, result: { ...m.result, tools: shownTools(m.result.tools, lock) } });
      return method === 'tools/call' ? JSON.stringify({ ...m, result: capped(shapeResult(m.result), maxChars) }) : line;
    },
  };
}

const real = f => { try { return fs.realpathSync(f); } catch { return f; } };
if (process.argv[1] && real(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [bin, ...args] = process.argv.slice(2);
  const engine = spawn(bin, args, { stdio: ['pipe', 'pipe', 'inherit'] }), gate = makeGate({ maxChars: Number(process.env.BROWSERGATE_MAX_CHARS) || 0, locked: (process.env.BROWSERGATE_LOCKED || '').split(',').filter(Boolean) });
  const out = line => process.stdout.write(line + '\n');
  engine.on('error', () => process.exit(1)).on('exit', code => process.exit(code ?? 0));
  engine.stdin.on('error', () => {});
  let before = Promise.resolve();
  const pass = async line => { const r = gate.fromBot(line); if (r.answer) return out(r.answer); if (r.drives) await released(process.env.BROWSERGATE_HOLD); engine.stdin.write(r.forward + '\n'); };
  readline.createInterface({ input: process.stdin }).on('line', line => { before = before.then(() => pass(line)); }).on('close', () => engine.kill());
  readline.createInterface({ input: engine.stdout }).on('line', line => out(gate.fromEngine(line)));
}
