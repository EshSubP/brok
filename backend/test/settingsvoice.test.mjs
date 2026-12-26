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
function rows(state, { voices = null, st = {} } = {}) {
  for (const k of Object.keys(S.st)) delete S.st[k];
  Object.assign(S.st, { drafts: {}, ...st });
  Object.assign(S.D, { voice: state, voices, prefs: null });
  const html = voicePage.html(), part = id => html.slice(html.indexOf(`id="${id}"`)).split('<div class="sec"')[0];
  const of = id => part(id).split('<div class="rw ').slice(1).map(r => words(r.slice(r.indexOf('>') + 1).split('<div class="fold')[0]));
  return { listens: of('who-listens'), speaks: of('who-speaks'), html: part('who-speaks') };
}

const engine = (id, over = {}) => ({ id, name: id, logo: '', local: false, keyed: false, gives: `${id} gives`, needs: `${id} needs`, ready: true, ...over });
const model = (id, over = {}) => ({ id, name: id, hint: 'A hint', languages: 'many', bytes: 147e6, credit: '', installed: false, installing: null, error: '', ...over });
const state = ({ hears = [], speaks = [], hearWith = null, speakWith = null } = {}) => ({ hearing: { using: hearWith, engines: hears }, speaking: { using: speakWith, engines: speaks } });
const VOICES = [{ id: 'ann', name: 'Ann', accent: 'British English' }, { id: 'bo', name: 'Bo', accent: '' }];

test('each engine says what it gives or needs, and offers the one thing that can be done with it', () => {
  const { listens, speaks } = rows(state({
    hearWith: 'here',
    hears: [engine('key', { keyed: true, ready: false }), engine('here'), engine('other'), engine('hand', { byHand: true, ready: false })],
    speaks: [engine('key', { keyed: true }), engine('asks', { ready: false, asks: [{ id: 'url', label: 'Address', hint: 'http://' }], answers: { url: '' } })],
  }));
  assert.deepEqual(listens, [['key', 'key needs', 'Add a key'], ['here', 'here gives', 'In use'], ['other', 'other gives', 'Use']]);
  assert.deepEqual(speaks.slice(0, 2), [['key', 'key gives', 'Manage key', 'Use'], ['asks', 'asks needs', 'Set up']]);
});

test('a model shows where it stands: to install, on its way, in, in use, or failed', () => {
  const models = [model('in', { installed: true }), model('other', { installed: true }), model('coming', { installing: { done: 26e6, total: 489e6 } }), model('failed', { error: 'network', credit: 'by Them' }), model('big', { bytes: 1.5e9, languages: 'european' })];
  const hears = () => [engine('here', { models: { supported: true, inUse: 'in', models } }), engine('else')];
  assert.deepEqual(rows(state({ hearWith: 'here', hears: hears() })).listens.slice(1, 6), [
    ['in', 'A hint, about 100 languages, 147 MB', 'Delete', 'In use'], ['other', 'A hint, about 100 languages, 147 MB', 'Delete', 'Use'],
    ['coming', 'A hint, about 100 languages, 147 MB', '26 of 489 MB', 'Stop'], ['failed', 'It could not be downloaded', 'Try again'], ['big', 'A hint, 1.5 GB', 'Install'],
  ]);
  assert.deepEqual(rows(state({ hearWith: 'else', hears: hears() })).listens[1], ['in', 'A hint, about 100 languages, 147 MB', 'Delete', 'Use'], 'in use only while its engine listens');
  assert.deepEqual(rows(state({ hearWith: 'here', hears: hears() }), { st: { sure: 'model:in' } }).listens[1].slice(2), ['Delete in', 'In use'], 'deleting asks once more');
});

test('a Mac that cannot run models is shown none', () => {
  const { listens } = rows(state({ hears: [engine('here', { ready: false, models: { supported: false, inUse: null, models: [model('in')] } })] }));
  assert.deepEqual(listens, [['here', 'here needs']]);
});

test('the voices are those of the engine that speaks, with the saved one in use, or the first when it is gone', () => {
  const speaks = voice => [engine('mac', { voice, speed: 1.2, speeds: true })];
  const at = (voice, voices) => rows(state({ speakWith: 'mac', speaks: speaks(voice) }), { voices }).speaks.slice(1);
  assert.deepEqual(at('bo', { engine: 'mac', voices: VOICES }), [['B', 'Bo', 'In use'], ['A', 'Ann', 'British English', 'Use'], ['Speed', '1.2×']]);
  assert.deepEqual(at('gone', { engine: 'mac', voices: VOICES })[0], ['A', 'Ann', 'British English', 'In use']);
  assert.deepEqual(at('bo', { engine: 'another', voices: VOICES }), [], 'another engine’s voices are not shown as this one’s');
  assert.deepEqual(rows(state({ speaks: speaks('bo') })).speaks, [['mac', 'mac gives', 'Use']], 'no voices until an engine speaks');
});

test('speed can be moved only where the engine has more than one', () => {
  const slider = speeds => /<input type="range"[^>]*>/.exec(rows(state({ speakWith: 'x', speaks: [engine('x', { voice: 'ann', speeds })] }), { voices: { engine: 'x', voices: VOICES } }).html)[0];
  assert.doesNotMatch(slider(true), / disabled/);
  assert.match(slider(false), / disabled/);
});
