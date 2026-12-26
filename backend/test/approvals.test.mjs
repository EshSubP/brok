import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { BROK_DIRS } from '../offlimits.mjs';
import { touchesSecret } from '../approvals.mjs';

const home = os.homedir();
const read = file_path => touchesSecret('b1', 'Read', { file_path });
const bash = command => touchesSecret('b1', 'Bash', { command });

test('a Bot may not read anything on the off-limits list, by path or by shell', () => {
  for (const d of BROK_DIRS) assert.ok(read(path.join(DATA, d, 'x.json')), d);
  assert.ok(bash('cat "$HOME/Library/Application Support/Brok/moved-chats/x.json"'));
  for (const f of ['.codex/auth.json', '.netrc', '.git-credentials', '.config/gh/hosts.yml', '.ssh/github_ed25519']) assert.ok(read(path.join(home, f)), f);
  for (const f of ['.codex/auth.json', '.netrc', '.aws/credentials', '.ssh/id_ed25519']) assert.ok(bash(`cat ~/${f}`), f);
});

test("a Bot's own files and ordinary shell work are not secrets", () => {
  assert.ok(!read(path.join(DATA, 'bots', 'b1', 'notes.md')));
  assert.ok(!read('notes.md'));
  assert.ok(!bash('ls -la && git status'));
  assert.ok(!bash('ssh -T git@github.com'));
});
