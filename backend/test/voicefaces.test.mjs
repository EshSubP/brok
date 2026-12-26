import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const F = await import('../voicefaces.mjs');

test('a voice with no photo gets a drawn face, the same one every time, and its own', async () => {
  const eddy = await F.face('Eddy (English (UK))');
  assert.equal(eddy.type, 'image/svg+xml');
  assert.equal(eddy.keep, true);
  assert.match(eddy.body.toString(), /^<svg /);
  assert.deepEqual((await F.face('Eddy (English (UK))')).body, eddy.body);
  assert.notDeepEqual((await F.face('Flo')).body, eddy.body);
});

test('what a voice is called never ends up in its face', async () => {
  assert.doesNotMatch((await F.drawn('<script>alert(1)</script>')).toString(), /<script|alert/);
});

test('an id that cannot be a voice’s has no face', async () => {
  assert.equal(await F.face(''), null);
  assert.equal(await F.face('x'.repeat(201)), null);
});

test('a face is asked for by the voice’s id, and as a man’s or a woman’s when the voice is one', () => {
  assert.equal(F.url('Eddy (English (UK))'), '/brok/voice-face?id=Eddy%20(English%20(UK))');
  assert.equal(F.url('Eddy', 'm'), '/brok/voice-face?id=Eddy&g=m');
  assert.equal(F.url('Flo', 'f'), '/brok/voice-face?id=Flo&g=f');
  assert.equal(F.url('Bells', 'constructor'), '/brok/voice-face?id=Bells');
});

test('a man’s face and a woman’s face are drawn apart, each the same every time', async () => {
  const [m, f, none] = await Promise.all([F.drawn('Sam', 'm'), F.drawn('Sam', 'f'), F.drawn('Sam', '')]);
  assert.notDeepEqual(m, f);
  assert.deepEqual(await F.drawn('Sam', 'f'), f);
  assert.deepEqual(await F.drawn('Sam', 'toString'), none, 'anything else is no gender');
});
