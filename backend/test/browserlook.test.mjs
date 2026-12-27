import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../store.mjs';
import * as R from '../webread.mjs';
import * as L from '../browserlook.mjs';
import * as HB from '../hostbrowser.mjs';
import * as WB from '../browsers.mjs';

db.agents.ada = { id: 'ada', name: 'Ada' };
const LINK = 'https://shop.example/air', HOLD = path.join(DATA, 'ada.hold');
const fault = (kind, text) => e => e instanceof R.Fault && e.kind === kind && (!text || text.test(e.message));
// A stand-in for the engine and the Chrome it drives. page is what the page gives, and open what opening it answers.
function browser({ page = {}, open = { success: true }, botHasIt = false, stuck = false, check } = {}) {
  const b = { ran: [], quits: 0, closed: 0, up: 0, most: 0, held: [] }; let free = null;
  const engine = {
    isOpen: async (id, where = '') => where ? false : botHasIt,
    close: (id, where, done) => { b.closed++; b.up = 0; b.where = where; done(); },
    run: async (id, how, [what, ...rest]) => {
      b.ran.push([what, ...rest]); b.how = how; b.held.push(fs.existsSync(HOLD));
      if (what === 'open') { b.up++; b.most = Math.max(b.most, b.up); if (stuck) await new Promise(r => { free = r; }); await new Promise(r => setTimeout(r, 5)); return open; }
      return what === 'eval' ? { success: true, data: { result: { url: LINK, status: 200, type: 'text/html', text: '<p>Hi', ...page } } } : { success: true };
    },
  };
  const host = { missing: () => '', launch: () => ({ AGENT_BROWSER_PROFILE: 'p' }), holdOf: () => HOLD, quit: () => { b.quits++; free?.(); } };
  return Object.assign(b, L.reader({ host, engine, own: async () => true, limit: stuck ? 30 : 5000, check: check || (async l => R.clean(l)) }));
}

test('a look opens the page out of sight in a session of its own, reads it and closes the browser', async () => {
  const b = browser(), r = await b.get('ada', LINK);
  assert.deepEqual([r.url, r.status, r.text], [LINK, 200, '<p>Hi']);
  assert.deepEqual(b.ran.map(c => c[0]), ['open', 'wait', 'tab', 'eval']);
  assert.deepEqual([b.how.where, b.how.env.AGENT_BROWSER_HEADED, b.how.env.AGENT_BROWSER_DOWNLOAD_PATH, b.closed, b.where], ['look', 'false', '/dev/null', 1, 'look']);
  assert.ok(b.held.every(Boolean), 'the Bot is kept waiting meanwhile');
  assert.equal(fs.existsSync(HOLD), false);
});

test('nothing is started while the Bot has its browser open', async () => {
  const b = browser({ botHasIt: true });
  await assert.rejects(b.get('ada', LINK), fault('busy', /Ada’s browser is open right now/));
  assert.deepEqual([b.ran, b.closed, b.quits, fs.existsSync(HOLD)], [[], 0, 0, false]);
  const late = browser({ open: { success: false, error: 'Chrome exited early: Failed to create a ProcessSingleton for your profile directory' } });
  await assert.rejects(late.get('ada', LINK), fault('busy'));
  assert.equal(late.quits, 0, 'the Chrome that has it is left alone');
});

test('a local or private address is refused, before it is opened and after a redirect', async () => {
  const b = browser();
  await assert.rejects(b.get('ada', 'http://192.168.1.1/'), fault('local'));
  assert.deepEqual(b.ran, []);
  for (const url of ['http://127.0.0.1:8799/brok/app', 'http://router.local/', 'http://[::1]/']) {
    const moved = browser({ page: { url, text: 'secret' } });
    await assert.rejects(moved.get('ada', LINK), e => fault('local')(e) && !/secret/.test(e.message), url);
    assert.equal(moved.closed, 1);
  }
  const names = { 'shop.example': '93.184.216.34', 'inside.example': '10.0.0.5' };
  const check = l => R.checked(l, R.lookupWith((host, o, cb) => cb(null, [{ address: names[host], family: 4 }])));
  await assert.rejects(browser({ check, page: { url: 'https://inside.example/' } }).get('ada', LINK), fault('local'), 'a public name for a private address');
  assert.equal((await browser({ check }).get('ada', LINK)).url, LINK);
});

test('the browser is tied to the address that was checked', async () => {
  const args = async (link, ...found) => { const b = browser({ check: l => R.checked(l, (host, o, cb) => cb(null, found.map(address => ({ address, family: address.includes(':') ? 6 : 4 })))) }); await b.get('ada', link); return b.how.env.AGENT_BROWSER_ARGS; };
  assert.equal(await args(LINK, '2606:4700::1', '93.184.216.34'), '--host-resolver-rules=MAP shop.example 93.184.216.34');
  assert.equal(await args(LINK, '2606:4700::1'), '--host-resolver-rules=MAP shop.example [2606:4700::1]');
  assert.equal(await args('https://93.184.216.34/', '1.1.1.1'), undefined, 'an address needs no looking up');
  for (const odd of ['https://a,b.example/', 'https://*.example/']) await assert.rejects(args(odd, '1.1.1.1'), fault('link'), odd);
});

test('without anything brought in, the reader checks addresses for itself', async () => {
  await assert.rejects(L.reader().get('ada', 'http://127.0.0.1:8799/'), fault('local'));
});

test('looks run one at a time, also after one that failed', async () => {
  const b = browser(), all = await Promise.allSettled([b.get('ada', LINK), b.get('ada', 'http://10.0.0.1/'), b.get('bob', LINK), b.get('ada', LINK)]);
  assert.deepEqual(all.map(r => r.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
  assert.deepEqual([b.most, b.closed], [1, 3]);
});

test('a page that hangs is given up on, and its browser is ended', async () => {
  const b = browser({ stuck: true });
  await assert.rejects(b.get('ada', LINK), fault('slow'));
  assert.deepEqual([b.quits, b.closed, b.ran.length], [1, 1, 1]);
});

test('a page too big, a file and a dead address are told apart', async () => {
  const failed = error => browser({ open: { success: false, error } }).get('ada', LINK);
  await assert.rejects(browser({ page: { text: null } }).get('ada', LINK), fault('big'));
  await assert.rejects(failed('Navigation failed: net::ERR_ABORTED'), fault('link'));
  await assert.rejects(failed('Navigation failed: net::ERR_NAME_NOT_RESOLVED'), fault('offline'));
  await assert.rejects(failed('something else'), fault('fail'));
  await assert.rejects(browser({ page: { url: 'chrome-error://chromewebdata/' } }).get('ada', LINK), fault('fail'));
});

test('a feed Chrome shows as plain text is still a feed', async () => {
  const text = '<?xml version="1.0"?><rss><channel><title>News</title></channel></rss>';
  assert.equal((await browser({ page: { type: 'text/plain', text } }).get('ada', LINK)).type, 'text/xml');
});

test('the user is told what to turn on when Bots have no browser', () => {
  if (HB.chrome()) assert.match(L.reader().missing(), /Turn on “Give Bots a browser on this computer” in Settings/);
  else assert.match(L.reader().missing(), /Google Chrome/);
});

test('only a Bot that drives this browser itself is asked to sign in there', async () => {
  db.settings.mainAgentId = 'main';
  assert.deepEqual([await WB.drivesHost('main'), await WB.drivesHost('ada')], [false, true]);
});
