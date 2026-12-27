import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPage, plainPage, seal, headers, lean, LIMITS } from '../pages.mjs';
import { load } from './browser.mjs';
import '../bridge.js';

const { webLink, asked, MAX } = BrokBridge;

test('a page needs a title and some HTML, within its limits', () => {
  assert.deepEqual(cleanPage({ title: ' My  page ', html: '<p>Hi' }), { title: 'My page', height: 360, html: '<p>Hi' });
  assert.equal(cleanPage({ title: 'a', html: 'b', height: 9999 }).height, 720);
  assert.equal(cleanPage({ title: 'a', html: 'b', height: 5 }).height, 80);
  assert.throws(() => cleanPage({ html: 'b' }), /title: is missing/);
  assert.throws(() => cleanPage({ title: 'a', html: '  ' }), /html: is empty/);
  assert.throws(() => cleanPage({ title: 'a', html: 'é'.repeat(LIMITS.html / 2 + 1) }), /at most 512 KB/);
});

test('the headers seal the page: scripts run, nothing leaves, and only Brok may frame it', () => {
  const h = headers('127.0.0.1:8799'), rules = Object.fromEntries(h['content-security-policy'].split('; ').map(r => [r.split(' ')[0], r.split(' ').slice(1).join(' ')]));
  assert.equal(rules.sandbox, 'allow-scripts');
  for (const k of ['default-src', 'connect-src', 'frame-src', 'worker-src', 'form-action', 'base-uri']) assert.equal(rules[k], "'none'", k);
  assert.equal(rules['script-src'], "'unsafe-inline'");
  assert.equal(rules['img-src'], 'data: blob:');
  assert.equal(rules['frame-ancestors'], 'http://127.0.0.1:8799');
  assert.doesNotMatch(h['content-security-policy'], /https:|\*|allow-same-origin|allow-popups|allow-top-navigation/);
  assert.equal(h['x-content-type-options'], 'nosniff');
  assert.equal(h['referrer-policy'], 'no-referrer');
  assert.match(h['content-type'], /^text\/html/);
});

test('Brok\'s colours, styles and bridge come before the page, which is kept as written', () => {
  const html = '<!doctype html><html><head><title>x</title></head><body>$& hello</body></html>', out = seal({ html });
  assert.ok(out.endsWith(html));
  assert.match(out, /:root \{[^}]*--raise:/);
  assert.match(out, /:where\(\.shown\)/);
  assert.match(out, /RTCPeerConnection/, 'no header stops WebRTC, so the page starts without it');
  assert.match(out, /window\.brok = Object\.freeze\(\{ send: .*open: /);
});

test('a page reads as its title and visible words, however it is written', () => {
  assert.equal(plainPage({ title: 'Trip', html: '<style>p{}</style><h1>Rome &amp; Turin</h1><!-- no --><script>let a = "<p>";</script><p>2 nights' }), 'Trip\nRome & Turin 2 nights');
  assert.equal(plainPage({ title: 'T', html: 'x'.repeat(9999) }).length, LIMITS.plain);
  for (const bit of ['<script>', '<!--', '<a ', '<']) { const t = Date.now(); plainPage({ title: 'T', html: bit.repeat(LIMITS.html / bit.length) }); assert.ok(Date.now() - t < 1000, `${bit} over and over`); }
});

test('only plain web links are opened', () => {
  assert.equal(webLink(' https://example.com '), 'https://example.com/');
  assert.equal(webLink('http://example.com/a?b=c'), 'http://example.com/a?b=c');
  for (const v of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'brok://x', '//example.com', 'https://a:b@example.com', 'https://', '', null, 7, {}, 'https://e.x/' + 'a'.repeat(MAX.link)]) assert.equal(webLink(v), null, String(v).slice(0, 40));
});

test('the window listens only to its own page frames, only after a press, and only to send and open', () => {
  const page = {}, frames = [{ contentWindow: page }], say = (brokPage, value, source = page, pressed = true) => asked({ source, data: { brokPage, value } }, frames, pressed);
  assert.deepEqual(say('send', ' Book it '), { send: 'Book it' });
  assert.deepEqual(say('open', 'https://example.com'), { open: 'https://example.com/' });
  assert.equal(say('send', 'x'.repeat(9999)).send.length, MAX.send);
  assert.equal(say('send', 'x', {}), null, 'another frame');
  assert.equal(say('send', 'x', null), null, 'no frame');
  assert.equal(say('send', 'x', page, false), null, 'nobody pressed anything');
  assert.equal(say('open', 'javascript:alert(1)'), null);
  for (const odd of ['approve', 'constructor', undefined]) assert.equal(say(odd, 'x'), null);
  for (const v of ['', '  ', 7, null, { a: 1 }]) assert.equal(say('send', v), null);
  assert.equal(asked({ source: page, data: null }, frames, true), null);
});

test('the window gets a page without its HTML, and frames it sealed', () => {
  const body = { kind: 'send-message', message: { type: 'page', rev: 2, page: { title: 'A "page"', height: 200, html: '<p>big' }, text: 'A' } };
  const b = lean(body);
  assert.equal(b.message.page.html, undefined);
  assert.equal(body.message.page.html, '<p>big', 'the kept row is untouched');
  const other = { kind: 'message', content: 'hi' };
  assert.equal(lean(other), other);
  const out = load('markdown.js', 'shown.js').BrokShown.html({ id: 'page_1', b }, 'Ada');
  assert.match(out, /Page by your Bot, Ada/);
  assert.match(out, /<iframe data-page src="\/brok\/app\/page-frame\?id=page_1&v=2" title="A &quot;page&quot;" sandbox="allow-scripts"/);
});
