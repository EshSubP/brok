import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const H = await import('../harnesses.mjs');

test('every harness has the same shape', () => {
  for (const id of ['codex', 'opencode']) {
    const h = H.get(id);
    assert.equal(typeof h.name, 'string', id);
    for (const fn of ['bin', 'status', 'turn']) assert.equal(typeof h[fn], 'function', `${id}.${fn}`);
  }
});

test('an unknown name is not a harness, whatever it is', () => {
  for (const id of ['nope', '', '__proto__', 'constructor', 'toString', undefined]) assert.equal(H.get(id), null);
  assert.equal(H.nameOf('nope'), 'That agent');
});

test('ready refuses an unknown harness in words for the user', async () => {
  await assert.rejects(H.ready('nope'), /That agent is not installed on this computer/);
});

test('a harness names its logo, and an unknown one has none', () => {
  assert.equal(H.logoOf('codex'), 'OpenAI');
  assert.equal(H.logoOf('nope'), '');
});
