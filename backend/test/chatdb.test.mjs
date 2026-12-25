import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import * as T from '../transcript.mjs';
import * as C from '../chatdb.mjs';
import { BROK_FILES, BROK_DIRS } from '../offlimits.mjs';

const backend = path.resolve(import.meta.dirname, '..');
let n = 0;
const chat = () => `db-chat-${++n}`;
const folder = () => { const d = path.join(DATA, `start-${++n}`); fs.mkdirSync(d); return d; };
// Run a script in a Brok of its own that starts on the given data folder, and return what it prints as JSON.
// T is the transcript module. The script runs to the end like a normal start, so the store is written too.
function start(dir, script, env = {}) {
  const out = execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `const T = await import('./transcript.mjs'); const out = await (async () => { ${script} })(); console.log('\\n' + JSON.stringify(out ?? null));`],
    { cwd: backend, env: { ...process.env, BROK_DATA: dir, BROK_KEYS_FILE: path.join(dir, 'keys.json'), ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(out.trim().split('\n').at(-1));
}
const oldRow = (seq, content, more = {}) => ({ seq, updatedSeq: seq, entryId: `e_${seq}`, kind: 'message', body: { id: `e_${seq}`, timestampMs: 1000 + seq, kind: 'message', role: 'user', content }, ...more });
const texts = id => T.list(id, 0, 1000).map(r => r.body.content);

test('the chat database sits beside the store, in the test folder', () => {
  assert.equal(C.FILE, path.join(DATA, 'brok-chats.db'));
  assert.ok(fs.existsSync(C.FILE));
});

test('a Bot may not read the chat database or the copies kept from the move', () => {
  for (const f of C.FILES) assert.ok(BROK_FILES.includes(path.basename(f)), f);
  assert.ok(BROK_DIRS.includes(T.MOVED_DIR));
});

test('rows, and changes to them, are still there after a restart', () => {
  const dir = folder();
  const made = start(dir, `const a = T.append('bot', { kind: 'message', role: 'user', content: 'one' }); T.append('bot', { kind: 'notice', text: 'two' });
    T.update('bot', a, { content: 'one, edited' }); return { seq: a.seq, updatedSeq: a.updatedSeq };`);
  const got = start(dir, `return T.list('bot', 0, 10).map(r => ({ seq: r.seq, updatedSeq: r.updatedSeq, kind: r.kind, entryId: r.entryId, id: r.body.id, text: r.body.content ?? r.body.text }));`);
  assert.deepEqual(got.map(r => [r.kind, r.text]), [['message', 'one, edited'], ['notice', 'two']]);
  assert.deepEqual({ seq: got[0].seq, updatedSeq: got[0].updatedSeq }, made);
  assert.equal(got[0].entryId, got[0].id);
});

test('numbers do not go back after a restart, also when the newest rows were dropped', () => {
  const dir = folder();
  const top = start(dir, `T.append('bot', { kind: 'notice', text: 'kept' }); const r = T.append('side', { kind: 'notice', text: 'x' }); T.update('side', r, { text: 'y' }); T.drop('side'); return r.updatedSeq;`);
  const next = start(dir, `return T.append('bot', { kind: 'notice', text: 'later' }).seq;`);
  assert.equal(next, top + 1);
});

test('chats in an old store move into the database on start, and a copy of the old store is kept', () => {
  const dir = folder(), store = path.join(dir, 'brok-db.json');
  const old = { agents: { bot: { id: 'bot', name: 'B' } }, transcripts: { bot: [oldRow(3, 'first'), oldRow(7, 'second', { updatedSeq: 9 })], room: [oldRow(5, 'in the room')], empty: [] } };
  fs.writeFileSync(store, JSON.stringify(old));
  const got = start(dir, `return { bot: T.list('bot', 0, 10).map(r => [r.seq, r.updatedSeq, r.entryId, r.body.content]), room: T.count('room'), ids: T.ids().sort(), next: T.append('bot', { kind: 'notice', text: 'n' }).seq };`);
  assert.deepEqual(got.bot, [[3, 3, 'e_3', 'first'], [7, 9, 'e_7', 'second']]);
  assert.deepEqual([got.room, got.ids, got.next], [1, ['bot', 'room'], 10]);
  const now = JSON.parse(fs.readFileSync(store, 'utf8'));
  assert.deepEqual(now.transcripts, {});
  assert.equal(now.agents.bot.name, 'B');
  const copies = fs.readdirSync(path.join(dir, T.MOVED_DIR));
  assert.equal(copies.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, T.MOVED_DIR, copies[0]), 'utf8')), old);
  assert.equal(start(dir, `return T.count('bot');`), 3);
  assert.equal(fs.readdirSync(path.join(dir, T.MOVED_DIR)).length, 1);
});

test('rows that turn up in the old store later are added after what is here, in their old order', () => {
  const dir = folder(), store = path.join(dir, 'brok-db.json');
  start(dir, `for (const t of ['a', 'b', 'c']) T.append('bot', { kind: 'message', role: 'user', content: t });`);
  fs.writeFileSync(store, JSON.stringify({ transcripts: { bot: [oldRow(1, 'd'), oldRow(2, 'e')] } }));
  const got = start(dir, `return T.list('bot', 0, 10).map(r => [r.seq, r.body.content]);`);
  assert.deepEqual(got, [[1, 'a'], [2, 'b'], [3, 'c'], [4, 'd'], [5, 'e']]);
});

test('adopt skips rows that are already here, so a copy cut short can be run again', () => {
  const id = chat(), rows = [oldRow(1, 'x'), oldRow(2, 'y')].map(r => ({ ...r, entryId: `${id}-${r.seq}`, body: { ...r.body, id: `${id}-${r.seq}` } }));
  assert.equal(T.adopt({ [id]: rows.slice(0, 1) }), 1);
  assert.equal(T.adopt({ [id]: rows }), 1);
  assert.equal(T.adopt({ [id]: rows }), 0);
  assert.deepEqual(texts(id), ['x', 'y']);
});

test('adopt takes all rows or none', () => {
  const id = chat(), bad = { seq: 2, updatedSeq: 2, entryId: `${id}-bad`, kind: 'message', body: { id: `${id}-bad`, content: 'bad', big: 1n } };
  assert.throws(() => T.adopt({ [id]: [{ ...oldRow(1, 'good'), entryId: `${id}-good` }, bad] }));
  assert.equal(T.count(id), 0);
  const after = T.append(id, { kind: 'notice', text: 'still works' });
  assert.equal(T.find(id, after.entryId).body.text, 'still works');
});

test('adopt leaves out what is not a row and reads ids and kinds from the body when the row lacks them', () => {
  const id = chat();
  assert.equal(T.adopt({ [id]: [null, {}, { seq: 1, body: { id: `${id}-a`, kind: 'notice', text: 'hi' } }], [chat()]: 'not a list' }), 1);
  const [row] = T.list(id, 0, 5);
  assert.deepEqual([row.entryId, row.kind, row.body.text], [`${id}-a`, 'notice', 'hi']);
});

test('while held whole, the main file does not change and alone holds every earlier row', async () => {
  const id = chat(), hash = () => crypto.createHash('sha1').update(fs.readFileSync(C.FILE)).digest('hex');
  for (let i = 0; i < 300; i++) T.append(id, { kind: 'message', role: 'user', content: `before ${i}` });
  const copy = path.join(DATA, 'copy-of-chats.db');
  await C.whole(async () => {
    const still = hash();
    for (let i = 0; i < 3000; i++) T.append(id, { kind: 'message', role: 'user', content: `during ${i} ${'x'.repeat(2000)}` });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(hash(), still);
    fs.copyFileSync(C.FILE, copy);
  });
  const d = new DatabaseSync(copy);
  assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(d.prepare(`SELECT COUNT(*) AS n FROM rows WHERE chat = ? AND body ->> '$.content' LIKE 'before %'`).get(id).n, 300);
  d.close();
  assert.equal(T.count(id), 3300);
});

test('a backup holds the chats, and restoring it puts them back as they were', () => {
  // Restore writes into the home folder, so this Brok gets a home of its own inside the test folder.
  const home = folder(), dir = path.join(home, 'data'), env = { HOME: home };
  const own = `const os = await import('node:os'); if (os.homedir() !== ${JSON.stringify(home)}) throw new Error('not the test home'); const B = await import('./backup.mjs');`;
  const say = t => `T.append('bot', { kind: 'message', role: 'user', content: '${t}' });`, texts = `T.list('bot', 0, 10).map(r => r.body.content)`;
  const name = start(dir, `${own} ${say('one')} ${say('two')} await B.autoBackup(); return B.list()[0].name;`, env);
  assert.deepEqual(start(dir, `${own} ${say('three')} T.drop('other'); const before = ${texts}; console.log('\\n' + JSON.stringify(before)); await B.restore({ file: ${JSON.stringify(name)}, auto: true }); await new Promise(() => {});`, env), ['one', 'two', 'three']);
  assert.deepEqual(start(dir, `return ${texts};`, env), ['one', 'two']);
});

test('a long chat is read from its end without loading the rest', () => {
  const id = chat();
  C.tx(() => { for (let i = 0; i < 20000; i++) T.append(id, { kind: i % 50 ? 'tool-call' : 'message', role: 'user', content: `row ${i}`, name: 'x' }); });
  assert.equal(T.count(id), 20000);
  assert.deepEqual(T.tail(id, 2).map(r => r.body.content), ['row 19998', 'row 19999']);
  assert.equal(T.latest(id, r => r.kind === 'message').body.content, 'row 19950');
  assert.deepEqual(T.tail(id, 3, r => r.kind === 'message').map(r => r.body.content), ['row 19850', 'row 19900', 'row 19950']);
  assert.equal(T.search('row 12350', { chats: [id] })[0].row.body.content, 'row 12350');
});

test('a database written by a newer Brok is refused, not opened and changed', () => {
  const dir = folder(), d = new DatabaseSync(path.join(dir, 'brok-chats.db'));
  d.exec('PRAGMA user_version = 99'); d.close();
  assert.throws(() => start(dir, `return 1;`), /newer Brok/);
});

test('after close, reads find nothing and writes are dropped without an error', () => {
  const dir = folder();
  const got = start(dir, `const C = await import('./chatdb.mjs'), fs = await import('node:fs'); T.append('bot', { kind: 'notice', text: 'a' }); C.close();
    T.append('bot', { kind: 'notice', text: 'b' }); T.drop('bot'); return { count: T.count('bot'), list: T.list('bot', 0, 5).length, files: C.FILES.map(f => fs.existsSync(f)) };`);
  assert.deepEqual(got, { count: 0, list: 0, files: [true, false, false] });
  assert.equal(start(dir, `return T.count('bot');`), 1);
});
