import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../store.mjs';
import * as T from '../transcript.mjs';
import * as TH from '../threads.mjs';

let n = 0;
const bot = (more = {}) => { const id = `bot-${++n}`; db.agents[id] = { id, name: `Bot ${n}`, createdAtMs: 1000 + n, ...more }; return id; };
const say = (chat, content) => T.append(chat, { kind: 'message', role: 'user', content });
const titles = b => TH.list(b).map(t => t.title || 'main');

test('a Bot has a main chat with its own id, made when first asked for', () => {
  const b = bot(), main = TH.get(b);
  assert.deepEqual(TH.outline(main), { id: b, bot: b, title: '', kind: 'main', createdAt: db.agents[b].createdAtMs, activeAt: db.agents[b].createdAtMs, archivedAt: 0, pinned: false });
  assert.equal(TH.get(b), main);
  assert.equal(TH.botOf(b), b);
  assert.equal(TH.get('nobody'), null);
  assert.equal(TH.botOf('room:x:y'), null);
});

test('a new thread belongs to its Bot and takes its title from the first thing said', () => {
  const b = bot(), t = TH.create(b);
  assert.match(t.id, /^th_/);
  assert.deepEqual([t.bot, t.kind, t.title, TH.botOf(t.id)], [b, 'chat', '', b]);
  TH.titleFrom(t.id, '  Plan the   trip to Lisbon\nwith a second line that goes on for a very long time indeed, far past what fits  ');
  assert.equal(t.title, 'Plan the trip to Lisbon with a second line that goes on for ');
  TH.titleFrom(t.id, 'later words'); TH.titleFrom(b, 'said in main');
  assert.equal(t.title.startsWith('Plan the trip'), true);
  assert.equal(TH.get(b).title, '');
  assert.equal(TH.create('nobody'), null);
  assert.equal(TH.create(bot({ kind: 2 })), null);
});

test('the list shows the main chat first, then pinned, then the most recently used', () => {
  const b = bot(), [x, y, z] = ['x', 'y', 'z'].map(title => TH.create(b, { title }));
  x.activeAt = 10; y.activeAt = 30; z.activeAt = 20; [x, y, z].forEach(TH.keep);
  assert.deepEqual(titles(b), ['main', 'y', 'z', 'x']);
  TH.pin(x.id, true);
  assert.deepEqual(titles(b), ['main', 'x', 'y', 'z']);
  TH.touch(z.id);
  assert.deepEqual(titles(b), ['main', 'x', 'z', 'y']);
  assert.deepEqual(TH.list('nobody'), []);
});

test('rename, pin and archive change a thread, and never the main chat', () => {
  const b = bot(), t = TH.create(b, { title: 'old' });
  TH.rename(t.id, ' new name '); TH.pin(t.id, true);
  assert.deepEqual([t.title, t.pinned, t.archivedAt], ['new name', true, 0]);
  TH.archive(t.id, true);
  assert.ok(t.archivedAt > 0);
  assert.equal(t.pinned, false);
  TH.archive(t.id, false);
  assert.equal(t.archivedAt, 0);
  for (const change of [TH.rename, TH.pin, TH.archive]) assert.equal(change(b, 'x'), null);
  assert.deepEqual([TH.get(b).title, TH.get(b).pinned, TH.get(b).archivedAt], ['', false, 0]);
  assert.equal(TH.rename('nobody', 'x'), null);
});

test('watchers of a Bot are told when its list of threads changes', () => {
  const b = bot(), heard = [], off = T.onStateChanged((id, families) => heard.push([id, families.join()]));
  const t = TH.create(b); TH.rename(t.id, 'a'); TH.pin(t.id, true); TH.archive(t.id, true); TH.touch(b); TH.remove(t.id); off();
  assert.deepEqual(heard, Array(6).fill([b, 'threads']));
});

test('deleting a thread removes its messages and history, and leaves the Bot and its other chats', () => {
  const b = bot(), t = TH.create(b), other = TH.create(b);
  say(t.id, 'gone'); say(other.id, 'stays'); say(b, 'main stays');
  TH.history(t.id, 'api').push({ role: 'user', content: 'x' }); TH.keepHistory(t.id, 'api');
  assert.equal(TH.remove(t.id), true);
  assert.deepEqual([T.count(t.id), TH.get(t.id), TH.history(t.id, 'api').length], [0, null, 0]);
  assert.deepEqual([T.count(other.id), T.count(b)], [1, 1]);
  assert.deepEqual(TH.list(b).map(x => x.id), [b, other.id]);
  assert.equal(TH.remove(b), false);
  assert.equal(TH.remove('nobody'), false);
});

test('a thread deleted while a turn still holds it is not written back', () => {
  const b = bot(), t = TH.create(b, { title: 'held' });
  TH.remove(t.id);
  t.sessionId = 'late'; TH.keep(t);
  assert.equal(TH.get(t.id), null);
  assert.deepEqual(TH.list(b).map(x => x.id), [b]);
});

test('the thread a Bot is working in cannot be deleted', () => {
  const b = bot(), t = TH.create(b);
  TH.enter(b, t.id);
  assert.equal(TH.remove(t.id), false);
  TH.leave(b);
  assert.equal(TH.remove(t.id), true);
});

test('deleting a Bot removes all its threads and their messages', () => {
  const b = bot(), t = TH.create(b), keepBot = bot(), kept = TH.create(keepBot);
  say(b, 'a'); say(t.id, 'b'); say(kept.id, 'c');
  TH.removeBot(b); delete db.agents[b];
  assert.deepEqual([T.count(b), T.count(t.id), TH.get(t.id), TH.get(b)], [0, 0, null, null]);
  assert.equal(T.count(kept.id), 1);
});

test('here is the main chat, or the thread the Bot entered, until it leaves', () => {
  const b = bot(), t = TH.create(b);
  assert.equal(TH.here(b), b);
  TH.enter(b, t.id);
  assert.equal(TH.here(b), t.id);
  TH.enter(b, b);
  assert.equal(TH.here(b), b);
  TH.enter(b, t.id); TH.leave(b);
  assert.equal(TH.here(b), b);
});

test('find looks for an entry in every thread of one Bot, and in no other Bot', () => {
  const b = bot(), t = TH.create(b), stranger = bot();
  const inThread = say(t.id, 'in a thread'), inMain = say(b, 'in main');
  assert.equal(TH.find(b, inThread.entryId), inThread);
  assert.equal(TH.find(b, inThread.entryId).chat, t.id);
  assert.equal(TH.find(b, inMain.entryId), inMain);
  assert.equal(TH.find(stranger, inThread.entryId), null);
  assert.equal(TH.find(b, 'no-such-entry'), null);
});

test('session state is kept with the thread, each thread its own', () => {
  const b = bot(), t = TH.create(b), main = TH.get(b);
  main.sessionId = 'main-session'; TH.keep(main);
  t.sessionId = 'thread-session'; t.cliSessions = { codex: 'c1' }; TH.keep(t);
  assert.deepEqual([TH.get(b).sessionId, TH.get(t.id).sessionId, TH.get(t.id).cliSessions], ['main-session', 'thread-session', { codex: 'c1' }]);
  assert.equal('sessionId' in TH.outline(t), false);
});

test('forget drops what the model remembers of a thread and keeps its messages and its place in the list', () => {
  const b = bot(), t = TH.create(b, { title: 'kept' });
  say(t.id, 'still here');
  Object.assign(t, { sessionId: 's', contextTokens: 9, localSession: 'l', cliSessions: { codex: 'c' }, laneSeen: { api: 1 }, handover: { text: 'note' }, pinned: true });
  const held = TH.history(t.id, 'api'); held.push({ role: 'user', content: 'x' }); TH.keepHistory(t.id, 'api');
  TH.forget(t.id);
  for (const k of ['sessionId', 'contextTokens', 'localSession', 'cliSessions', 'laneSeen']) assert.equal(t[k], undefined, k);
  assert.deepEqual([t.title, t.pinned, t.handover.text, T.count(t.id), TH.history(t.id, 'api').length], ['kept', true, 'note', 1, 0]);
  assert.equal(held.length, 1);
  Object.assign(t, { sessionId: 's2', contextTokens: 5, localSession: 'l2' });
  TH.forget(t.id, { keepSession: true });
  assert.deepEqual([t.sessionId, t.contextTokens, t.localSession], ['s2', 5, undefined]);
  assert.equal(TH.forget('nobody'), null);
});

test('session state found on a Bot moves to its main chat, with the histories the old store kept', () => {
  const b = bot({ sessionId: 's1', contextTokens: 7, cliSessions: { codex: 'c' }, handover: { text: 'note', at: 5 }, lane: 'claude', laneSeen: { claude: 3 }, wantsFresh: true, persona: 'stays' });
  const other = bot(), apiHistory = { [b]: [{ role: 'user', content: 'a' }], [b + ':open']: [{ role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }], 'gone-bot': [{ role: 'user', content: 'x' }], [other]: [] };
  assert.equal(TH.moveIn({ [b]: db.agents[b], [other]: db.agents[other] }, apiHistory), 3);
  const main = TH.get(b);
  assert.deepEqual([main.sessionId, main.contextTokens, main.cliSessions, main.handover.text, main.lane, main.laneSeen, main.wantsFresh], ['s1', 7, { codex: 'c' }, 'note', 'claude', { claude: 3 }, true]);
  for (const k of TH.SESSION) assert.equal(k in db.agents[b], false, k);
  assert.deepEqual([db.agents[b].persona, db.agents[b].name], ['stays', db.agents[b].name]);
  assert.deepEqual([TH.history(b, 'api').length, TH.history(b, 'api:open').length, TH.history(other, 'api').length], [1, 2, 0]);
  assert.deepEqual(apiHistory, {});
  assert.equal(TH.moveIn({ [b]: db.agents[b] }, {}), 0);
});

test('a thread moves to another Bot with its messages, and without what the first Bot remembered of it', () => {
  const a = bot(), b = bot(), t = TH.create(a, { title: 'Trip' });
  say(t.id, 'hello'); Object.assign(t, { sessionId: 's1', contextTokens: 9, handover: { text: 'note' }, pinned: true, archivedAt: 5 }); TH.keep(t);
  TH.history(t.id, 'api').push({ role: 'user', content: 'hello' }); TH.keepHistory(t.id, 'api');
  assert.equal(TH.move(t.id, b), t);
  assert.deepEqual(titles(a), ['main']); assert.deepEqual(titles(b), ['main', 'Trip']);
  assert.equal(TH.botOf(t.id), b); assert.equal(T.count(t.id), 1);
  assert.deepEqual([t.sessionId, t.contextTokens, t.handover, t.pinned, t.archivedAt], [undefined, undefined, undefined, false, 0]);
  assert.deepEqual(TH.history(t.id, 'api'), []);
  assert.equal(TH.find(b, T.latest(t.id).entryId)?.chat, t.id); assert.equal(TH.find(a, T.latest(t.id).entryId), null);
});

test('a thread does not move to its own Bot, to a room, to nobody, or while its Bot is in it, and a main chat never moves', () => {
  const a = bot(), b = bot(), room = bot({ kind: 2 }), t = TH.create(a);
  for (const to of [a, room, 'nobody']) assert.equal(TH.move(t.id, to), null, to);
  assert.equal(TH.move(a, b), null); assert.equal(TH.move('th_none', b), null);
  TH.enter(a, t.id); assert.equal(TH.move(t.id, b), null);
  TH.leave(a); assert.equal(TH.move(t.id, b), t);
  assert.equal(TH.botOf(t.id), b);
});

test('a thread is not a Bot: nothing moves into it, nothing is made in it, and it has no list of its own', () => {
  const a = bot(), b = bot(), t = TH.create(a), u = TH.create(b);
  assert.equal(TH.move(t.id, u.id), null);
  assert.equal(TH.botOf(t.id), a);
  assert.equal(TH.create(u.id), null);
  assert.deepEqual(TH.list(u.id), []);
  assert.deepEqual(TH.list(b).map(x => x.id), [b, u.id]);
});

test('idle threads are archived, but not pinned ones, main chats, or one a Bot is working in', () => {
  const a = bot(), day = 86_400_000, old = Date.now() - 40 * day;
  const [idle, pinned, busy, recent] = ['Idle', 'Pinned', 'Busy', 'Recent'].map(title => TH.create(a, { title }));
  for (const t of [idle, pinned, busy, TH.get(a)]) { t.activeAt = old; TH.keep(t); }
  TH.pin(pinned.id, true); TH.enter(a, busy.id);
  assert.ok(TH.archiveIdle(30 * day) >= 1, 'this one, and any that other tests left idle');
  assert.deepEqual([idle, pinned, busy, recent, TH.get(a)].map(t => !!t.archivedAt), [true, false, false, false, false]);
  assert.equal(TH.archiveIdle(30 * day), 0, 'nothing left to put away');
  TH.leave(a);
});

test('a routine\'s chat is a thread of its own kind: it stays with its Bot and is not put away for being idle', () => {
  const a = bot(), b = bot(), t = TH.create(a, { title: 'Morning news', kind: 'routine' });
  assert.deepEqual([t.kind, t.title, TH.botOf(t.id)], ['routine', 'Morning news', a]);
  assert.deepEqual(TH.list(a).map(x => x.kind), ['main', 'routine']);
  assert.equal(TH.move(t.id, b), null);
  t.activeAt = Date.now() - 400 * 86_400_000; TH.keep(t);
  TH.archiveIdle(86_400_000); assert.equal(t.archivedAt, 0);
  assert.ok(TH.archive(t.id, true).archivedAt, 'the user can still put it away');
  assert.equal(TH.remove(t.id), true);
});

test('routine notes an older Brok left on a Bot move to its main chat', () => {
  const a = bot({ routineNotes: [{ name: 'News', at: 5, said: 'Three stories.' }] });
  assert.equal(TH.moveIn({ [a]: db.agents[a] }, {}), 1);
  assert.equal(db.agents[a].routineNotes, undefined);
  assert.deepEqual(TH.get(a).routineNotes, [{ name: 'News', at: 5, said: 'Three stories.' }]);
});
