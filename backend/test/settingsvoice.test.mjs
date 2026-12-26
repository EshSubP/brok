import test from 'node:test';
import assert from 'node:assert/strict';
import { load, more } from './browser.mjs';

// The page is drawn from what the backend says of each engine, so it is given made-up engines and read back as text.
const win = load('kit.js', 'settings.js'), S = win.BrokSettings;
let voicePage;
S.page = (id, def) => { voicePage = def; };
win.VoiceCheck = { html: () => '', does: {} };
more(win, 'settingsvoice.js');

const words = html => html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, '|').split('|').map(t => t.trim()).filter(Boolean);
// The page at an address ('' for the Voice page, 'hear:<id>' or 'speak:<id>' for an engine's), read back as its parts.
function at(sub, state, { voices = null, st = {} } = {}) {
  for (const k of Object.keys(S.st)) delete S.st[k];
  Object.assign(S.st, { drafts: {}, sub, ...st });
  Object.assign(S.D, { voice: state, voices, prefs: null });
  const html = voicePage.html(), part = id => { const i = html.indexOf(`id="${id}"`); return i < 0 ? '' : html.slice(i + 1).split(/<div class="(?:sec|rows)/)[0]; };
  const rows = h => h.split(/<(?:div|button) [^>]*class="rw /).slice(1).map(r => words(r.slice(r.indexOf('>') + 1)));
  return { html, title: voicePage.title(), state: rows(part('state')), listens: rows(part('listens')), speaks: rows(part('speaks')), models: rows(part('models')), voices: rows(part('voices')), now: rows(part('voice-now')) };
}

const engine = (id, over = {}) => ({ id, name: id, logo: '', local: false, keyed: false, gives: `${id} gives`, needs: `${id} needs`, ready: true, ...over });
const model = (id, over = {}) => ({ id, name: id, hint: 'A hint', languages: 'many', bytes: 147e6, credit: '', installed: false, installing: null, error: '', ...over });
const state = ({ hears = [], speaks = [], hearWith = null, speakWith = null } = {}) => ({ hearing: { using: hearWith, engines: hears }, speaking: { using: speakWith, engines: speaks } });
const VOICES = [{ id: 'ann', name: 'Ann', accent: 'British English' }, { id: 'bo', name: 'Bo', accent: '' }, { id: 'cy', name: 'Cy', accent: 'Welsh' }];

test('the Voice page lists each engine as a row that says where it stands and opens its own page', () => {
  const page = at('', state({
    hearWith: 'here',
    hears: [engine('key', { keyed: true, ready: false }), engine('here'), engine('none', { ready: false, models: { supported: true, models: [model('m')] } }), engine('hand', { byHand: true, ready: false })],
    speaks: [engine('key', { keyed: true }), engine('asks', { ready: false, asks: [{ id: 'url', label: 'Address', hint: 'http://' }], answers: { url: '' } })],
  }));
  assert.deepEqual(page.listens, [['key', 'key needs', 'Needs a key'], ['here', 'here gives', 'In use'], ['none', 'none needs', 'No model yet']], 'set up by hand: shown once ready');
  assert.deepEqual(page.speaks, [['key', 'key gives', 'Ready'], ['asks', 'asks needs', 'Not set up']]);
  assert.match(page.html, /data-do="go" data-v="voice\/hear:here"/);
  assert.match(page.html, /data-do="go" data-v="voice\/speak:asks"/);
  assert.doesNotMatch(page.html, /id="models"|id="voices"/, 'models and voices are on the engines’ own pages');
});

test('the Voice page shows only the voice Brok speaks with, and the way to all of them', () => {
  const s = state({ speakWith: 'mac', speaks: [engine('mac', { voice: 'bo' })] });
  assert.deepEqual(at('', s, { voices: { engine: 'mac', voices: VOICES } }).now, [['B', 'Bo', 'All 3 voices']]);
  assert.deepEqual(at('', s, { voices: { engine: 'other', voices: VOICES } }).now, [], 'another engine’s voices are not this one’s');
});

test('an engine’s page says whether it does the job, with the one thing to do about it', () => {
  const s = state({ hearWith: 'here', hears: [engine('here'), engine('other'), engine('key', { keyed: true, ready: false })], speaks: [engine('dg', { keyed: true })] });
  assert.deepEqual(at('hear:here', s).state, [['Brok listens with this', 'here gives', 'In use']]);
  assert.deepEqual(at('hear:other', s).state, [['Ready to use', 'other gives', 'Use']]);
  assert.deepEqual(at('hear:key', s).state, [['Not ready yet', 'key needs', 'Add a key']]);
  assert.deepEqual(at('speak:dg', s, { voices: { engine: 'dg', voices: [] } }).state[0], ['Ready to use', 'dg gives', 'Manage key', 'Use']);
  assert.equal(at('hear:here', s).title, 'here');
  assert.match(at('hear:gone', s).html, /no longer offers/);
});

test('a model on its engine’s page shows where it stands: to install, on its way, in, in use, or failed', () => {
  const models = [model('in', { installed: true }), model('other', { installed: true }), model('coming', { installing: { done: 26e6, total: 489e6 } }), model('failed', { error: 'network', credit: 'by Them' }), model('big', { bytes: 1.5e9, languages: 'european' })];
  const s = hearWith => state({ hearWith, hears: [engine('here', { models: { supported: true, inUse: 'in', models } }), engine('else')] });
  assert.deepEqual(at('hear:here', s('here')).models, [
    ['in', 'A hint, about 100 languages, 147 MB', 'Delete', 'In use'], ['other', 'A hint, about 100 languages, 147 MB', 'Delete', 'Use'],
    ['coming', 'A hint, about 100 languages, 147 MB', '26 of 489 MB', 'Stop'], ['failed', 'It could not be downloaded', 'Try again'], ['big', 'A hint, 1.5 GB', 'Install'],
  ]);
  assert.deepEqual(at('hear:here', s('else')).models[0], ['in', 'A hint, about 100 languages, 147 MB', 'Delete', 'Use'], 'in use only while its engine listens');
  assert.deepEqual(at('hear:here', s('here'), { st: { sure: 'model:in' } }).models[0].slice(2), ['Delete in', 'In use'], 'deleting asks once more');
  assert.deepEqual(at('', s('else')).listens[0], ['here', 'here gives', 'Downloading']);
});

test('a Mac that cannot run models is shown none', () => {
  const page = at('hear:here', state({ hears: [engine('here', { ready: false, models: { supported: false, inUse: null, models: [model('in')] } })] }));
  assert.deepEqual(page.state, [['Not ready yet', 'here needs']]);
  assert.deepEqual(page.models, []);
});

test('a speaking engine’s page has all its voices, the saved one in use while it speaks, or the first when it is gone', () => {
  const s = (speakWith, voice) => state({ speakWith, speaks: [engine('mac', { voice, speed: 1.2, speeds: true }), engine('dg')] });
  const voices = { engine: 'mac', voices: VOICES };
  assert.deepEqual(at('speak:mac', s('mac', 'bo'), { voices }).voices, [['A', 'Ann', 'British English', 'Use'], ['B', 'Bo', 'In use'], ['C', 'Cy', 'Welsh', 'Use'], ['Speed', '1.2×']]);
  assert.deepEqual(at('speak:mac', s('mac', 'gone'), { voices }).voices[0], ['A', 'Ann', 'British English', 'In use']);
  assert.deepEqual(at('speak:mac', s('dg', 'bo'), { voices }).voices.slice(0, -1).map(v => v.at(-1)), ['Use', 'Use', 'Use'], 'none in use while another engine speaks');
  assert.deepEqual(at('speak:dg', s('mac', 'bo'), { voices }).voices, [], 'another engine’s voices are not shown as this one’s');
});

test('an engine with settings of its own shows them on its page', () => {
  const page = at('speak:srv', state({ speaks: [engine('srv', { ready: false, asks: [{ id: 'url', label: 'Address', hint: 'http://' }], answers: { url: 'http://x' } })] }));
  assert.match(page.html, /id="va-srv-url"[^>]*value="http:\/\/x"/);
  assert.match(page.html, /data-do="voiceAnswer"/);
});

test('speed can be moved only where the engine has more than one', () => {
  const slider = speeds => /<input type="range"[^>]*>/.exec(at('speak:x', state({ speakWith: 'x', speaks: [engine('x', { voice: 'ann', speeds })] }), { voices: { engine: 'x', voices: VOICES } }).html)[0];
  assert.doesNotMatch(slider(true), / disabled/);
  assert.match(slider(false), / disabled/);
});
