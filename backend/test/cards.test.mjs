import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCard, plainCard, kinds, LIMITS, SCHEMA } from '../cards.mjs';
import { load } from './browser.mjs';

const DOT = 'data:image/png;base64,iVBORw0KGgo=';
const PARTS = {
  text: 'Two **good** options.',
  rows: [{ label: 'Total', value: '£42', was: '£40' }, { label: 'Guests', value: 3 }],
  table: { columns: ['City', 'Nights'], rows: [['Rome', 2], ['Turin']] },
  badge: { label: 'On time', tone: 'good' },
  progress: { percent: 40, label: 'Uploading' },
  image: { src: DOT, alt: 'A dot' },
  buttons: [{ label: 'Book it' }, { label: 'Later', send: 'Ask me again tomorrow' }, { label: 'Menu', open: 'https://example.com/menu' }],
};
const all = { title: ' Trip  plan ', caption: 'For May', parts: Object.entries(PARTS).map(([k, v]) => ({ [k]: v })) };
const refuses = (part, why) => assert.throws(() => cleanCard({ title: 'T', parts: [part] }), why);
const many = (n, x) => Array.from({ length: n }, () => x);

test('every kind of part is accepted and tidied', () => {
  const card = cleanCard(all), part = k => card.parts.find(p => p[k])[k];
  assert.equal(card.title, 'Trip plan');
  assert.deepEqual(part('rows'), [{ label: 'Total', value: '£42', was: '£40' }, { label: 'Guests', value: '3' }]);
  assert.deepEqual(part('table').rows, [['Rome', '2'], ['Turin', '']]);
  assert.deepEqual(part('buttons'), [{ label: 'Book it', send: 'Book it' }, { label: 'Later', send: 'Ask me again tomorrow' }, { label: 'Menu', open: 'https://example.com/menu' }]);
  assert.deepEqual(cleanCard(card), card, 'a card that was cleaned stays as it is');
});

test('the kinds that are checked, offered to Bots and drawn are the same', () => {
  assert.deepEqual(Object.keys(PARTS), kinds);
  assert.deepEqual(Object.keys(SCHEMA.parts.items.properties), kinds);
  assert.deepEqual([...load('markdown.js', 'shown.js').BrokShown.kinds], kinds);
});

test('an unknown part or field is refused by name, with what may be used', () => {
  refuses({ chart: [1, 2] }, /parts\[0\]: "chart" is not known here\. Use only text, rows, table, badge, progress, image, buttons\./);
  refuses({ badge: { label: 'x', colour: 'red' } }, /parts\[0\]\.badge: "colour" is not known/);
  refuses({ text: 'a', badge: { label: 'b' } }, /exactly one of/);
  refuses({}, /exactly one of/);
  refuses('words', /must be an object/);
  assert.throws(() => cleanCard({ title: 'T', children: [] }), /"children" is not known/);
});

test('what is missing or too much is refused, saying where', () => {
  assert.throws(() => cleanCard({ parts: [{ text: 'a' }] }), /title: is missing/);
  assert.throws(() => cleanCard({ title: 'T', parts: [] }), /parts: must be a list/);
  assert.throws(() => cleanCard({ title: 'T', parts: many(LIMITS.parts + 1, { text: 'a' }) }), /parts: at most 12 parts, this has 13/);
  refuses({ rows: many(LIMITS.rows + 1, { label: 'a', value: 'b' }) }, /rows: at most 30 rows, this has 31/);
  refuses({ table: { columns: ['a'], rows: many(LIMITS.rows + 1, ['1']) } }, /table\.rows: at most 30/);
  refuses({ table: { columns: ['a'], rows: [['1', '2']] } }, /has 2 cells for 1 columns/);
  refuses({ buttons: many(LIMITS.buttons + 1, { label: 'a' }) }, /at most 6 buttons/);
  refuses({ text: 'a'.repeat(LIMITS.text + 1) }, /at most 4000 characters/);
  refuses({ rows: [{ label: 'a', value: { b: 1 } }] }, /rows\[0\]\.value: must be text/);
  for (const percent of [101, -1, 'half', null, '']) refuses({ progress: { percent } }, /number from 0 to 100/);
  assert.throws(() => cleanCard({ title: 'T', parts: many(10, { text: 'a'.repeat(3900) }) }), /card: at most 32000 characters/);
});

test('a button sends words or opens a web link, never both and nothing else', () => {
  refuses({ buttons: [{ label: 'a', send: 'b', open: 'https://x.y' }] }, /send or open, not both/);
  for (const open of ['javascript:alert(1)', 'file:///etc/passwd', 'mailto:a@b.c', 'example.com', 'https://bank.com@evil.example/']) refuses({ buttons: [{ label: 'a', open }] }, /must be a web link/);
});

test('pictures come from a file or a data URL, not from the web', () => {
  const asked = [], picture = f => { asked.push(f); return DOT; };
  assert.equal(cleanCard({ title: 'T', parts: [{ image: { src: 'chart.png', alt: 'A chart' } }] }, { picture }).parts[0].image.src, DOT);
  assert.deepEqual(asked, ['chart.png']);
  refuses({ image: { src: 'https://x.y/a.png', alt: 'a' } }, /not loaded from the web/);
  refuses({ image: { src: 'data:text/html,<b>', alt: 'a' } }, /must be a PNG/);
  refuses({ image: { src: DOT } }, /alt: is missing/);
  refuses({ text: 'See ![it](https://x.y/a.png)' }, /pictures go in an image part/);
});

test('a card reads as plain text', () => {
  assert.equal(plainCard(cleanCard(all)), 'Trip plan\nFor May\n\nTwo **good** options.\n\nTotal: £42 (was £40)\nGuests: 3\n\nCity | Nights\nRome | 2\nTurin | \n\n[On time]\n\nUploading: 40%\n\n[picture: A dot]\n\nButtons: Book it, Later, Menu');
});

test('a card is drawn with its words escaped, its maker named and its buttons plain about what they do', () => {
  const { html } = load('markdown.js', 'shown.js').BrokShown;
  const draw = card => html({ id: 'card_1', b: { message: { type: 'card', card } } }, 'Ada <3');
  const out = draw(cleanCard(all));
  assert.match(out, /class="who">Card by your Bot, Ada &lt;3</);
  assert.match(out, /<s>£40<\/s><span class="changed">£42<\/span>/);
  assert.match(out, /data-say="Ask me again tomorrow">Later<small>Sends “Ask me again tomorrow”<\/small>/);
  assert.match(out, /href="https:\/\/example.com\/menu" target="_blank"[^>]*>Menu<small>example.com<\/small>/);
  assert.match(out, /<td class="num">2<\/td>/);
  assert.doesNotMatch(out, /btn pri|class="card"|data-act="approve"/, 'it does not look like one of Brok\'s own questions');
  const bad = '"><img src=x onerror=alert(1)>', risky = draw(cleanCard({ title: bad, caption: bad, parts: [{ text: bad }, { rows: [{ label: bad, value: bad, was: bad }] }, { table: { columns: [bad], rows: [[bad]] } }, { badge: { label: bad } }, { progress: { percent: 1, label: bad } }, { image: { src: DOT, alt: bad } }, { buttons: [{ label: bad, send: bad + '!' }] }] }));
  assert.doesNotMatch(risky, /<img src=x/);
  assert.equal(html({ id: 'x', b: { message: { type: 'text', content: 'hi' } } }, 'Ada'), null);
});
