import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
const { offLimits, BROK_FILES, BROK_DIRS } = await import('../offlimits.mjs');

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
