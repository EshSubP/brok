import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { connect, CLOSED } from '../jsonrpc.mjs';

// A stand-in for a child process: what we write to stdin is collected, and the test plays the other side on stdout.
function fake() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
  const sent = []; let buf = '';
  child.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { sent.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  return { child, sent, says: msg => child.stdout.write(typeof msg === 'string' ? msg : JSON.stringify(msg) + '\n') };
}
const tick = () => new Promise(res => setTimeout(res, 5));

test('ask resolves with the matching result', async () => {
  const f = fake(), rpc = connect(f.child);
  const a = rpc.ask('one', { n: 1 }), b = rpc.ask('two');
  await tick();
  assert.deepEqual(f.sent.map(m => [m.id, m.method]), [[1, 'one'], [2, 'two']]);
  f.says({ id: 2, result: { v: 'second' } }); f.says({ id: 1, result: { v: 'first' } });
  assert.deepEqual([await a, await b], [{ v: 'first' }, { v: 'second' }]);
});

test('an error answer rejects, and a null result becomes an empty object', async () => {
  const f = fake(), rpc = connect(f.child);
  const bad = rpc.ask('bad'), empty = rpc.ask('empty');
  f.says({ id: 1, error: { code: 1, message: 'no thanks' } }); f.says({ id: 2, result: null });
  await assert.rejects(bad, /no thanks/);
  assert.deepEqual(await empty, {});
});

test('a message split across chunks is read once it is whole', async () => {
  const f = fake(), seen = [];
  connect(f.child, { events: { ping: p => seen.push(p.n) } });
  const line = JSON.stringify({ method: 'ping', params: { n: 7 } }) + '\n';
  f.says(line.slice(0, 9)); await tick(); assert.deepEqual(seen, []);
  f.says(line.slice(9) + 'not json\n' + line); await tick();
  assert.deepEqual(seen, [7, 7]);
});

test('requests from the other side are answered, refused when unknown, and failures do not escape', async () => {
  const f = fake();
  connect(f.child, { requests: { double: async p => ({ v: p.n * 2 }), broken: () => { throw new Error('boom'); } } });
  f.says({ id: 'a', method: 'double', params: { n: 4 } }); f.says({ id: 'b', method: 'nope' }); f.says({ id: 'c', method: 'broken' });
  await tick();
  const by = Object.fromEntries(f.sent.map(m => [m.id, m]));
  assert.deepEqual(by.a.result, { v: 8 });
  assert.equal(by.b.error.code, -32601);
  assert.equal(by.c.error.code, -32603);
});

test('tell sends a notification with no id', async () => {
  const f = fake(), rpc = connect(f.child);
  rpc.tell('ready'); rpc.tell('stop', { id: 3 });
  await tick();
  assert.deepEqual(f.sent, [{ jsonrpc: '2.0', method: 'ready' }, { jsonrpc: '2.0', method: 'stop', params: { id: 3 } }]);
});

test('closing rejects whatever is still waiting', async () => {
  const f = fake(), rpc = connect(f.child);
  const pending = rpc.ask('slow');
  f.child.emit('close');
  await assert.rejects(pending, new RegExp(CLOSED));
});

test('a CLI that has quit cannot be written to, and that fails the waiting asks instead of Brok', async () => {
  const f = fake(), rpc = connect(f.child);
  const a = rpc.ask('one');
  f.child.stdin.destroy(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
  rpc.tell('more'); await tick();
  f.child.emit('close');
  await assert.rejects(a, new RegExp(CLOSED));
});
