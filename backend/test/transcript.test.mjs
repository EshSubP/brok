import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../transcript.mjs';
import * as C from '../chatdb.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from './setup.mjs';
import { TOOLS as STEP_TOOLS } from '../steps.mjs';

let n = 0;
const chat = () => `chat-${++n}`;
const say = (id, content, more = {}) => T.append(id, { kind: 'message', role: 'user', content, ...more });
const texts = rows => rows.map(r => r.body.content);

test('a row gets an entry id, a time and rising numbers', () => {
  const id = chat(), a = say(id, 'one'), b = say(id, 'two');
  assert.equal(a.kind, 'message');
  assert.equal(a.entryId, a.body.id);
  assert.ok(a.body.timestampMs > 0);
  assert.ok(b.seq > a.seq);
  assert.equal(a.updatedSeq, a.seq);
});

test('an update keeps the row in place and moves it past every other change', () => {
  const id = chat(), a = say(id, 'one'), b = say(id, 'two');
  T.update(id, a, { content: 'one, edited' });
  assert.ok(a.updatedSeq > b.updatedSeq);
  assert.deepEqual(texts(T.list(id, 0, 10)), ['one, edited', 'two']);
  assert.equal(T.find(id, a.entryId).body.content, 'one, edited');
});

test('updates made through a row found again later are kept together', () => {
  const id = chat(), a = T.append(id, { kind: 'tool-call', name: 'runCommand', status: 'pending' });
  T.update(id, T.find(id, a.entryId), { status: 'completed' });
  T.update(id, a, { result: 'ok' });
  const { status, result } = T.find(id, a.entryId).body;
  assert.deepEqual({ status, result }, { status: 'completed', result: 'ok' });
});

test('watchers hear every append and update with the chat it belongs to', () => {
  const id = chat(), heard = [], off = T.onRows((chatId, rows) => heard.push([chatId, rows[0].body.content]));
  const a = say(id, 'one'); T.update(id, a, { content: 'two' }); off(); say(id, 'three');
  assert.deepEqual(heard, [[id, 'one'], [id, 'two']]);
});

test('streamed text reaches watchers at once and is written a moment later', async () => {
  const id = chat(), a = T.append(id, { kind: 'message', role: 'assistant', content: '', isStreaming: true }), heard = [];
  const off = T.onRows((chatId, rows) => heard.push(rows[0].body.content));
  const saved = () => JSON.parse(C.get('SELECT body FROM rows WHERE seq = ?', a.seq).body).content;
  T.grow(id, a, { content: 'Hel' }); T.grow(id, a, { content: 'Hello' }); off();
  assert.deepEqual(heard, ['Hel', 'Hello']);
  assert.equal(saved(), '');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(saved(), 'Hello');
  T.grow(id, a, { content: 'Hello there' }); T.update(id, a, { isStreaming: false });
  assert.equal(saved(), 'Hello there');
});

test('a read while text streams sees the newest text', () => {
  const id = chat(), a = T.append(id, { kind: 'message', role: 'assistant', content: '', isStreaming: true }), from = a.updatedSeq;
  T.grow(id, a, { content: 'streaming zebra words' });
  assert.deepEqual(T.since(id, from).map(r => r.body.content), ['streaming zebra words']);
  assert.equal(T.search('zebra', { chats: [id] })[0]?.row.body.content, 'streaming zebra words');
  T.update(id, a, { isStreaming: false });
});

test('streamed text is written when the process is stopped', () => {
  const code = `import * as T from './transcript.mjs'; const a = T.append('stop', { kind: 'message', content: '' }); T.grow('stop', a, { content: 'last words' }); process.kill(process.pid, 'SIGTERM'); setTimeout(() => {}, 5000);`;
  const dir = fs.mkdtempSync(path.join(DATA, 'stop-'));
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: new URL('..', import.meta.url), env: { ...process.env, BROK_DATA: dir } });
  assert.equal(r.signal, 'SIGTERM');
  const d = new DatabaseSync(path.join(dir, 'brok-chats.db'));
  assert.equal(JSON.parse(d.prepare('SELECT body FROM rows').get().body).content, 'last words');
  d.close();
});

test('list pages backwards from a row', () => {
  const id = chat(), made = [1, 2, 3, 4, 5].map(i => say(id, String(i)));
  assert.deepEqual(texts(T.list(id, 0, 2)), ['4', '5']);
  assert.deepEqual(texts(T.list(id, made[3].seq, 2)), ['2', '3']);
  assert.equal(T.list(id, made[0].seq, 2).length, 0);
});

test('since returns only what changed after a point', () => {
  const id = chat(), a = say(id, 'one'), b = say(id, 'two'), mark = b.updatedSeq;
  T.update(id, a, { content: 'one again' }); say(id, 'three');
  assert.deepEqual(texts(T.since(id, mark)).sort(), ['one again', 'three']);
});

test('tail gives the last rows oldest first, and with a pick the last rows that fit', () => {
  const id = chat();
  say(id, 'a'); T.append(id, { kind: 'notice', text: 'n' }); say(id, 'b'); say(id, 'c');
  assert.deepEqual(T.tail(id, 2).map(r => r.body.content), ['b', 'c']);
  assert.deepEqual(T.tail(id, 3, r => r.kind === 'message').map(r => r.body.content), ['a', 'b', 'c']);
  assert.equal(T.latest(id, r => r.kind === 'notice').body.text, 'n');
  assert.equal(T.latest(id, r => r.kind === 'tool-call'), null);
  assert.deepEqual(T.tail(id, 0), []);
});

test('back walks from the newest row and can stop early', () => {
  const id = chat();
  for (let i = 0; i < 700; i++) say(id, String(i));
  const seen = [];
  for (const r of T.back(id)) { seen.push(r.body.content); if (seen.length === 3) break; }
  assert.deepEqual(seen, ['699', '698', '697']);
  assert.equal([...T.back(id)].length, 700);
});

test('count and lastAt describe a chat, and reading a chat that does not exist makes nothing', () => {
  const id = chat(), ghost = chat();
  assert.equal(T.count(id), 0);
  say(id, 'one', { timestampMs: 5000 });
  assert.equal(T.count(id), 1);
  assert.equal(T.lastAt(id), 5000);
  assert.equal(T.lastAt(ghost), 0);
  T.list(ghost, 0, 10); T.since(ghost, 0); T.find(ghost, 'x'); T.tail(ghost, 5);
  assert.ok(!T.ids().includes(ghost));
  assert.ok(T.ids().includes(id));
});

test('drop removes a chat and leaves the others', () => {
  const id = chat(), other = chat();
  say(id, 'gone'); say(other, 'stays');
  T.drop(id);
  assert.equal(T.count(id), 0);
  assert.ok(!T.ids().includes(id));
  assert.equal(T.count(other), 1);
});

test('cards walks every card of one type across chats and lets the walker update them', () => {
  const a = chat(), b = chat(), card = (id, type) => T.append(id, { kind: 'send-message', message: { type, status: 'open' } });
  card(a, 'cards-test'); say(a, 'not this'); card(a, 'other-card'); card(b, 'cards-test');
  const seen = [];
  for (const [id, row] of T.cards('cards-test')) { seen.push(id); T.update(id, row, { message: { ...row.body.message, status: 'closed' } }); }
  assert.deepEqual(seen, [a, b]);
  assert.equal(T.latest(a, r => r.body.message?.type === 'cards-test').body.message.status, 'closed');
  assert.equal(T.latest(a, r => r.body.message?.type === 'other-card').body.message.status, 'open');
  assert.deepEqual([...T.cards('cards-test')].map(([, row]) => row.body.message.status), ['closed', 'closed']);
});

test('many cards are all walked, also when each is changed on the way', () => {
  const id = chat();
  for (let i = 0; i < 1203; i++) T.append(id, { kind: 'send-message', message: { type: 'many-cards', i } });
  let n = 0;
  for (const [, row] of T.cards('many-cards')) { T.update(id, row, { seen: true }); n++; }
  assert.equal(n, 1203);
});

test('a row read twice is the same object, so its holder sees a change made through another read', () => {
  const id = chat(), kept = T.append(id, { kind: 'send-message', message: { type: 'widget' }, status: 'pending' });
  assert.equal(T.find(id, kept.entryId), kept);
  T.update(id, T.list(id, 0, 1)[0], { status: 'answered' });
  assert.equal(kept.body.status, 'answered');
});

test('a missing chat or entry id reads as nothing', () => {
  assert.equal(T.find(undefined, undefined), null);
  assert.deepEqual(T.tail(undefined, 3), []);
  assert.equal(T.count(null), 0);
  assert.equal(T.find(chat(), undefined), null);
});

test('after returns rows of a kind written since a moment, oldest first', () => {
  const a = chat(), b = chat(), base = Date.now() + 60 * 60_000;
  say(a, 'late', { timestampMs: base + 20 }); say(b, 'early', { timestampMs: base + 10 }); say(a, 'before', { timestampMs: base - 10 });
  T.append(a, { kind: 'notice', text: 'no', timestampMs: base + 30 });
  assert.deepEqual(texts(T.after(base, 'message')), ['early', 'late']);
});

test('search finds words in messages, newest first, in one chat or all', () => {
  const a = chat(), b = chat();
  say(a, 'the Zanzibar plan', { timestampMs: 1000 });
  T.append(b, { kind: 'send-message', message: { type: 'text', content: 'about ZANZIBAR again' }, timestampMs: 2000 });
  T.append(b, { kind: 'tool-call', name: 'zanzibar', summary: 'zanzibar' });
  const all = T.search('zanzibar');
  assert.deepEqual(all.map(h => [h.id, h.at]), [[b, 6], [a, 4]]);
  assert.deepEqual(T.search('zanzibar', { chats: [a] }).map(h => h.text), ['the Zanzibar plan']);
  assert.equal(T.search('zanzibar', { limit: 1 }).length, 1);
  assert.deepEqual(T.search('  '), []);
});

test('toWire carries the row numbers and the body with its seq', () => {
  const id = chat(), w = T.toWire(say(id, 'hi'));
  assert.equal(typeof w.seq, 'bigint');
  assert.equal(JSON.parse(w.body.toString()).seq, Number(w.seq));
});

// recall_steps reads the end of a chat: the steps of the last task, or of the last few.
const recall = (id, turns) => STEP_TOOLS[0].run(id, { turns });
const step = (id, name, status = 'completed') => T.append(id, { kind: 'tool-call', name, summary: '', status });

test('recall_steps lists the steps of the last task only', () => {
  const id = chat();
  say(id, 'first job'); step(id, 'old');
  say(id, 'second job'); step(id, 'readFile'); step(id, 'runCommand', 'failed');
  const out = recall(id, 1);
  assert.match(out, /Task: second job\n1\. readFile\n2\. runCommand \(failed\)/);
  assert.doesNotMatch(out, /first job|old/);
});

test('recall_steps reaches back the asked number of tasks and skips a task with no step yet', () => {
  const id = chat();
  say(id, 'job a'); step(id, 'a1');
  say(id, 'job b'); step(id, 'b1');
  say(id, 'job c');
  const out = recall(id, 2);
  assert.match(out, /Task: job a/);
  assert.match(out, /Task: job b/);
  assert.equal(recall(chat(), 1), 'No recent steps found.');
});
