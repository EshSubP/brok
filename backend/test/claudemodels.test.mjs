import test from 'node:test';
import assert from 'node:assert/strict';
import * as CM from '../claudemodels.mjs';

const newest = CM.CLAUDE_MODELS.filter(m => !m.older), earlier = CM.CLAUDE_MODELS.filter(m => m.older);

test('every Claude model has what the app, the claude command and an Anthropic key each need', () => {
  for (const m of CM.CLAUDE_MODELS) {
    assert.match(m.api, /^claude-[a-z]+-\d(-\d)?$/);
    assert.ok(m.name);
    assert.ok(CM.get(m.fallback) && !CM.get(m.fallback).older, `${m.id} falls back to a newest model`);
    assert.notEqual(m.fallback, m.id);
  }
  for (const key of ['id', 'api', 'name']) assert.equal(new Set(CM.CLAUDE_MODELS.map(m => m[key])).size, CM.CLAUDE_MODELS.length, `no two share ${key === 'api' ? 'a name on a key' : 'the same ' + key}`);
});

test('the newest of each kind goes by a short name and says what it is for', () => {
  assert.deepEqual(newest.map(m => m.id), ['fable', 'opus', 'sonnet', 'haiku']);
  for (const m of newest) { assert.ok(m.api.startsWith(`claude-${m.id}-`)); assert.ok(m.note); }
  assert.equal(CM.apiOf('fable'), 'claude-fable-5-2');
  assert.equal(CM.fallbackOf('fable'), 'opus');
});

test('an earlier version goes by its full name, comes after the newest ones, and its own kind answers when it is busy', () => {
  assert.ok(earlier.length);
  assert.ok(CM.CLAUDE_MODELS.indexOf(earlier[0]) > CM.CLAUDE_MODELS.indexOf(newest.at(-1)));
  for (const m of earlier) { assert.equal(m.id, m.api); assert.ok(m.api.startsWith(`claude-${m.fallback}-`)); }
  assert.equal(CM.get('claude-opus-5-5').name, 'Opus 5.5');
  assert.equal(CM.fallbackOf('claude-opus-5-5'), 'opus');
});

test('a name means a model only when it is that model exactly', () => {
  assert.equal(CM.idOf('opus'), 'opus');
  assert.equal(CM.idOf('claude-opus-5-6'), 'opus');
  assert.equal(CM.idOf('claude-opus-5-5'), 'claude-opus-5-5');
  assert.equal(CM.idOf('claude-opus-9'), '');
  assert.equal(CM.idOf(undefined), '');
  assert.equal(CM.nameOf('claude-sonnet-5-6'), 'Sonnet 5.6');
  assert.equal(CM.nameOf('claude-sonnet-5-5'), 'Sonnet 5.5');
  assert.equal(CM.nameOf('claude-sonnet-9'), '');
  assert.equal(CM.byApi('claude-haiku-4-5').id, 'claude-haiku-4-5');
  assert.equal(CM.byApi('gemma'), null);
});

test('a looser name points at the newest model of its kind', () => {
  assert.equal(CM.familyOf('claude-fable-5-2'), 'fable');
  assert.equal(CM.familyOf('anthropic/claude-opus-4-1'), 'opus');
  assert.equal(CM.familyOf('claude-opus-5-5'), 'opus');
  assert.equal(CM.familyOf('gpt-6'), '');
  assert.equal(CM.familyOf(undefined), '');
});

test('only a model Brok lists is known, and only a newest one that needs no usage credits can be every Bot\'s default', () => {
  assert.equal(CM.known('fable'), 'fable');
  assert.equal(CM.known('claude-opus-5-5'), 'claude-opus-5-5');
  assert.equal(CM.known('claude-fable-5-2'), '');
  assert.equal(CM.known(undefined), '');
  assert.deepEqual(CM.CLAUDE_MODELS.filter(m => CM.forEveryBot(m.id)).map(m => m.id), ['opus', 'sonnet', 'haiku']);
  assert.ok(!CM.forEveryBot('nothing'));
});

test('every Fable needs usage credits, and cannot run on a login known to have them off', () => {
  for (const m of CM.CLAUDE_MODELS) assert.equal(!!m.credits, m.api.includes('fable'), m.id);
  assert.ok(CM.lacksCredits('fable', { credits: false }));
  assert.ok(CM.lacksCredits('claude-fable-5-1', { credits: false }));
  assert.ok(!CM.lacksCredits('fable', { credits: true }));
  assert.ok(!CM.lacksCredits('fable', { credits: null }));
  assert.ok(!CM.lacksCredits('fable', undefined));
  assert.ok(!CM.lacksCredits('opus', { credits: false }));
});

test('the app is told each model in order, with whether it needs usage credits and whether it is an earlier version', () => {
  const all = CM.shown();
  assert.deepEqual(all.slice(0, 4).map(m => [m.id, m.credits, m.older]), [['fable', true, false], ['opus', false, false], ['sonnet', false, false], ['haiku', false, false]]);
  assert.ok(all.slice(4).every(m => m.older));
  assert.deepEqual(Object.keys(all[0]), ['id', 'name', 'note', 'credits', 'older']);
});
