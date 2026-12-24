import { execFile } from 'node:child_process';
import { db, now } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as BR from './brain.mjs';
import * as C from './config.mjs';
import fs from 'node:fs';
import * as P from './platform.mjs';

const LONG_STEP_MS = 15_000;
const MCP = /@playwright\/mcp|mcp-server|\bmcp\b|chrome-native-host|caffeinate/;
const WRAPPER = /shell-snapshots|^\/bin\/(zsh|bash|sh) -c/;

const mins = ms => { const m = Math.round(ms / 60_000); return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : m === 1 ? '1 minute' : m < 90 ? `${m} minutes` : `${(m / 60).toFixed(1)} hours`; };
const secsOf = t => { const [d, rest] = t.includes('-') ? t.split('-') : [0, t]; const p = rest.split(':').map(Number); while (p.length < 3) p.unshift(0); return Number(d) * 86400 + p[0] * 3600 + p[1] * 60 + p[2]; };

export function tree(pid) {
  if (!pid) return Promise.resolve([]);
  return new Promise(resolve => execFile('/bin/ps', ['-axo', 'pid=,ppid=,etime=,pcpu=,command='], { maxBuffer: 8 << 20, timeout: 4000 }, (e, out) => {
    if (e) return resolve([]);
    const all = String(out).split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(.*)$/)).filter(Boolean)
      .map(m => ({ pid: +m[1], ppid: +m[2], secs: secsOf(m[3]), cpu: +m[4], cmd: m[5] }));
    const mine = new Set([pid]); let grew = true;
    while (grew) { grew = false; for (const p of all) if (!mine.has(p.pid) && mine.has(p.ppid) && !MCP.test(p.cmd)) { mine.add(p.pid); grew = true; } }
    resolve(all.filter(p => p.pid !== pid && mine.has(p.pid)));
  }));
}

export const commands = async pid => (await tree(pid)).filter(p => !WRAPPER.test(p.cmd)).map(p => ({ cmd: p.cmd.slice(0, 200), secs: p.secs, cpu: p.cpu })).slice(0, 6);

const SKIP_IF = /^(lo|utun|awdl|llw|bridge|gif|stf|anpi|ap\d|docker|veth|br-|virbr|tailscale)/;
const MAC_ADDR = /^[0-9a-f]{1,2}(:[0-9a-f]{1,2}){5}$/i;
function netBytes() {
  if (!P.MAC) {
    try { return Promise.resolve(fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2).map(l => l.trim().split(/[:\s]+/)).filter(f => f[0] && !SKIP_IF.test(f[0])).reduce((s, f) => s + (Number(f[1]) || 0), 0)); } catch { return Promise.resolve(null); }
  }
  return new Promise(resolve => execFile('/usr/sbin/netstat', ['-ib'], { timeout: 3000 }, (e, out) => {
    if (e) return resolve(null);
    let sum = 0;
    for (const line of String(out).split('\n')) {
      const f = line.trim().split(/\s+/);
      if (!f[2]?.startsWith('<Link#') || SKIP_IF.test(f[0])) continue;
      sum += Number(f[MAC_ADDR.test(f[3] || '') ? 6 : 5]) || 0;
    }
    resolve(sum);
  }));
}
let lastNet = null;
export async function reading(pid) {
  const [procs, bytes] = await Promise.all([tree(pid), netBytes()]);
  const t = Date.now();
  let netBps = 0;
  if (bytes != null && lastNet && t - lastNet.t > 400 && t - lastNet.t < 20_000) netBps = Math.max(0, Math.round((bytes - lastNet.b) / ((t - lastNet.t) / 1000)));
  if (bytes != null) lastNet = { t, b: bytes };
  const cmds = procs.filter(p => !WRAPPER.test(p.cmd));
  return { cpu: Math.round(procs.reduce((s, p) => s + p.cpu, 0)), netBps, commands: cmds.map(p => ({ cmd: p.cmd.slice(0, 160), secs: p.secs })).slice(0, 4) };
}

export const describe = list => list.map(p => `\`${p.cmd.slice(0, 90)}\` (running ${mins(p.secs * 1000)}${p.cpu >= 1 ? ', busy' : ''})`).join(', ');

export function inLongStep(info) {
  if (!info) return false;
  const quiet = now() - info.lastActAt;
  const pending = info.pending.length ? now() - Math.min(...info.pending.map(p => p.since)) : 0;
  return Math.max(quiet, pending) >= LONG_STEP_MS;
}

const SYSTEM = [
  "You answer for a Bot that is in the middle of a long job, so the user gets a quick reply instead of waiting.",
  'You are given what the Bot was asked, its recent steps, what it is waiting on right now and the commands still running on the Mac.',
  'If the message asks how things are going, what happened or what the Bot is doing, answer it from the facts in one to three short sentences, in the first person as the Bot, warm and plain. Never guess beyond the facts; say what you can see.',
  'If the message asks the Bot to do something, change plan or stop, do not pretend it is done: say you will act on it as soon as the current step ends, and mention the Stop button if they want it to end now.',
  'UK English, never use dashes or em dashes.',
  'Reply with JSON only: {"reply": "..."}',
].join(' ');

export async function answer(agentId, text, info) {
  if (!C.apiReady()) return '';
  const agent = db.agents[agentId]; if (!agent) return '';
  const rows = T.tail(TH.here(agentId), 24).map(r => r.body).filter(b => b.kind === 'message' || b.kind === 'tool-call' || b.kind === 'notice');
  const steps = rows.map(b => b.kind === 'tool-call' ? `step: ${b.name} ${String(b.summary || '').slice(0, 140)} [${b.status}]` : b.kind === 'notice' ? `note: ${String(b.text).slice(0, 200)}` : `${b.role === 'user' ? 'user' : agent.name}: ${String(b.content || '').slice(0, 300)}`).join('\n');
  const procs = await commands(info?.pid);
  const waiting = (info?.pending ?? []).map(p => `${p.name} ${p.summary || ''} (for ${mins(now() - p.since)})`).join('; ') || 'nothing in particular';
  const user = [`Bot: ${agent.name}`, `Asked to do: ${String(info?.task || '').slice(0, 1500)}`, `Job running for: ${mins(now() - (info?.startedAt || now()))}`,
    `Last activity: ${mins(now() - (info?.lastActAt || now()))} ago`, `Waiting on: ${waiting}`, `Commands still running: ${procs.length ? describe(procs) : 'none'}`,
    `Recent chat and steps:\n${steps}`, `\nThe user's new message: ${text}`].join('\n');
  const raw = await Promise.race([BR.haiku(SYSTEM, user).catch(() => ''), new Promise(r => setTimeout(() => r(''), 10_000))]);
  try { return String(JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)).reply || '').trim().slice(0, 700); } catch { return ''; }
}
