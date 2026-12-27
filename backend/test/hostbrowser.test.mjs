import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const HB = await import('../hostbrowser.mjs');
const C = await import('../config.mjs');

const mac = files => ({ mac: true, home: '/Users/me', exists: f => files.includes(f), which: () => null });
const linux = cmds => ({ mac: false, home: '/home/me', exists: () => false, which: c => cmds[c] || null });
const engine = here => { const e = { asked: 0, want: () => { e.asked++; return here; } }; return e; };
const on = fn => { C.set({ hostBrowser: true }); try { return fn(); } finally { C.set({ hostBrowser: false }); } };

test('on a Mac, Google Chrome is used first, from either Applications folder', () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
  assert.deepEqual(HB.chrome(mac([brave, chrome])), { name: 'Google Chrome', bin: chrome });
  assert.deepEqual(HB.chrome(mac([brave])), { name: 'Brave Browser', bin: brave });
  const mine = '/Users/me/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  assert.deepEqual(HB.chrome(mac([mine])), { name: 'Google Chrome', bin: mine });
  assert.equal(HB.chrome(mac([])), null);
});

test('elsewhere a browser is found by its command', () => {
  assert.deepEqual(HB.chrome(linux({ chromium: '/usr/bin/chromium', 'brave-browser': '/usr/bin/brave-browser' })), { name: 'Chromium', bin: '/usr/bin/chromium' });
  assert.deepEqual(HB.chrome(linux({ 'google-chrome-stable': '/usr/bin/google-chrome-stable' })), { name: 'Google Chrome', bin: '/usr/bin/google-chrome-stable' });
  assert.equal(HB.chrome(linux({})), null);
});

test('it is off until the user turns it on, and being off does not even ask for the engine', () => {
  const e = engine(true);
  assert.equal(HB.enabled(), false);
  assert.equal(HB.ready(e), false);
  assert.equal(e.asked, 0);
  assert.deepEqual({ ...HB.status(), chrome: '' }, { enabled: false, supported: true, engine: 'missing', error: '', chrome: '' });
});

test('turned on, a Bot can have it once the engine is here, if a Chrome is installed', () => on(() => {
  assert.equal(HB.status().enabled, true);
  assert.equal(HB.ready(engine(true)), !!HB.chrome());
  assert.equal(HB.ready(engine(false)), false);
}));

test('each Bot gets a profile of its own, and the Chrome that was found', () => {
  const a = HB.mcp('bot-A1'), b = HB.mcp('bot-B2');
  assert.equal(a.env.AGENT_BROWSER_SESSION, 'botA1');
  assert.equal(a.env.AGENT_BROWSER_PROFILE, path.join(DATA, 'browser/profiles/botA1'));
  assert.notEqual(a.env.AGENT_BROWSER_PROFILE, b.env.AGENT_BROWSER_PROFILE);
  assert.ok(fs.statSync(a.env.AGENT_BROWSER_PROFILE).isDirectory());
  assert.equal(a.env.AGENT_BROWSER_EXECUTABLE_PATH, HB.chrome()?.bin || '');
  assert.equal('BROWSERGATE_LOCKED' in a.env, false, 'the window can be shown, for a sign in');
});

test('a Bot id cannot name a profile outside its own', () => {
  assert.equal(HB.mcp('../../etc x;rm').env.AGENT_BROWSER_PROFILE, path.join(DATA, 'browser/profiles/etcxrm'));
});

test('the Bot is told how to hand a sign in to the user, and never to ask for a password', () => {
  const said = HB.prompt();
  assert.match(said, /agent_browser_snapshot lists what can be used/);
  assert.match(said, /agent_browser_open on that page with headed true/);
  assert.match(said, /ask_user/);
  assert.match(said, /Never ask for a password/);
  assert.match(said, /not the user's/);
});

test('only the Chrome that has the Bot\'s profile open is ended, never what a stale lock names', () => {
  const dir = HB.mcp('bot-quit').env.AGENT_BROWSER_PROFILE, lock = path.join(dir, 'SingletonLock');
  const ended = command => { const pids = []; HB.quit('bot-quit', { command: pid => { assert.equal(pid, 4321); return command; }, end: pid => pids.push(pid) }); return pids; };
  assert.deepEqual(ended('never asked'), [], 'no lock');
  fs.symlinkSync('My-Mac.local-4321', lock);
  assert.deepEqual(ended(`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless=new --user-data-dir=${dir} --lang=en\n`), [4321]);
  assert.deepEqual(ended(`/usr/bin/google-chrome --user-data-dir=${dir}\n`), [4321]);
  for (const other of ['/usr/bin/vim notes.txt', '', `/usr/bin/vim ${dir}/notes`, `/usr/bin/google-chrome --user-data-dir=${dir}2 --lang=en`, '/usr/bin/google-chrome --user-data-dir=/home/me/.config/google-chrome']) assert.deepEqual(ended(other), [], other);
  HB.quit('bot-quit', { command: () => { throw new Error('no such process'); }, end: () => assert.fail('it could not be confirmed') });
  assert.ok(fs.lstatSync(lock), 'nothing is removed');
});

test('a real process that is not that Chrome survives a stale lock', async t => {
  const dir = HB.mcp('bot-stale').env.AGENT_BROWSER_PROFILE, start = (...args) => { const p = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', ...args], { stdio: 'ignore' }); t.after(() => p.kill()); return p; };
  const lock = p => { fs.rmSync(path.join(dir, 'SingletonLock'), { force: true }); fs.symlinkSync(`host-${p.pid}`, path.join(dir, 'SingletonLock')); };
  const other = start('something'), mine = start(`--user-data-dir=${dir}`), gone = new Promise(r => mine.once('exit', r));
  await Promise.all([other, mine].map(p => new Promise(r => p.once('spawn', r))));
  lock(other); HB.quit('bot-stale'); lock(mine); HB.quit('bot-stale'); await gone;
  assert.deepEqual([other.exitCode, other.signalCode, mine.signalCode], [null, null, 'SIGTERM']);
});

test('a deleted Bot loses its profile, sign ins included', async () => {
  const { env } = HB.mcp('bot-gone');
  fs.writeFileSync(path.join(env.AGENT_BROWSER_PROFILE, 'Cookies'), 'signed in');
  HB.forget('bot-gone');
  for (let i = 0; i < 100 && fs.existsSync(env.AGENT_BROWSER_PROFILE); i++) await new Promise(r => setTimeout(r, 50));
  assert.equal(fs.existsSync(env.AGENT_BROWSER_PROFILE), false);
  assert.ok(fs.existsSync(HB.mcp('bot-A1').env.AGENT_BROWSER_PROFILE), 'other Bots keep theirs');
});
