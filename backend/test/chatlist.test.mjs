import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './browser.mjs';

const L = load('chatlist.js').ChatList;
// The lists are made in the page's own context: copy them out before comparing.
const ids = list => Array.from(list, t => t.id);
const th = (id, over = {}) => ({ id, bot: 'b', title: id.toUpperCase(), pinned: false, archivedAt: 0, last: 1, ...over });
// As the backend sends them: main first, then pinned, then newest first.
const bot = (...threads) => ({ id: 'b', name: 'Bo', threads: [th('b', { kind: 'main' }), ...threads] });

test('a Bot with only its main chat has no threads to list', () => {
  assert.deepEqual(ids(L.of(bot())), []);
  assert.deepEqual(ids(L.of({ id: 'old' })), [], 'a Bot from before threads');
  const none = L.shown(bot());
  assert.deepEqual([ids(none.rows), none.more, none.total], [[], false, 0]);
});

test('the short list keeps the pinned and the five used most recently', () => {
  const a = bot(th('p', { pinned: true }), ...['t1', 't2', 't3', 't4', 't5', 't6', 't7'].map(id => th(id)));
  const s = L.shown(a);
  assert.deepEqual(ids(s.rows), ['p', 't1', 't2', 't3', 't4', 't5']);
  assert.equal(s.more, true); assert.equal(s.total, 8);
  assert.deepEqual(ids(L.shown(a, { limit: 2 }).rows), ['p', 't1', 't2']);
});

test('the open thread is always in the short list, in its place', () => {
  const a = bot(...['t1', 't2', 't3', 't4', 't5', 't6', 't7'].map(id => th(id)), th('old', { archivedAt: 5 }));
  assert.deepEqual(ids(L.shown(a, { open: 't7' }).rows), ['t1', 't2', 't3', 't4', 't5', 't7']);
  assert.deepEqual(ids(L.shown(a, { open: 'old' }).rows), ['t1', 't2', 't3', 't4', 't5', 'old']);
});

test('archived threads are hidden until everything is shown, and then come last', () => {
  const a = bot(th('gone', { archivedAt: 9 }), th('t1'), th('t2'));
  const few = L.shown(a), all = L.shown(a, { all: true });
  assert.deepEqual(ids(few.rows), ['t1', 't2']); assert.equal(few.more, true);
  assert.deepEqual(ids(all.rows), ['t1', 't2', 'gone']); assert.equal(all.more, true, 'so the list can be made short again');
});

test('nothing more to show when the short list holds every thread', () => {
  assert.equal(L.shown(bot(th('t1'), th('t2', { pinned: true }))).more, false);
});

test('a chat is found by its id, and so is the Bot it belongs to', () => {
  const a = bot(th('t1')), other = { id: 'c', threads: [th('c'), th('t9', { bot: 'c' })] }, agents = [a, other];
  assert.equal(L.find(a, 't1').id, 't1');
  assert.equal(L.find(a, 'b'), undefined, 'the main chat is not a thread');
  assert.equal(L.find(a, 't9'), undefined, 'another Bot\'s thread');
  assert.equal(L.bot(agents, 'b'), a); assert.equal(L.bot(agents, 't9'), other); assert.equal(L.bot(agents, 'nope'), undefined);
});

test('a thread without a title has a name to show', () => {
  assert.equal(L.name(th('t1', { title: '' })), 'New chat'); assert.equal(L.name(th('t1')), 'T1'); assert.equal(L.name(undefined), 'New chat');
});

test('only a thread that was never used is spare', () => {
  assert.equal(L.spare(bot(th('t1'), th('t2', { title: '', last: 0 }))).id, 't2');
  assert.equal(L.spare(bot(th('t1', { title: '' }))), undefined, 'it has messages');
  assert.equal(L.spare(bot(th('t1', { title: 'Named', last: 0 }))), undefined, 'it was given a name');
  assert.equal(L.spare(bot(th('t1', { title: '', last: 0, archivedAt: 3 }))), undefined, 'it was put away');
});

test('a Bot is live in the one chat it is working in', () => {
  const a = { ...bot(th('t1')), at: 't1' };
  assert.equal(L.liveIn(a, 't1', ['b']), true); assert.equal(L.liveIn(a, 'b', ['b']), false);
  assert.equal(L.liveIn(a, 't1', []), false, 'not working at all');
  assert.equal(L.liveIn({ id: 'b' }, 'b', ['b']), true, 'with no chat named it is the main one');
  assert.equal(L.liveIn(undefined, 'b', ['b']), false);
});
