import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
const { bare, toolOf, outcome, servers, profile } = await import('../codex.mjs');

test('bare unwraps the shell Codex puts around a command', () => {
  assert.equal(bare("/bin/zsh -lc 'cat /tmp/a b'"), 'cat /tmp/a b');
  assert.equal(bare('/bin/zsh -lc ls'), 'ls');
  assert.equal(bare("/bin/bash -lc 'echo '\\''hi'\\'' there'"), "echo 'hi' there");
  assert.equal(bare('/bin/zsh -lc "printf \\"%s\\" hi > /x"'), 'printf "%s" hi > /x');
  assert.equal(bare("sh -c 'rm -rf x'"), 'rm -rf x');
});

test('bare leaves anything else as it is', () => {
  for (const c of ['ls -la', '/bin/zsh -lc ls -la', 'zsh script.sh', '']) assert.equal(bare(c), c);
  assert.equal(bare(undefined), '');
});

test('toolOf names items the way Brok\'s approvals know them', () => {
  assert.deepEqual(toolOf({ type: 'commandExecution', command: "/bin/zsh -lc 'ls'" }), ['Bash', { command: 'ls' }]);
  assert.deepEqual(toolOf({ type: 'fileChange', changes: [{ path: '/a' }, { path: '/b' }] }), ['Edit', { file_path: '/a', files: ['/a', '/b'] }]);
  assert.deepEqual(toolOf({ type: 'mcpToolCall', server: 'brok', tool: 'notify_user', arguments: { text: 'x' } }), ['mcp__brok__notify_user', { text: 'x' }]);
  assert.deepEqual(toolOf({ type: 'webSearch', query: 'q' }), ['WebSearch', { query: 'q' }]);
  assert.equal(toolOf({ type: 'reasoning' }), null);
});

test('outcome reads success and output from a finished item', () => {
  assert.deepEqual(outcome({ type: 'commandExecution', status: 'completed', exitCode: 0, aggregatedOutput: 'hi' }), [true, 'hi\n[exit 0]']);
  assert.equal(outcome({ type: 'commandExecution', status: 'completed', exitCode: 2 })[0], false);
  assert.deepEqual(outcome({ type: 'commandExecution', status: 'declined' }), [false, 'Not allowed.']);
  assert.deepEqual(outcome({ type: 'mcpToolCall', status: 'completed', result: { content: [{ text: 'a' }, { text: 'b' }] } }), [true, 'ab']);
  assert.deepEqual(outcome({ type: 'mcpToolCall', status: 'failed', error: { message: 'nope' } }), [false, 'nope']);
});

test('servers lets Brok\'s own tools run and makes every other server ask', () => {
  const out = servers({ brok: { url: 'http://x' }, 'my.tools': { command: 'node', args: ['s.js'], env: { A: '1' } }, empty: {} },
    ['mcp__brok__send_email', 'mcp__my.tools__wipe', 'Bash']);
  assert.deepEqual(out.brok, { url: 'http://x', default_tools_approval_mode: 'approve', disabled_tools: ['approve', 'send_email'], tool_timeout_sec: 86_400 });
  assert.deepEqual(out.my_tools, { command: 'node', args: ['s.js'], env: { A: '1' }, default_tools_approval_mode: 'prompt', disabled_tools: ['wipe'] });
  assert.equal('empty' in out, false);
});

test('the Bot can never approve its own actions', () => {
  assert.ok(servers({ brok: { url: 'http://x' } }).brok.disabled_tools.includes('approve'));
});

test('profile opens reads, and denies every off-limits file', () => {
  const fs = profile(['/extra/login.json']).permissions.brok.filesystem;
  assert.equal(fs[':root'], 'read');
  assert.equal(fs[path.join(DATA, 'keys.json')], 'deny');
  assert.equal(fs['/extra/login.json'], 'deny');
  assert.equal(Object.values(fs).filter(v => v === 'write').length, 0);
});
