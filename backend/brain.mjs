import { stepKind } from './stepkind.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, now } from './store.mjs';
import * as C from './config.mjs';
import { prov, hdrs } from './apiagent.mjs';

const LIB = path.join(os.homedir(), 'Brok/library/index.json');
const TOPICS = 12;
const events = [];

export function pulse(from, to) {
  if (!from || !to || from === to) return;
  events.push({ at: now(), from, to });
  if (events.length > 200) events.splice(0, events.length - 200);
}

const steps = [];
export function step(botId, name, summary, command = '') {
  steps.push({ at: now(), botId, name: String(name || ''), summary: String(summary || '').slice(0, 80), kind: stepKind(String(name || ''), command) });
  if (steps.length > 200) steps.splice(0, steps.length - 200);
}

function version() {
  let lib = 0; try { lib = fs.statSync(LIB).mtimeMs; } catch {}
  return [lib, (db.memories || []).length, (db.inbox || []).length, Object.keys(db.routines || {}).length, Object.keys(db.agents || {}).length].join(':');
}

export function live(since, running) {
  const t = Number(since || 0);
  return { now: now(), running, ver: version(), events: events.filter(e => e.at > t), steps: steps.filter(s => s.at > t) };
}

export async function haiku(system, user, { max = 800, ms = 20_000 } = {}) {
  const c = C.get(), p = prov(c), signal = AbortSignal.timeout(ms);
  if (p.anthropic) {
    const r = await fetch(p.base + '/messages', { method: 'POST', signal, headers: { ...hdrs(p, c.apiKey), 'content-type': 'application/json' },
      body: JSON.stringify({ model: c.apiModel, max_tokens: max, thinking: { type: 'disabled' }, system, messages: [{ role: 'user', content: user }] }) });
    const j = await r.json();
    return (j.content ?? []).filter(b => b.type === 'text').map(b => b.text ?? '').join('');
  }
  const r = await fetch(p.base + '/chat/completions', { method: 'POST', signal, headers: { ...hdrs(p, c.apiKey), 'content-type': 'application/json' },
    body: JSON.stringify({ model: c.apiModel, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
  return (await r.json()).choices?.[0]?.message?.content || '';
}

export async function ask(question) {
  const q = String(question || '').trim();
  if (!q) throw new Error('Ask something first.');
  const { nodes } = graph();
  const lines = nodes.map((n, i) => `${i}|${n.type}|${n.name}|${String(n.detail || n.purpose || '').replace(/\s+/g, ' ').slice(0, 110)}`).join('\n');
  const system = [
    "You are Brok, the user's team lead, looking at the map of everything the user's Bots know.",
    'Answer the question from the map below in one to three short spoken sentences, warm and direct, UK English, never use dashes. If the map does not cover it, say so plainly.',
    'Then pick the map entries that matter most for the answer (at most 25).',
    'Reply with JSON only: {"answer": "...", "ids": [numbers]}',
  ].join(' ');
  const raw = await haiku(system, `Map entries (index|type|name|detail):\n${lines}\n\nQuestion: ${q}`);
  let j = {}; try { j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch {}
  const ids = (Array.isArray(j.ids) ? j.ids : []).map(Number).filter(i => nodes[i]).map(i => nodes[i].id);
  return { answer: String(j.answer || raw || 'I could not work that out.').trim(), ids };
}

function library() {
  try { const d = JSON.parse(fs.readFileSync(LIB, 'utf8')); return Array.isArray(d) ? d : []; } catch { return []; }
}

const cap = s => String(s || '').replace(/^\w/, c => c.toUpperCase());

function libraryOwner(bots) {
  const score = id => Object.values(db.routines || {}).filter(r => r.agentId === id && /librar|asset|media/i.test(r.prompt || '')).length;
  return [...bots].sort((a, b) => score(b.id) - score(a.id))[0];
}

export function graph() {
  const nodes = [], links = [], seen = new Set();
  const node = n => { if (!seen.has(n.id)) { seen.add(n.id); nodes.push(n); } return n.id; };
  const link = (a, b, k = 'leaf') => a && b && a !== b && links.push({ source: a, target: b, kind: k });
  const main = db.settings.mainAgentId;
  const agents = Object.values(db.agents || {});
  const bots = agents.filter(a => a.kind !== 2);

  for (const b of bots) node({ id: b.id, type: 'bot', name: b.name, purpose: b.purpose || '', main: b.id === main, color: b.faceColor || b.avatarColor || '', shape: b.avatarShape || '' });
  for (const b of bots) if (b.id !== main) link(main, b.id, 'team');
  for (const r of agents.filter(a => a.kind === 2)) {
    node({ id: r.id, type: 'room', name: r.name, detail: r.description || 'A group chat' });
    for (const m of r.memberAgentIds || []) link(r.id, m, 'hub');
  }
  const hub = (key, label, owner, detail) => { const id = 'hub:' + key; if (!seen.has(id)) { node({ id, type: 'hub', name: label, detail, quiet: /^(routines|tasks):/.test(key) }); link(owner || main, id, 'hub'); } return id; };

  const mems = (db.memories || []).filter(m => m.status !== 'proposed');
  hub('you', 'About you', main, `${mems.length} things Brok remembers about you`);
  for (const m of mems) { const id = node({ id: m.id, type: 'memory', name: 'Memory', detail: m.text, at: m.createdAt }); link('hub:you', id); if (db.agents[m.agentId]) link(m.agentId, id, 'leaf'); }

  const lib = library();
  if (lib.length) {
    const owner = libraryOwner(bots)?.id || main;
    const key = t => String(t).toLowerCase().trim().replace(/s$/, '');
    const count = {}, label = {};
    for (const it of lib) for (const t of it.topics || []) { const k = key(t); if (!k || k === 'general') continue; count[k] = (count[k] || 0) + 1; (label[k] ??= {})[t] = (label[k][t] || 0) + 1; }
    const nice = k => { const best = Object.entries(label[k]).sort((a, b) => b[1] - a[1])[0][0]; return best.length <= 2 ? best.toUpperCase() : best === best.toLowerCase() ? cap(best) : best; };
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, TOPICS).map(([t]) => t);
    const libHub = hub('library', 'Library', owner, `${lib.length} saved clips and images`);
    for (const t of top) { const id = 'hub:t:' + t; node({ id, type: 'hub', name: nice(t), detail: `${count[t]} library items about ${nice(t)}` }); link(libHub, id, 'hub'); }
    lib.forEach((it, i) => {
      const id = node({ id: 'lib:' + i, type: 'item', name: path.basename(it.file || 'item'), detail: [...(it.scene || []).slice(0, 2), ...(it.topics || []).slice(0, 3)].join(' · '), kind: it.type || 'file', file: it.file });
      const hits = [...new Set((it.topics || []).map(key))].filter(t => top.includes(t)).slice(0, 1);
      if (hits.length) hits.forEach(t => link('hub:t:' + t, id)); else link(libHub, id);
    });
  }

  const routines = Object.values(db.routines || {});
  for (const r of routines) {
    if (!db.agents[r.agentId]) continue;
    const h = hub('routines:' + r.agentId, `${db.agents[r.agentId].name}'s routines`, r.agentId, `${db.agents[r.agentId].name}'s scheduled work`);
    const id = node({ id: r.id, type: 'routine', name: r.name, detail: (r.enabled === false ? 'Paused. ' : '') + (r.schedule || ''), at: r.lastRunAt });
    link(h, id); link(r.agentId, id, 'own');
  }

  const inbox = (db.inbox || []).slice(0, 60);
  if (inbox.length) {
    hub('inbox', 'Inbox', main, `${inbox.length} recent updates from the team`);
    for (const i of inbox) {
      const id = node({ id: i.id, type: 'note', name: i.title || i.botName, detail: i.message, at: i.at, section: i.section });
      link(db.agents[i.botId] ? i.botId : 'hub:inbox', id);
    }
  }

  const mail = db.emailAccounts || [];
  if (mail.length) { hub('email', 'Email', main, `${mail.length} connected mailboxes`); mail.forEach((m, i) => link('hub:email', node({ id: 'mail:' + i, type: 'item', name: 'Mailbox', detail: m.address || m.provider || 'Email account' }))); }

  for (const b of bots) {
    const tasks = (db.tasks?.[b.id] || []);
    if (!tasks.length) continue;
    const h = hub('tasks:' + b.id, `${b.name}'s tasks`, b.id, `${b.name}'s tasks`);
    for (const t of tasks) link(h, node({ id: t.id, type: 'item', name: t.name, detail: t.description || '' }));
  }

  weave(nodes, link);
  return { nodes, links, main };
}

const STOP = new Set('about after again also because been before being between both could does doing done each even every from have here into just like made make many more most much must only other over same should some such than that their them then there these they this those through very want were what when where which while will with would your youre brok bots item items image images jpeg file note update updates something things today'.split(' '));

function words(n) {
  return new Set(`${n.name || ''} ${n.detail || ''}`.toLowerCase().replace(/\.(png|jpe?g|webp|gif|mp4|mov)\b/g, ' ').split(/[^a-z]+/).filter(w => w.length > 3 && !STOP.has(w)).map(w => w.replace(/s$/, '')));
}

function weave(nodes, link) {
  const pool = nodes.filter(n => !['bot', 'hub', 'room'].includes(n.type));
  const sets = pool.map(words), index = new Map();
  sets.forEach((s, i) => s.forEach(w => (index.get(w) || index.set(w, []).get(w)).push(i)));
  const max = Math.max(6, Math.round(pool.length / 12)), done = new Set();
  pool.forEach((n, i) => {
    const rare = [...sets[i]].map(w => index.get(w)).filter(l => l.length > 1 && l.length <= max).sort((a, b) => a.length - b.length);
    const picks = new Set();
    for (const list of rare) {
      const other = list.filter(j => j !== i && !picks.has(j));
      const mixed = other.find(j => pool[j].type !== n.type);
      const j = mixed ?? other[(i * 7) % (other.length || 1)];
      if (j !== undefined) picks.add(j);
      if (picks.size >= 1) break;
    }
    for (const j of picks) { const k = i < j ? i + ':' + j : j + ':' + i; if (!done.has(k)) { done.add(k); link(n.id, pool[j].id, 'weave'); } }
  });
}
