#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import * as P from './platform.mjs';

const HOOK = process.env.BROK_GATEWAY || 'http://127.0.0.1:8800';
const KEY_FILE = process.env.BROK_KEY_FILE || path.join(P.DATA, 'team.key');
const key = () => process.env.BROK_KEY || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8').trim() : '');

async function gw(method, p, body) {
  const k = key(); if (!k) throw new Error('No Brok team key. Make one in Brok, Settings, Apps.');
  const r = await fetch(HOOK + p, { method, headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    .catch(() => { throw new Error('Brok is not running on this Mac.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 202) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
const enc = encodeURIComponent;
const str = d => ({ type: 'string', description: d });
const TOOLS = [
  { name: 'list_bots', description: "List the Bots on the user's Brok team: name, job, whether each is working or paused, and which one leads.", inputSchema: { type: 'object', properties: {} },
    run: async () => (await gw('GET', '/bots')).bots.map(b => `${b.name}${b.main ? ' (team lead)' : ''}${b.room ? ' (group room)' : ''}${b.busy ? ' [working]' : ''}${b.paused ? ' [paused]' : ''}${b.purpose ? `: ${b.purpose}` : ''}`).join('\n') },
  { name: 'send_to_bot', description: 'Give a Bot a message or a job. By default waits for its reply (up to the timeout) and returns it. The message shows in the Bot\'s chat in Brok. Use the team lead to have work routed to the right Bot.',
    inputSchema: { type: 'object', required: ['bot', 'message'], properties: { bot: str('Bot name or id'), message: str('What to ask or do'), wait: { type: 'boolean', description: 'Wait for the reply (default true)' }, timeout_sec: { type: 'number', description: 'How long to wait, at most 600' } } },
    run: async x => { const j = await gw('POST', `/bots/${enc(x.bot)}/messages`, { text: x.message, wait: x.wait !== false, timeoutSec: x.timeout_sec || 600, from: 'an outside assistant' }); return j.queued ? 'Sent; the Bot is working on it.' : j.timedOut ? 'Still working. Check later with read_bot_chat.' : j.reply || '(no reply)'; } },
  { name: 'read_bot_chat', description: "Read a Bot's recent chat, or search it for words.",
    inputSchema: { type: 'object', required: ['bot'], properties: { bot: str('Bot name or id'), limit: { type: 'number', description: 'How many messages, default 20' }, query: str('Optional words to search for') } },
    run: async x => { const q = new URLSearchParams({ limit: String(x.limit || 20), ...(x.query ? { q: x.query } : {}) }); const j = await gw('GET', `/bots/${enc(x.bot)}/messages?${q}`); return j.messages.map(m => `[${m.from || m.role}] ${m.text}`).join('\n\n') || 'Nothing yet.'; } },
  { name: 'interrupt_bot', description: 'Stop what a Bot is doing right now.', inputSchema: { type: 'object', required: ['bot'], properties: { bot: str('Bot name or id') } },
    run: async x => { await gw('POST', `/bots/${enc(x.bot)}/interrupt`); return 'Stopped.'; } },
];

const send = o => process.stdout.write(JSON.stringify(o) + '\n');
readline.createInterface({ input: process.stdin }).on('line', async line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  const ok = result => send({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return ok({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'brok-team', version: '1.0.0' } });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
  if (m.method === 'tools/call') {
    const t = TOOLS.find(t => t.name === m.params?.name);
    if (!t) return send({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'unknown tool' } });
    try { return ok({ content: [{ type: 'text', text: String(await t.run(m.params.arguments || {})) }] }); }
    catch (e) { return ok({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true }); }
  }
  send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'method not found' } });
});
