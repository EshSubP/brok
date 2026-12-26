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

test('a face is asked for by the voice’s id', () => {
  assert.equal(F.url('Eddy (English (UK))'), '/brok/voice-face?id=Eddy%20(English%20(UK))');
});
