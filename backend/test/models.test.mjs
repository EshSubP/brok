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
