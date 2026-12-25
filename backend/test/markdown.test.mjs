import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './browser.mjs';

const { md, cut } = load('markdown.js').BrokMarkdown;
// A streaming reply is drawn as md(before the cut) and then md(the rest): the two must always add up to md(all).
const adds = (s, why) => { const at = cut(s); assert.equal(md(s.slice(0, at)) + md(s.slice(at)), md(s), `${why} split at ${at}: ${JSON.stringify(s)}`); return at; };
const growing = (s, why) => { for (let i = 0; i <= s.length; i++) adds(s.slice(0, i), why); };

const SAMPLES = {
  prose: 'One **bold** line\nand a second.\n\n- a list\n- of two\n\n## A heading\n\nEnd.',
  fence: 'Here:\n```js\nfunction a() {\n\n  return 1;\n\n}\n```\n\nAfter.\n\n```\nnever closed\n\nstill code\n\n',
  inlineFence: 'Use ```inline``` and ```also\nthis``` one.\n\nA ``` left open\n\nmore\n\n```\n',
  table: 'So far:\n| name | age |\n|---|---|\n| ann | 31 |\nright after\n\n| a |\n|--|\n',
  lists: '- a\n\n- b\n  continued\n\n1. x\n2. y\n   more\n\n* [ ] todo\n* [x] done\n',
  quotes: '> one\n> two\n\n> three\n\n---\n\n***\n',
  crlf: 'line\r\n\r\n- item\r\n\r\n```js\r\ncode\r\n```\r\n\r\nend\r\n',
  blanks: 'a\n   \nb\n\t\nc\n\u00a0\nd\n\n\n\ne',
  ticks: '````\nx\n\ny\n````\n\nafter\n\n`````py\nz\n```\n\nq',
};

test('a growing reply splits so the two halves draw the same as the whole', () => {
  for (const [why, s] of Object.entries(SAMPLES)) growing(s, why);
});

test('the split never falls inside a code fence, open or closed', () => {
  assert.equal(cut('a\n\n```\ncode\n\nmore'), 3, 'an open fence keeps everything after it');
  assert.equal(cut('a\n\n```\ncode\n\nmore\n```\nb\n\nc'), 'a\n\n```\ncode\n\nmore\n```\nb\n\n'.length, 'a closed fence is passed over');
  assert.equal(cut('no blank line yet'), 0);
  assert.equal(cut('para\n\n'), 6);
});

test('random markdown always adds up', () => {
  const bits = ['Hi.', '**b**', '*i*', '`c`', '[l](https://e.x/y)', 'https://e.x/z', '\n', '\n\n', '\n  \n', '- item', '1. item', '  more', '# H', '> q', '---', '| a | b |', '|---|---|', '```', '```js\n', '\r\n', '\t', 'words ', '**', '*', '|', '`'];
  let x = 7;
  const rand = n => { x = (x * 1103515245 + 12345) % 2147483648; return x % n; };
  for (let k = 0; k < 300; k++) {
    let s = ''; for (let i = 0; i < 40; i++) s += bits[rand(bits.length)] + (rand(2) ? ' ' : '');
    growing(s, 'random ' + k);
  }
});
