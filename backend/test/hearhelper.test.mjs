import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
const H = await import('../hearhelper.mjs');

// A helper file, only for its time: what it says when asked comes from each test.
function helperFile() {
  const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brok-hear-')), 'brok-hear');
  fs.writeFileSync(bin, '');
  return bin;
}

test('the helper is asked once which engines it runs, and again only when a newer one is installed', () => {
  const bin = helperFile();
  let asked = 0, answer = '{"type":"engines","engines":["whisper","parakeet","apple"]}\n';
  const engines = H.createEngines({ bin, ask: () => { asked++; return answer; } });
  assert.deepEqual(engines(), ['whisper', 'parakeet', 'apple']);
  assert.deepEqual(engines(), ['whisper', 'parakeet', 'apple']);
  assert.equal(asked, 1);
  answer = '{"type":"engines","engines":["whisper","parakeet"]}\n';
  fs.utimesSync(bin, new Date(), new Date(Date.now() + 5000));
  assert.deepEqual(engines(), ['whisper', 'parakeet']);
  assert.equal(asked, 2);
});

test('no helper, or one from before it could say, runs no engine that has to be asked about', () => {
  assert.deepEqual(H.createEngines({ bin: '/nowhere/brok-hear', ask: () => assert.fail('nothing to ask') })(), []);
  assert.deepEqual(H.createEngines({ bin: helperFile(), ask: () => '{"type":"ready","supported":true}\n' })(), []);
  assert.deepEqual(H.createEngines({ bin: helperFile(), ask: () => 'not json\n' })(), []);
});

test('an engine with no folder is named to the helper without one', async () => {
  const sent = [];
  const helper = H.createHelper({ start: () => {
    const child = { stdin: new PassThrough(), stdout: new PassThrough(), on() {}, kill() {} };
    child.stdin.on('data', b => sent.push(JSON.parse(String(b))));
    return child;
  } });
  helper.load({ engine: 'apple', folder: '' });
  await new Promise(r => setImmediate(r));
  assert.deepEqual(sent, [{ type: 'load', engine: 'apple' }]);
  helper.stop();
});
