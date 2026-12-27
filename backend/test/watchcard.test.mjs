import test from 'node:test';
import assert from 'node:assert/strict';
import { load, more } from './browser.mjs';

const win = load('kit.js', 'bridge.js', 'markdown.js', 'shown.js');
Object.assign(win, { document: { addEventListener() {}, querySelector: () => null }, byId: id => ({ id, name: 'Ada <b>' }), when: () => 'Today' });
more(win, 'watches.js');
const draft = more => ({ id: 'wd_1', agentId: 'a', status: 'ask', kind: 'page', name: '<img src=x>', where: 'shop.example', part: 'p', parts: [{ path: 'p', text: '£5' }], text: '£5', count: null, missed: '', cond: { is: 'below', value: 4 }, conds: [{ is: 'below', value: 4, say: 'It is under £4' }], every: 30, often: [{ every: 30, say: 'every 30 minutes' }], then: 'Check <other> shops', fault: '', already: false, ...more });
const html = more => win.BrokWatch.askHtml({ id: 'r1', b: { message: { type: 'watch-ask', draft: draft(more) } } });

test('the card shows all that is agreed to, escaped, with a yes and a no', () => {
  const h = html();
  for (const x of ['It is under £4', 'Every 30 minutes', 'Check &lt;other&gt; shops', 'data-w="start"', 'data-w="no"', 'Question from the Brok app', 'Ada &lt;b&gt; would like to watch this', 'Amount']) assert.ok(h.includes(x), x);
  assert.doesNotMatch(h, /<img|Ada <b>/);
});
test('an answered card can no longer be pressed', () => {
  for (const status of ['on', 'no', 'gone']) assert.doesNotMatch(html({ status }), /data-w=/, status);
  assert.match(html({ status: 'busy' }), /data-w="start"[^>]*disabled/);
});
test('a notice says it is from the Brok app, and a Bot\'s card says whose it is', () => {
  const by = by => win.BrokShown.html({ id: 'r', b: { message: { type: 'card', by, card: { title: 'T', parts: [] } } } }, 'Brok');
  assert.match(by('brok'), /Notice from the Brok app/);
  assert.match(by('bot_1'), /Card by your Bot, Brok/);
});
