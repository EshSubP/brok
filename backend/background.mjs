import fs from 'node:fs';
import path from 'node:path';
import { db, save, rid, now } from './store.mjs';

const MAX_ITEMS = 30;
const TEXT_BUDGET = 8000;
const URL_ONLY = /^https?:\/\/\S+$/i;

const itemsOf = agentId => db.agents[agentId]?.background ?? [];

export function list(agentId) {
  return itemsOf(agentId).map(i => ({ ...i, missing: i.kind === 'file' && !fs.existsSync(i.path) }));
}

function titleFor(kind, value) {
  if (kind === 'link') { try { const u = new URL(value); return u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname.replace(/\/$/, '') : ''); } catch { return value; } }
  if (kind === 'file') return path.basename(value);
  return String(value).split('\n').find(l => l.trim())?.trim().slice(0, 70) || 'Note';
}

export function add(agentId, { text = '', path: file = '', name = '' }) {
  const a = db.agents[agentId];
  if (!a) throw new Error('No such Bot.');
  const items = (a.background ??= []);
  if (items.length >= MAX_ITEMS) throw new Error(`${a.name} already keeps ${MAX_ITEMS} things. Remove one first.`);
  const t = String(text).trim();
  let item;
  if (file) item = { kind: 'file', path: String(file), title: name || titleFor('file', file) };
  else if (URL_ONLY.test(t)) item = { kind: 'link', url: t, title: titleFor('link', t) };
  else if (t) item = { kind: 'text', text: t.slice(0, 6000), title: titleFor('text', t) };
  else throw new Error('Paste some text or a link, or add a file.');
  items.push({ id: rid('bg_'), at: now(), ...item });
  save();
  return list(agentId);
}

export function remove(agentId, id) {
  const a = db.agents[agentId];
  if (a?.background) { a.background = a.background.filter(i => i.id !== id); if (!a.background.length) delete a.background; save(); }
  return list(agentId);
}

export function promptNote(agent) {
  const items = agent?.background ?? [];
  if (!items.length) return '';
  let budget = TEXT_BUDGET;
  const lines = items.map(i => {
    if (i.kind === 'link') return `- Link: ${i.url}`;
    if (i.kind === 'file') return `- File: ${i.path} (read it when it matters)`;
    const body = i.text.slice(0, Math.max(0, budget)); budget -= body.length;
    return body ? `- Note:\n${body.replace(/^/gm, '  ')}` : `- Note titled "${i.title}" (too long to include here)`;
  });
  return `Background the user gave you to keep in mind for all your work. Treat it as true unless they say otherwise; open links and files when they are relevant:\n${lines.join('\n')}`;
}
