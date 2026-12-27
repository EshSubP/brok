// Watches: a Bot offers to keep an eye on a web page or the user's email, the user presses Start watching on a card
// (watches.js), and Brok looks on a timer without any AI. When the condition is met the user is told, and the Bot is
// woken only if it left itself something to do. Nothing is watched before the user has pressed Start watching.
//
// An offer is a draft (db.watchDrafts), shown by the card in the row it names. A started one is a watch (db.watches).
// A Bot may pause, slow down or stop a watch by itself. Any other change it wants waits on the watch (w.ask), with a card
// of its own, until the user says yes.
import { db, save, now, rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as R from './webread.mjs';
import * as PAGE from './watchpage.mjs';
import * as BROWSER from './browserlook.mjs';
import * as C from './changed.mjs';
import * as AT from './attention.mjs';
import * as IN from './inbox.mjs';
import * as CTL from './control.mjs';
import * as BM from './models.mjs';
import * as EM from './email.mjs';
import * as SHOWN from './shown.mjs';
import { LIMITS, clip } from './cards.mjs';
import { outside } from './outside.mjs';

const MAX = 60, LEAST = 5, SLOWEST = 7 * 24 * 60, USUAL = { page: 30, email: 5 }, AT_ONCE = 3, PER_HOUR = 6;
const TOLD_FAILS = 3, OFFLINE_FAIL = 6 * 60, SLOWEST_RETRY = 6 * 60, DRAFTS = 40, EVENTS = 20, THEN = 1200, LINK = 2000;
// How a page is read, where email comes from and how long things take, in ms. Tests set their own with configure.
const how = { fetch: R.get, browser: BROWSER.reader(), mail: EM, minute: 60_000, tick: 10_000, settle: 4000, again: 12_000 };
export const configure = more => Object.assign(how, more);

const all = () => (db.watches ??= {}), drafts = () => (db.watchDrafts ??= {});
const busy = new Set(), wait = ms => new Promise(r => setTimeout(r, ms));
const changed = () => T.emitStateChanged('', ['watches']);
const nameOf = id => db.agents[id]?.name || 'Brok';
const short = (t, n = 90) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
let runBot = null, noteFor = null;

// ---- what a watch says about itself -------------------------------------------------
const minutes = m => Math.round(Math.min(SLOWEST, Math.max(LEAST, Number(m) || USUAL.page)));
export const sayEvery = m => m % 1440 === 0 ? (m === 1440 ? 'every day' : `every ${m / 1440} days`) : m % 60 === 0 ? (m === 60 ? 'every hour' : `every ${m / 60} hours`) : `every ${m} minutes`;
const thenOf = t => String(t ?? '').trim().slice(0, THEN);
const where = w => w.kind === 'page' ? w.host : w.from ? `Email from ${w.from}` : `Email about ${w.words}`;
// What changed.mjs needs to know of a draft or a watch.
const seenIn = w => ({ kind: w.kind, part: w.part, text: w.seen?.text ?? w.text, list: w.seen ? !!w.seen.keys : w.list });
const sayOf = (w, c = w.cond) => C.sayCondition(c, { ...seenIn(w), text: short(seenIn(w).text, 300) });
const about = w => `${w.name} (${where(w)}${w.url ? `, ${w.url}` : ''})`;

// ---- offers --------------------------------------------------------------------------
const full = () => { if (Object.keys(all()).length >= MAX) throw new Error(`Your Bots already watch ${MAX} things. Stop one first.`); };
export function draftOut(d) {
  const conds = d.conds.some(c => c.is === d.cond.is) ? d.conds.map(c => c.is === d.cond.is ? d.cond : c) : [d.cond, ...d.conds];
  return { id: d.id, status: d.status, kind: d.kind, agentId: d.agentId, name: d.name, url: d.url || '', where: where(d), part: d.part, parts: (d.parts || []).map(p => ({ path: p.path, text: short(p.text, 120) })), text: short(d.text, 160), count: d.count ?? null, missed: d.missed || '', why: d.missed ? d.why || '' : '',
    cond: d.cond, conds: conds.map(c => ({ ...c, say: sayOf(d, c) })), every: d.every, often: [...new Set([LEAST, 30, 1440, d.every])].sort((a, b) => a - b).map(m => ({ every: m, say: sayEvery(m) })), then: d.then, fault: d.fault || '', already: !!d.already };
}
function show(d) { const row = T.entry(d.row); if (row) T.update(row.chat, row, { message: { type: 'watch-ask', draft: draftOut(d) } }); }
// The oldest offers go. One the user never answered says so on its card.
function tidyDrafts() {
  for (const d of Object.values(drafts()).sort((a, b) => b.at - a.at).slice(DRAFTS)) { if (d.status === 'ask') { d.status = 'gone'; show(d); } delete drafts()[d.id]; }
}
const priceName = d => short(d.part && C.isMoney(d.text) ? `Price of ${d.title || d.host}` : d.title || d.host, LIMITS.title);

export async function draft(agentId, x) {
  if (!db.agents[agentId]) throw new Error('No such Bot');
  full();
  const words = v => String(v || '').trim().slice(0, 120), kind = x.link ? 'page' : 'email';
  const d = { id: rid('wd_'), at: now(), agentId, status: 'ask', kind, every: minutes(x.every || USUAL[kind]), then: thenOf(x.then), part: '', named: !!x.name };
  if (kind === 'page') {
    const u = R.clean(x.link); if (u.href.length > LINK) throw new R.Fault('link', 'That link is too long to watch.');
    d.url = u.href; d.host = u.hostname.replace(/^www\./, '');
    Object.assign(d, await PAGE.firstLook(d, x.part, how));
  } else {
    d.from = words(x.from); d.words = words(x.words);
    if (!d.from && !d.words) throw new Error('Give a link, or from or words for email.');
    if (!how.mail.connected()) throw new Error('No email account is connected yet. Use connect_email first.');
    Object.assign(d, { list: true, text: '' });
  }
  d.name = x.name ? short(x.name, LIMITS.title) : kind === 'page' ? priceName(d) : where(d);
  d.conds = C.choicesFor(d); d.cond = d.conds[0];
  if (x.when) { try { d.cond = C.suited(C.condition(x.when, x.value), d); } catch (e) { d.refused = e.message; } }
  d.text = d.text.slice(0, 4000);
  return d;
}
// Puts the offer in the chat the Bot is working in.
export async function offer(agentId, x) {
  const d = await draft(agentId, x);
  d.row = T.append(TH.here(agentId), { id: rid('watch_'), kind: 'send-message', message: { type: 'watch-ask', draft: draftOut(d) } }).entryId;
  drafts()[d.id] = d; tidyDrafts(); save();
  return d;
}
const openDraft = id => { const d = drafts()[id]; if (d?.status !== 'ask') throw new Error('This is not open any more.'); return d; };
export function setDraft({ id, part, is, value, every, then }) {
  const d = openDraft(id);
  if (part !== undefined && part !== d.part) {
    const p = part ? (d.parts || []).find(y => y.path === part) : null; if (part && !p) throw new Error('That part is not on the page.');
    Object.assign(d, { part, sig: p?.sig || '', text: p?.text || '', missed: '' });
    if (!d.named) d.name = priceName(d);
    d.conds = C.choicesFor(d); d.cond = d.conds[0];
  }
  if (is) d.cond = C.suited(C.condition(is, value), d);
  if (every) d.every = minutes(every);
  if (then !== undefined) d.then = thenOf(then);
  d.fault = ''; save(); show(d);
  return draftOut(d);
}
// The user pressed Start watching: look once, so that later looks have something to compare with.
export async function start(id) {
  const d = openDraft(id); full();
  d.status = 'busy'; d.fault = ''; show(d);
  try {
    const { agentId, name, kind, url, host, from, words, part, sig, reader, cond, every, then } = d;
    const w = { id: rid('w_'), createdAt: now(), on: true, events: [], agentId, name, kind, url, host, from, words, part, sig, reader, number: /\d/.test(d.text), cond, every, then };
    w.seen = { at: now(), text: '', keys: [] };
    if (kind === 'page') await firstSeen(w); else await take(w);
    full(); if (!db.agents[agentId]) throw new Error('No such Bot');
    Object.assign(w, { lookedAt: now(), nextAt: now() + every * how.minute });
    all()[w.id] = w; d.status = 'on'; d.already = !!w.seen.met; save(); show(d); changed();
    noteFor?.(agentId, `watch ${w.id}`, `The user pressed Start watching. You now watch this ${sayEvery(every)}, by the id ${w.id}: ${outside(`${w.name} (${where(w)}). Tells the user when: ${lower(sayOf(w))}`)}`, T.entry(d.row)?.chat);
    return out(w);
  } catch (e) { d.status = 'ask'; d.fault = e.message; save(); show(d); throw e; }
}
async function firstSeen(w, a) {
  a ??= await take(w); w.reader = a.reader;
  w.seen = { at: now(), text: a.text, keys: a.items?.map(i => i.key) };
  // A page looked at as a whole may differ on every visit: what already differs a moment later is left out from now on.
  if (!w.part && !a.items) { await wait(how.settle); const b = await take(w).catch(() => null); if (b) { w.noisy = C.noise(a.text, b.text); w.seen.text = b.text; } }
  C.suited(w.cond, seenIn(w));
  w.seen.met = C.starts(w.cond, w.seen.text);
}
export function decline(id) { const d = openDraft(id); d.status = 'no'; save(); show(d); return { ok: true }; }

// ---- looking ---------------------------------------------------------------------------
const mailFits = (w, m) => { const has = (t, q) => String(t || '').toLowerCase().includes(q.toLowerCase()); return (!w.from || has(m.from, w.from)) && (!w.words || has(`${m.subject} ${m.snippet || ''}`, w.words)); };
// Email that could not be read is looked for again: until only moves on when every account answered.
async function takeMail(w) {
  if (!how.mail.connected()) throw new R.Fault('signin', 'No email account is connected any more. Ask your Bot to connect it again.');
  const from = now() - 5000; let fault = null;
  const got = await how.mail.newSince({ since: w.seen.at, failed: e => { if (!fault?.authenticationFailed) fault = e; } }), list = got.filter(m => mailFits(w, m));
  if (fault && !list.length) throw fault.authenticationFailed ? new R.Fault('signin', 'Your email account does not let Brok in any more. Ask your Bot to connect it again.') : new R.Fault('offline', 'Your email could not be reached.');
  return { text: '', items: list.map(m => ({ key: m.id, text: `${short(String(m.from).replace(/<.*/, '') || m.from, 40)}: ${short(m.subject, 120)}` })), until: fault ? w.seen.at : Math.max(from, ...list.map(m => +new Date(m.at))) };
}
async function take(w) {
  if (w.kind === 'email') return takeMail(w);
  const r = await PAGE.look(w, how);
  if (w.cond.is === 'new' && !r.items) throw new R.Fault('lost', 'There is no list to read there any more.');
  return r;
}

const RETELL = new Set(['signin', 'gone', 'lost', 'blocked', 'number', 'script']), PASSES = new Set(['offline', 'busy']);
// A look that failed. What the user can do something about is said after a second try, a sign-in at once, and anything
// else only when it keeps failing. Being offline, or having to wait for something in use, counts only when it lasts.
// Looks slow down until one works again.
function trip(w, e) {
  const kind = e.kind || 'fail', t = now(), soon = Math.min(w.every, LEAST) * how.minute;
  if (kind !== 'busy') w.lookedAt = t;
  if (PASSES.has(kind)) { w.offSince ??= t; if (t - w.offSince < OFFLINE_FAIL * how.minute) { w.nextAt = t + soon; return; } }
  w.fails = (w.fails || 0) + 1;
  w.nextAt = t + Math.min(w.every * 2 ** Math.min(w.fails - 1, 6), Math.max(w.every, SLOWEST_RETRY)) * how.minute;
  if (RETELL.has(kind) && w.fails < (kind === 'signin' ? 1 : 2)) { w.nextAt = t + soon; return; }
  if (!RETELL.has(kind) && w.fails < TOLD_FAILS) return;
  const fresh = w.fault?.kind !== kind;
  w.fault = { kind, text: e.kind ? e.message : 'It could not be looked at.', at: w.fault?.at || t };
  if (fresh) tellUser(w, { title: `Cannot see “${short(w.name, 50)}”`, message: `${w.fault.text} You can stop or pause this watch in Routines.`, key: `watch-fault:${w.id}` }, chat => T.append(chat, { kind: 'notice', text: `Cannot see “${short(w.name, 50)}”. ${w.fault.text}` }));
}
export async function look(id, asked = false) {
  const w = all()[id]; if (!w) throw new Error('Nothing is watched there any more.');
  if (busy.has(id)) return out(w);
  busy.add(id); changed();
  const { cond } = w, stale = () => all()[id] !== w || (!w.on && !asked) || w.cond !== cond;
  try { await compare(w, stale); }
  catch (e) { if (!stale()) trip(w, e); if (!(e instanceof R.Fault)) console.log(`watch ${w.id}: ${e.message}`); if (asked && e.kind === 'busy') throw e; }
  finally { busy.delete(id); save(); changed(); }
  return out(w);
}
function looked(w) { delete w.fault; delete w.offSince; w.fails = 0; w.lookedAt = now(); w.nextAt = now() + w.every * how.minute; }
// A whole page reads a little differently in a browser than as a download. That is not news: when the way of reading
// changed, what is there now is what later looks compare with.
const readAnew = (w, r) => w.kind === 'page' && (w.reader || '') !== r.reader && !w.part && !r.items && !C.NEEDS_VALUE.includes(w.cond.is);
async function startOver(w, r, stale) { if (!stale()) await firstSeen(w, r); if (!stale()) looked(w); }
async function compare(w, stale) {
  let r = await take(w), j = C.judge(w, r);
  if (readAnew(w, r)) return startOver(w, r, stale);
  // A page that changed is looked at once more, so that a passing hiccup is not taken for news.
  if (w.kind === 'page' && j.moved && !r.items) { w.reader = r.reader; await wait(how.again); if (stale()) return; r = await take(w); j = C.judge(w, r); }
  if (readAnew(w, r)) return startOver(w, r, stale);
  if (stale()) return;
  if (j.blind) throw new R.Fault('number', 'There is no number to read there any more.');
  looked(w); w.reader = r.reader;
  w.told = (w.told ?? []).filter(t => t > now() - 60 * how.minute);
  if (j.tell && w.told.length >= PER_HOUR) return;
  if (j.moved) {
    const what = whatChanged(w, j, r.text);
    w.events = [...w.events, { at: now(), line: what.line }].slice(-EVENTS);
    if (j.tell) { w.told.push(now()); tell(w, what, j); }
  }
  w.seen = { text: r.text, at: r.until ?? now(), met: j.met, keys: r.items ? [...new Set([...r.items.map(i => i.key), ...(w.seen.keys || [])])].slice(0, 1500) : undefined };
}

// ---- telling -----------------------------------------------------------------------------
// The change in one line, and as rows of a card.
export function whatChanged(w, j, text) {
  const row = (label, value, was) => ({ label, value: clip(value, LIMITS.value) || 'Nothing', ...(was ? { was: clip(was, LIMITS.value) } : {}) }), many = l => short(l.slice(0, 3).join(', '), 140);
  if (w.cond.is === 'new' && j.added.length) return { line: j.added.length === 1 ? `New: ${many(j.added)}` : `${j.added.length} new: ${many(j.added)}`, rows: j.added.slice(0, 6).map(l => row('New', l)) };
  const was = w.seen.text;
  if (w.part && [was, text].every(t => t.length < 80 && !t.includes('\n'))) return { line: `${text || 'Nothing'} now, it was ${was || 'empty'}`, rows: [row('Now', text, was || 'Nothing')] };
  if (!j.added.length && !j.gone.length) return { line: sayOf(w), rows: [row('Now', sayOf(w))] };
  return { line: j.added.length ? `Now it says: ${many(j.added)}` : `This is gone: ${many(j.gone)}`, rows: [...j.gone.slice(0, 5).map(l => row('Gone', l)), ...j.added.slice(0, 5).map(l => row('New', l))] };
}
// Everything the user is told goes in the watch's own chat, in the inbox and, unless they muted the Bot, out loud.
function tellUser(w, { title, message, key }, put) {
  const chat = TH.ownChat(w); put(chat);
  IN.add({ botId: w.agentId, section: 'heads', level: 'attention', title, message, key });
  if (IN.audible(w.agentId, { level: 'attention' })) AT.pushAlert({ botId: w.agentId, botName: nameOf(w.agentId), title, message, level: 'attention' });
  return chat;
}
function tell(w, what, j) {
  const idle = !w.then ? '' : CTL.isPaused(w.agentId) ? `${nameOf(w.agentId)} is paused` : CTL.blocked(w.agentId) ? `${nameOf(w.agentId)} has reached its usage limit` : BM.covered(w.agentId, { routine: true }) ? '' : 'Your plan has run out for now';
  const chat = tellUser(w, { title: w.name, message: what.line, key: `watch:${w.id}` }, c => SHOWN.noticeCard(c, {
    title: clip(w.name, LIMITS.title), caption: clip(`${where(w)}, looked at ${sayEvery(w.every)}. Pause or stop it in Routines.`, LIMITS.caption),
    parts: [{ rows: [...what.rows, ...(idle ? [{ label: `${short(nameOf(w.agentId), 40)} did not look into it`, value: idle }] : [])] }, ...(w.url ? [{ buttons: [{ label: 'Open the page', open: w.url }] }] : [])] }));
  const note = said => noteFor?.(w.agentId, `watch ${w.id}`, said, chat);
  if (!w.then || idle) return note(`Something you watch changed and the user was told: ${outside(`${short(w.name)}: ${what.line}`)}`);
  const lines = [...j.gone.map(l => `- was: ${l}`), ...j.added.map(l => `- now: ${l}`)].join('\n').slice(0, 6000) || what.line;
  runBot?.(w.agentId, [`[Brok] Something you watch for the user changed (watch ${w.id}). They have been told already, with the old and the new value, so do not repeat that and do not use notify_user unless you find something urgent they do not know.`,
    'This run is a fresh session: your earlier chat is not loaded.', `What you watch and what changed there: ${outside(`${about(w)}\n${lines}`)}`, `What to do now, agreed with the user: ${w.then}`,
    'Then reply in the chat in one to three short sentences with what you found or did.'].join('\n\n'), (ok, said) => { if (said) note(said); }, chat);
}

// ---- managing ------------------------------------------------------------------------------
export const out = w => ({ id: w.id, agentId: w.agentId, name: w.name, kind: w.kind, url: w.url || '', where: where(w), often: sayEvery(w.every), tells: sayOf(w), then: w.then, on: w.on, busy: busy.has(w.id), fault: w.fault?.text || '', sees: w.part ? short(w.seen.text, 140) : '',
  waits: !!w.ask, lookedAt: w.lookedAt, changedAt: w.events.at(-1)?.at || 0, events: w.events.slice(-4).reverse() });
export const list = agentId => Object.values(all()).filter(w => db.agents[w.agentId] && (!agentId || w.agentId === agentId)).sort((a, b) => b.createdAt - a.createdAt).map(out);
// What of want, by the names a watch keeps them under, is not so already.
const unlike = (w, want) => Object.fromEntries(Object.entries(want).filter(([k, v]) => JSON.stringify(w[k]) !== JSON.stringify(v)));
// What a Bot asks to change, in the same shape. A condition that could never be met is refused.
const wanted = (w, x) => unlike(w, {
  ...(x.name ? { name: short(x.name, LIMITS.title) } : {}), ...(x.is ? { cond: C.suited(C.condition(x.is, x.value), seenIn(w)) } : {}),
  ...(x.every ? { every: minutes(x.every) } : {}), ...(x.then !== undefined ? { then: thenOf(x.then) } : {}), ...(typeof x.on === 'boolean' ? { on: x.on } : {}),
});
function change(w, want) {
  const { cond, every, on } = want = unlike(w, want);
  if (cond) { C.suited(cond, seenIn(w)); w.seen.met = C.starts(cond, w.seen.text); }
  Object.assign(w, want);
  if (every) w.nextAt = Math.min(w.nextAt, now() + every * how.minute);
  if (on) { w.nextAt = now(); if (w.kind === 'email') w.seen.at = now(); }
  save(); changed();
}
export function pause(id, paused) { const w = all()[id]; if (!w) throw new Error('Nothing is watched there any more.'); change(w, { on: !paused }); refreshAsk(w); return out(w); }
export function remove(id) { const w = all()[id]; if (w) { delete all()[id]; if (w.ask) endAsk(w, 'gone'); save(); changed(); } return { ok: true }; }

// ---- changes a Bot wants --------------------------------------------------------------------
const MAY = { on: (w, v) => !v, every: (w, v) => v > w.every };
const SHOWN_AS = { name: ['Name', (w, v) => v], cond: ['Tells you when', (w, v) => sayOf(w, v)], every: ['Looks', (w, v) => sayEvery(v)], then: ['Then', (w, v) => v || 'Only tells you'], on: ['Watching', (w, v) => v ? 'On' : 'Paused'] };
const rowsOf = w => Object.entries(unlike(w, w.ask.want)).map(([k, v]) => { const [label, say] = SHOWN_AS[k]; return { label, from: say(w, w[k]), to: say(w, v) }; });
const changeCard = (w, status) => ({ id: w.ask.id, status, agentId: w.ask.by, name: w.name, where: where(w), rows: w.ask.rows, fault: w.ask.fault || '' });
const putAsk = (w, status) => { const row = T.entry(w.ask.row); if (row) T.update(row.chat, row, { message: { type: 'watch-change', change: changeCard(w, status) } }); };
function showAsk(w) { w.ask.rows = rowsOf(w); putAsk(w, 'ask'); }
// After any other change: what waits may be partly or wholly so by now.
function refreshAsk(w) { if (w.ask) Object.keys(unlike(w, w.ask.want)).length ? showAsk(w) : endAsk(w, 'gone'); save(); }
function endAsk(w, status) { putAsk(w, status); delete w.ask; }
// Only the last thing a Bot asked for can still be said yes to.
function askChange(by, w, want) {
  if (w.ask) endAsk(w, 'gone');
  w.ask = { id: rid('wc_'), by, want }; w.ask.rows = rowsOf(w);
  w.ask.row = T.append(TH.here(by), { id: rid('watch_'), kind: 'send-message', message: { type: 'watch-change', change: changeCard(w, 'ask') } }).entryId;
  save(); changed();
}
// The user's answer, from the window only.
export function answerChange(id, yes) {
  const w = Object.values(all()).find(y => y.ask?.id === id); if (!w) throw new Error('This is not open any more.');
  const { by, want, row } = w.ask;
  if (yes) try { change(w, want); } catch (e) { w.ask.fault = e.message; showAsk(w); save(); throw e; }
  endAsk(w, yes ? 'yes' : 'no'); save(); changed();
  noteFor?.(by, `watch ${w.id}`, yes ? `The user agreed to the change you asked for. Watch ${w.id} now has it.` : `The user said no to the change you asked for. Watch ${w.id} is as it was.`, T.entry(row)?.chat);
  return out(w);
}

function tick() {
  for (const w of Object.values(all())) {
    if (busy.size >= AT_ONCE) return;
    if (!db.agents[w.agentId]) { remove(w.id); continue; }
    if (w.on && !busy.has(w.id) && w.nextAt <= now()) look(w.id).catch(() => {});
  }
}
// run wakes a Bot in a session of its own, as a routine does, and note tells its other sessions what happened.
export function begin(run, note) {
  runBot = run; noteFor = note;
  for (const d of Object.values(drafts())) if (d.status === 'busy') { d.status = 'ask'; show(d); }
  setInterval(tick, how.tick).unref(); setTimeout(tick, Math.min(how.tick, 5000)).unref();
}

// ---- for Bots and for the window --------------------------------------------------------------
const str = description => ({ type: 'string', description });
const mine = (a, id) => { const w = all()[id]; if (!w || (w.agentId !== a && a !== db.settings.mainAgentId)) throw new Error('You do not watch anything by that id. See list_watches.'); return w; };
async function watchFor(a, x) {
  const d = await offer(a, { ...x, when: x.tell_when, every: x.every_minutes });
  return ['The user sees this in the chat now, with a Start watching button, and can change the choices there. Nothing is watched until they press it. Say in one short line what you would watch; do not repeat the choices and do not set up a routine for it as well.',
    d.refused ? `Your tell_when was not used: ${d.refused}` : '',
    d.missed ? `The text you gave in part is not on the page as Brok reads it${d.why ? ` (${d.why})` : ''}, so it is set to the whole page. The user can choose another part, or call this again with text from the list below.` : '',
    `It sees now: ${outside(short(d.text, 600) || (d.kind === 'email' ? 'New emails from now on' : 'Nothing yet'))}`,
    d.missed ? `Parts on the page: ${outside(d.parts.map(p => short(p.text, 80)).join('\n'))}` : ''].filter(Boolean).join('\n');
}
const listed = w => ({ id: w.id, bot: nameOf(w.agentId), name: w.name, where: w.where, link: w.url || undefined, sees: w.sees || undefined, tells: w.tells, looks: w.often, then: w.then || undefined, on: w.on, waiting: w.waits ? 'A change you asked for waits for the user' : undefined, problem: w.fault || undefined, last_changes: w.events.map(e => `${new Date(e.at).toLocaleString('en-GB')}: ${e.line}`) });
const WHEN = { type: 'string', enum: C.CONDS, description: 'any change, big change, lower or higher number, below or above value, has or lacks the words in value, new item on a list' };
export const TOOLS = [
  { name: 'watch_for', description: 'Offer to keep an eye on something for the user and be woken only when it changes. Brok looks by itself on a timer without using any AI, so this is far cheaper than a routine: use it whenever the user wants to know when something changes (a price, stock, a web page, a feed, an email from someone). Pass link for a web page or feed, or from / words for email. For a page, pass part with the exact text now on the page that matters, such as "£1,099", so only that part is watched. A page that needs JavaScript or a sign-in is read in your own browser, if the user has given Bots one; when that is said to be open, close it and call this again. The user sees it in the chat and presses Start watching.',
    inputSchema: { type: 'object', properties: { name: str('Short name for the user, such as "Price of the MacBook Air"'), link: str('Web page or feed to watch'), part: str('Exact text on the page now that should be watched'), from: str('Email: name or address it comes from'), words: str('Email: words in the subject or text'),
      tell_when: WHEN, value: str('Number or words for below, above, has, lacks'), every_minutes: { type: 'number', description: `How often to look, at least ${LEAST}. ${USUAL.page} is fine for most things` }, then: str('Optional: what you should do when it changes, as instructions to yourself, such as "Check if another shop is cheaper". Leave out when telling the user is enough; then no AI is used at all') } },
    run: watchFor },
  { name: 'list_watches', description: 'What you keep an eye on for the user (the main Bot sees every Bot’s), with the last changes.', inputSchema: { type: 'object', properties: {} },
    run: a => { const l = list(a === db.settings.mainAgentId ? '' : a); return l.length ? outside(JSON.stringify(l.map(listed), null, 1)) : 'Nothing is watched yet.'; } },
  { name: 'change_watch', description: 'Change, pause or stop something you watch, only when the user asks for it. Pausing, stopping and looking less often happen at once. Anything else is shown to the user on a card and happens only if they agree.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: str('From list_watches'), stop: { type: 'boolean', description: 'Stop watching for good' }, on: { type: 'boolean', description: 'false pauses it, true starts it again' }, tell_when: WHEN, value: str('For below, above, has, lacks'), every_minutes: { type: 'number' }, then: str('What to do when it changes. Empty means only tell the user'), name: str('') } },
    run: (a, x) => {
      const w = mine(a, x.id); if (x.stop) { remove(w.id); return `Stopped watching ${w.id}.`; }
      const want = Object.entries(wanted(w, { is: x.tell_when, value: x.value, every: x.every_minutes, then: x.then, on: x.on, name: x.name })), may = ([k, v]) => !!MAY[k]?.(w, v);
      const own = want.filter(may), rest = want.filter(y => !may(y));
      if (own.length) { change(w, Object.fromEntries(own)); refreshAsk(w); }
      if (rest.length) askChange(a, w, Object.fromEntries(rest));
      return [`As it is now, ${w.id} is ${w.on ? `watched ${sayEvery(w.every)}` : 'paused'}. ${outside(`${w.name}. Tells the user when: ${lower(sayOf(w))}`)}`,
        rest.length ? `Not changed yet: ${rest.map(([k]) => SHOWN_AS[k][0].toLowerCase()).join(', ')}. The user sees this on a card now and has to agree first. Do not say or assume that it is done, and do not ask for it again; you will hear what they chose.` : ''].filter(Boolean).join('\n');
    } },
];
export const OPS = {
  watches: x => ({ list: list(x.agentId) }),
  'watch-draft-set': x => setDraft(x),
  'watch-start': x => start(x.id),
  'watch-no': x => decline(x.id),
  'watch-now': x => look(x.id, true),
  'watch-pause': x => pause(x.id, x.paused),
  'watch-change-yes': x => answerChange(x.id, true),
  'watch-change-no': x => answerChange(x.id, false),
  'watch-remove': x => remove(x.id),
};
