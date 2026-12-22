import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, save, now } from './store.mjs';
import * as C from './config.mjs';
import * as P from './platform.mjs';

const PRICES = [
  [/fable-5-2|mythos-5-2/, 8, 40, 0.2],
  [/fable|mythos/, 10, 50, 1],
  [/opus-5-[56]/, 4, 20, 0.2],
  [/opus-(5|4)/, 5, 25, 0.5],
  [/sonnet-5/, 2, 10, 0.1],
  [/sonnet/, 3, 15, 0.3],
  [/haiku-5/, 0.1, 0.5, 0.01],
  [/haiku/, 1, 5, 0.1],
];
export function priceUsd(model = '', u = {}) {
  const p = PRICES.find(([re]) => re.test(model)); if (!p) return 0;
  const [, inp, out, read] = p;
  return ((u.input_tokens || 0) * inp + (u.cache_creation_input_tokens || 0) * inp * 1.25 + (u.cache_read_input_tokens || 0) * read + (u.output_tokens || 0) * out) / 1e6;
}

export const SOURCES = { user: 1, automation: 2, agent: 3, group: 4, other: 5 };
export function sourceOf(text, fresh) {
  if (fresh) return 'automation';
  if (text.startsWith('[Task from your fellow Bot')) return 'agent';
  if (text.startsWith('[Brok reflection]') || text.startsWith('[Brok handover]') || text.startsWith('[Brok system] You were just created')) return 'other';
  return 'user';
}

const KEEP_MS = 90 * 24 * 60 * 60_000;
export function record(row) {
  const rows = db.usage ??= [];
  rows.push({ at: now(), ...row, costUsd: +row.costUsd.toFixed(6) });
  const cut = now() - KEEP_MS; while (rows.length && rows[0].at < cut) rows.shift();
  save();
  checkSpike(row.agentId);
}

const dayKey = ms => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
const DAY = 24 * 60 * 60_000;
export function breakdown(days = 30) {
  const end = dayKey(now()) + DAY, start = end - days * DAY;
  const bySource = new Map(), byBot = new Map();
  for (const r of db.usage ?? []) {
    if (r.at < start - DAY) continue;
    const d = dayKey(r.at); if (d < start) continue;
    const s = `${d}|${r.source}`, b = `${d}|${r.agentId}`;
    bySource.set(s, (bySource.get(s) || 0) + r.costUsd * 100);
    byBot.set(b, (byBot.get(b) || 0) + r.costUsd * 100);
  }
  const split = k => { const i = k.indexOf('|'); return [BigInt(k.slice(0, i)), k.slice(i + 1)]; };
  return { billedCents: {
    periodStartMs: BigInt(start), periodEndMs: BigInt(end),
    bySource: [...bySource].map(([k, c]) => { const [dayMs, src] = split(k); return { dayMs, source: SOURCES[src] || 5, cents: BigInt(Math.round(c)) }; }),
    byBot: [...byBot].map(([k, c]) => { const [dayMs, botId] = split(k); return { dayMs, botId, cents: BigInt(Math.round(c)) }; }),
  } };
}

let alert = () => {};
export const onSpike = fn => { alert = fn; };
const SPIKE_MIN_USD = 5, SPIKE_FACTOR = 3;
function checkSpike(agentId) {
  if (C.get().spikeOff) return;
  const today = dayKey(now());
  const per = new Map();
  for (const r of db.usage) if (r.agentId === agentId) { const d = dayKey(r.at); if (d >= today - 7 * DAY) per.set(d, (per.get(d) || 0) + r.costUsd); }
  const t = per.get(today) || 0;
  const past = [...per].filter(([d]) => d < today).map(([, v]) => v);
  const avg = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0;
  const agent = db.agents[agentId];
  if (!agent || t < SPIKE_MIN_USD || (avg && t < avg * SPIKE_FACTOR) || agent.spikeAlertDay === today) return;
  agent.spikeAlertDay = today; save();
  alert(agentId, agent.name, t, avg);
}

export function backfill() {
  if (db.usageBackfilled) return 0;
  const root = path.join(C.claudeHome(), 'projects');
  let n = 0;
  for (const agentId of Object.keys(db.agents)) {
    const dir = path.join(root, path.join(P.DATA, 'bots', agentId).replace(/[^a-zA-Z0-9]/g, '-'));
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
      let cur = null; const seen = new Set();
      const flush = () => { if (cur?.costUsd > 0) { (db.usage ??= []).push(cur); n++; } };
      for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
        if (!line) continue; let e; try { e = JSON.parse(line); } catch { continue; }
        const c = e.message?.content;
        const text = typeof c === 'string' ? c : Array.isArray(c) && c.length && c.every(x => x.type === 'text') ? c[0].text : null;
        if (e.type === 'user' && text != null) {
          flush();
          cur = { at: Date.parse(e.timestamp) || 0, agentId, source: text.startsWith('[Brok routine') ? 'automation' : sourceOf(text, false), costUsd: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, ms: 0, ok: true, backfilled: true };
        }
        const u = e.message?.usage;
        if (e.type === 'assistant' && cur && u && !seen.has(e.message.id)) {
          seen.add(e.message.id);
          cur.costUsd += priceUsd(e.message.model, u);
          cur.input += u.input_tokens || 0; cur.cacheRead += u.cache_read_input_tokens || 0; cur.cacheWrite += u.cache_creation_input_tokens || 0; cur.output += u.output_tokens || 0;
          cur.ms = Math.max(cur.ms, (Date.parse(e.timestamp) || cur.at) - cur.at);
        }
      }
      flush();
    }
  }
  (db.usage ??= []).sort((a, b) => a.at - b.at);
  for (const r of db.usage) r.costUsd = +r.costUsd.toFixed(6);
  db.usageBackfilled = true; save();
  return n;
}

export function summary(days = 30) {
  const end = dayKey(now()) + DAY, start = end - days * DAY, out = new Map();
  for (let d = start; d < end; d += DAY) out.set(d, { day: d, bots: {}, botRuns: {}, sources: {}, runs: 0, tokens: 0 });
  for (const r of db.usage ?? []) {
    const row = out.get(dayKey(r.at)); if (!row) continue;
    row.bots[r.agentId] = (row.bots[r.agentId] || 0) + r.costUsd;
    row.botRuns[r.agentId] = (row.botRuns[r.agentId] || 0) + 1;
    row.sources[r.source || 'other'] = (row.sources[r.source || 'other'] || 0) + r.costUsd;
    row.runs++; row.tokens += (r.input || 0) + (r.output || 0) + (r.cacheRead || 0) + (r.cacheWrite || 0) + (r.tokens || 0);
  }
  return [...out.values()];
}
