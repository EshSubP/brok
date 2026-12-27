import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const G = await import('../browsergate.mjs');

const req = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const res = (id, result) => JSON.stringify({ jsonrpc: '2.0', id, result });
const tool = (name, properties = {}, required) => ({ name, description: 'd', inputSchema: { type: 'object', properties, ...(required ? { required } : {}) } });

test('tools a Bot has no use for are hidden, and so are the arguments that would let it leave its own browser', () => {
  const shown = G.shownTools([tool('agent_browser_open', { url: {}, session: {}, extraArgs: {}, headed: {} }, ['url', 'session']), tool('agent_browser_flow_run', { name: {} }), tool('agent_browser_screenshot', { path: {}, screenshotDir: {}, fullPage: {} })]);
  assert.deepEqual(shown.map(t => t.name), ['agent_browser_open', 'agent_browser_screenshot']);
  assert.deepEqual(Object.keys(shown[0].inputSchema.properties), ['url', 'headed']);
  assert.deepEqual(shown[0].inputSchema.required, ['url']);
  assert.deepEqual(Object.keys(shown[1].inputSchema.properties), ['fullPage']);
  assert.equal('required' in shown[1].inputSchema, false);
});

test('a tool with no arguments is shown as it is', () => {
  const bare = { name: 'agent_browser_back', description: 'd', inputSchema: { type: 'object' } };
  assert.deepEqual(G.shownTools([bare]), [bare]);
});

test('hidden arguments are dropped from a call, whatever the Bot sends', () => {
  assert.deepEqual(G.cleanArgs({ url: 'https://example.com', session: 'another-bot', extraArgs: ['--allow-file-access'], path: '/Users/me/.zshrc', headed: true }), { url: 'https://example.com', headed: true });
  assert.deepEqual(G.cleanArgs(undefined), {});
});

test('one Bot cannot close the browsers of the others', () => {
  assert.deepEqual(G.cleanArgs({ all: true }), {});
  assert.deepEqual(Object.keys(G.shownTools([tool('agent_browser_close', { all: {} })])[0].inputSchema.properties), []);
});

test('a gate can be told of more arguments to hide, for a browser where they mean nothing', () => {
  const g = G.makeGate({ locked: ['headed', 'relaunch'] });
  g.fromBot(req(1, 'tools/list', {}));
  const [open] = JSON.parse(g.fromEngine(res(1, { tools: [tool('agent_browser_open', { url: {}, headed: {}, relaunch: {}, session: {} }, ['url'])] }))).result.tools;
  assert.deepEqual(Object.keys(open.inputSchema.properties), ['url']);
  const sent = JSON.parse(g.fromBot(req(2, 'tools/call', { name: 'agent_browser_open', arguments: { url: 'https://example.com', headed: true, relaunch: true } })).forward);
  assert.deepEqual(sent.params.arguments, { url: 'https://example.com' });
  assert.deepEqual(G.cleanArgs({ headed: true }), { headed: true }, 'other gates still pass it');
});

test('a result keeps its text and loses the structured copy', () => {
  assert.deepEqual(G.shapeResult({ content: [{ type: 'text', text: 'the page' }], structuredContent: { response: 'the page, again' } }), { content: [{ type: 'text', text: 'the page' }] });
});

test('a result with no text keeps the structured copy, as text', () => {
  assert.deepEqual(G.shapeResult({ content: [{ type: 'text', text: '' }], structuredContent: { tabs: 2 } }), { content: [{ type: 'text', text: '{"tabs":2}' }] });
  assert.deepEqual(G.shapeResult({ structuredContent: { tabs: 2 } }), { content: [{ type: 'text', text: '{"tabs":2}' }] });
});

test('a result with only a picture keeps the picture', () => {
  const shot = { content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }], structuredContent: { path: '/x.png' } };
  assert.deepEqual(G.shapeResult(shot), { content: shot.content });
});

test('a result without a structured copy, and an error, are left alone', () => {
  const plain = { content: [{ type: 'text', text: 'ok' }] }, failed = { isError: true, content: [{ type: 'text', text: 'no such element' }], structuredContent: { exitCode: 1 } };
  assert.equal(G.shapeResult(plain), plain);
  assert.deepEqual(G.shapeResult(failed), { isError: true, content: [{ type: 'text', text: 'no such element' }] });
});

test('a long result is cut at a line, and says how much is missing and how to ask for less', () => {
  const lines = Array.from({ length: 50 }, (_, i) => `- link "item ${i}" [ref=e${i}]`).join('\n');
  const out = G.capped({ content: [{ type: 'text', text: lines }] }, 300).content[0].text, kept = out.split('\n(cut here')[0];
  assert.ok(kept.length <= 300 && lines.startsWith(kept) && lines[kept.length] === '\n', 'whole lines only');
  assert.match(out, new RegExp(`\\(cut here, ${lines.length - kept.length} more characters\\. Ask for a part instead`));
});

test('a result within the limit, or with no limit set, is not touched', () => {
  const r = { content: [{ type: 'text', text: 'short' }, { type: 'image', data: 'A'.repeat(5000), mimeType: 'image/png' }] };
  assert.deepEqual(G.capped(r, 100), r);
  assert.equal(G.capped(r, 0), r);
});

test('the limit is for all the text of one result together, and pictures do not count', () => {
  const r = { content: [{ type: 'text', text: 'a'.repeat(80) }, { type: 'image', data: 'B'.repeat(900), mimeType: 'image/png' }, { type: 'text', text: 'c'.repeat(80) }] };
  const out = G.capped(r, 100).content;
  assert.equal(out[0].text, 'a'.repeat(80));
  assert.equal(out[1], r.content[1]);
  assert.ok(out[2].text.startsWith('c'.repeat(20) + '\n(cut here, 60 more characters'));
});

test('the gate answers a call to a hidden tool itself, and the engine never hears of it', () => {
  const g = G.makeGate(), r = g.fromBot(req(7, 'tools/call', { name: 'agent_browser_flow_run', arguments: { name: 'checkout' } }));
  assert.equal(r.forward, undefined);
  const answer = JSON.parse(r.answer);
  assert.equal(answer.id, 7);
  assert.equal(answer.result.isError, true);
  assert.match(answer.result.content[0].text, /agent_browser_flow_run is not one of your browser tools/);
});

test('the gate cleans a call on the way in and shapes its result on the way out', () => {
  const g = G.makeGate({ maxChars: 1000 });
  const sent = JSON.parse(g.fromBot(req(3, 'tools/call', { name: 'agent_browser_open', arguments: { url: 'https://example.com', session: 'x' } })).forward);
  assert.deepEqual(sent.params, { name: 'agent_browser_open', arguments: { url: 'https://example.com' } });
  const back = JSON.parse(g.fromEngine(res(3, { content: [{ type: 'text', text: 'Example Domain' }], structuredContent: { response: {} } })));
  assert.deepEqual(back.result, { content: [{ type: 'text', text: 'Example Domain' }] });
});

test('the gate filters the tool list, and only the answer to a tools/list', () => {
  const g = G.makeGate(), tools = [tool('agent_browser_open', { url: {}, session: {} }), tool('agent_browser_flow_list')];
  g.fromBot(req(1, 'tools/list', {}));
  assert.deepEqual(JSON.parse(g.fromEngine(res(1, { tools }))).result.tools.map(t => [t.name, Object.keys(t.inputSchema.properties)]), [['agent_browser_open', ['url']]]);
  const again = res(1, { tools });
  assert.equal(g.fromEngine(again), again, 'an id is only answered once');
});

test('everything else passes through untouched, in both directions', () => {
  const g = G.makeGate();
  const init = req(1, 'initialize', { protocolVersion: '2025-03-26' }), note = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(g.fromBot(init).forward, init);
  assert.equal(g.fromBot(note).forward, note);
  assert.equal(g.fromBot('not json').forward, 'not json');
  const answer = res(1, { capabilities: { tools: {} } }), asks = req(1, 'roots/list', {}), failed = JSON.stringify({ jsonrpc: '2.0', id: 9, error: { code: -1, message: 'no' } });
  assert.equal(g.fromEngine(answer), answer);
  assert.equal(g.fromEngine(asks), asks, 'a request from the engine is not an answer, even with an id the Bot used');
  assert.equal(g.fromEngine(failed), failed);
  assert.equal(g.fromEngine('not json'), 'not json');
});

test('a call waits while Brok has the browser open, and an old mark left behind does not count', async t => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')), 'x.hold'); t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  const waits = async () => { let over = false; const done = G.released(file).then(() => { over = true; }); await new Promise(r => setTimeout(r, 30)); return { waiting: !over, done }; };
  assert.equal((await waits()).waiting, false);
  fs.writeFileSync(file, '');
  const { waiting, done } = await waits();
  assert.equal(waiting, true);
  fs.rmSync(file); await done;
  fs.writeFileSync(file, ''); fs.utimesSync(file, new Date(), new Date(Date.now() - 10 * 60_000));
  assert.equal((await waits()).waiting, false);
  const g = G.makeGate();
  assert.deepEqual([!!g.fromBot(req(1, 'tools/call', { name: 'agent_browser_open' })).drives, !!g.fromBot(req(2, 'tools/list', {})).drives], [true, false], 'only a call uses the browser');
});

test('run as a process, the gate stands in front of the engine it is given', async t => {
  const dir = fileURLToPath(new URL('..', import.meta.url));
  const child = spawn(process.execPath, [dir + 'browsergate.mjs', process.execPath, dir + 'test/fake-agent-browser.mjs'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, BROWSERGATE_MAX_CHARS: '60', BROWSERGATE_LOCKED: 'depth' } });
  t.after(() => child.kill());
  let buf = ''; const waiting = new Map();
  child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
  const ask = (id, method, params) => new Promise(ok => { waiting.set(id, ok); child.stdin.write(req(id, method, params) + '\n'); });
  assert.equal((await ask(1, 'initialize', { protocolVersion: '2025-03-26' })).result.serverInfo.name, 'fake');
  const tools = (await ask(2, 'tools/list', {})).result.tools;
  assert.deepEqual(tools.map(x => [x.name, Object.keys(x.inputSchema.properties), x.inputSchema.required]), [['agent_browser_open', ['url', 'headed'], ['url']], ['agent_browser_snapshot', [], []]]);
  const opened = (await ask(3, 'tools/call', { name: 'agent_browser_open', arguments: { url: 'https://example.com', session: 'other' } })).result;
  assert.deepEqual(opened, { content: [{ type: 'text', text: 'agent_browser_open {"url":"https://example.com"}' }] });
  assert.equal((await ask(4, 'tools/call', { name: 'agent_browser_flow_run', arguments: {} })).result.isError, true);
  const long = (await ask(5, 'tools/call', { name: 'agent_browser_snapshot', arguments: { depth: 3, note: 'n'.repeat(80) } })).result.content[0].text;
  assert.match(long, /\(cut here, \d+ more characters/);
  assert.ok(long.startsWith('agent_browser_snapshot {"note":'), 'an argument named in BROWSERGATE_LOCKED is dropped');
  const gone = new Promise(ok => child.once('exit', ok));
  child.stdin.end();
  await gone;
});
