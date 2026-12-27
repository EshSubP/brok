import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import * as R from '../webread.mjs';

const fault = (kind, text) => e => e instanceof R.Fault && e.kind === kind && (!text || text.test(e.message));
const page = (body = '<p>hi', status = 200, type = 'text/html') => ({ status, type, body: Buffer.from(body) });

test('private and local addresses are refused, however they are written', () => {
  for (const l of ['http://localhost/', 'http://127.0.0.1:8799/brok/app', '127.0.0.1', 'http://2130706433/', 'http://0x7f.1/', 'http://0/', 'http://10.1.2.3/', 'http://172.16.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data', 'http://100.64.0.1/', 'http://[::1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[::127.0.0.1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[64:ff9b::7f00:1]/', 'http://router/', 'http://nas.local/', 'http://nas.local./', 'http://db.internal/']) assert.throws(() => R.clean(l), fault('local'), l);
  for (const l of ['file:///etc/passwd', 'ftp://example.com', 'javascript:alert(1)', 'https://a:b@example.com/', 'https://']) assert.throws(() => R.clean(l), fault('link'), l);
  assert.equal(R.clean('example.com/a').href, 'https://example.com/a');
  assert.ok(!R.isPrivate('93.184.216.34')); assert.ok(!R.isPrivate('2606:4700::1111'));
});

test('a name that leads to a private address is refused, also when only one of its addresses is', async () => {
  const ask = (...list) => new Promise(done => R.lookupWith((host, opts, cb) => cb(null, list.map(address => ({ address, family: address.includes(':') ? 6 : 4 }))))('shop.example', {}, (e, address) => done(e?.kind || address)));
  assert.equal(await ask('93.184.216.34'), '93.184.216.34');
  assert.equal(await ask('127.0.0.1'), 'local');
  assert.equal(await ask('93.184.216.34', '10.0.0.5'), 'local');
  assert.equal(await ask('::1'), 'local');
  assert.equal(await ask(), 'local');
});

test('every redirect is checked before it is followed', async () => {
  const asked = [], go = hops => R.get('https://shop.example/a', async u => { asked.push(u.href); return hops[u.href] ? { next: hops[u.href] } : page(); });
  assert.equal((await go({ 'https://shop.example/a': '/b' })).url, 'https://shop.example/b');
  asked.length = 0;
  await assert.rejects(go({ 'https://shop.example/a': 'https://other.example/', 'https://other.example/': 'http://127.0.0.1:8799/' }), fault('local'));
  assert.deepEqual(asked, ['https://shop.example/a', 'https://other.example/'], 'the private address is never asked');
  await assert.rejects(go({ 'https://shop.example/a': 'file:///etc/passwd' }), fault('link'));
  await assert.rejects(go({ 'https://shop.example/a': '/a' }), fault('fail', /keeps sending/));
});

test('being offline is told apart from a page that does not answer', async () => {
  const broken = code => R.get('https://shop.example', async () => { throw Object.assign(new Error(code), { code }); });
  await assert.rejects(broken('ENOTFOUND'), fault('offline'));
  await assert.rejects(broken('ECONNRESET'), fault('fail'));
});

test('an answer is unpacked, read in its own alphabet, and refused when it is too big', async () => {
  const res = (body, headers = {}, statusCode = 200) => Object.assign(Readable.from([body]), { headers, statusCode });
  assert.equal((await R.received(res(zlib.gzipSync('hello'), { 'content-encoding': 'gzip' }))).body.toString(), 'hello');
  assert.deepEqual(await R.received(res('', { location: '/next' }, 302)), { next: '/next' });
  await assert.rejects(R.received(res(zlib.gzipSync('x'.repeat(5000)), { 'content-encoding': 'gzip' }), 1000), fault('big'));
  await assert.rejects(R.received(res('not gzip', { 'content-encoding': 'gzip' })));
  assert.equal((await R.get('https://a.example', async () => ({ status: 200, type: 'text/html; charset=iso-8859-1', body: Buffer.from([0xa3, 0x35]) }))).text, '£5');
});

test('the text of a page is what a person sees', () => {
  assert.equal(R.textOf(R.parse('<title>T</title><style>p{}</style><p>Now <b>£5</b></p><p hidden>no</p><div style="display:none">no</div><script>no</script><ul><li>One<li>Two</ul>')), 'Now £5\nOne\nTwo');
});

test('a part is found again when the page around it moves', () => {
  const doc = R.parse('<body><div><p>Ad</p><span class="price now">£5</span></div></body>'), p = R.partsOf(doc).find(x => x.text === '£5');
  assert.equal(R.textOf(R.locate(doc, p.path, p.sig, true)), '£5');
  assert.equal(R.textOf(R.locate(R.parse('<body><h1>New</h1><section><span class="now price">£4</span></section></body>'), p.path, p.sig, true)), '£4');
  assert.equal(R.locate(R.parse('<body><p>Gone</p></body>'), p.path, p.sig, true), null);
});

test('a feed is read whatever is inside its titles', () => {
  const rss = '<?xml version="1.0"?><rss><channel><title>News</title><item><title><![CDATA[A <b>bold</b> day]]></title><guid>1</guid></item><item><title>Fish &amp;amp; chips</title><link>https://x.example/2</link></item></channel></rss>';
  assert.deepEqual(R.feedOf(rss), { title: 'News', items: [{ key: '1', text: 'A bold day' }, { key: 'https://x.example/2', text: 'Fish & chips' }] });
  assert.deepEqual(R.feedOf('<feed><title>B</title><entry><title>Hi</title><link href="https://x.example/3"/></entry></feed>').items, [{ key: 'https://x.example/3', text: 'Hi' }]);
  assert.equal(R.feedOf('<html><p>hi'), null);
});
