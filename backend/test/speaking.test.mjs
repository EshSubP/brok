import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const C = await import('../config.mjs');
const S = await import('../speaking.mjs');

test('every engine that speaks has the same shape', () => {
  for (const id of ['deepgram', 'mac', 'server']) {
    const e = S.get(id);
    assert.equal(e.id, id);
    for (const word of ['name', 'gives', 'needs']) assert.equal(typeof e[word], 'string', `${id}.${word}`);
    for (const fn of ['ready', 'voices', 'voice', 'setVoice', 'speak', 'stream']) assert.equal(typeof e[fn], 'function', `${id}.${fn}`);
    if (e.speed) for (const fn of ['speeds', 'setSpeed']) assert.equal(typeof e[fn], 'function', `${id}.${fn}`);
  }
  assert.equal(S.get('nope'), null);
});

test('Brok has no voice until one is set up, even where the Mac has voices of its own', async () => {
  assert.equal(S.ready(), false);
  assert.equal(S.state().using, null);
  await assert.rejects(async () => S.speak('hello'), S.NoVoice);
  assert.equal(new S.NoVoice().connectCode, 'permission_denied');
});

test('a Deepgram voice is kept only if it is one, and its speed only within what the slider gives', () => {
  S.setVoice('deepgram', 'aura-2-thalia-en');
  assert.equal(C.get().deepgramVoice, 'aura-2-thalia-en');
  S.setVoice('deepgram', 'Daniel');
  assert.equal(C.get().deepgramVoice, 'aura-2-thalia-en', 'another engine’s voice changes nothing');
  assert.equal(S.state().engines.find(e => e.id === 'deepgram').speeds, false, 'an Aura voice has one speed');
  S.setVoice('deepgram', 'flux-cole-en');
  assert.equal(S.setSpeed('deepgram', 1.3).engines.find(e => e.id === 'deepgram').speed, 1.3);
  for (const bad of [0.5, 2, 'fast', undefined]) assert.throws(() => S.setSpeed('deepgram', bad), /cannot speak at that speed/);
  assert.throws(() => S.setSpeed('server', 1), /cannot speak at that speed/);
  assert.throws(() => S.setVoice('nope', 'x'), /does not know that way of speaking/);
});

test('a speech server is ready once it has an address, which must be one', async () => {
  await assert.rejects(S.answer('server', { url: 'localhost:8004' }), /must start with http/);
  assert.equal(S.get('server').ready(), false);
  await S.answer('server', { url: ' http://127.0.0.1:8004/ ', model: 'kokoro' });
  const shown = S.state().engines.find(e => e.id === 'server');
  assert.deepEqual([shown.ready, shown.local, shown.answers], [true, true, { url: 'http://127.0.0.1:8004/', model: 'kokoro' }]);
  assert.equal(S.ready(), false, 'it still speaks only once it is chosen');
  assert.equal(S.use('server').using, 'server');
  await S.answer('server', { url: 'https://voices.example.com' });
  assert.equal(S.state().engines.find(e => e.id === 'server').local, false);
  await S.answer('server', { url: '' });
  assert.equal(S.ready(), false);
});
