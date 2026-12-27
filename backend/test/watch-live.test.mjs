// A watch end to end: a real backend (watch-backend.mjs) looks at a page on a server of this test's own, on its timer.
import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { boot, until, sleep } from './boot.mjs';

test('a Bot offers, the user starts it, the page changes, and the notice is there, also after a restart', async t => {
  let price = '£1,099', looks = 0;
  const shop = http.createServer((q, r) => { looks++; r.setHeader('content-type', 'text/html'); r.end(`<title>Kettle</title><body><h1>Kettle</h1><p>${price}</p></body>`); }).listen(0, '127.0.0.1');
  await new Promise(r => shop.once('listening', r)); t.after(() => shop.close());
  const how = { entry: 'test/watch-backend.mjs', env: { WATCH_SITE: `http://127.0.0.1:${shop.address().port}`, WATCH_MINUTE: '40' } };
  const b = await boot(t, how);
  await b.ask('hello');
  assert.match(await b.tool('watch_for', { link: 'https://shop.example/kettle', part: '£1,099', every_minutes: 5, then: 'Compare the price' }), /Start watching/);
  const ask = (await b.rows(b.bot)).find(r => r.message?.type === 'watch-ask').message.draft, before = looks;
  await sleep(600); assert.equal(looks, before, 'no look before the user says yes');
  const w = await b.api('watch-start', { id: ask.id });
  await until(() => looks > before + 2, 'looks on the timer');
  const chats = async () => (await b.api('threads', { agentId: b.bot })).threads.filter(x => x.kind === 'routine');
  assert.deepEqual(await chats(), []);
  price = '£899';
  const [chat] = await until(async () => { const l = await chats(); return l.length && l; }, 'the notice');
  const card = (await b.rows(chat.id)).find(r => r.message?.type === 'card').message;
  assert.deepEqual([chat.title, card.by, card.card.parts[0].rows[0]], ['Price of Kettle', 'brok', { label: 'Now', value: '£899', was: '£1,099' }]);
  await until(async () => (await b.said(chat.id)).some(x => x.startsWith('bot: echo: ')), 'the Bot to follow it up there');
  assert.ok(b.heard().some(x => x.includes('What to do now, agreed with the user: Compare the price')));
  await b.idle();
  assert.match(await b.tool('change_watch', { id: w.id, then: 'Buy it' }), /Not changed yet/);
  await sleep(1200); await b.stop();

  const again = await boot(t, { ...how, home: b.home });
  assert.equal((await again.api('watches', {})).list[0].id, w.id);
  const { change } = (await again.rows(b.bot)).find(r => r.message?.type === 'watch-change').message;
  assert.equal((await again.api('watches', {})).list[0].then, 'Compare the price');
  assert.equal((await again.api('watch-change-yes', { id: change.id })).then, 'Buy it', 'a change that waited is still open');
  assert.ok((await again.rows(chat.id)).some(r => r.message?.by === 'brok'));
  const seen = looks; await until(() => looks > seen + 1, 'looks after the restart');
});
