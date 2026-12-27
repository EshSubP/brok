import test from 'node:test';
import assert from 'node:assert/strict';
import { CONDS, choicesFor, condition, isMoney, itemsIn, judge, noise, numberIn, sayCondition, starts, suited } from '../changed.mjs';

const look = (cond, was, now, seen = {}, noisy) => judge({ cond: condition(...[cond].flat()), seen: { text: was, ...seen }, noisy }, { text: now });
const tells = (...a) => look(...a).tell;

test('numbers are read as they are written in different places', () => {
  for (const [text, n] of [['£1,099.50', 1099.5], ['1.299,00 €', 1299], ['1.299 €', 1299], ['Rs. 1,29,900', 129900], ['12 left, now $8', 8], ['0,99', 0.99], ['1 299 kr', 1299], ['none', null], ['', null]]) assert.equal(numberIn(text), n, text);
  assert.ok(isMoney('£5')); assert.ok(!isMoney('5')); assert.ok(!isMoney('£'));
  const t = Date.now(); numberIn('1 '.repeat(100_000)); assert.ok(Date.now() - t < 1000, 'a very long run of numbers takes no time');
});

test('any: every change tells, and the same text does not', () => {
  assert.deepEqual(look('any', 'a\nb', 'a\nc'), { gone: ['b'], added: ['c'], moved: true, met: false, tell: true });
  assert.equal(tells('any', 'a\nb', 'a\nb'), false);
});

test('big: a small change is seen but not told', () => {
  assert.deepEqual([look('big', 'a', 'b').moved, tells('big', 'a', 'b')], [true, false]);
  assert.equal(tells('big', 'a', 'x'.repeat(120)), true);
});

test('lower and higher: only a move that way tells, and a number that is gone is a fault', () => {
  assert.deepEqual([tells('lower', '£10', '£9'), tells('lower', '£10', '£11'), tells('higher', '£10', '£11'), tells('higher', '£10', '£9')], [true, false, true, false]);
  assert.equal(look('lower', '£10', 'Sold out').blind, true);
  assert.equal(look(['below', 5], '£10', 'Sold out').blind, true);
});

test('below, above, has and lacks: told when it becomes so, not again while it stays so', () => {
  for (const [cond, no, yes] of [[['below', 900], '£900', '£899'], [['above', '900'], '£900', '£901'], [['has', 'In Stock'], 'Sold out', 'now in stock'], [['lacks', 'sold out'], 'Sold out', 'In stock']]) {
    const c = condition(...cond);
    assert.deepEqual([starts(c, no), starts(c, yes)], [false, true], c.is);
    assert.equal(tells(cond, no, yes, { met: false }), true, c.is);
    assert.equal(tells(cond, yes, yes + ' today', { met: true }), false, `${c.is} still`);
    assert.deepEqual([look(cond, yes, no, { met: true }).met, tells(cond, yes, no, { met: true })], [false, false], `${c.is} over`);
  }
});

test('new: only what was not on the list before', () => {
  const j = judge({ cond: { is: 'new' }, seen: { text: 'A', keys: ['1'] } }, { text: 'B\nA', items: [{ key: '2', text: 'B' }, { key: '1', text: 'A, edited' }] });
  assert.deepEqual([j.tell, j.added], [true, ['B']]);
  assert.equal(judge({ cond: { is: 'new' }, seen: { keys: ['1', '2'] } }, { items: [{ key: '1', text: 'A' }] }).tell, false, 'one that left');
});

test('lines that differ on every visit are left out, except when a condition comes true in one', () => {
  const noisy = noise('Hello\n12 visitors', 'Hello\n13 visitors');
  assert.equal(look('any', 'Hello\n13 visitors', 'Hello\n99 visitors', {}, noisy).moved, false);
  assert.equal(look('any', 'Hello\n13 visitors', 'Bye\n99 visitors', {}, noisy).tell, true);
  const j = look(['above', 50], '13 visitors', '99 visitors', { met: false }, noisy);
  assert.deepEqual([j.moved, j.tell], [true, true]);
});

test('a condition is checked before it is kept', () => {
  assert.deepEqual(condition('below', '£1,000'), { is: 'below', value: 1000 });
  assert.throws(() => condition('below', 'cheap'), /Type a number/);
  assert.throws(() => condition('has', ' '), /Type the words/);
  assert.throws(() => condition('sometimes'), /Unknown choice/);
  assert.throws(() => suited({ is: 'below', value: 1 }, { text: 'none' }), /no number there/);
  assert.throws(() => suited({ is: 'new' }, { text: 'a' }), /no list there/);
  assert.throws(() => suited({ is: 'any' }, { kind: 'email', list: true }), /only tell about new emails/);
});

test('what is offered suits what is watched, and every condition can be put into words', () => {
  const is = x => choicesFor(x).map(c => c.is);
  assert.deepEqual(is({ part: 'p', text: '£1,099' }), ['lower', 'below', 'higher', 'any']);
  assert.equal(choicesFor({ part: 'p', text: '£1,099' })[1].value, 1000);
  assert.deepEqual(is({ part: 'p', text: 'Sold out' }), ['any', 'lacks']);
  assert.deepEqual([is({ text: 'a page' }), is({ list: true }), is({ kind: 'email' })], [['any', 'big'], ['new', 'any'], ['new']]);
  for (const c of CONDS) assert.ok(sayCondition({ is: c, value: 5 }, { text: '£9' }), c);
  assert.equal(sayCondition({ is: 'below', value: 1000 }, { text: '£1,099' }), 'It is under £1,000');
});

test('a list is found inside JSON', () => {
  assert.deepEqual(itemsIn('{"data":{"issues":[{"id":7,"title":"Crash"},{"id":8,"title":"Typo"}]}}'), [{ key: '7', text: 'Crash' }, { key: '8', text: 'Typo' }]);
  assert.deepEqual(itemsIn('{"items":[]}'), []);
  assert.equal(itemsIn('hello'), null); assert.equal(itemsIn('{"a":1}'), null);
});
