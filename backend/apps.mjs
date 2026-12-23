import fs from 'node:fs';
import path from 'node:path';
import * as P from './platform.mjs';
import { db, save, now, rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as AT from './attention.mjs';
import * as A from './approvals.mjs';
import * as V from './vision.mjs';
import * as AUTH from './appauth.mjs';
import * as VAULT from './appvault.mjs';
import * as MCP from './appmcp.mjs';

export const CATALOG = [
  ['notion', 'Notion', 'https://mcp.notion.com/mcp', 'notes pages docs wiki'], ['linear', 'Linear', 'https://mcp.linear.app/mcp', 'issues tasks bugs projects'],
  ['stripe', 'Stripe', 'https://mcp.stripe.com', 'payments customers invoices money'],
  ['zapier', 'Zapier', 'https://mcp.zapier.com/api/v1/connect', 'slack gmail google sheets calendar github hubspot asana figma dropbox thousands more'], ['jira', 'Jira', 'https://mcp.atlassian.com/v1/mcp', 'atlassian confluence issues tasks'],
  ['canva', 'Canva', 'https://mcp.canva.com/mcp', 'designs pictures posts'], ['todoist', 'Todoist', 'https://ai.todoist.net/mcp', 'tasks to do'],
  ['airtable', 'Airtable', 'https://mcp.airtable.com/mcp', 'tables database'], ['monday', 'Monday', 'https://mcp.monday.com/mcp', 'tasks projects boards'], ['clickup', 'ClickUp', 'https://mcp.clickup.com/mcp', 'tasks projects docs'],
  ['sentry', 'Sentry', 'https://mcp.sentry.dev/mcp', 'errors crashes'], ['vercel', 'Vercel', 'https://mcp.vercel.com', 'deploys websites hosting'],
  ['supabase', 'Supabase', 'https://mcp.supabase.com/mcp', 'database backend'], ['neon', 'Neon', 'https://mcp.neon.tech/mcp', 'database postgres'], ['posthog', 'PostHog', 'https://mcp.posthog.com/mcp', 'analytics product numbers'],
  ['intercom', 'Intercom', 'https://mcp.intercom.com/mcp', 'customers support chats'], ['webflow', 'Webflow', 'https://mcp.webflow.com/mcp', 'websites cms'], ['cloudflare', 'Cloudflare', 'https://observability.mcp.cloudflare.com/mcp', 'logs websites workers'],
  ['miro', 'Miro', 'https://mcp.miro.com/', 'whiteboard boards'], ['granola', 'Granola', 'https://mcp.granola.ai/mcp', 'meeting notes'], ['huggingface', 'Hugging Face', 'https://huggingface.co/mcp?login', 'models datasets ai'], ['square', 'Square', 'https://mcp.squareup.com/mcp', 'payments shop orders'],
].map(([id, name, url, words]) => ({ id, name, url: process.env.BROK_APPS_TEST ? `${process.env.BROK_APPS_TEST}/${id}/mcp` : url, words }));

const mine = () => (db.apps ??= {});
const faults = new Map(), starts = new Map(), asks = new Map();
const botIds = () => Object.values(db.agents).filter(a => a.kind !== 2).map(a => a.id);
const nameOf = id => db.agents[id]?.name || 'The Bot';
const changed = () => T.emitStateChanged('', ['apps']);
const find = q => {
  const s = String(q || '').trim().toLowerCase(), squash = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s) return null;
  return mine()[s] || Object.values(mine()).find(a => squash(a.name) === squash(s)) || CATALOG.find(c => c.id === s || squash(c.name) === squash(s)) || (/confluence|atlassian/.test(s) ? CATALOG.find(c => c.id === 'jira') : null);
};
const saved = id => { try { return !!VAULT.read(id); } catch { return true; } };
const isIn = id => { const a = mine()[id]; return !!a && !a.out && (a.open || saved(id)); };
const maySee = (id, agentId) => isIn(id) && mine()[id].bots.includes(agentId);

export function state() {
  const ids = botIds();
  const apps = Object.values(mine()).map(a => ({ id: a.id, name: a.name, at: a.at, bots: a.bots.filter(b => ids.includes(b)), state: isIn(a.id) ? 'in' : 'out', wait: AUTH.waiting(a.id) || starts.has(a.id), fault: faults.get(a.id) || '' }));
  for (const [id, s] of starts) if (!mine()[id]) apps.push({ id, name: s.name, at: s.at, bots: s.bots, state: 'new', wait: true, fault: '' });
  return { apps: apps.sort((a, b) => b.at - a.at), catalog: CATALOG.map(({ id, name, words }) => ({ id, name, words })), main: db.settings.mainAgentId || '', faults: Object.fromEntries([...faults].filter(([id]) => !mine()[id])) };
}

const knownLink = url => CATALOG.find(c => c.url.replace(/\/$/, '') === url.replace(/\/$/, '')) || Object.values(mine()).find(a => a.url.replace(/\/$/, '') === url.replace(/\/$/, ''));
function fromLink(raw) {
  const u = AUTH.safeUrl(String(raw).trim()), known = knownLink(u.href);
  if (known) return known;
  const host = u.hostname.replace(/^(www|mcp|api|app)\./, ''), word = host.split('.').at(-2) || host, base = word.toLowerCase().replace(/[^a-z0-9]/g, '') || 'app';
  let id = 'own-' + base; for (let i = 2; mine()[id] || starts.has(id); i++) id = `own-${base}-${i}`;
  return { id, name: word.charAt(0).toUpperCase() + word.slice(1), url: u.href };
}

export async function connect({ id, link, bots = [] }) {
  const app = link ? fromLink(link) : find(id);
  if (!app) throw new Error('Brok does not know that app.');
  const has = mine()[app.id], who = [...new Set([...(has?.bots || []), ...bots.filter(b => db.agents[b])])];
  starts.get(app.id)?.stop();
  const s = { name: app.name, at: has?.at || now(), bots: who, stopped: false };
  s.stop = () => { s.stopped = true; if (starts.get(app.id) === s) starts.delete(app.id); AUTH.cancel(app.id); };
  starts.set(app.id, s); faults.delete(app.id); changed();
  const settle = () => { if (starts.get(app.id) === s) starts.delete(app.id); };
  const fail = e => { settle(); if (!s.stopped && e.message) faults.set(app.id, e.message); changed(); settleAsks(app.id, false, s.stopped ? '' : e.message); };
  const joined = open => {
    if (s.stopped) return;
    settle(); MCP.drop(app.id); faults.delete(app.id);
    const cur = mine()[app.id];
    mine()[app.id] = { id: app.id, name: app.name, url: app.url, at: cur?.at || now(), bots: [...new Set([...(cur?.bots || []), ...s.bots])].filter(b => db.agents[b]), ...(open ? { open: true } : {}) };
    save(); changed(); settleAsks(app.id, true);
    if (app.id.startsWith('own-')) MCP.hello(mine()[app.id]).then(h => { const a = mine()[app.id]; if (a && h.name && h.name.length < 40 && !/mcp|server/i.test(h.name)) { a.name = h.name; save(); changed(); } }).catch(() => {});
  };
  try {
    const r = await AUTH.begin(app.id, app.url);
    if (s.stopped) { AUTH.cancel(app.id); return { id: app.id }; }
    if (r.open) { joined(true); return { id: app.id }; }
    P.open(r.page);
    r.done.then(() => joined(false), fail);
    return { id: app.id };
  } catch (e) { const stopped = s.stopped; fail(e); if (stopped) return { id: app.id }; throw e; }
}
export function reopen(id) { const page = AUTH.pageOf(id); if (page) P.open(page); return { ok: !!page }; }
export function cancelJoin(id) { starts.get(id)?.stop(); AUTH.cancel(id); faults.delete(id); changed(); settleAsks(id, false, ''); }
export function setBots(id, bots) {
  const a = mine()[id]; if (!a) throw new Error('That app is not connected.');
  a.bots = [...new Set(bots)].filter(b => db.agents[b] && db.agents[b].kind !== 2); save(); changed();
}
export function disconnect(id) {
  starts.get(id)?.stop(); delete mine()[id]; faults.delete(id); MCP.drop(id); save(); changed();
  AUTH.forget(id).catch(() => {});
}

function signedOut(app) {
  if (app.out) return;
  app.out = true; VAULT.remove(app.id); MCP.drop(app.id); save(); changed();
  AT.pushAlert({ botId: db.settings.mainAgentId, botName: 'Brok', title: `${app.name} signed you out`, message: `Sign in again in Settings, Apps, so your Bots can use ${app.name}.`, level: 'attention' });
}
async function using(app, fn) {
  try { return await fn(); }
  catch (e) { if (!(e instanceof AUTH.SignedOut)) throw e; signedOut(app); throw new Error(`${app.name} has signed the user out. Use connect_app to ask them to sign in again.`); }
}

const FRESH_MS = 20 * 3600_000;
export async function keepIn() {
  for (const app of Object.values(mine())) {
    if (app.open || app.out || starts.has(app.id)) continue;
    try {
      const v = VAULT.read(app.id);
      if (v) await using(app, () => AUTH.token(app.id, '', Date.now() - (v.at || 0) > FRESH_MS));
    } catch {}
  }
}
setInterval(keepIn, 30 * 60_000).unref();
setTimeout(keepIn, 60_000).unref();

function patchAsk(w, patch) { Object.assign(w.ask, patch); T.update(w.agentId, w.row, { message: { type: 'app-ask', ask: { ...w.ask } } }); }
function endAsk(w, status, answer) {
  patchAsk(w, { status, fault: '' }); w.open = false; asks.delete(w.id); AT.removePending(w.id);
  w.resolve(answer);
}
function settleAsks(id, ok, fault = '') {
  for (const w of [...asks.values()]) if (w.ask.app?.id === id && w.ask.status === 'wait') ok ? letIn(w) : patchAsk(w, { status: 'ask', fault });
}
function letIn(w) {
  const a = mine()[w.ask.app.id];
  setBots(a.id, [...a.bots, w.agentId, ...w.ask.bots]);
  w.ask.bots = mine()[a.id].bots;
  endAsk(w, 'in', `The user connected ${a.name} and you may use it now. Carry on: see what it can do with app_tools, then use_app.`);
}
const brief = a => ({ id: a.id, name: a.name, has: isIn(a.id) });

export function ask(agentId, x) {
  const app = find(x.app), options = (x.options || []).map(find).filter(Boolean).filter((a, i, l) => l.findIndex(b => b.id === a.id) === i).slice(0, 6);
  if (x.app && !app && !options.length) return Promise.resolve(`Brok has no direct sign in for ${x.app}. It can connect: ${CATALOG.map(c => c.name).join(', ')}. Slack, Gmail, Google Sheets, GitHub and thousands more work through Zapier, so you may ask for Zapier and say that in why. For email use connect_email.`);
  if (app && maySee(app.id, agentId)) return Promise.resolve(`You already have ${app.name}. Use app_tools, then use_app.`);
  for (const w of [...asks.values()]) if (w.agentId === agentId) endAsk(w, 'gone', 'Replaced by a newer request.');
  const id = rid('app_'), name = nameOf(agentId), why = String(x.why || '').trim().slice(0, 240);
  const a = { status: app ? 'ask' : 'choose', app: app ? brief(app) : null, why, question: String(x.question || '').trim().slice(0, 120) || 'Which app should I use?', options: (options.length ? options : Object.values(mine()).concat(CATALOG.filter(c => !mine()[c.id])).slice(0, 5)).map(brief), bots: [agentId], fault: '' };
  const row = T.append(agentId, { id, kind: 'send-message', message: { type: 'app-ask', ask: { ...a } } });
  AT.addPending({ id, botId: agentId, botName: name, kind: 'app', summary: app ? `${why || `It wants to use ${app.name}.`}` : a.question, said: app ? `Hey, ${name} would like to use ${app.name}. You can let it in from its chat.` : `Hey, ${name} wants to know which app to use.` });
  return new Promise(resolve => asks.set(id, { id, agentId, row, ask: a, resolve, open: true }));
}

export async function reply({ id, act, app, bots }) {
  const w = asks.get(id); if (!w) throw new Error('This request is no longer open.');
  if (Array.isArray(bots)) w.ask.bots = [...new Set([w.agentId, ...bots])].filter(b => db.agents[b]);
  if (act === 'pick') { const a = find(app); if (!a) throw new Error('Brok does not know that app.'); return patchAsk(w, { app: brief(a), status: 'ask', picked: true, fault: '' }); }
  if (act === 'back') return patchAsk(w, { status: 'choose', app: null, fault: '' });
  if (act === 'bots') return patchAsk(w, {});
  if (act === 'no') { if (w.ask.app) cancelQuiet(w); return endAsk(w, 'no', `The user said not now${w.ask.app ? ` to ${w.ask.app.name}` : ''}. Do not ask again for this job. Say in one short line how you carry on without it, then carry on.`); }
  if (act === 'cancel') return cancelJoin(w.ask.app.id);
  if (act === 'reopen') return reopen(w.ask.app.id);
  if (act !== 'connect' || !w.ask.app || w.ask.status === 'wait') return;
  if (isIn(w.ask.app.id)) return letIn(w);
  patchAsk(w, { status: 'wait', fault: '' });
  await connect({ id: w.ask.app.id, bots: w.ask.bots }).catch(() => {});
}
function cancelQuiet(w) { if (w.ask.status === 'wait') { starts.get(w.ask.app.id)?.stop(); changed(); } }
export function cancel(agentId) { for (const w of [...asks.values()]) if (w.agentId === agentId) endAsk(w, 'gone', 'No longer needed.'); }

const reads = t => t?.annotations?.readOnlyHint === true && t.annotations.destructiveHint !== true;
const plain = name => String(name).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
function pick(agentId, q) {
  const a = find(q);
  if (!a || !mine()[a.id]) throw new Error(`${a?.name || q || 'That app'} is not connected. Use connect_app to ask the user for it.`);
  if (mine()[a.id].out || !isIn(a.id)) throw new Error(`The user is signed out of ${a.name}. Use connect_app to ask them to sign in again.`);
  if (!maySee(a.id, agentId)) throw new Error(`The user has not let you use ${a.name}. Use connect_app to ask.`);
  return mine()[a.id];
}
export async function toolList(agentId, x) {
  if (!x.app) return Object.values(mine()).filter(a => maySee(a.id, agentId)).map(a => a.name).join(', ') || 'You have no apps yet. Ask for one with connect_app.';
  const a = pick(agentId, x.app), all = await using(a, () => MCP.tools(a)), want = [].concat(x.tools || []).map(String);
  if (want.length) return all.filter(t => want.includes(t.name)).map(t => `${t.name}\n${String(t.description || '').slice(0, 3000)}\nInput: ${JSON.stringify(t.inputSchema || {}).slice(0, 8000)}`).join('\n\n') || 'No tool by that name.';
  return `${a.name} can do ${all.length} things. Call app_tools again with tools set to the names you need to see their input.\n` + all.map(t => `- ${t.name}${reads(t) ? ' (only reads)' : ''}: ${String(t.description || t.title || '').replace(/\s+/g, ' ').slice(0, 160)}`).join('\n').slice(0, 24000);
}
export async function use(agentId, x) {
  const a = pick(agentId, x.app), tool = String(x.tool || ''), args = typeof x.input === 'string' ? JSON.parse(x.input || '{}') : x.input || {};
  const all = await using(a, () => MCP.tools(a)), t = all.find(y => y.name === tool);
  if (!t) throw new Error(`${a.name} has no tool called ${tool}. Look with app_tools first.`);
  const full = `mcp__${a.id}__${tool}`, blocked = db.agents[agentId]?.blockedTools || [];
  if (blocked.includes(full) || blocked.includes(`mcp__${a.id}`)) throw new Error('The user has blocked this tool for you.');
  const d = await A.decide(agentId, full, args, { name: a.name, does: t.title || t.annotations?.title || plain(tool), known: CATALOG.some(c => c.id === a.id), reads: reads(t) });
  if (d.behavior !== 'allow') throw new Error(d.message || 'The user said no.');
  if (!maySee(a.id, agentId)) throw new Error(`The user has not let you use ${a.name}.`);
  const r = await using(a, () => MCP.call(a, tool, args, reads(t)));
  const out = [];
  for (const c of r?.content || []) {
    if (c.type === 'text') out.push(c.text);
    else if (c.type === 'image' && c.data) out.push(keepImage(agentId, c));
    else if (c.type === 'resource' && c.resource?.text) out.push(c.resource.text);
    else if (c.type === 'resource_link') out.push(`${c.name || ''} ${c.uri || ''}`);
  }
  const pics = out.filter(o => o && typeof o === 'object').map(o => o.file), said = out.filter(o => typeof o === 'string').join('\n').replaceAll('[[image:', '[ [image:') || (r?.structuredContent ? JSON.stringify(r.structuredContent) : 'Done.');
  if (r?.isError) throw new Error(said.slice(0, 4000));
  return [said.length > 60000 ? said.slice(0, 60000) + '\n(cut short here, ask for less at a time)' : said, ...pics.map(V.imageMarker)].join('\n');
}
function keepImage(agentId, c) {
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[c.mimeType]; if (!ext) return '(a picture Brok cannot show)';
  const dir = path.join(P.DATA, 'bots', agentId, 'app-pictures'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${rid('pic_')}.${ext}`); fs.writeFileSync(file, Buffer.from(c.data, 'base64'));
  return { file };
}

export function promptNote(agentId) {
  const has = Object.values(mine()).filter(a => maySee(a.id, agentId)).map(a => a.name);
  return `${has.length ? `Apps the user signed in to and lets you use: ${has.join(', ')}. See what one can do with app_tools, then use it with use_app. ` : ''}When a job truly needs an app you cannot open (notes, tasks, payments, designs and so on), ask for it with connect_app instead of asking for keys or sending the user to a website. Ask once, and carry on without it if they say no.`;
}

const str = description => ({ type: 'string', description });
export const TOOLS = [
  { name: 'connect_app', description: `Ask the user to let you use one of their apps. They get a button in this chat, sign in on the app's own page, and you carry on in the same turn. Apps with a direct sign in: ${CATALOG.map(c => c.name).join(', ')}. Slack, Gmail, Google Sheets, GitHub and most others work through Zapier. If you do not know which app they use, leave app out and give options and a question. Waits for their answer.`,
    inputSchema: { type: 'object', properties: { app: str('App name'), why: str('One plain sentence for the user: what you will do with it, for example "To read your notes from the last two pricing calls."'), question: str('Only without app: a short question such as "Where does your team keep its tasks?"'), options: { type: 'array', items: { type: 'string' }, description: 'Only without app: up to six app names' } } }, run: ask },
  { name: 'app_tools', description: 'See the apps you may use, or what one app can do. Without app: the names of your apps. With app: everything it can do in short. With app and tools: the exact input those tools need.',
    inputSchema: { type: 'object', properties: { app: str('App name'), tools: { type: 'array', items: { type: 'string' }, description: 'Tool names to see in full' } } }, run: toolList },
  { name: 'use_app', description: 'Do something in one of the apps the user connected. Look up the tool and its input with app_tools first. Reading runs at once; anything that changes something asks the user first.',
    inputSchema: { type: 'object', required: ['app', 'tool'], properties: { app: str('App name'), tool: str('Tool name from app_tools'), input: { type: 'object', description: 'Input for that tool' } } }, run: use },
];

export const OPS = {
  apps: () => state(),
  'app-connect': async x => { await connect({ id: x.id, link: x.link, bots: x.bots || [db.settings.mainAgentId] }); return state(); },
  'app-reopen': x => reopen(String(x.id)),
  'app-cancel': x => { cancelJoin(String(x.id)); return state(); },
  'app-bots': x => { setBots(String(x.id), x.bots || []); return state(); },
  'app-remove': x => { disconnect(String(x.id)); return state(); },
  'app-reply': x => reply(x),
};

export async function landing(q) {
  const r = await AUTH.back(q), name = r.id ? mine()[r.id]?.name || CATALOG.find(c => c.id === r.id)?.name || 'The app' : '';
  return { ok: r.ok, title: r.ok ? `${name} is connected` : 'Nothing was connected', text: r.ok ? 'You can close this page and go back to Brok.' : r.text };
}

for (const [agentId, rows] of Object.entries(db.transcripts || {})) for (const row of rows) {
  const m = row.body.message;
  if (m?.type === 'app-ask' && ['ask', 'wait', 'choose'].includes(m.ask?.status)) T.update(agentId, row, { message: { ...m, ask: { ...m.ask, status: 'gone' } } });
}
