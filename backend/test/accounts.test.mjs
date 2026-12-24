import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(DATA, 'claude-accounts'), BOT = 'bot_test7carry', FOLDER = '-some-where-bots-bot-test7carry';
const file = (account, name) => path.join(ROOT, account, 'projects', FOLDER, name);
const put = (account, name) => { fs.mkdirSync(path.dirname(file(account, name)), { recursive: true }); fs.writeFileSync(file(account, name), account); };
for (const a of ['acct_a', 'acct_b', 'acct_c']) fs.mkdirSync(path.join(ROOT, a), { recursive: true });
const AC = await import('../accounts.mjs');

test('a chat follows its Bot to another login from the login it was last on', () => {
  put('acct_a', 's1.jsonl');
  AC.carrySession(BOT, 's1', 'acct_b', 'acct_a');
  assert.equal(fs.readFileSync(file('acct_b', 's1.jsonl'), 'utf8'), 'acct_a');
});

test('a chat is found even when nothing says which login it was on', () => {
  put('acct_c', 's2.jsonl');
  AC.carrySession(BOT, 's2', 'acct_a');
  assert.ok(fs.existsSync(file('acct_a', 's2.jsonl')));
});

test('a chat that is already on the login is left as it is when nothing says it moved on', () => {
  put('acct_a', 's3.jsonl'); put('acct_b', 's3.jsonl');
  AC.carrySession(BOT, 's3', 'acct_b');
  AC.carrySession(BOT, 's3', 'acct_b', 'acct_b');
  assert.equal(fs.readFileSync(file('acct_b', 's3.jsonl'), 'utf8'), 'acct_b');
});

test('going back to a login brings the newer chat with it, over the older copy there', () => {
  put('acct_a', 's4.jsonl'); put('acct_b', 's4.jsonl');
  AC.carrySession(BOT, 's4', 'acct_a', 'acct_b');
  assert.equal(fs.readFileSync(file('acct_a', 's4.jsonl'), 'utf8'), 'acct_b');
});

test('nothing is carried for a chat that does not exist, or for another Bot', () => {
  AC.carrySession(BOT, 'missing', 'acct_b', 'acct_a');
  AC.carrySession('bot_other', 's1', 'acct_c', 'acct_a');
  assert.ok(!fs.existsSync(file('acct_b', 'missing.jsonl')));
  assert.ok(!fs.existsSync(file('acct_c', 's1.jsonl')));
});

test('a login says whether its usage credits are on, or nothing when Claude Code has not said', () => {
  const says = (account, json) => fs.writeFileSync(path.join(ROOT, account, '.claude.json'), json);
  says('acct_a', JSON.stringify({ oauthAccount: { hasExtraUsageEnabled: true } }));
  says('acct_b', JSON.stringify({ oauthAccount: { hasExtraUsageEnabled: false } }));
  says('acct_c', JSON.stringify({ oauthAccount: {} }));
  assert.equal(AC.creditsOf('acct_a'), true);
  assert.equal(AC.creditsOf('acct_b'), false);
  assert.equal(AC.creditsOf('acct_c'), null);
  says('acct_c', 'not json');
  assert.equal(AC.creditsOf('acct_c'), null);
  assert.equal(AC.creditsOf('acct_never_made'), null);
});
