import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
const { offLimits, claudeDeny, isOffLimits, BROK_FILES, BROK_DIRS } = await import('../offlimits.mjs');

test('covers every Brok secret file and private folder, whether or not it exists yet', () => {
  const list = offLimits();
  for (const f of [...BROK_FILES, ...BROK_DIRS]) assert.ok(list.includes(path.join(DATA, f)), f);
});

test('covers the logins of other tools', () => {
  const list = offLimits();
  for (const f of ['.ssh', '.aws/credentials', '.codex/auth.json', 'Library/Keychains']) assert.ok(list.includes(path.join(os.homedir(), f)), f);
});

test('adds what it is given, without repeats', () => {
  const list = offLimits(['/x/secret', '/x/secret', path.join(DATA, 'keys.json')]);
  assert.equal(list.filter(f => f === '/x/secret').length, 1);
  assert.equal(list.filter(f => f === path.join(DATA, 'keys.json')).length, 1);
});

test("Claude's deny rules hold the whole list, each as a file and as a folder, for reading and editing", () => {
  const rules = claudeDeny(['/x/login/.credentials.json']);
  for (const f of offLimits(['/x/login/.credentials.json'])) for (const p of [`/${f}`, `/${f}/**`]) for (const tool of ['Read', 'Edit']) assert.ok(rules.includes(`${tool}(${p})`), `${tool}(${p})`);
  for (const f of ['.codex/auth.json', '.netrc', '.git-credentials', '.config/gh/hosts.yml']) assert.ok(rules.includes(`Read(/${path.join(os.homedir(), f)})`), f);
  assert.ok(rules.includes(`Read(/${path.join(os.homedir(), '.ssh')}/**)`));
  assert.ok(rules.includes('Read(~/.claude*/.credentials.json)'));
});

test('a path is off limits when it is on the list or inside a folder on it, not when its name only starts the same', () => {
  assert.ok(isOffLimits(path.join(DATA, 'keys.json')));
  assert.ok(isOffLimits(path.join(DATA, 'moved-chats', 'a.json')));
  assert.ok(isOffLimits(path.join(os.homedir(), '.ssh', 'github_ed25519')));
  assert.ok(!isOffLimits(path.join(os.homedir(), '.sshx')));
  assert.ok(!isOffLimits(path.join(DATA, 'bots', 'b1', 'notes.md')));
});
