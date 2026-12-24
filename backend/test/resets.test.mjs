import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReset } from '../resets.mjs';

const at = (y, m, d, h, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const noon = at(2026, 12, 24, 12);

test('a time later today is today', () => {
  assert.equal(parseReset('resets 11:45pm', noon), at(2026, 12, 24, 23, 45));
  assert.equal(parseReset('Resets 3pm (Europe/Zurich)', noon), at(2026, 12, 24, 15));
});

test('a time that has passed is tomorrow', () => {
  assert.equal(parseReset('resets 5:30am', noon), at(2026, 12, 25, 5, 30));
});

test('a date is that date, next year once it has passed', () => {
  assert.equal(parseReset('resets Dec 29 at 5:30am', noon), at(2026, 12, 29, 5, 30));
  assert.equal(parseReset('resets Jan 2, 9am', noon), at(2027, 1, 2, 9));
});

test('midnight and noon are read the twelve hour way', () => {
  assert.equal(parseReset('resets 12am', noon), at(2026, 12, 25, 0));
  assert.equal(parseReset('resets 12pm', noon), noon);
});

test('words with no time in them give 0', () => {
  for (const t of ['', null, 'try again later', 'resets Foo 3 at 5pm']) assert.equal(parseReset(t, noon), 0, String(t));
});
