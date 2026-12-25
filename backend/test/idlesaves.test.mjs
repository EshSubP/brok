// Brok rewrites the whole store on save(), so the jobs that run while the user is away must save only when they
// changed something. Each test removes the store file and checks whether a save brought it back.
import { DATA } from './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { db, FILE } from '../store.mjs';
import * as DAY from '../day.mjs';
import * as R from '../routines.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const saved = async (fn) => { await sleep(80); fs.rmSync(FILE, { force: true }); await fn(); await sleep(80); return fs.existsSync(FILE); };
const savedOn = (timers, fn) => { timers.tick(100); fs.rmSync(FILE, { force: true }); fn(); timers.tick(100); return fs.existsSync(FILE); };
const sample = (w = 1512) => ({ t: Date.now(), idle: 3, front: { app: 'Terminal', title: 'zsh' }, screens: [{ name: 'Built-in', builtIn: true, main: true, w, h: 982, windows: [{ app: 'Terminal', title: 'zsh', share: 1, front: true }] }] });

test('day samples save the store only when a display is new or has changed', async () => {
  assert.ok(DATA);
  assert.equal(await saved(() => DAY.addSamples([sample()])), true);
  assert.equal(await saved(() => DAY.addSamples([sample()])), false);
  assert.equal(await saved(() => DAY.addSamples([sample(1728)])), true);
  assert.equal(db.day.displays['Built-in'].w, 1728);
});

test('the routine scheduler saves only when a routine is due', async (t) => {
  const t0 = Date.now();
  db.agents.bot = { id: 'bot', name: 'Bot', createdAtMs: t0, updatedAtMs: t0, kind: 1 };
  db.routines.later = { id: 'later', agentId: 'bot', name: 'Later', prompt: 'x', schedule: '0 3 * * *', isEnabled: true, createdAt: t0, runs: [], lastCheck: t0 };
  db.routines.once = { id: 'once', agentId: 'bot', name: 'Once', prompt: 'x', schedule: '@once 2099-01-01T09:00', isEnabled: true, createdAt: t0, runs: [] };
  const turns = [];
  const timers = t.mock.timers;
  timers.enable({ apis: ['setInterval', 'setTimeout'] });
  assert.equal(savedOn(timers, () => R.startScheduler((agentId, text, done) => { turns.push(agentId); done(true, 'Done.'); })), true, 'the first lastCheck of a new routine is kept');
  assert.equal(savedOn(timers, () => timers.tick(20_000)), false);
  db.routines.due = { id: 'due', agentId: 'bot', name: 'Due', prompt: 'x', schedule: '* * * * *', isEnabled: true, createdAt: t0, runs: [], lastCheck: t0 - 5 * 60_000 };
  assert.equal(savedOn(timers, () => timers.tick(20_000)), true);
  assert.deepEqual(turns, ['bot']);
  assert.equal(JSON.parse(fs.readFileSync(FILE, 'utf8')).routines.due.runs[0].status, 'completed');
});
