import test from 'node:test';
import assert from 'node:assert/strict';
import * as CM from '../claudemodels.mjs';

test('every Claude model has what the app, the claude command and an Anthropic key each need', () => {
  for (const m of CM.CLAUDE_MODELS) {
    assert.match(m.id, /^[a-z]+$/);
    assert.match(m.api, new RegExp(`^claude-${m.id}-\\d`));
    assert.ok(m.name && m.note);
    assert.ok(CM.get(m.fallback), `${m.id} falls back to a model Brok knows`);
    assert.notEqual(m.fallback, m.id);
  }
  assert.equal(new Set(CM.IDS).size, CM.IDS.length);
});

test('Fable is offered first, by the name the claude command and an Anthropic key take', () => {
  assert.equal(CM.IDS[0], 'fable');
  assert.equal(CM.apiOf('fable'), 'claude-fable-5-2');
  assert.equal(CM.fallbackOf('fable'), 'opus');
});

test('a longer name is matched to its model', () => {
  assert.equal(CM.familyOf('claude-fable-5-2'), 'fable');
  assert.equal(CM.familyOf('anthropic/claude-opus-5'), 'opus');
  assert.equal(CM.familyOf('gpt-6'), '');
  assert.equal(CM.familyOf(undefined), '');
  assert.equal(CM.nameOf('claude-sonnet-5-6'), 'Sonnet 5.6');
  assert.equal(CM.nameOf('gemma'), '');
  assert.equal(CM.byApi('claude-haiku-5-5').id, 'haiku');
  assert.equal(CM.byApi('claude-haiku-4-5'), null);
});

test('only a model Brok lists is known, and one that needs usage credits is no default on a plan', () => {
  assert.equal(CM.known('fable'), 'fable');
  assert.equal(CM.known('claude-fable-5-2'), '');
  assert.equal(CM.known(undefined), '');
  assert.ok(!CM.onPlan('fable'));
  assert.ok(CM.onPlan('opus'));
  assert.ok(!CM.onPlan('nothing'));
});

test('the app is told each model in order, with whether it needs usage credits', () => {
  assert.deepEqual(CM.shown().map(m => [m.id, m.credits]), [['fable', true], ['opus', false], ['sonnet', false], ['haiku', false]]);
  assert.deepEqual(Object.keys(CM.shown()[0]), ['id', 'name', 'note', 'credits']);
});

test('a model that needs usage credits cannot run on a login known to have them off', () => {
  assert.ok(CM.lacksCredits('fable', { credits: false }));
  assert.ok(!CM.lacksCredits('fable', { credits: true }));
  assert.ok(!CM.lacksCredits('fable', { credits: null }));
  assert.ok(!CM.lacksCredits('fable', undefined));
  assert.ok(!CM.lacksCredits('opus', { credits: false }));
});
