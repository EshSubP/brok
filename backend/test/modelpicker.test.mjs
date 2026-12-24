import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './browser.mjs';

const P = load('kit.js', 'modelpicker.js').ModelPicker;
const plain = v => JSON.parse(JSON.stringify(v));

const CODEX = { name: 'Codex', logo: 'OpenAI', installed: true, ready: true, version: '1.2.3', note: 'ChatGPT plan', problem: '', fix: '', models: [{ id: 'gpt-a', name: 'GPT A', note: 'Big' }] };
const NEWEST = [{ id: 'fable', name: 'Fable', note: 'Most capable', credits: true }, { id: 'opus', name: 'Opus', note: 'Smart', credits: false }, { id: 'sonnet', name: 'Sonnet', note: 'Lighter', credits: false }, { id: 'haiku', name: 'Haiku', note: 'Fast', credits: false }];
const EARLIER = [{ id: 'claude-fable-1', name: 'Fable 1', note: '', credits: true, older: true }, { id: 'claude-opus-1', name: 'Opus 1', note: '', credits: false, older: true }];
const models = list => list.filter(o => o.b || o.svc);
const state = (over = {}) => ({
  claude: true, claudeModels: [...NEWEST, ...EARLIER], keys: [], server: { url: '', models: [] },
  ollama: { running: true, memGB: 24, models: [{ id: 'gemma', ready: true, tools: true, need: 6 }, { id: 'tiny', ready: true, tools: false, need: 2 }, { id: 'big', ready: false, tools: true, need: 30 }] },
  clis: { codex: CODEX }, bots: [{ id: 'b1', name: 'Brok', main: true, brain: { via: 'plan', model: 'sonnet', provider: '' } }], ...over,
});
const ids = list => plain(list.map(s => s.id));

test('the sources are the plan, keys and this computer, then each agent CLI', () => {
  assert.deepEqual(ids(P.sources(state())), ['plan', 'key', 'local', 'server', 'cli:codex']);
  assert.deepEqual(ids(P.sources(state()).filter(s => s.there)), ['plan', 'key', 'local', 'cli:codex']);
});

test('a server shows once one is connected, and a CLI that is not installed cannot be picked from', () => {
  const M = state({ server: { url: 'http://x', models: ['m'] }, clis: { codex: { ...CODEX, installed: false, ready: false, problem: 'Codex is not installed on this computer' } } });
  const by = Object.fromEntries(P.sources(M).map(s => [s.id, s]));
  assert.equal(by.server.there, true);
  assert.equal(by['cli:codex'].there, false);
  assert.equal(by['cli:codex'].state, 'Not installed');
});

test('each source says how it is doing right now', () => {
  const by = Object.fromEntries(P.sources(state({ keys: [{ id: 'openai', name: 'OpenAI' }] }), { weekly: { percent: 4 } }).map(s => [s.id, s]));
  assert.equal(by.plan.note, '96% left this week');
  assert.equal(by.plan.state, 'Ready');
  assert.equal(by.key.state, 'OpenAI');
  assert.equal(by.local.state, '2 models ready');
  assert.equal(by['cli:codex'].state, 'Ready');
  assert.equal(P.sources(state({ claude: false }))[0].state, 'Not connected');
  assert.equal(P.sources(state({ ollama: { running: false, models: [] } }))[2].state, 'Ollama is not running');
});

test('a model belongs to the source it runs through', () => {
  assert.equal(P.sourceOf({ via: 'plan' }), 'plan');
  assert.equal(P.sourceOf({ via: 'cli', provider: 'codex' }), 'cli:codex');
  assert.equal(P.sourceOf({ via: 'local' }), 'local');
  assert.equal(P.sourceOf(null), 'plan');
});

test('the plan offers each Claude model, or says what is missing', () => {
  assert.deepEqual(plain(models(P.choices(state(), 'plan')).map(o => o.b)), [{ via: 'plan', model: 'fable' }, { via: 'plan', model: 'opus' }, { via: 'plan', model: 'sonnet' }, { via: 'plan', model: 'haiku' }]);
  const none = P.choices(state({ claude: false }), 'plan');
  assert.equal(none.length, 1);
  assert.ok(none[0].off);
});

test('an agent CLI offers its usual model first, then its own list', () => {
  const list = P.choices(state(), 'cli:codex');
  assert.deepEqual(plain(list.map(o => o.b)), [{ via: 'cli', provider: 'codex', model: '' }, { via: 'cli', provider: 'codex', model: 'gpt-a' }]);
  assert.equal(list[1].name, 'GPT A');
  assert.equal(list[1].src, 'logo:OpenAI');
});

test('an agent CLI that is not signed in says how to fix it and offers nothing', () => {
  const list = P.choices(state({ clis: { codex: { ...CODEX, ready: false, problem: 'Codex is not signed in', fix: 'Run codex login in a terminal' } } }), 'cli:codex');
  assert.equal(list.length, 1);
  assert.ok(list[0].off);
  assert.equal(list[0].name, 'Codex is not signed in');
  assert.match(list[0].note, /Run codex login in a terminal/);
});

test('this computer offers downloaded models, and only those that can use tools', () => {
  const list = P.choices(state(), 'local');
  assert.deepEqual(plain(list.map(o => [o.name, !!o.off])), [['gemma', false], ['tiny', true]]);
  assert.ok(P.choices(state({ ollama: { running: false, models: [] } }), 'local')[0].off);
});

test('keys offer Claude models straight away and other services one step in', () => {
  const M = state({ keys: [{ id: 'anthropic', name: 'Anthropic' }, { id: 'openai', name: 'OpenAI' }] });
  const list = P.choices(M, 'key');
  assert.deepEqual(plain(models(list).map(o => o.svc || o.b.model)), ['fable', 'opus', 'sonnet', 'haiku', 'openai']);
  const found = P.choices(M, 'key', { svc: 'openai', list: ['gpt-big', 'gpt-small', 'other'], q: 'GPT' });
  assert.deepEqual(plain(found.map(o => o.b)), [{ via: 'key', provider: 'openai', model: 'gpt-big' }, { via: 'key', provider: 'openai', model: 'gpt-small' }]);
});

test('the chosen model is told apart by source, service and model', () => {
  assert.ok(P.same({ via: 'plan', model: 'sonnet', provider: '' }, { via: 'plan', model: 'sonnet' }));
  assert.ok(!P.same({ via: 'plan', model: 'claude-sonnet-1', provider: '' }, { via: 'plan', model: 'sonnet' }));
  assert.ok(P.same({ via: 'cli', model: '', provider: 'codex' }, { via: 'cli', provider: 'codex', model: '' }));
  assert.ok(!P.same({ via: 'cli', model: 'gpt-a', provider: 'codex' }, { via: 'cli', provider: 'codex', model: '' }));
  assert.ok(!P.same({ via: 'cli', model: 'gpt-a', provider: 'codex' }, { via: 'cli', provider: 'opencode', model: 'gpt-a' }));
  assert.ok(!P.same(null, { via: 'plan', model: 'sonnet' }));
});

test('a model shows the logo of what runs it', () => {
  assert.equal(P.mark({ via: 'plan', model: 'sonnet' }), 'logo:Claude');
  assert.equal(P.mark({ via: 'cli', provider: 'codex', logo: 'OpenAI', model: '' }), 'logo:OpenAI');
  assert.equal(P.mark({ via: 'cli', provider: 'opencode', logo: '', model: '' }), '');
  assert.equal(P.mark({ via: 'cli', provider: 'opencode', logo: '', model: 'ollama/qwen3' }), 'logo:Qwen');
  assert.equal(P.mark({ via: 'key', provider: 'openai', model: 'gpt-x' }), 'logo:OpenAI');
  assert.match(P.icon('', 'opencode'), />OP</);
});

test('the picker draws one rail button per usable source and ticks the chosen model', () => {
  const M = state({ bots: [{ id: 'b1', brain: { via: 'cli', provider: 'codex', model: 'gpt-a' } }] });
  const p = P.create({ data: () => M, week: () => null, current: () => M.bots[0].brain, redraw() {}, choose() {} });
  p.open();
  const html = p.html();
  assert.equal(html.match(/class="rl"/g).length, 4);
  assert.match(html, /data-v="cli:codex" aria-pressed="true"/);
  assert.match(html, /<b>Codex<\/b><small>ChatGPT plan<\/small>/);
  assert.equal(html.match(/class="ck"/g).length, 1);
});

test('the picker waits in words while it has nothing to show', () => {
  const p = P.create({ data: () => null, week: () => null, current: () => null, redraw() {}, choose() {} });
  assert.match(p.html(), /Looking at what you have/);
});

test('choosing hands back the model, or nothing for the option that clears the choice', () => {
  const got = [], M = state();
  const p = P.create({ data: () => M, week: () => null, current: () => null, none: () => ({ name: 'Same as the Bot', note: '' }), redraw() {}, choose: b => got.push(plain(b)) });
  p.open();
  assert.match(p.html(), /Same as the Bot/);
  p.does.choose('same');
  p.does.choose(JSON.stringify({ via: 'plan', model: 'opus' }));
  assert.deepEqual(got, [null, { via: 'plan', model: 'opus' }]);
});

const TWO = [{ id: 'default', name: 'me@home.example', short: 'me', plan: 'pro', current: false, out: false }, { id: 'dir_1', name: 'me@work.example', short: 'work', plan: 'team', current: true, out: true }];

test('with one Claude login the plan offers its models and names no account', () => {
  const list = models(P.choices(state({ accounts: [TWO[0]] }), 'plan'));
  assert.deepEqual(plain(list.map(o => o.b)), [{ via: 'plan', model: 'fable' }, { via: 'plan', model: 'opus' }, { via: 'plan', model: 'sonnet' }, { via: 'plan', model: 'haiku' }]);
});

test('with several Claude logins the plan lists each one with its own models', () => {
  const list = P.choices(state({ accounts: TWO }), 'plan').filter(o => !o.fold);
  assert.deepEqual(plain(list.map(o => o.head || `${o.b.account}/${o.b.model}`)), ['me@home.example', 'default/fable', 'default/opus', 'default/sonnet', 'default/haiku', 'me@work.example', 'dir_1/fable', 'dir_1/opus', 'dir_1/sonnet', 'dir_1/haiku']);
  assert.equal(list[0].note, 'Pro plan');
  assert.equal(list[5].note, 'Team plan. Used up for now');
});

test('a model that needs usage credits is switched off under a login that has them off, and says why', () => {
  const logins = [{ ...TWO[0], credits: false }, { ...TWO[1], credits: true }];
  const [, home, , , , , work] = P.choices(state({ accounts: logins }), 'plan');
  assert.equal(home.b.model, 'fable');
  assert.ok(home.off);
  assert.match(home.note, /credits are off/);
  assert.ok(!work.off);
  assert.equal(work.note, 'Most capable');
  const alone = models(P.choices(state({ accounts: [logins[0]] }), 'plan'));
  assert.deepEqual(plain(alone.map(o => !!o.off)), [true, false, false, false]);
});

test('a model that needs usage credits stays on offer when Claude Code has not said whether the login has them', () => {
  const list = P.choices(state({ accounts: [{ ...TWO[0], credits: null }] }), 'plan');
  assert.ok(!list[0].off);
  assert.ok(!P.choices(state({ accounts: TWO }), 'plan', { accounts: false })[0].off);
});

test('logins are left out where a choice is not for one Bot', () => {
  assert.equal(P.choices(state({ accounts: TWO }), 'plan', { accounts: false }).filter(o => o.b).length, NEWEST.length);
});

test('the same model on another login is a different choice', () => {
  const cur = { via: 'plan', model: 'sonnet', provider: '', account: 'dir_1' };
  assert.ok(P.same(cur, { via: 'plan', model: 'sonnet', account: 'dir_1' }));
  assert.ok(!P.same(cur, { via: 'plan', model: 'sonnet', account: 'default' }));
  assert.ok(P.same(cur, { via: 'plan', model: 'sonnet' }));
});

test('the picker shows each login as a heading and ticks only the model on the login in use', () => {
  const M = state({ accounts: TWO, bots: [{ id: 'b1', brain: { via: 'plan', model: 'sonnet', provider: '', account: 'dir_1' } }] });
  const p = P.create({ data: () => M, week: () => null, current: () => M.bots[0].brain, redraw() {}, choose() {} });
  p.open();
  const html = p.html();
  assert.equal(html.match(/class="acct"/g).length, 2);
  assert.equal(html.match(/class="ck"/g).length, 1);
  assert.equal(new Set(html.match(/data-k="[^"]*"/g)).size, html.match(/data-k="[^"]*"/g).length);
});

test('a model is named by what runs it, and by the login when there are several', () => {
  assert.equal(P.title({ via: 'plan', name: 'Sonnet 5.6', who: '' }), 'Sonnet 5.6');
  assert.equal(P.title({ via: 'plan', name: 'Sonnet 5.6', who: 'work' }), 'Sonnet 5.6 · work');
  assert.equal(P.title({ via: 'cli', name: 'Its usual model', harness: 'Codex', model: '' }), 'Codex');
  assert.equal(P.title({ via: 'cli', name: 'gpt-a', harness: 'Codex', model: 'gpt-a' }), 'gpt-a');
});

test('earlier versions stay folded away until asked for, on a plan and on an Anthropic key', () => {
  const closed = P.choices(state(), 'plan'), opened = P.choices(state(), 'plan', { older: true });
  assert.deepEqual(plain(closed.at(-1)), { fold: 'older', name: 'Earlier versions', open: false });
  assert.deepEqual(plain(opened.map(o => o.b?.model || o.name)), ['fable', 'opus', 'sonnet', 'haiku', 'claude-fable-1', 'claude-opus-1', 'Hide earlier versions']);
  const M = state({ keys: [{ id: 'anthropic', name: 'Anthropic' }, { id: 'openai', name: 'OpenAI' }] });
  assert.deepEqual(plain(P.choices(M, 'key', { older: true }).map(o => o.b?.model || o.svc || o.fold)), ['fable', 'opus', 'sonnet', 'haiku', 'claude-fable-1', 'claude-opus-1', 'older', 'openai']);
  assert.ok(!P.choices(state({ claudeModels: NEWEST }), 'plan').some(o => o.fold));
});

test('each login gets the earlier versions too, and one that needs usage credits is off where they are off', () => {
  const logins = [{ ...TWO[0], credits: false }, { ...TWO[1], credits: true }];
  const list = P.choices(state({ accounts: logins }), 'plan', { older: true });
  assert.equal(list.filter(o => o.fold).length, 1);
  assert.deepEqual(plain(list.filter(o => o.b?.model === 'claude-fable-1').map(o => [o.b.account, !!o.off])), [['default', true], ['dir_1', false]]);
});

test('the picker opens the earlier versions by itself when the model in use is one of them, and the fold row turns them over', () => {
  const M = state({ bots: [{ id: 'b1', brain: { via: 'plan', model: 'claude-opus-1', provider: '' } }] });
  let cur = M.bots[0].brain;
  const p = P.create({ data: () => M, week: () => null, current: () => cur, redraw() {}, choose() {} });
  p.open();
  assert.match(p.html(), /Opus 1/);
  assert.equal(p.html().match(/class="ck"/g).length, 1);
  p.does.older();
  assert.doesNotMatch(p.html(), /Opus 1/);
  cur = { via: 'plan', model: 'opus', provider: '' };
  p.open();
  assert.doesNotMatch(p.html(), /Opus 1/);
  assert.match(p.html(), /aria-expanded="false"/);
  p.does.older();
  assert.match(p.html(), /Opus 1/);
});
