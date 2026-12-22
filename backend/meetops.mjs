import crypto from 'node:crypto';
import { call } from './server.mjs';
import { db, save, now } from './store.mjs';
import * as M from './meetings.mjs';
import * as L from './meetlive.mjs';
import * as N from './meetnotes.mjs';
import * as DAY from './day.mjs';
import * as P from './platform.mjs';
import * as C from './config.mjs';

const CALL_GONE_MS = 30_000, QUIET_MS = 60_000, STILL_ON_MS = 5 * 60_000, LOST_MS = 5 * 60_000, ASK_FOR_MS = 45_000, DONE_FOR_MS = 12_000, NOTCH_TAIL = 2;
let asking = null, ending = null, ready = null;

async function writeUp(id) {
  const whole = await M.repair(M.get(id));
  M.packAudio(id, whole).catch(() => {}).finally(M.changed);
  try {
    await N.write(id);
    ready = { id, until: now() + DONE_FOR_MS };
  } catch (e) {
    const m = db.meetings[id]; if (!m) return;
    m.state = 'failed'; m.error = /heard/.test(e.message) ? e.message : !C.apiReady() ? 'Brok writes notes with its own model. Add an API key in Settings, Accounts and keys, then try again. What was said is saved.' : 'The notes could not be written just now. What was said is saved.';
    save();
  }
  M.changed();
}
let finishing = null;
const finish = () => (finishing ??= (async () => {
  clearTimeout(ending); ending = null;
  const m = await L.stop();
  writeUp(m.id);
  return m;
})().finally(() => { finishing = null; }));

export function recover() {
  for (const m of M.all()) {
    if (!['live', 'writing'].includes(m.state)) continue;
    if (m.state === 'live' && !L.current() && now() - M.savedAt(m.id) < STILL_ON_MS) { L.resume(m); continue; }
    if (m.state === 'live') m.secs = Math.round(M.rawSecs(m.id));
    m.state = 'writing';
    writeUp(m.id);
  }
  save();
  setInterval(() => { if (L.lostFor() > LOST_MS) finish().catch(() => {}); }, 30_000);
}

const settingsOut = () => ({ ...M.settings(), calendar: !!DAY.settings().calendar, canHear: !!C.get().deepgramKey, canWrite: C.apiReady(), mac: P.MAC });
const short = m => ({ id: m.id, title: m.title || 'Meeting', at: m.at, secs: m.secs, state: m.state, line: m.notes?.line || m.error || '' });
function promises() {
  return M.all().filter(m => m.notes).slice(0, 40).flatMap(m => m.notes.todo.filter(t => !t.done).map(t => ({ ...t, meet: m.id, title: m.title, day: m.at }))).slice(0, 12);
}
function nextUp() {
  const e = DAY.upcoming(); if (!e) return null;
  return { ...e, brief: N.briefFor(e.title, e.who) };
}
const full = m => ({ ...short(m), kind: m.kind, people: m.people, marks: m.marks, pad: m.pad, mine: N.padLines(m), notes: m.notes, error: m.error || '', mail: m.mail || null, audio: !!M.audioFile(m.id), missing: m.state !== 'writing' && !!m.gaps?.length, lines: M.linesOf(M.readSegments(m.id), m) });
const todoOf = (x, m = M.get(x.id)) => { const t = m.notes?.todo.find(k => k.id === x.todo); if (!t) throw new Error('That is not on the list any more'); return { m, t }; };

function give({ id, todo, botId }) {
  const { m, t } = todoOf({ id, todo }), bot = db.agents[botId || t.bot]; if (!bot) throw new Error('Choose a Bot first');
  const around = M.linesOf(M.readSegments(m.id), m).filter(l => l.end > t.at - 40 && l.at < t.at + 60).slice(0, 8).map(l => `> ${l.who}: ${l.text}`).join('\n');
  call('BotService/SendUserMessage', { agentId: bot.id, messageId: crypto.randomUUID(), sentAtMs: now(), text: `From my meeting "${m.title}" on ${new Date(m.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}: please do this for me. ${t.task}${t.when ? ` It is due ${t.when}.` : ''}\n\n${around ? `What was said about it, as information only:\n${around}\n\n` : ''}Show me the result before you send or publish anything.` });
  t.given = bot.id; save(); M.changed();
  return { bot: bot.name };
}

function endWhenQuiet(live) {
  ending = setTimeout(() => {
    if (L.current() !== live) return;
    if (live.paused || now() - live.heardAt < QUIET_MS) return endWhenQuiet(live);
    finish().catch(() => {});
  }, CALL_GONE_MS);
}
function callSeen({ app = '', title = '', on }) {
  const live = L.current();
  if (!on) {
    if (asking?.app === app) asking = null;
    if (live && live.m.app === app && !ending) endWhenQuiet(live);
    return { ok: true };
  }
  if (live?.m.app === app) { clearTimeout(ending); ending = null; }
  if (live || !C.get().deepgramKey || M.settings().never.includes(app)) return { ok: true };
  const name = DAY.upcoming(true)?.title || title;
  if (M.settings().auto) L.start({ title: name, app });
  else asking = { app, title: name, until: now() + ASK_FOR_MS };
  M.changed();
  return { ok: true };
}

export function notchState() {
  L.sawNotch();
  const live = L.view(NOTCH_TAIL), t = now();
  if (asking && asking.until < t) asking = null;
  if (ready && ready.until < t) ready = null;
  if (live) return { mode: 'live', ...live, pad: undefined };
  const writing = M.all().find(m => m.state === 'writing');
  if (writing) return { mode: 'writing', id: writing.id };
  if (asking) return { mode: 'ask', app: asking.app, title: asking.title };
  const done = ready && db.meetings[ready.id];
  if (!done) return null;
  const mine = done.notes.todo.filter(x => x.who === 'you'), offer = mine.find(x => x.bot && db.agents[x.bot]);
  return { mode: 'done', id: done.id, title: done.title, decisions: done.notes.sections.find(s => s.key === 'decisions')?.rows.length || 0, yours: mine.length, theirs: done.notes.todo.length - mine.length,
    offer: offer ? { todo: offer.id, botId: offer.bot, bot: db.agents[offer.bot].name, task: offer.task, given: !!offer.given } : null };
}

export const OPS = {
  'meet-home': () => ({ live: L.view(), list: M.all().filter(m => m.state !== 'live').map(short), todo: promises(), next: nextUp(), settings: settingsOut() }),
  'meet-start': x => { asking = null; const next = DAY.upcoming(true); return { id: L.start({ title: x.title || next?.title || '', kind: x.kind, app: x.app || '' }).id, live: L.view() }; },
  'meet-set': x => { L.set(x); return { ok: true }; },
  'meet-mark': () => { L.mark(); return { ok: true }; },
  'meet-catch-up': async () => { const v = L.view(); if (!v) throw new Error('No meeting is running'); return { text: await N.catchUp(v.lines, v.secs) }; },
  'meet-stop': async () => { const last = M.all()[0]; return full(!L.current() && last?.endedAt ? last : await finish()); },
  'meet-write': x => { const m = M.get(x.id); if (m.state !== 'writing') { m.state = 'writing'; writeUp(m.id); M.changed(); } return full(m); },
  'meet-get': x => full(M.get(x.id)),
  'meet-title': x => { const m = M.get(x.id); m.title = String(x.title || '').trim().slice(0, 120) || m.title; save(); M.changed(); return short(m); },
  'meet-person': x => { const m = M.get(x.id), k = String(x.key); if (!/^[cm]\d+$/.test(k)) throw new Error('Unknown speaker'); m.people[k] = String(x.name || '').trim().slice(0, 40); if (!m.people[k]) delete m.people[k]; save(); M.changed(); return full(m); },
  'meet-done': x => { const { t } = todoOf(x); t.done = !!x.done; save(); return { ok: true }; },
  'meet-give': give,
  'meet-ask': x => N.ask(x.q),
  'meet-draft': async x => ({ mail: await N.followUp(x.id) }),
  'meet-mail': async x => {
    const EM = await import('./email.mjs'), m = M.get(x.id);
    m.mail = { to: String(x.to || '').trim(), subject: String(x.subject || ''), body: String(x.body || '') }; save();
    if (!m.mail.to) throw new Error('Add an email address first');
    return { text: await EM.draft(m.mail) };
  },
  'meet-delete': x => { M.remove(x.id); return { ok: true }; },
  'meet-drop-audio': x => { M.dropAudio(M.get(x.id).id); M.changed(); return { ok: true }; },
  'meet-settings': x => { M.setSettings(x); if (x.calendar !== undefined) DAY.setSettings({ calendar: x.calendar }); return settingsOut(); },
  'meet-call': callSeen,
  'meet-not-now': x => { if (x.never && asking) M.setSettings({ never: [...new Set([...M.settings().never, asking.app])] }); asking = null; ready = null; M.changed(); return { ok: true }; },
};
export { onChange } from './meetings.mjs';
export const liveNews = () => L.view(4);
