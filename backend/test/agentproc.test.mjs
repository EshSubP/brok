import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { toolPath, text, turnOf, noTurn } from '../agentproc.mjs';

const proc = () => Object.assign(new EventEmitter(), { stdin: new PassThrough(), stderr: new PassThrough(), pid: 42, kill() {} });

test('toolPath puts the CLI\'s own folder first', () => {
  assert.equal(toolPath('/opt/x/bin/codex', '/usr/bin'), '/opt/x/bin:/usr/bin');
});

test('text leaves strings alone and prints the rest', () => {
  assert.deepEqual([text('a'), text(null), text({ a: 1 })], ['a', '', '{"a":1}']);
});

test('a turn resolves once, with the first result', async () => {
  const t = turnOf('Thing'); t.watch(proc());
  t.end({ ok: true }); t.end({ ok: false, error: 'late' });
  assert.deepEqual(await t.done, { stopped: false, ok: true });
  assert.equal(t.over, true);
});

test('a process that closes early fails the turn with its last words', async () => {
  const t = turnOf('Thing'), p = t.watch(proc());
  p.stderr.write('first line\nit broke\n'); await new Promise(res => setTimeout(res, 5));
  p.emit('close');
  assert.deepEqual(await t.done, { stopped: false, ok: false, error: 'Thing stopped early. it broke' });
});

test('a process that closes after a stop is not an error', async () => {
  const t = turnOf('Thing'), p = t.watch(proc());
  t.stopping(); p.emit('close');
  assert.deepEqual(await t.done, { stopped: true, ok: true, error: '' });
});

test('a process that cannot start says so', async () => {
  const t = turnOf('Thing'), p = t.watch(proc());
  p.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }));
  assert.match((await t.done).error, /Thing could not start \(ENOENT\)/);
});

test('noTurn has the shape of a turn', async () => {
  const t = noTurn('not here');
  assert.deepEqual(await t.done, { ok: false, stopped: false, error: 'not here' });
  assert.equal(t.steer('x'), false);
});
