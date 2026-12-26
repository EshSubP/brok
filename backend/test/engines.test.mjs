import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { registry } = await import('../engines.mjs');

function made(saved = {}) {
  const on = { cloud: true, local: true, extra: true };
  const engine = (id, more = {}) => ({ id, name: id.toUpperCase(), logo: '', gives: `${id} gives`, needs: `${id} needs something`, ready: () => on[id], ...more });
  const all = { cloud: engine('cloud', { auto: true, keyed: true }), local: engine('local', { auto: true, local: true }), extra: engine('extra', { auto: false }) };
  const config = { get: () => saved, set: patch => Object.assign(saved, patch) };
  return { R: registry({ all, setting: 'with', job: 'testing', config, shows: e => ({ loud: e.id === 'cloud' }) }), on, saved };
}

test('the first ready engine that may be used unasked does the job', () => {
  const { R, on } = made();
  assert.equal(R.chosen().id, 'cloud');
  on.cloud = false;
  assert.equal(R.chosen().id, 'local');
  on.local = false;
  assert.equal(R.chosen(), null, 'an engine that is not auto is never used unasked');
});

test('the engine the person chose does the job while it is ready, and the usual one does when it is not', () => {
  const { R, on, saved } = made();
  assert.equal(R.use('extra').id, 'extra');
  assert.equal(saved.with, 'extra');
  assert.equal(R.chosen().id, 'extra');
  on.extra = false;
  assert.equal(R.chosen().id, 'cloud');
  on.extra = true;
  assert.equal(R.chosen().id, 'extra', 'the choice is kept for when it is ready again');
});

test('use refuses an unknown engine and one that is not ready, in words for the person', () => {
  const { R, on, saved } = made();
  on.local = false;
  assert.throws(() => R.use('local'), /LOCAL is not ready yet\. local needs something\./);
  for (const id of ['nope', '', '__proto__', 'constructor', undefined]) assert.throws(() => R.use(id), /does not know that way of testing/);
  assert.deepEqual(saved, {});
});

test('state says which engine is in use and what Settings shows of each', () => {
  const { R, on } = made();
  on.cloud = false;
  const s = R.state();
  assert.equal(s.using, 'local');
  assert.deepEqual(s.engines.map(e => e.id), ['cloud', 'local', 'extra']);
  assert.deepEqual(s.engines[0], { id: 'cloud', name: 'CLOUD', logo: '', local: false, keyed: true, gives: 'cloud gives', needs: 'cloud needs something', ready: false, loud: true });
  assert.equal(s.engines[1].local, true);
});

test('an engine with settings of its own shows them, and only such an engine takes answers', async () => {
  const kept = {};
  const all = { a: { id: 'a', name: 'A', ready: () => true, asks: [{ id: 'url', label: 'Address' }], answers: () => kept, answer: v => Object.assign(kept, v) }, b: { id: 'b', name: 'B', ready: () => true } };
  const R = registry({ all, setting: 'with', job: 'testing', config: { get: () => ({}), set() {} } });
  await R.answer('a', { url: 'http://x' });
  assert.deepEqual(R.state().engines[0].answers, { url: 'http://x' });
  assert.equal('asks' in R.state().engines[1], false);
  await assert.rejects(R.answer('b', {}), /does not know that way of testing/);
});
