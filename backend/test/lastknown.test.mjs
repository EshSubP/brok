import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lastKnown } from '../lastknown.mjs';

let n = 0;
const fresh = () => path.join(DATA, `lastknown-${++n}.json`);
const counter = () => { const c = { looks: 0, look: async id => `${id}:${++c.looks}` }; return c; };

test('something never seen is waited for', async () => {
  const c = counter(), k = lastKnown({ look: c.look, freshMs: 1000, file: fresh() });
  assert.deepEqual(await k.get('a'), { value: 'a:1', checking: false });
});

test('what was seen a moment ago is answered without looking again', async () => {
  const c = counter(), k = lastKnown({ look: c.look, freshMs: 1000, file: fresh() });
  await k.get('a'); await k.get('a');
  assert.equal(c.looks, 1);
});

test('what was seen long ago is answered at once, and looked at again behind the answer', async () => {
  const c = counter(), k = lastKnown({ look: c.look, freshMs: -1, file: fresh() });
  await k.get('a');
  assert.deepEqual(await k.get('a'), { value: 'a:1', checking: true });
  await k.settled();
  assert.equal((await k.get('a')).value, 'a:2');
});

test('several askers share one look', async () => {
  const c = counter(), k = lastKnown({ look: c.look, freshMs: 1000, file: fresh() });
  await Promise.all([k.get('a'), k.get('a'), k.get('a')]);
  assert.equal(c.looks, 1);
});

test('what was seen is remembered across a restart', async () => {
  const file = fresh(), c = counter();
  await lastKnown({ look: c.look, freshMs: 1000, file }).get('a');
  const again = counter(), k = lastKnown({ look: again.look, freshMs: 1000, file });
  assert.equal((await k.get('a')).value, 'a:1');
  assert.equal(again.looks, 0);
});

test('a look that fails keeps the last answer, and nothing when there was none', async () => {
  const file = fresh();
  await lastKnown({ look: async () => 'good', freshMs: -1, file }).get('a');
  const k = lastKnown({ look: async () => { throw new Error('no'); }, freshMs: -1, file });
  assert.equal((await k.get('a')).value, 'good');
  await k.settled();
  assert.equal((await k.get('a')).value, 'good');
  assert.equal((await k.get('never')).value, null);
});

test('a broken file is ignored', async () => {
  const file = fresh(); fs.writeFileSync(file, '{not json');
  assert.equal((await lastKnown({ look: async () => 'x', freshMs: 1000, file }).get('a')).value, 'x');
});
