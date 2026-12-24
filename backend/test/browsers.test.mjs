import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
const WB = await import('../browsers.mjs');
const A = await import('../approvals.mjs');
const { db } = await import('../store.mjs');

const host = ready => ({ ready: () => ready, mcp: id => ({ command: 'the-host-browser', args: [id] }), prompt: () => 'about the host browser' });
const engine = here => ({ want: () => here, server: (id, opts) => ({ command: 'the-engine', id, ...opts }), HOWTO: 'how the tools work. ' });
const box = { cdp: 32769, novnc: 32768 };

test('a Bot with a computer of its own drives the Chromium inside it', () => {
  const web = WB.forBot('bot1', box, { host: host(true), engine: engine(true) });
  assert.deepEqual(web.mcp, { command: 'the-engine', id: 'bot1', where: 'box32769', env: { AGENT_BROWSER_CDP: 'http://127.0.0.1:32769' }, locked: ['headed', 'relaunch'] });
  assert.match(web.prompt, /your own computer: a Linux desktop with Chromium/);
  assert.match(web.prompt, /how the tools work\. For a shell inside your computer/);
  assert.match(web.prompt, /request_takeover/);
});

test('a computer that comes back at another address is a different session', () => {
  const at = cdp => WB.forBot('bot1', { cdp }, { engine: engine(true) }).mcp.where;
  assert.notEqual(at(32769), at(32771));
});

test('until the engine has been downloaded, a Bot\'s computer is driven by the Playwright that ships with Brok', () => {
  const web = WB.forBot('bot1', box, { host: host(true), engine: engine(false) });
  assert.equal(web.mcp.command, process.execPath);
  assert.equal(path.basename(path.dirname(web.mcp.args[0])), 'mcp');
  assert.deepEqual(web.mcp.args.slice(1), ['--cdp-endpoint', 'http://127.0.0.1:32769']);
  assert.match(web.prompt, /your own computer/);
  assert.doesNotMatch(web.prompt, /agent_browser|how the tools work/);
});

test('a Bot whose logins are private is not told they are shared', () => {
  db.agents.shy = { privateLogins: true };
  try {
    assert.doesNotMatch(WB.forBot('shy', box, { engine: engine(true) }).prompt, /shares website logins/);
    assert.match(WB.forBot('bot1', box, { engine: engine(true) }).prompt, /shares website logins/);
  } finally { delete db.agents.shy; }
});

test('a Bot without a computer gets the browser on this computer, when that is ready', () => {
  assert.deepEqual(WB.forBot('bot1', null, { host: host(true) }), { mcp: { command: 'the-host-browser', args: ['bot1'] }, prompt: 'about the host browser' });
  assert.equal(WB.forBot('bot1', null, { host: host(false) }), null);
  assert.equal(WB.forBot('bot1', { novnc: 32768 }, { host: host(false), engine: engine(true) }), null, 'a computer whose browser did not answer is no browser');
});

test('out of the box a Bot without a computer has no browser', () => {
  assert.equal(WB.forBot('bot1', null), null);
});

test('a script in either browser may not read password fields', async () => {
  const peek = "document.querySelector('input[type=password]').value";
  for (const tool of ['mcp__browser__browser_evaluate', 'mcp__browser__browser_run_code_unsafe', 'mcp__browser__agent_browser_eval']) {
    const said = await A.decide('bot1', tool, { script: peek, function: peek, code: peek });
    assert.equal(said.behavior, 'deny', tool);
    assert.match(said.message, /may not read password fields/, tool);
  }
});
