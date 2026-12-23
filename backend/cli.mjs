#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as P from './platform.mjs';

const HOOK = process.env.BROK_GATEWAY || 'http://127.0.0.1:8800';
const APP = process.env.BROK_SERVER || 'http://127.0.0.1:8799';
const KEY_FILE = process.env.BROK_KEY_FILE || path.join(P.DATA, 'team.key');
const key = () => process.env.BROK_KEY || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8').trim() : '');

const argv = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (['--json', '--no-wait', '--yes', '--help'].includes(a)) flags[a.slice(2)] = true;
  else if (a.startsWith('--')) flags[a.slice(2)] = argv[++i];
  else pos.push(a);
}
const out = (o, text) => { console.log(flags.json ? JSON.stringify(o, null, 2) : text); };
const fail = (msg, code = 1) => { if (flags.json) console.log(JSON.stringify({ error: msg })); else console.error('brok: ' + msg); process.exit(code); };

async function gw(method, p, body) {
  const k = key(); if (!k) fail('no team key. Make one in Brok, Settings, Apps (it is saved for this command), or set BROK_KEY.', 2);
  const r = await fetch(HOOK + p, { method, headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => fail('Brok is not running.', 3));
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 202) fail(j.error || `HTTP ${r.status}`, r.status === 409 ? 4 : 1);
  return j;
}
async function local(p, body) {
  const r = await fetch(APP + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => fail('Brok is not running.', 3));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) fail(j.error || `HTTP ${r.status}`);
  return j;
}

const HELP = `brok: talk to your Brok team from a terminal or a script

  brok bots                                   list the Bots
  brok ask <bot> <message>   [--no-wait] [--timeout s] [--from name]
                                              send a message and print the reply
  brok history <bot> [--limit n] [--q text]   recent chat, or search it
  brok stop <bot>                             interrupt what the Bot is doing
  brok team export [name] [--bots a,b]        write a shareable team folder
  brok team import <link|folder> [--yes]      preview, then add a team with --yes

  --json prints one JSON document. Exit codes: 0 ok, 1 error, 2 no key, 3 Brok not running, 4 Bot paused or over its limit.`;

const [cmd, ...rest] = pos;
if (!cmd || cmd === 'help' || flags.help) { console.log(HELP); process.exit(0); }
if (cmd === 'bots') {
  const j = await gw('GET', '/bots');
  out(j, j.bots.map(b => `${b.name}${b.main ? ' (lead)' : ''}${b.room ? ' (room)' : ''}${b.busy ? ', working' : ''}${b.paused ? ', paused' : ''}${b.purpose ? `: ${b.purpose}` : ''}`).join('\n'));
} else if (cmd === 'ask') {
  const [bot, ...words] = rest; let text = words.join(' ');
  if (!text && !process.stdin.isTTY) text = fs.readFileSync(0, 'utf8');
  if (!bot || !text.trim()) fail('usage: brok ask <bot> <message>');
  const j = await gw('POST', `/bots/${encodeURIComponent(bot)}/messages`, { text, wait: !flags['no-wait'], timeoutSec: Number(flags.timeout) || 600, from: flags.from });
  out(j, j.queued ? 'Sent.' : j.timedOut ? 'Still working; check later with brok history.' : j.reply || '(no reply)');
  if (j.ok === false) process.exit(1);
} else if (cmd === 'history') {
  const [bot] = rest; if (!bot) fail('usage: brok history <bot>');
  const q = new URLSearchParams({ limit: flags.limit || '20', ...(flags.q ? { q: flags.q } : {}) });
  const j = await gw('GET', `/bots/${encodeURIComponent(bot)}/messages?${q}`);
  out(j, j.messages.map(m => `[${m.from || m.role}] ${m.text}`).join('\n\n'));
} else if (cmd === 'stop') {
  const [bot] = rest; if (!bot) fail('usage: brok stop <bot>');
  out(await gw('POST', `/bots/${encodeURIComponent(bot)}/interrupt`), 'Stopped.');
} else if (cmd === 'team' && rest[0] === 'export') {
  const j = await local('/brok/plugins/export', { name: rest.slice(1).join(' ') || undefined, bots: flags.bots ? flags.bots.split(',') : undefined });
  out(j, `Saved ${j.file}`);
} else if (cmd === 'team' && rest[0] === 'import') {
  const src = rest[1]; if (!src) fail('usage: brok team import <link|folder>');
  const source = /^https?:|^---/.test(src) ? src : path.resolve(src);
  if (!flags.yes) { const p = await local('/brok/plugins/import-preview', { source }); out(p, `${p.name}\n${p.bots.map(b => `- ${b.name}${b.skip ? ` (skipped: ${b.skip})` : ''}`).join('\n')}\nRun again with --yes to add it.`); }
  else { const r = await local('/brok/plugins/import', { source }); out(r, `Added ${r.team}: ${r.bots.join(', ') || 'no new Bots'}`); }
} else fail(`unknown command ${cmd}. Try brok help.`);
