import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const M = await import('../models.mjs');

test('a model run by an agent CLI is described with that CLI, so the app can show whose it is', () => {
  const d = M.describe({ via: 'cli', provider: 'codex', model: '' });
  assert.equal(d.harness, 'Codex');
  assert.equal(d.logo, 'OpenAI');
  assert.equal(d.name, 'Its usual model');
  assert.equal(d.where, 'with Codex');
});

test('a model on the plan names no agent CLI', () => {
  const d = M.describe({ via: 'plan', model: 'sonnet' });
  assert.equal(d.harness, '');
  assert.equal(d.logo, '');
  assert.equal(d.where, 'on your plan');
});

test('a Claude model is named the same whether it is chosen by its short name or its name on a key', () => {
  assert.equal(M.describe({ via: 'plan', model: 'fable' }).name, 'Fable 5.2');
  assert.equal(M.describe({ via: 'key', provider: 'anthropic', model: 'claude-fable-5-2' }).name, 'Fable 5.2');
  assert.equal(M.describe({ via: 'key', provider: 'anthropic', model: 'claude-of-tomorrow' }).name, 'claude-of-tomorrow');
});

test('a Claude model is told to the app by the one name the picker lists it under', () => {
  assert.equal(M.describe({ via: 'key', provider: 'anthropic', model: 'claude-sonnet-5-6' }).model, 'sonnet');
  assert.equal(M.describe({ via: 'plan', model: 'claude-opus-5-5' }).model, 'claude-opus-5-5');
  assert.equal(M.describe({ via: 'plan', model: 'claude-opus-5-5' }).name, 'Opus 5.5');
  assert.equal(M.describe({ via: 'key', provider: 'openrouter', model: 'anthropic/claude-sonnet-5-6' }).model, 'anthropic/claude-sonnet-5-6');
});
