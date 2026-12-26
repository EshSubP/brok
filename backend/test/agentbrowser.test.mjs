import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const AB = await import('../agentbrowser.mjs');

const BIN = path.join(DATA, 'browser', `agent-browser-${AB.VERSION}`);
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const answer = (buf, status = 200) => async () => ({ ok: status === 200, status, arrayBuffer: async () => buf });
const never = () => assert.fail('nothing may be downloaded here');
const real = Buffer.from('the engine'), a = { file: 'agent-browser-test', bytes: real.length, sha256: sha(real) };

test('every computer Brok runs on has a pinned file, with its size and SHA-256', () => {
  for (const [platform, arch] of [['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'arm64'], ['linux', 'x64']]) {
    const f = AB.asset(platform, arch);
    assert.equal(f.file, `agent-browser-${platform}-${arch}`);
    assert.ok(Number.isInteger(f.bytes) && f.bytes > 1e6, f.file);
    assert.match(f.sha256, /^[0-9a-f]{64}$/, f.file);
  }
  assert.equal(AB.asset('win32', 'x64'), null);
  assert.equal(AB.asset('linux', 'riscv64'), null);
});

test('a download counts only when both its size and its SHA-256 are the published ones', () => {
  assert.equal(AB.matches(real, a), true);
  assert.equal(AB.matches(real, { ...a, bytes: a.bytes + 1 }), false);
  assert.equal(AB.matches(Buffer.from('the engin3'), a), false);
});

test('before anything is downloaded it is missing, and nothing is on disk', () => {
  assert.deepEqual(AB.state(), { supported: true, engine: 'missing', error: '' });
  assert.equal(AB.installed(), false);
});

test('a download that is not the published file is not kept, and Settings is told why', async () => {
  assert.equal(await AB.install({ get: answer(Buffer.from('tampered!!')), a }), false);
  assert.equal(fs.existsSync(BIN), false);
  assert.equal(AB.state().engine, 'failed');
  assert.match(AB.state().error, /not the file its maker published/);
  assert.equal(await AB.install({ get: answer(real, 404), a }), false);
  assert.match(AB.state().error, /answered 404/);
  assert.equal(fs.existsSync(BIN + '.part'), false);
});

test('a failed download is not tried again just because a Bot wants a browser', () => {
  assert.equal(AB.want(), false);
  assert.equal(AB.state().engine, 'failed');
});

test('the published file is kept, can be run, and is not downloaded twice', async () => {
  assert.equal(await AB.install({ get: answer(real), a }), true);
  assert.deepEqual(fs.readFileSync(BIN), real);
  assert.ok(fs.statSync(BIN).mode & 0o100, 'executable');
  assert.deepEqual(AB.state(), { supported: true, engine: 'ready', error: '' });
  assert.equal(await AB.install({ get: never, a }), true);
  assert.equal(AB.want(), true);
});

test('a Bot reaches the engine through the gate, with a session and a screenshot folder of its own', () => {
  const one = AB.server('bot-A1'), two = AB.server('bot-B2');
  assert.equal(one.command, process.execPath);
  assert.deepEqual(one.args.map(x => path.basename(x)), ['browsergate.mjs', `agent-browser-${AB.VERSION}`, 'mcp', '--config', 'config.json']);
  assert.equal(one.args[1], BIN);
  assert.equal(fs.readFileSync(one.args[4], 'utf8'), '{}');
  assert.equal(one.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(one.env.AGENT_BROWSER_NAMESPACE, 'brok');
  assert.equal(one.env.AGENT_BROWSER_SESSION, 'botA1');
  assert.equal(two.env.AGENT_BROWSER_SESSION, 'botB2');
  assert.equal(one.env.AGENT_BROWSER_SCREENSHOT_DIR, path.join(DATA, 'bots/bot-A1/screenshots'));
  assert.notEqual(one.env.AGENT_BROWSER_SCREENSHOT_DIR, two.env.AGENT_BROWSER_SCREENSHOT_DIR);
});

test('the browser goes to sleep when idle, cuts huge pages, and offers the Bot no tools from a page', () => {
  const { env } = AB.server('bot-A1');
  assert.ok(Number(env.AGENT_BROWSER_IDLE_TIMEOUT_MS) >= 60_000);
  assert.ok(Number(env.BROWSERGATE_MAX_CHARS) >= 10_000);
  assert.equal(env.AGENT_BROWSER_NO_WEBMCP, '1');
  for (const k of ['AGENT_BROWSER_HEADED', 'AGENT_BROWSER_ALLOW_FILE_ACCESS', 'AGENT_BROWSER_AUTO_CONNECT', 'AGENT_BROWSER_CDP', 'BROWSERGATE_LOCKED']) assert.equal(k in env, false, k);
});

test('the caller says which browser it is, where it is, and which arguments mean nothing there', () => {
  const { env } = AB.server('bot-A1', { where: 'box32769', env: { AGENT_BROWSER_CDP: 'http://127.0.0.1:32769' }, locked: ['headed', 'relaunch'] });
  assert.equal(env.AGENT_BROWSER_SESSION, 'botA1-box32769');
  assert.equal(env.AGENT_BROWSER_CDP, 'http://127.0.0.1:32769');
  assert.equal(env.BROWSERGATE_LOCKED, 'headed,relaunch');
});

test('a Bot id cannot name a session outside its own, or one too long for a socket path', () => {
  assert.equal(AB.server('../../etc x;rm').env.AGENT_BROWSER_SESSION, 'etcxrm');
  assert.ok(AB.server('x'.repeat(80), { where: 'box65535' }).env.AGENT_BROWSER_SESSION.length <= 33);
});

test('letting go of a browser always calls back, even when the engine cannot be run', async () => {
  await new Promise(done => AB.close('bot-A1', '', done));
});
