// Threads end to end: a real backend on a data folder and a home of its own, with a stand-in for the claude CLI
// (fake-claude.mjs). Each test boots its own backend, so the tests do not share Bots.
import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

const backend = path.resolve(import.meta.dirname, '..');
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(look, what, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const v = await look(); if (v) return v; }
  assert.fail(`timed out waiting for ${what}`);
}
let n = 0;
// Boot a backend. home may be one used before, to start again on the same data. Bots run on the Claude plan, as they
// do for a user with Claude Code installed, unless config says otherwise.
async function boot(t, { home = path.join(DATA, `home-${++n}`), config = { agentMode: 'claude' } } = {}) {
  fs.mkdirSync(path.join(home, 'data'), { recursive: true });
  if (!fs.existsSync(path.join(home, 'data/config.json'))) fs.writeFileSync(path.join(home, 'data/config.json'), JSON.stringify(config));
  const claude = path.join(home, 'claude'), log = path.join(home, 'claude.log'), port = await freePort(), hook = await freePort();
  fs.writeFileSync(claude, `#!/bin/sh\nexec "${process.execPath}" "${path.join(backend, 'test/fake-claude.mjs')}" "$@"\n`, { mode: 0o755 });
  const child = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: backend, stdio: 'ignore',
    env: { ...process.env, HOME: home, BROK_DATA: path.join(home, 'data'), BROK_KEYS_FILE: path.join(home, 'keys.json'), BROK_CLAUDE: claude, FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_GONE: path.join(home, 'gone.txt'), FAKE_CLAUDE_HEARD: path.join(home, 'heard.log'),
      BROK_PORT: String(port), BROK_HOOK_PORT: String(hook), BROK_LOG: path.join(home, 'calls.log') } });
  const stop = () => new Promise(res => { if (child.exitCode !== null || child.signalCode !== null) return res(); child.once('exit', res); child.kill(); });
  t.after(stop);
  const url = p => `http://127.0.0.1:${port}/brok/app/${p}`, get = p => fetch(url(p), { signal: AbortSignal.timeout(5000) }).then(r => r.json());
  const api = (op, body = {}) => fetch(url(op), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }).then(r => r.json());
  const state = await until(() => get('state').catch(() => null), 'the backend to start'), bot = state.main;
  const rows = async chat => (await get(`rows?agent=${encodeURIComponent(chat)}&limit=400`)).rows.map(r => r.b);
  const said = async chat => (await rows(chat)).filter(b => b.kind === 'message').map(b => `${b.role === 'user' ? 'user' : 'bot'}: ${b.content}`);
  const me = async () => (await get('state')).agents.find(a => a.id === bot);
  // Send a message and wait for the answer to it.
  const ask = async (text, thread) => { await api('send', { agentId: bot, text, thread }); await until(async () => (await said(thread || bot)).includes(`bot: echo: ${text}`), `an answer to "${text}"`); };
  const idle = () => until(async () => !(await get('state')).live.length, 'the Bot to finish');
  const runs = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
  const heard = () => fs.readFileSync(path.join(home, 'heard.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l).text);
  const lose = session => fs.appendFileSync(path.join(home, 'gone.txt'), session + '\n');
  return { home, bot, api, rows, said, me, ask, idle, runs, heard, lose, stop };
}

test('each thread has its own messages and its own model session', async t => {
  const b = await boot(t);
  await b.ask('hello main');
  const { thread } = await b.api('thread-new', { agentId: b.bot });
  await b.ask('plan the trip', thread.id);
  await b.ask('second in thread', thread.id);
  await b.ask('back in main');
  await b.idle();
  assert.deepEqual(await b.said(b.bot), ['user: hello main', 'bot: echo: hello main', 'user: back in main', 'bot: echo: back in main']);
  assert.deepEqual(await b.said(thread.id), ['user: plan the trip', 'bot: echo: plan the trip', 'user: second in thread', 'bot: echo: second in thread']);
  const [main1, th1, th2, main2] = b.runs();
  assert.deepEqual([main1.resumed, th1.resumed, th2.resumed, main2.resumed], [false, false, true, true]);
  assert.equal(th2.session, th1.session);
  assert.equal(main2.session, main1.session);
  assert.notEqual(th1.session, main1.session);
  const me = await b.me();
  assert.deepEqual(me.threads.map(x => [x.kind, x.title]), [['main', ''], ['chat', 'plan the trip']]);
  assert.equal(me.at, b.bot);
});

test('a Bot works in one thread at a time, and a message for another thread waits its turn', async t => {
  const b = await boot(t);
  const { thread } = await b.api('thread-new', { agentId: b.bot, title: 'side' });
  await b.api('send', { agentId: b.bot, text: 'slow job in main' });
  await until(async () => (await b.me()).at === b.bot && (await b.runs()).length === 1, 'the main turn to start');
  await b.api('send', { agentId: b.bot, text: 'quick one in the thread', thread: thread.id });
  await sleep(200);
  assert.equal(b.runs().length, 1);
  assert.deepEqual(await b.said(thread.id), ['user: quick one in the thread']);
  await until(async () => (await b.said(thread.id)).length === 2, 'the thread turn to run');
  assert.ok((await b.said(b.bot)).includes('bot: echo: slow job in main'));
  await b.idle();
  const all = [...await b.rows(b.bot), ...await b.rows(thread.id)].filter(r => r.kind === 'message' && r.role === 'assistant').sort((x, y) => x.seq - y.seq);
  assert.deepEqual(all.map(r => r.content), ['echo: slow job in main', 'echo: quick one in the thread']);
  assert.deepEqual(b.runs().map(r => r.resumed), [false, false]);
});

test('while a turn runs in a thread, the Bot is shown there, and a second message for that thread joins the turn', async t => {
  const b = await boot(t);
  const { thread } = await b.api('thread-new', { agentId: b.bot, title: 'side' });
  await b.api('send', { agentId: b.bot, text: 'slow job in the thread', thread: thread.id });
  await until(async () => (await b.me()).at === thread.id && b.runs().length === 1, 'the thread turn to start');
  await b.api('send', { agentId: b.bot, text: 'one more thing', thread: thread.id });
  await until(async () => (await b.said(thread.id)).some(s => s.startsWith('bot: echo: one more thing')), 'the steering message to be answered');
  await b.idle();
  assert.equal(b.runs().length, 1);
  assert.equal((await b.me()).at, b.bot);
  assert.deepEqual(await b.said(b.bot), []);
});

// On the Claude plan a fresh start goes through a hand-over note. Anywhere else the session is simply dropped.
for (const [where, config, marks] of [['on the Claude plan', { agentMode: 'claude' }, [/saving its notes/, /lighter session/]], ['on other models', { agentMode: 'api' }, [/Fresh start/]]])
test(`a fresh start in a thread keeps its messages, starts a new session there, and leaves the main chat alone (${where})`, async t => {
  const b = await boot(t, { config });
  await b.ask('hello main');
  const { thread } = await b.api('thread-new', { agentId: b.bot });
  await b.ask('first', thread.id);
  await b.idle();
  await b.api('fresh', { agentId: b.bot, thread: thread.id });
  await until(async () => { const notes = (await b.rows(thread.id)).filter(r => r.kind === 'notice').map(r => r.text); return marks.every(m => notes.some(x => m.test(x))); }, 'the fresh start to be marked in the thread');
  await b.idle();
  await b.ask('after the fresh start', thread.id);
  await b.ask('main again');
  await b.idle();
  const texts = (await b.rows(thread.id)).map(r => r.content ?? r.text);
  assert.deepEqual(texts.filter(x => !/saving its notes|Fresh start|saved its habits/.test(x)), ['first', 'echo: first', 'after the fresh start', 'echo: after the fresh start']);
  assert.equal((await b.rows(b.bot)).some(r => r.kind === 'notice'), false);
  const runs = b.runs(), first = runs[1], after = runs.at(-2), main = runs.at(-1);
  assert.equal(after.resumed, false);
  assert.notEqual(after.session, first.session);
  assert.equal(/Your own handover note/.test(after.system), config.agentMode === 'claude');
  assert.deepEqual([main.resumed, main.session], [true, runs[0].session]);
});

test('a long session is handed over in its own thread only', async t => {
  const b = await boot(t);
  await b.ask('hello main');
  const { thread } = await b.api('thread-new', { agentId: b.bot });
  await b.ask('a big job', thread.id);
  await until(async () => (await b.rows(thread.id)).some(r => r.kind === 'notice' && /lighter session/.test(r.text)), 'the hand-over to finish');
  await b.idle();
  await b.ask('carry on', thread.id);
  await b.ask('main again');
  await b.idle();
  assert.deepEqual(await b.said(thread.id), ['user: a big job', 'bot: echo: a big job', 'user: carry on', 'bot: echo: carry on']);
  assert.equal((await b.rows(b.bot)).some(r => r.kind === 'notice'), false);
  const runs = b.runs(), [main1, big, handover, carry, main2] = runs;
  assert.equal(runs.length, 5);
  assert.deepEqual([handover.resumed, handover.session], [true, big.session]);
  assert.equal(carry.resumed, false);
  assert.match(carry.system, /Your own handover note/);
  assert.doesNotMatch(main2.system, /Your own handover note/);
  assert.deepEqual([main2.resumed, main2.session], [true, main1.session]);
});

test('threads, their messages and their sessions are still there after a restart', async t => {
  const b = await boot(t);
  await b.ask('hello main');
  const { thread } = await b.api('thread-new', { agentId: b.bot });
  await b.ask('remember me', thread.id);
  await b.api('thread-pin', { thread: thread.id });
  await b.idle(); await b.stop();
  const again = await boot(t, { home: b.home });
  assert.equal(again.bot, b.bot);
  assert.deepEqual((await again.me()).threads.map(x => [x.id, x.title, x.pinned]), [[b.bot, '', false], [thread.id, 'remember me', true]]);
  assert.deepEqual(await again.said(thread.id), ['user: remember me', 'bot: echo: remember me']);
  await again.ask('still you?', thread.id);
  await again.idle();
  const runs = again.runs();
  assert.deepEqual([runs.at(-1).resumed, runs.at(-1).session], [true, runs[1].session]);
});

test('threads can be renamed, pinned, archived and deleted, and the main chat cannot', async t => {
  const b = await boot(t);
  const { thread } = await b.api('thread-new', { agentId: b.bot, title: 'first name' });
  await b.ask('keep this', thread.id);
  await b.idle();
  assert.equal((await b.api('thread-rename', { thread: thread.id, title: 'second name' })).thread.title, 'second name');
  assert.equal((await b.api('thread-pin', { thread: thread.id })).thread.pinned, true);
  assert.ok((await b.api('thread-archive', { thread: thread.id })).thread.archivedAt > 0);
  assert.equal((await b.api('thread-archive', { thread: thread.id, on: false })).thread.archivedAt, 0);
  for (const op of ['thread-rename', 'thread-pin', 'thread-archive', 'thread-delete']) assert.ok((await b.api(op, { thread: b.bot, title: 'x' })).error, op);
  assert.deepEqual(await b.api('thread-delete', { thread: thread.id }), { ok: true });
  assert.deepEqual((await b.api('threads', { agentId: b.bot })).threads.map(x => x.id), [b.bot]);
  assert.deepEqual(await b.rows(thread.id), []);
  assert.equal((await b.api('send', { agentId: b.bot, text: 'into the void', thread: thread.id })).dispatched, false);
  assert.ok((await b.api('thread-new', { agentId: 'no-such-bot' })).error);
});

test('a store from before threads carries on: its chat is the main chat and its session is resumed', async t => {
  const home = path.join(DATA, `home-${++n}`), bot = 'bot_before';
  fs.mkdirSync(path.join(home, 'data'), { recursive: true });
  const row = (seq, role, content) => ({ seq, updatedSeq: seq, entryId: `e_${seq}`, kind: 'message', body: { id: `e_${seq}`, timestampMs: 1000 + seq, kind: 'message', role, content } });
  fs.writeFileSync(path.join(home, 'data/brok-db.json'), JSON.stringify({ settings: { mainAgentId: bot },
    agents: { [bot]: { id: bot, name: 'Brok', purpose: 'Your main Bot', createdAtMs: 1000, sessionId: 'session-from-before', contextTokens: 1200, lane: 'claude', laneSeen: { claude: 1 } } },
    transcripts: { [bot]: [row(1, 'user', 'an old question'), row(2, 'assistant', 'an old answer')] } }));
  const b = await boot(t, { home });
  assert.equal(b.bot, bot);
  assert.deepEqual(await b.said(bot), ['user: an old question', 'bot: an old answer']);
  await b.ask('and a new one');
  await b.idle();
  assert.deepEqual(b.runs().map(r => [r.resumed, r.session]), [[true, 'session-from-before']]);
  await until(() => !('sessionId' in JSON.parse(fs.readFileSync(path.join(home, 'data/brok-db.json'), 'utf8')).agents[bot]), 'the session to leave the old store');
  const store = JSON.parse(fs.readFileSync(path.join(home, 'data/brok-db.json'), 'utf8'));
  assert.deepEqual([store.transcripts, store.agents[bot].name, 'lane' in store.agents[bot]], [{}, 'Brok', false]);
});

test('a session that can no longer be resumed is dropped, and the message is answered in a new one', async t => {
  const b = await boot(t);
  await b.ask('my cat is called Miso');
  const { thread } = await b.api('thread-new', { agentId: b.bot });
  await b.ask('other thread', thread.id);
  await b.idle();
  const [main1, other1] = b.runs();
  b.lose(main1.session);
  await b.ask('what is my cat called?');
  await b.idle();
  const all = await b.rows(b.bot);
  assert.deepEqual(all.filter(r => r.kind === 'notice').map(r => r.text), [], 'no error is shown');
  assert.deepEqual(await b.said(b.bot), ['user: my cat is called Miso', 'bot: echo: my cat is called Miso', 'user: what is my cat called?', 'bot: echo: what is my cat called?']);
  const [, , failed, again] = b.runs();
  assert.equal(failed.resumed, true); assert.equal(again.resumed, false); assert.notEqual(again.session, main1.session);
  const told = b.heard().at(-1);
  assert.match(told, /User \([^)]*\): my cat is called Miso/, 'the new session is given the last messages');
  assert.match(told, /You \([^)]*\): echo: my cat is called Miso/);
  assert.equal(told.split('what is my cat called?').length, 2, 'the message being answered is not also listed as dealt with');
  await b.ask('and now?');
  await b.ask('still here?', thread.id);
  await b.idle();
  const [, , , , next, other2] = b.runs();
  assert.deepEqual([next.resumed, next.session], [true, again.session], 'the new session is the one resumed from here on');
  assert.deepEqual([other2.resumed, other2.session], [true, other1.session], 'the other thread kept its session');
  assert.doesNotMatch(b.heard().at(-2), /for context only/, 'the last messages are carried across once');
});

test('a thread moved to another Bot is carried on there, in a session of that Bot', async t => {
  const b = await boot(t);
  const other = (await b.api('bot-create', { name: 'Remy' })).agent.id;
  const { thread } = await b.api('thread-new', { agentId: b.bot });
  await b.ask('the oven is at 220', thread.id);
  await b.idle();
  assert.match((await b.api('thread-move', { thread: thread.id, to: b.bot })).error, /cannot be moved/);
  assert.equal((await b.api('thread-move', { thread: thread.id, to: other })).thread.bot, other);
  const agents = (await b.api('threads', { agentId: other })).threads ?? [];
  assert.deepEqual(agents.filter(x => x.kind === 'chat').map(x => x.title), ['the oven is at 220']);
  assert.equal((await b.me()).threads.length, 1, 'the first Bot only has its main chat now');
  assert.equal((await b.api('send', { agentId: b.bot, text: 'hello?', thread: thread.id })).dispatched, false, 'the first Bot cannot be sent messages in it');
  await b.api('send', { agentId: other, text: 'how hot is the oven?', thread: thread.id });
  await b.idle();
  assert.deepEqual(await b.said(thread.id), ['user: the oven is at 220', 'bot: echo: the oven is at 220', 'user: how hot is the oven?', 'bot: echo: how hot is the oven?']);
  assert.ok(b.runs().slice(-2).every(r => !r.resumed), 'a new session, as is the new Bot\'s own greeting');
  const told = b.heard().find(x => x.includes('how hot is the oven?'));
  assert.match(told, /moved this chat to you from Brok, another Bot/);
  assert.match(told, /Brok \([^)]*\): echo: the oven is at 220/);
});

test('a routine runs in a chat of its own, and the Bot is told what it reported', async t => {
  const first = await boot(t);
  await first.ask('hello main');
  await first.idle(); await first.stop();
  const file = path.join(first.home, 'data/brok-db.json'), store = JSON.parse(fs.readFileSync(file, 'utf8'));
  store.routines.rt_weather = { id: 'rt_weather', agentId: first.bot, name: 'Weather', prompt: 'Check the weather', schedule: '@webhook', triggerDescription: 'When its web link is called', isEnabled: true, createdAt: Date.now(), runs: [] };
  fs.writeFileSync(file, JSON.stringify(store));
  const b = await boot(t, { home: first.home });
  const chats = async () => (await b.me()).threads.filter(x => x.kind === 'routine');
  const run = async n => { await b.api('routine-run', { id: 'rt_weather' }); await until(async () => { const [c] = await chats(); return c && (await b.said(c.id)).filter(x => x === 'bot: echo: Check the weather').length === n; }, `run ${n} to answer`); await b.idle(); };
  await run(1);
  const [chat] = await chats();
  assert.equal(chat.title, 'Weather');
  assert.deepEqual((await b.rows(chat.id)).map(r => r.kind === 'notice' ? r.text : r.content), ['Running routine “Weather”', 'echo: Check the weather']);
  assert.deepEqual(await b.said(b.bot), ['user: hello main', 'bot: echo: hello main'], 'nothing lands in the main chat');
  assert.equal(b.runs().at(-1).resumed, false, 'a run is a session of its own');
  await run(2);
  assert.deepEqual((await chats()).map(c => c.id), [chat.id], 'the next run goes to the same chat');

  await b.ask('anything new?');
  assert.match(b.heard().find(x => x.includes('anything new?')), /your routines ran in their own sessions, each in a chat of its own, and reported this:\n- “Weather” \([^)]*\): echo: Check the weather\n- “Weather”/);
  await b.ask('and now?');
  assert.doesNotMatch(b.heard().find(x => x.includes('and now?')), /your routines ran/, 'told once');
  await b.ask('tell me more', chat.id);
  assert.match(b.heard().find(x => x.includes('tell me more')), /the routine of this chat ran here in its own sessions and reported this:\n- “Weather”/);
  await b.idle();

  assert.match((await b.api('thread-move', { thread: chat.id, to: b.bot })).error, /cannot be moved/);
  assert.deepEqual(await b.api('thread-delete', { thread: chat.id }), { ok: true });
  await run(1);
  const [next] = await chats();
  assert.notEqual(next.id, chat.id, 'a deleted chat is made again on the next run');
});

test('while a routine runs the Bot is shown in the routine\'s chat, and a message in the main chat waits for it', async t => {
  const first = await boot(t);
  await first.ask('hi');
  await first.idle(); await first.stop();
  const file = path.join(first.home, 'data/brok-db.json'), store = JSON.parse(fs.readFileSync(file, 'utf8'));
  store.routines.rt_slow = { id: 'rt_slow', agentId: first.bot, name: 'Digest', prompt: 'a slow digest', schedule: '@webhook', triggerDescription: 'When its web link is called', isEnabled: true, createdAt: Date.now(), runs: [] };
  fs.writeFileSync(file, JSON.stringify(store));
  const b = await boot(t, { home: first.home });
  await b.api('routine-run', { id: 'rt_slow' });
  const me = await until(async () => { const a = await b.me(); return a.threads.some(x => x.kind === 'routine') && a; }, 'the routine chat');
  const chat = me.threads.find(x => x.kind === 'routine');
  assert.equal((await b.me()).at, chat.id);
  assert.match((await b.api('thread-delete', { thread: chat.id })).error, /working in this chat/);
  await b.ask('hello while you work');
  await b.idle();
  assert.deepEqual(await b.said(b.bot), ['user: hi', 'bot: echo: hi', 'user: hello while you work', 'bot: echo: hello while you work']);
  assert.deepEqual(await b.said(chat.id), ['bot: echo: a slow digest']);
  assert.equal((await b.me()).at, b.bot);
});
