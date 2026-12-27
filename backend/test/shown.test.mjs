import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { db } from '../store.mjs';
import * as T from '../transcript.mjs';
import * as TH from '../threads.mjs';
import { showCard, showPage, pageOf, TOOLS } from '../shown.mjs';
import { LIMITS } from '../pages.mjs';
import { callTool, toolSpecs } from '../mcp.mjs';
import { recentMessages } from '../handover.mjs';

let n = 0;
const bot = () => { const id = `bot-${++n}`; db.agents[id] = { id, name: `Bot ${n}`, createdAtMs: 1 }; fs.mkdirSync(path.join(DATA, 'bots', id), { recursive: true }); return id; };
const inFolder = (id, name, text) => { const f = path.join(DATA, 'bots', id, name); fs.writeFileSync(f, text); return f; };
const card = (title = 'Trip', more = {}) => ({ title, parts: [{ rows: [{ label: 'Hotel', value: 'Aurora' }] }], ...more });
const idIn = said => /id is (\S+);/.exec(said)[1];

test('both tools are offered to every Bot, on every system', () => {
  const names = toolSpecs().map(t => t.name);
  for (const t of TOOLS) assert.ok(names.includes(t.name), t.name);
});

test('a card and a page are put in the chat with the words they read as', async () => {
  const id = bot(), said = await callTool(id, 'show_widget', card());
  assert.match(said, /in the chat.*Do not repeat/s);
  const c = T.find(id, idIn(said)).body;
  assert.equal(c.kind, 'send-message');
  assert.deepEqual([c.message.type, c.message.by, c.message.rev, c.message.text], ['card', id, 1, 'Trip\n\nHotel: Aurora']);
  const p = idIn(await callTool(id, 'show_html', { title: 'Map', html: '<p>Left at the bridge' }));
  assert.deepEqual(pageOf(p), { title: 'Map', height: 360, html: '<p>Left at the bridge' });
  assert.equal(pageOf(c.id), null, 'a card is not a page');
  assert.equal(pageOf('nothing'), null);
});

test('what is shown can be searched for and is among the messages a fresh session gets', () => {
  const id = bot(); showCard(id, card('Zanzibar')); showPage(id, { title: 'Ferry', html: '<b>Quayside</b>' });
  assert.deepEqual(['zanzibar', 'quayside', 'send-message'].map(q => T.search(q, { chats: [id] }).length), [1, 1, 0]);
  assert.deepEqual(recentMessages(id).map(m => m.text), ['Zanzibar\n\nHotel: Aurora', 'Ferry\nQuayside']);
});

test('a Bot replaces its own card in place', () => {
  const id = bot(), row = showCard(id, card()); showCard(id, card('Other'));
  const again = showCard(id, card('Trip, booked', { id: row.entryId }));
  assert.equal(again.entryId, row.entryId);
  assert.equal(again.seq, row.seq);
  assert.equal(again.body.message.rev, 2);
  assert.deepEqual(T.list(id, 0, 9).map(r => r.body.message.card.title), ['Trip, booked', 'Other']);
  assert.throws(() => showCard(id, { title: 'Bad', parts: [{ chart: 1 }], id: row.entryId }), /not known/);
  assert.equal(T.find(id, row.entryId).body.message.card.title, 'Trip, booked', 'a faulty one leaves the old one');
});

test('nothing else can be replaced: another Bot\'s card, another chat\'s, another kind, or a message', () => {
  const a = bot(), b = bot(), row = showCard(a, card()), page = showPage(a, { title: 'P', html: 'p' });
  const refused = (who, id) => assert.throws(() => showCard(who, card('Mine now', { id })), /you have no card with that id/);
  refused(b, row.entryId);
  refused(a, page.entryId);
  refused(a, T.append(a, { kind: 'message', role: 'user', content: 'hi' }).entryId);
  refused(a, 'nothing');
  const t = TH.create(a); TH.enter(a, t.id);
  try { refused(a, row.entryId); } finally { TH.leave(a); }
  const theirs = T.append(b, { kind: 'send-message', message: { type: 'card', card: card(), by: a, rev: 1 } });
  refused(b, theirs.entryId);
  assert.equal(T.find(a, row.entryId).body.message.card.title, 'Trip');
});

test('a page may come from an HTML file in the Bot\'s own folder and nowhere else', () => {
  const id = bot(), other = bot(), refused = (file, why) => assert.throws(() => showPage(id, { title: 'T', path: file }), why);
  const mine = inFolder(id, 'plan.html', '<p>Plan');
  for (const file of [mine, 'plan.html']) assert.equal(showPage(id, { title: 'T', path: file }).body.message.page.html, '<p>Plan');
  refused(inFolder(other, 'x.html', 'x'), /your own folder/);
  refused('../../keys.html', /No such file/);
  refused(inFolder(id, 'notes.txt', 'x'), /only \.html/);
  refused(inFolder(id, 'big.html', 'x'.repeat(LIMITS.html + 1)), /at most 512 KB/);
  const secret = path.join(DATA, 'keys.json'); fs.writeFileSync(secret, '{"k":"secret"}');
  refused(secret, /may not read/);
  const link = path.join(DATA, 'bots', id, 'link.html'); fs.symlinkSync(secret, link);
  refused(link, /may not read|your own folder/);
  assert.throws(() => showPage(id, { title: 'T', html: 'a', path: mine }), /not both/);
});

test('a picture on a card is read from a file the Bot may read', () => {
  const id = bot(), withPicture = src => showCard(id, { title: 'T', parts: [{ image: { src, alt: 'a' } }] });
  inFolder(id, 'dot.png', Buffer.from('iVBORw0KGgo=', 'base64'));
  assert.equal(withPicture('dot.png').body.message.card.parts[0].image.src, 'data:image/png;base64,iVBORw0KGgo=');
  fs.mkdirSync(path.join(DATA, 'day'), { recursive: true }); fs.writeFileSync(path.join(DATA, 'day/shot.png'), 'x');
  assert.throws(() => withPicture(path.join(DATA, 'day/shot.png')), /may not read/);
  assert.throws(() => withPicture(inFolder(id, 'notes.txt', 'x')), /not a picture/);
});

test('cards and pages are still there after a restart, in the thread they were shown in', () => {
  const id = bot(), t = TH.create(id), main = showCard(id, card('In main'));
  TH.enter(id, t.id);
  const c = showCard(id, card('In thread')), p = showPage(id, { title: 'Page', html: '<i>kept' });
  TH.leave(id); T.flush();
  const look = `import * as T from ${JSON.stringify(new URL('../transcript.mjs', import.meta.url).href)};
    const { pageOf } = await import(${JSON.stringify(new URL('../shown.mjs', import.meta.url).href)});
    console.log(JSON.stringify({ main: T.list(${JSON.stringify(id)}, 0, 9).map(r => r.entryId), thread: T.list(${JSON.stringify(t.id)}, 0, 9).map(r => r.body.message), page: pageOf(${JSON.stringify(p.entryId)}) }));`;
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', look], { env: process.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const again = JSON.parse(r.stdout.trim().split('\n').at(-1));
  assert.deepEqual(again.main, [main.entryId]);
  assert.deepEqual(again.thread, [c.body.message, p.body.message]);
  assert.equal(again.page.html, '<i>kept');
});
