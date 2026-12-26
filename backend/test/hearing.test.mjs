import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const H = await import('../hearing.mjs');

test('every engine that hears has the same shape', () => {
  for (const id of ['deepgram', 'apple', 'local', 'whispercpp']) {
    const e = H.get(id);
    assert.equal(e.id, id);
    for (const word of ['name', 'gives', 'needs']) assert.equal(typeof e[word], 'string', `${id}.${word}`);
    for (const fn of ['ready', 'transcribe']) assert.equal(typeof e[fn], 'function', `${id}.${fn}`);
    assert.equal(typeof e.upgrade, e.live ? 'function' : 'undefined', `${id} has a socket only when it is live`);
  }
  assert.equal(H.get('nope'), null);
});

test('with no key and no model nothing hears, and Brok says so in words for the person', async () => {
  assert.equal(H.available(), false);
  assert.equal(H.live(), false);
  assert.equal(H.state().using, null);
  assert.equal(await H.reach(), 'none');
  await assert.rejects(H.transcribe(Buffer.alloc(0), 'audio/wav', ''), /Add a Deepgram key or install a model in Settings, Voice/);
  assert.throws(() => H.use('deepgram'), /Deepgram is not ready yet\. Needs a key\./);
});

test('a page that asks for live words when nothing gives them is turned away', () => {
  let said = '';
  H.upgrade({ url: '/brok/stt-live' }, { end: text => { said = text; } }, Buffer.alloc(0));
  assert.match(said, /^HTTP\/1\.1 403/);
});

test('Settings is told which engines were set up by hand, and which give live words', () => {
  const shown = Object.fromEntries(H.state().engines.map(e => [e.id, e]));
  assert.equal(shown.deepgram.live, true);
  assert.equal(shown.deepgram.keyed, true);
  assert.equal(shown.local.local, true);
  assert.equal(shown.whispercpp.byHand, true);
});

test('an engine with models of its own shows them, and only such an engine takes their buttons', async () => {
  const shown = Object.fromEntries(H.state().engines.map(e => [e.id, e]));
  assert.equal(shown.local.models.models.length, 5);
  assert.equal('models' in shown.deepgram, false);
  await assert.rejects(H.model('deepgram', 'install', 'whisper-base'), /does not know that way of listening/);
  await assert.rejects(H.model('nope', 'use', 'whisper-base'), /does not know that way of listening/);
});
