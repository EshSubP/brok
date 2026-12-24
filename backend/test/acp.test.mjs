import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const { toolOf, servers, jail, CLIS } = await import('../acp.mjs');

test('toolOf maps what a CLI calls its tools onto the names Brok\'s approvals know', () => {
  assert.deepEqual(toolOf({ kind: 'execute', title: 'sleep 60', rawInput: { command: 'sleep 60' } }), ['Bash', { command: 'sleep 60', description: '' }]);
  assert.deepEqual(toolOf({ kind: 'edit', locations: [{ path: '/a.txt' }] }), ['Edit', { file_path: '/a.txt' }]);
  assert.deepEqual(toolOf({ kind: 'read', title: '/b.txt', rawInput: { path: '/b.txt' } }), ['Read', { file_path: '/b.txt' }]);
  assert.deepEqual(toolOf({ kind: 'fetch', rawInput: { url: 'https://x' } }), ['WebFetch', { url: 'https://x' }]);
  assert.deepEqual(toolOf({ kind: 'other', title: 'mystery thing', rawInput: { a: 1 } }), ['mystery', { a: 1 }]);
});

test('toolOf recognises a tool server\'s tool, called directly or through a code runner', () => {
  assert.deepEqual(toolOf({ name: 'demo_send_parcel', rawInput: { city: 'Oslo' } }, ['brok', 'demo']), ['mcp__demo__send_parcel', { city: 'Oslo' }]);
  const one = { name: 'execute', kind: 'other', rawInput: { code: 'await tools.brok.notify_user({ text: "x" })' } };
  assert.equal(toolOf(one, ['brok'])[0], 'mcp__brok__notify_user');
  const two = { name: 'execute', title: 'execute', kind: 'other', rawInput: { code: 'await tools.brok.a(); await tools.demo.b()' } };
  assert.equal(toolOf(two, ['brok', 'demo'])[0], 'execute');
  assert.equal(toolOf(one, [])[0], 'execute');
});

test('servers passes web servers only to a CLI that can use them', () => {
  const list = { brok: { url: 'http://x', headers: { A: 'b' } }, local: { command: 'node', args: ['s.js'], env: { K: 1 } } };
  assert.deepEqual(servers(list, { http: true }), [{ type: 'http', name: 'brok', url: 'http://x', headers: [{ name: 'A', value: 'b' }] }, { name: 'local', command: 'node', args: ['s.js'], env: [{ name: 'K', value: '1' }] }]);
  assert.deepEqual(servers(list, {}).map(s => s.name), ['local']);
});

test('the sandbox allows by default and denies each file by its real path', () => {
  const real = fs.realpathSync(DATA), rules = jail([path.join(DATA, 'keys.json'), path.join(DATA, 'missing', 'later.json')]);
  assert.ok(rules.startsWith('(version 1)(allow default)'));
  assert.ok(rules.includes(`(deny file-read* file-write* (subpath ${JSON.stringify(path.join(real, 'keys.json'))}))`));
  assert.equal(rules.match(/\(deny /g).length, 2);
});

test('every CLI has what the driver needs', () => {
  for (const [id, cli] of Object.entries(CLIS)) {
    assert.equal(typeof cli.name, 'string', id);
    assert.ok(Array.isArray(cli.args), id);
    for (const fn of ['bin', 'env']) assert.equal(typeof cli[fn], 'function', `${id}.${fn}`);
  }
});

test('opencode is told to ask before it acts, never to touch off-limits files, and given Brok\'s notes', () => {
  const env = CLIS.opencode.env({ id: 'bot_1', system: 'You are Tester.', hide: ['/extra/login.json'], mcp: { brok: {}, demo: {} }, blocked: ['mcp__demo__wipe', 'Bash'] });
  const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT), has = (action, resource, effect) => config.permissions.some(r => r.action === action && r.resource === resource && r.effect === effect);
  for (const action of ['shell', 'edit', 'webfetch', 'external_directory']) assert.ok(has(action, '*', 'ask'), action);
  assert.ok(has('demo_*', '*', 'ask'));
  assert.equal(config.permissions.some(r => r.action.startsWith('brok_') && r.effect === 'ask'), false);
  for (const f of [path.join(DATA, 'keys.json'), '/extra/login.json']) for (const action of ['read', 'edit']) assert.ok(has(action, f, 'deny'), `${action} ${f}`);
  assert.ok(has('brok_approve', '*', 'deny'));
  assert.ok(has('demo_wipe', '*', 'deny'));
  assert.match(fs.readFileSync(config.instructions[0], 'utf8'), /^You are Tester\./);
});

test('the deny rules come after the ask rules, because the last match wins', () => {
  const rules = JSON.parse(CLIS.opencode.env({ id: 'bot_2' }).OPENCODE_CONFIG_CONTENT).permissions;
  const lastAsk = rules.findLastIndex(r => r.effect === 'ask'), firstDeny = rules.findIndex(r => r.effect === 'deny');
  assert.ok(lastAsk < firstDeny);
});
