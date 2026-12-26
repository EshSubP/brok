import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
const L = await import('../localhear.mjs'), H = await import('../hearhelper.mjs');

// A helper process that answers each line it is sent with `reply(message)`, or stays silent when that gives nothing.
function fake(reply) {
  const started = [];
  const start = () => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), sent: [], killed: false });
    child.kill = () => { child.killed = true; child.emit('exit'); };
    child.stdin.on('data', bytes => { for (const line of String(bytes).split('\n').filter(Boolean)) { const m = JSON.parse(line); child.sent.push(m); const back = reply(m, child); if (back) child.stdout.write(JSON.stringify(back) + '\n'); } });
    started.push(child);
    return child;
  };
  return { start, started };
}
const MODEL = { id: 'whisper-base', engine: 'whisper', folder: '/models/whisper-base' };

test('a recording is heard by the model in use, in the language given, and each answer goes to its own asker', async () => {
  const { start, started } = fake(m => m.type === 'transcribe' ? { type: 'transcript', job: m.job, text: `heard ${m.file}` } : null);
  const helper = H.createHelper({ start });
  assert.equal(started.length, 0, 'nothing runs until there is something to hear');
  const [a, b] = await Promise.all([helper.hear('/a.pcm', MODEL, 'en'), helper.hear('/b.pcm', MODEL, '')]);
  assert.deepEqual([a, b], ['heard /a.pcm', 'heard /b.pcm']);
  assert.equal(started.length, 1, 'one helper hears both');
  assert.deepEqual(started[0].sent[0], { type: 'transcribe', job: 1, file: '/a.pcm', engine: 'whisper', folder: '/models/whisper-base', language: 'en' });
  assert.equal('language' in started[0].sent[1], false);
  helper.stop();
});

test('a model that fails, takes too long, or stops says so, and the next recording starts a new helper', async () => {
  let mode = 'fail';
  const { start, started } = fake((m, child) => { if (mode === 'fail') return { type: 'failed', job: m.job, reason: 'notLoaded' }; if (mode === 'die') setImmediate(() => child.emit('exit')); return mode === 'work' ? { type: 'transcript', job: m.job, text: 'fine' } : null; });
  const helper = H.createHelper({ start, waitMs: 40 });
  await assert.rejects(helper.hear('/a.pcm', MODEL), /could not write that down/);
  mode = 'silent';
  await assert.rejects(helper.hear('/a.pcm', MODEL), /took too long/);
  mode = 'die';
  await assert.rejects(helper.hear('/a.pcm', MODEL), /stopped before it finished/);
  mode = 'work';
  assert.equal(await helper.hear('/a.pcm', MODEL), 'fine');
  assert.equal(started.length, 2);
  helper.stop();
});

test('the helper goes after a while with nothing to hear, and unload asks nothing of one that is not running', async () => {
  const { start, started } = fake(m => m.type === 'transcribe' ? { type: 'transcript', job: m.job, text: '' } : null);
  const helper = H.createHelper({ start, idleMs: 30 });
  helper.unload();
  assert.equal(started.length, 0);
  assert.equal(await helper.hear('/a.pcm', MODEL), '');
  helper.load(MODEL); helper.unload();
  assert.deepEqual(started[0].sent.slice(1), [{ type: 'load', engine: 'whisper', folder: '/models/whisper-base' }, { type: 'unload' }]);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(started[0].killed, true);
});

test('each model has a name and a line to choose it by, and nothing is in use until one is installed', () => {
  const s = L.hears.models();
  assert.equal(s.inUse, null);
  assert.deepEqual(s.models.map(m => m.id), ['whisper-base', 'whisper-small', 'whisper-medium', 'whisper-large', 'parakeet-v3']);
  for (const m of s.models) { assert.ok(m.name && m.hint, m.id); assert.equal(m.installed, false); }
  assert.match(s.models.at(-1).credit, /NVIDIA/);
  assert.equal(L.hears.ready(), false);
});
