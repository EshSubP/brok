import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { call, PORT } from './server.mjs';
import { db, rid, now } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as F from './files.mjs';
import * as HO from './handoff.mjs';
import * as AT from './attention.mjs';
import * as IN from './inbox.mjs';
import * as SHOWN from './shown.mjs';
import * as PAGES from './pages.mjs';
import * as P from './platform.mjs';
import * as CTL from './control.mjs';
import { OPS as SETTINGS } from './settingsops.mjs';
import { OPS as AUDIO } from './audio.mjs';
import { OPS as VOICE } from './voiceops.mjs';
import * as MEET from './meetops.mjs';
import { OPS as WELCOME } from './welcome.mjs';
import { OPS as APPS } from './apps.mjs';
import { OPS as WATCH } from './watch.mjs';
import { audioFile } from './meetings.mjs';

const big = (k, v) => typeof v === 'bigint' ? Number(v) : v;
const send = (res, o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o ?? {}, big)); };
const page = (res, f, type, more = {}) => { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...more }); res.end(fs.readFileSync(new URL(f, import.meta.url))); };

// A Bot's threads, the one it is working in right now (at), and when anything was last said in any of them.
function chatsOf(a) {
  const threads = a.kind === 2 ? [] : TH.list(a.id).map(t => ({ ...TH.outline(t), last: T.lastAt(t.id) }));
  return { threads, at: TH.here(a.id), last: Math.max(T.lastAt(a.id), ...threads.map(t => t.last)) || a.createdAtMs };
}
// An operation on one thread that is not a main chat, named by x.thread.
const onThread = fn => async x => { const t = TH.get(String(x.thread || '')); return t && t.id !== t.bot ? fn(t, x) : { error: 'That chat no longer exists' }; };
const agentOut = a => ({ paused: CTL.isPaused(a.id), id: a.id, name: a.name, purpose: a.purpose || a.title || '', description: a.description || '', color: a.faceColor || a.avatarColor || '', shape: a.avatarShape || '',
  avatarUrl: a.avatarUrl || '', room: a.kind === 2, members: a.memberAgentIds || [], createdAt: a.createdAtMs, ...chatsOf(a) });
const rowOut = r => ({ seq: r.seq, u: r.updatedSeq, id: r.entryId, b: PAGES.lean(r.body) });
const handoffs = () => Object.fromEntries(Object.keys(db.agents).map(id => [id, HO.current(id)]).filter(([, h]) => h));

function state() {
  call('BotService/EnsureDefaultMainAgent');
  return { main: db.settings.mainAgentId, agents: Object.values(db.agents).map(agentOut), live: T.liveIds(), handoffs: handoffs(),
    needs: AT.listPending().length, unread: IN.unread(), name: db.settings.firstName || '' };
}

const SKIP = new Set(['node_modules', '.git', '.claude', '.cache', '__pycache__']);
function botFiles(agentId) {
  const root = path.join(P.DATA, 'bots', String(agentId || '').replace(/[^\w-]/g, ''));
  const out = [];
  const walk = (dir, depth) => {
    let list = []; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list) {
      if (d.name.startsWith('.') || SKIP.has(d.name)) continue;
      const abs = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth < 3) walk(abs, depth + 1); continue; }
      try { const st = fs.statSync(abs); out.push({ path: abs, name: path.relative(root, abs), size: st.size, at: st.mtimeMs, image: /\.(png|jpe?g|gif|webp)$/i.test(d.name) }); } catch {}
    }
  };
  walk(root, 0);
  return { files: out.sort((a, b) => b.at - a.at).slice(0, 120) };
}

const ALLOWED = [F.UPLOADS, path.join(os.homedir(), 'Brok'), path.join(P.DATA, 'bots'), path.join(os.homedir(), 'Downloads')];
function serveFile(req, res, p) {
  const abs = path.resolve(p || '');
  if (!ALLOWED.some(d => abs.startsWith(d + path.sep)) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) { res.writeHead(404); return res.end(); }
  F.stream(req, res, abs, { 'cache-control': 'private, max-age=3600' });
}

function serveShown(req, res, id) {
  const shown = SHOWN.pageOf(id);
  if (!shown) { res.writeHead(404); return res.end(); }
  res.writeHead(200, PAGES.headers(req.headers.host)); res.end(PAGES.seal(shown));
}

function serveMeeting(req, res, id) {
  const f = /^meet_\w+$/.test(id || '') && audioFile(id);
  if (!f) { res.writeHead(404); return res.end(); }
  F.stream(req, res, f, { 'cache-control': 'no-store' });
}

// Rows that change while the window is still reading are sent once, as they last stood: a streamed reply changes its
// row with every word, and a window that falls behind would otherwise be owed every copy.
const ROWS_MS = 50, MAX_OWED = 8 << 20;
// What a streaming row gained since the copy last sent: { field: added text }, or null when anything else changed.
function added(was, row) {
  if (!was.isStreaming || !row.isStreaming || Object.keys(was).length !== Object.keys(row).length) return null;
  const a = {};
  for (const k in row) {
    const x = was[k], y = row[k];
    if (x === y && k in was) continue;
    if (typeof x !== 'string' || typeof y !== 'string' || !y.startsWith(x)) return null;
    a[k] = y.slice(x.length);
  }
  return a;
}
function events(req, res) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  let full = false, gone = false, timer = null, last = 0;
  const write = (ev, data) => {
    if (gone) return;
    full = !res.write(`event: ${ev}\ndata: ${JSON.stringify(data, big)}\n\n`);
    if (res.writableLength > MAX_OWED) { gone = true; res.destroy(); }
  };
  const owed = new Map(), sent = new Map();
  // While a row streams, the window is sent only the text it gained, with the version it adds to (p). The first copy,
  // any other change and the finished row go whole.
  const wire = r => {
    const was = sent.get(r.seq), a = was && added(was.b, r.body);
    if (r.body.isStreaming && sent.size < 500) sent.set(r.seq, { u: r.updatedSeq, b: r.body }); else sent.delete(r.seq);
    return a ? { seq: r.seq, u: r.updatedSeq, id: r.entryId, p: was.u, a } : rowOut(r);
  };
  const flush = () => {
    clearTimeout(timer); timer = null; last = Date.now();
    const byChat = new Map();
    for (const [chat, row] of owed.values()) (byChat.get(chat) ?? byChat.set(chat, []).get(chat)).push(wire(row));
    owed.clear();
    for (const [agentId, rows] of byChat) write('rows', { agentId, rows });
  };
  const soon = () => { if (!timer && owed.size && !full) timer = setTimeout(() => full ? (timer = null) : flush(), Math.max(0, last + ROWS_MS - Date.now())); };
  const out = (ev, data) => { if (owed.size) flush(); write(ev, data); };
  res.on('drain', () => { full = false; soon(); });
  out('hello', { at: now() });
  const offs = [
    T.onRows((agentId, rows) => { for (const r of rows) owed.set(r.seq, [agentId, r]); soon(); }),
    T.onLive(agentId => out('live', { agentId, running: T.isLive(agentId), at: TH.here(agentId), handoff: HO.current(agentId) })),
    T.onRoster(agentId => out('roster', { agentId, agent: db.agents[agentId] ? agentOut(db.agents[agentId]) : null })),
    T.onStateChanged((agentId, families) => out('state', { agentId, families })),
    MEET.onChange(() => out('meeting', MEET.liveNews())),
  ];
  const hb = setInterval(() => out('ping', { needs: AT.listPending().length, unread: IN.unread() }), 15000);
  req.on('close', () => { gone = true; offs.forEach(f => f()); clearInterval(hb); clearTimeout(timer); owed.clear(); sent.clear(); });
}

const uploads = new Map();
function findFile(raw, agentId) {
  const home = os.homedir(), rel = String(raw || '').trim().replace(/^[`'"]+|[`'":,.]+$/g, '').replace(/^~(?=\/)/, home);
  const ok = abs => abs.startsWith(home + path.sep) || abs === home || abs.startsWith('/tmp/') || abs.startsWith('/Volumes/') || abs.startsWith('/private/');
  const lib = path.join(home, 'Brok', 'library');
  const roots = path.isAbsolute(rel) ? [''] : [agentId && path.join(P.DATA, 'bots', String(agentId).replace(/[^\w-]/g, '')), lib, path.join(home, 'Brok'), home].filter(Boolean);
  try { for (const d of fs.readdirSync(lib, { withFileTypes: true })) if (d.isDirectory()) roots.push(path.join(lib, d.name)); } catch {}
  for (const r of roots) { const abs = path.resolve(r || '/', rel); if (ok(abs) && fs.existsSync(abs)) return abs; }
  const base = path.basename(rel);
  if (base && !path.isAbsolute(rel)) for (const r of [agentId && path.join(P.DATA, 'bots', String(agentId).replace(/[^\w-]/g, '')), lib].filter(Boolean)) { const hit = search(r, base, 4); if (hit) return hit; }
  throw new Error('Could not find that file');
}
function search(dir, name, depth) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of ents) if (e.name === name) return path.join(dir, e.name);
  if (depth > 0) for (const e of ents) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') { const h = search(path.join(dir, e.name), name, depth - 1); if (h) return h; }
  return null;
}

const ASSETS = new Set(['app.js', 'chatlist.js', 'markdown.js', 'bridge.js', 'shown.js', 'shown.css', 'watches.js', 'watches.css', 'welcome.js', 'welcome.css', 'faces.js', 'ears.js', 'tape.js', 'voice.js', 'voicethreads.js', 'voicecheck.js', 'voicecheck.css', 'dictate.js', 'attach.js', 'speaker.js', 'ctxmenu.js', 'rightclick.js', 'trouble.js', 'kit.js', 'kit.css', 'modelpicker.js', 'modelpicker.css', 'apps.js', 'apps.css', 'applogos.js', 'logos.js', 'settings.js', 'settingsthinking.js', 'settingsusage.js', 'settingsrest.js', 'settingsvoice.js', 'settings.css', 'meeting.js', 'meetrec.js', 'meeting.css', 'tasks.js', 'tasks.css']);

const OPS = {
  ...SETTINGS, ...AUDIO, ...VOICE, ...MEET.OPS, ...WELCOME, ...APPS, ...WATCH,
  'background': async x => ({ items: (await import('./background.mjs')).list(String(x.agentId || '')) }),
  'background-add': async x => ({ items: (await import('./background.mjs')).add(String(x.agentId || ''), { text: x.text, path: x.path, name: x.name }) }),
  'background-remove': async x => ({ items: (await import('./background.mjs')).remove(String(x.agentId || ''), String(x.id || '')) }),
  'skill-files': async x => ({ skills: (await import('./skills.mjs')).overview(String(x.agentId || '')) }),
  'skill-rollback': async x => (await import('./skills.mjs')).rollback(String(x.agentId || ''), String(x.id || '')),
  followups: async x => ({ replies: await (await import('./followups.mjs')).forRow(String(x.thread || x.agentId || ''), String(x.rowId || '')) }),
  grab: async () => { const { mascotPost } = await import('./mascotlink.mjs'); const r = await mascotPost('/grab', {}, { timeoutMs: 120_000 }).catch(() => null); if (!r) return { error: 'The notch app is not running.' }; return r.json(); },
  point: async () => { const { mascotPost } = await import('./mascotlink.mjs'); const r = await mascotPost('/pick', {}, { timeoutMs: 60_000 }).catch(() => null); if (!r) return { error: 'The notch app is not running.' }; return r.json(); },
  send: x => call('BotService/SendUserMessage', { agentId: x.agentId, threadId: x.thread || '', text: String(x.text || ''), messageId: x.messageId || crypto.randomUUID(), sentAtMs: now(),
    attachmentPaths: (x.attachments || []).map(a => a.path), attachmentNames: (x.attachments || []).map(a => a.name), sendPage: x.taskId ? 1 : 0, taskId: x.taskId || '' }),
  retry: async x => {
    const E = await import('./engine.mjs'), id = String(x.agentId || ''), chat = String(x.thread || id);
    if (!db.agents[id] || TH.botOf(chat) !== id || E.runningIds().includes(id)) return { error: 'It is already working' };
    const asked = [];
    for (const r of T.back(chat)) {
      const b = r.body || r;
      if (b.kind === 'message' && b.role === 'user' && !b.fromAgent) asked.unshift(b.content);
      else if (asked.length && b.kind !== 'notice' && b.kind !== 'user-attachment') break;
    }
    if (!asked.length) return { error: 'There is nothing to try again' };
    E.sendUserMessage(id, `[Brok system] Your last attempt stopped because of a technical error. The user pressed Try again. Carry on with what they asked, without repeating steps that already finished. If a later message changes an earlier one, follow the later one. What they asked:\n\n${asked.join('\n\n').slice(-8000)}`, undefined, { thread: chat });
    return { ok: true };
  },
  interrupt: x => call('BotService/InterruptAgentRun', { agentId: x.agentId }),
  'stop-step': async x => (await import('./engine.mjs')).stopStep(String(x.agentId || '')),
  'live': async x => (await import('./engine.mjs')).liveReading(String(x.agentId || '')),
  fresh: x => call('BotService/StartFreshConversation', { agentId: x.agentId, threadId: x.thread || '' }),
  // A Bot's threads: its main chat first, then pinned, then the most recently used. Archived ones are included, marked.
  threads: x => ({ threads: chatsOf(db.agents[String(x.agentId || '')] ?? { kind: 2 }).threads }),
  'thread-new': x => { const t = TH.create(String(x.agentId || ''), { title: x.title }); return t ? { thread: TH.outline(t) } : { error: 'A new chat cannot be started there' }; },
  'thread-rename': onThread((t, x) => ({ thread: TH.outline(TH.rename(t.id, x.title)) })),
  'thread-pin': onThread((t, x) => ({ thread: TH.outline(TH.pin(t.id, x.on !== false)) })),
  'thread-archive': onThread((t, x) => ({ thread: TH.outline(TH.archive(t.id, x.on !== false)) })),
  'thread-move': onThread(async (t, x) => { const moved = (await import('./engine.mjs')).moveThread(t.id, String(x.to || '')); return moved ? { thread: TH.outline(moved) } : { error: `This chat cannot be moved there. If ${db.agents[t.bot]?.name || 'the Bot'} is working in it, stop it first.` }; }),
  'thread-delete': onThread(async t => (await import('./engine.mjs')).waitingIn(t.bot).includes(t.id) || !TH.remove(t.id) ? { error: `${db.agents[t.bot]?.name || 'The Bot'} is working in this chat. Stop it first.` } : { ok: true }),
  approve: x => call('BotService/ResolveAutoReviewApproval', { requestId: x.requestId, groupRequestIds: [], resolution: Number(x.resolution) || 1 }),
  widget: x => call('BotService/RespondWidget', { agentId: x.agentId, entryId: x.entryId, value: String(x.value) }),
  'widget-dismiss': x => call('BotService/DismissWidget', { agentId: x.agentId, entryId: x.entryId }),
  form: x => call('BotService/SubmitUserForm', { agentId: x.agentId, entryId: x.entryId, values: x.values || {} }),
  'form-dismiss': x => call('BotService/DismissUserForm', { agentId: x.agentId, entryId: x.entryId, mode: x.escalate ? 2 : 1 }),
  secret: x => call('BotService/SubmitSecret', { entryId: x.entryId, value: String(x.value || '') }),
  'draft-send': x => call('BotService/SendDraft', { agentId: x.agentId, entryId: x.entryId, imessage: x.imessage || {} }),
  'draft-discard': x => call('BotService/DiscardDraft', { agentId: x.agentId, entryId: x.entryId }),
  'handoff-end': x => call('BotService/EndBoxHandoff', { agentId: x.agentId, requestId: x.requestId, trigger: x.dismiss ? 3 : 1 }),
  'bot-create': x => call('BotService/CreateAgent', { name: String(x.name || 'Bot').slice(0, 40), purpose: x.purpose || '', title: x.purpose || '', description: x.description || '',
    avatarShape: x.shape || 'pebble', avatarColor: x.color || 'blue', kickstartRequested: true }),
  'bot-update': x => { const a = db.agents[x.id]; if (a && x.color) { a.faceColor = x.color; } return call('BotService/UpdateAgent', { id: x.id, name: x.name, title: x.purpose, description: x.description, avatarShape: x.shape, partialUpdate: true,
    ...(x.avatarDataUrl ? { avatarChange: { case: 'avatarDataUrl', value: x.avatarDataUrl } } : {}) }); },
  'bot-delete': x => { const r = call('BotService/DeleteAgent', { id: x.id }); T.emitRoster(x.id, 3); return r; },
  'room-create': x => call('BotService/CreateRoom', { name: x.name || 'Room', memberAgentIds: x.members || [] }),
  'set-main': x => call('BotService/SetMainAgent', { agentId: x.agentId }),
  search: x => call('BotService/SearchTranscripts', { query: String(x.q || ''), agentId: x.agentId || '', limit: 40, target: 0 }),
  'dictate-polish': async x => (await import('./polish.mjs')).polish({ text: x.text, app: 'Brok', title: `Chat with ${db.agents[x.agentId]?.name || 'a Bot'}`, before: x.before, agentId: x.agentId }),
  'dictate-language': async x => (await import('./speakin.mjs')).hear({ said: x.said }),
  'dictate-learn': async x => ({ learned: (await import('./vocab.mjs')).learn(x.heard, x.sent) }),
  transcribe: x => call('AiService/TranscribeAudio', { audio: Buffer.from(x.audio || '', 'base64'), mimeType: x.mime || 'audio/webm', language: '' }),
  speak: async x => { const r = await call('AiService/TextToSpeech', { text: String(x.text || ''), voiceId: x.voiceId || '' }); return { mime: r.mimeType || 'audio/mpeg', audio: Buffer.from(r.audio || []).toString('base64') }; },
  'box-hold': async x => { (await import('./box.mjs')).hold(x.agentId); return {}; },
  box: async x => { const BX = await import('./box.mjs'); return await BX.status(x.agentId, !!x.wake) || { needs: BX.needs() }; },
  'bot-files': x => botFiles(x.agentId),
  remember: async x => ({ text: (await import('./memory.mjs')).propose(String(x.agentId || ''), String(x.text || '').slice(0, 600), true) }),
  'task-add': async x => {
    const text = String(x.text || '').trim(); if (!text || !db.agents[x.agentId]) throw new Error('Nothing to add');
    const name = text.split('\n')[0].replace(/[*_#>`]/g, '').trim();
    return { task: (await import('./tasks.mjs')).upsert(x.agentId, { name: name.length > 90 ? name.slice(0, 89).trimEnd() + '…' : name, description: text === name ? '' : text }).id };
  },
  'bot-pause': x => {
    if (!db.agents[x.id]) throw new Error('No such Bot');
    if (x.id === db.settings.mainAgentId) throw new Error('Brok stays on so you can talk to it');
    if (!x.paused && CTL.pausedAll()) throw new Error('Every Bot is paused. Resume them in Settings, Bots.');
    const text = x.paused ? CTL.pause(x.id) : CTL.resume(x.id); T.emitRoster(x.id, 2); return { text };
  },
  trash: x => { if (!path.isAbsolute(String(x.path || ''))) throw new Error('Could not find that file'); const abs = findFile(x.path, x.agentId); if (!fs.statSync(abs).isFile()) throw new Error('Only files can go to the Trash from here'); P.trash(abs); return { path: abs }; },
  folder: x => F.folder(String(x.path || '')),
  'upload-begin': x => {
    const r = F.begin({ agentId: x.agentId, fileName: x.name, sizeBytes: x.size }, `http://127.0.0.1:${PORT}`);
    uploads.set(r.uploadToken, now()); return { token: r.uploadToken, url: r.put.url };
  },
  'upload-done': x => { if (!uploads.delete(x.token)) throw new Error('Upload expired'); const r = F.complete(x.token); if (!r.alias) throw new Error('Upload failed'); return { path: r.alias, name: r.fileName, type: r.contentType }; },
  tasks: x => call('BotService/ListAgentTasks', { agentId: x.agentId, includeRecentlyDone: true }),
  overview: async () => {
    const R = await import('./routines.mjs'); const TK = await import('./tasks.mjs');
    const tasks = [], routines = [];
    for (const a of Object.values(db.agents)) {
      if (a.kind === 2) continue;
      for (const t of TK.wireList(a.id, true).tasks) tasks.push({ ...t, agentId: a.id });
      for (const r of R.forAgent(a.id)) routines.push({ ...R.routineWire(r), agentId: a.id, enabled: r.isEnabled, schedule: r.schedule, lastRun: r.runs?.at(-1) || null });
    }
    return { tasks, routines };
  },
  model: async x => {
    const BM = await import('./models.mjs'); const a = db.agents[x.agentId];
    if (!a) throw new Error('No such Bot');
    return { brain: await BM.shown(a.id) };
  },
  board: async () => {
    const R = await import('./routines.mjs'), J = await import('./jobs.mjs'), list = Object.values(db.routines || {}), week = now() + 7 * 864e5;
    const soon = list.filter(r => r.isEnabled && db.agents[r.agentId]).map(r => ({ id: r.id, name: r.name, agentId: r.agentId, at: R.nextRun(r.schedule) || 0, morning: r.schedule === R.MORNING })).filter(r => r.morning || (r.at && r.at < week)).sort((a, b) => (a.at || week) - (b.at || week)).slice(0, 5);
    return { ...J.board({ routines: list, takeover: id => HO.current(id) }), soon };
  },
  'task-hand': async x => (await import('./jobs.mjs')).hand(String(x.agentId || ''), x.text),
  'task-move': async x => (await import('./jobs.mjs')).move(String(x.do || ''), x),
  'task-done': x => call('BotService/MarkAgentTaskDone', { agentId: x.agentId, taskId: x.taskId }),
  routines: x => call('BotService/ListAgentRoutines', { agentId: x.agentId }),
  'routine-toggle': x => call('BotService/SetAgentRoutineEnabled', { automationId: x.id, isEnabled: !!x.on }),
  'routine-run': x => call('BotService/RunAgentAutomationNow', { automationId: x.id }),
  skills: x => call('BotService/ListAgentSkills', { agentId: x.agentId }),
  memories: () => call('BotService/ListUserBotMemories', {}),
  reveal: x => { const abs = findFile(x.path, x.agentId); if (x.open) P.open(abs); else P.reveal(abs); return { ok: true, path: abs }; },
  account: async () => { const AC = await import('./accounts.mjs'); await AC.list().catch(() => {}); await AC.usage().catch(() => {}); return AC.menuStatus(); },
  profile: x => { if (x.firstName !== undefined) { db.settings.firstName = String(x.firstName).slice(0, 40); } return { name: db.settings.firstName || '' }; },
};

export async function route(req, res, p, input, isPost) {
  try {
    if (p === '/brok/app') return page(res, './app.html', 'text/html; charset=utf-8', { 'content-security-policy': PAGES.WINDOW_RULES });
    if (ASSETS.has(p.slice(6))) return page(res, './' + p.slice(6), p.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8');
    const u = new URL(req.url, 'http://x');
    if (p === '/brok/app/notch-picture') return page(res, './notch.webp', 'image/webp');
    if (p === '/brok/app/state') return send(res, state());
    if (p === '/brok/app/events') return events(req, res);
    if (p === '/brok/app/meeting-audio') return serveMeeting(req, res, new URL(req.url, 'http://x').searchParams.get('id'));
    if (p === '/brok/app/page-frame') return serveShown(req, res, u.searchParams.get('id'));
    if (p === '/brok/app/file') return serveFile(req, res, u.searchParams.get('path'));
    if (p === '/brok/app/rows') {
      const id = u.searchParams.get('agent'), before = Number(u.searchParams.get('before') || 0), limit = Math.min(400, Number(u.searchParams.get('limit') || 120));
      const got = T.list(id, before, limit + 1);
      return send(res, { rows: got.slice(-limit).map(rowOut), more: got.length > limit });
    }
    const op = OPS[p.slice('/brok/app/'.length)];
    if (!op) return send(res, { error: 'not found' }, 404);
    if (!isPost) return send(res, { error: 'POST json only' }, 405);
    return send(res, await op(input) ?? { ok: true });
  } catch (e) { send(res, { error: e.message }, 400); }
}
