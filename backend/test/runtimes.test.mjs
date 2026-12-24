import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
const RT = await import('../runtimes.mjs');
const C = await import('../config.mjs');

const HOME = os.homedir();
const ORB_LINK = path.join(HOME, '.orbstack/bin/docker'), ORB_REAL = '/Applications/OrbStack.app/Contents/MacOS/xbin/docker';
const DESKTOP_REAL = '/Applications/Docker.app/Contents/Resources/bin/docker';
// A made-up disk: files maps each path that exists to where it really is, which maps a command to where PATH has it.
const disk = (files, which = {}) => ({ exists: f => f in files, real: f => files[f] || f, which: cli => which[cli] || null });
const ids = all => all.map(r => r.id);

test('every runtime has the same shape', () => {
  for (const r of RT.ALL) {
    for (const k of ['id', 'name', 'cli']) assert.equal(typeof r[k], 'string', `${r.id}.${k}`);
    for (const k of ['spots', 'up']) assert.ok(Array.isArray(r[k]) && r[k].length, `${r.id}.${k}`);
    assert.ok(r.start === null || typeof r.start === 'function', `${r.id}.start`);
  }
  assert.equal(new Set(ids(RT.ALL)).size, RT.ALL.length);
  assert.equal(RT.NAMES, 'Docker, OrbStack or Podman');
});

test('nothing installed finds nothing', () => {
  assert.deepEqual(RT.found(disk({})), []);
});

test('OrbStack is found where it puts its own docker command', () => {
  const all = RT.found(disk({ [ORB_LINK]: ORB_REAL, [ORB_REAL]: ORB_REAL }));
  assert.deepEqual(ids(all), ['orbstack']);
  assert.equal(all[0].bin, ORB_LINK);
});

test('a docker command that is a link into OrbStack is OrbStack, not Docker', () => {
  const all = RT.found(disk({ '/usr/local/bin/docker': ORB_REAL, [ORB_REAL]: ORB_REAL }));
  assert.deepEqual(ids(all), ['orbstack']);
});

test('Docker Desktop is found by its links, and OrbStack does not claim them', () => {
  const all = RT.found(disk({ '/usr/local/bin/docker': DESKTOP_REAL, [DESKTOP_REAL]: DESKTOP_REAL }));
  assert.deepEqual(ids(all), ['docker']);
  assert.equal(all[0].bin, '/usr/local/bin/docker');
});

test('a docker command only on PATH counts as Docker, once', () => {
  const all = RT.found(disk({ '/nix/bin/docker': '/nix/store/docker' }, { docker: '/nix/bin/docker' }));
  assert.deepEqual(all.map(r => [r.id, r.bin]), [['docker', '/nix/bin/docker']]);
});

test('PATH leading into OrbStack does not make Docker look installed', () => {
  const all = RT.found(disk({ [ORB_LINK]: ORB_REAL, [ORB_REAL]: ORB_REAL }, { docker: ORB_LINK }));
  assert.deepEqual(ids(all), ['orbstack']);
});

test('Podman is found, in its installer folder or on PATH', () => {
  assert.deepEqual(ids(RT.found(disk({ '/opt/podman/bin/podman': '/opt/podman/bin/podman' }))), ['podman']);
  assert.deepEqual(ids(RT.found(disk({ '/home/me/bin/podman': '/home/me/bin/podman' }, { podman: '/home/me/bin/podman' }))), ['podman']);
});

test('Podman runs the box as the person running Brok, and checks itself its own way', () => {
  const podman = RT.ALL.find(r => r.id === 'podman'), docker = RT.ALL.find(r => r.id === 'docker');
  assert.deepEqual(podman.extra, ['--userns=keep-id:uid=1000,gid=1000']);
  assert.equal(docker.extra, undefined);
  assert.notDeepEqual(podman.up, docker.up);
});

const both = () => RT.found(disk({ '/usr/local/bin/docker': DESKTOP_REAL, [DESKTOP_REAL]: DESKTOP_REAL, '/opt/podman/bin/podman': '/opt/podman/bin/podman' }));

test('with several installed, the one that answers is chosen and then stays chosen', async () => {
  const all = both();
  assert.deepEqual(ids(all), ['docker', 'podman']);
  assert.equal((await RT.choose(all, async () => false)).id, 'docker');
  assert.equal((await RT.choose(all, async r => r.id === 'podman')).id, 'podman');
  assert.equal((await RT.choose(all, async () => false)).id, 'podman');
  assert.equal((await RT.choose(all, async () => true)).id, 'podman');
});

test('with one installed, nothing is asked', async () => {
  const all = RT.found(disk({ [ORB_LINK]: ORB_REAL }));
  assert.equal((await RT.choose(all, () => assert.fail('asked'))).id, 'orbstack');
  assert.equal(await RT.choose([], () => assert.fail('asked')), null);
});

test('the runtime the image was built in is kept, whichever answers', async () => {
  const all = both();
  RT.keep(all[0]);
  assert.equal(C.get().boxRuntime, 'docker');
  assert.equal((await RT.choose(all, () => assert.fail('asked'))).id, 'docker');
  RT.keep(null);
  assert.equal(C.get().boxRuntime, 'docker');
});

test('a kept runtime that is gone gives way to one that is installed', async () => {
  C.set({ boxRuntime: 'docker' });
  const all = RT.found(disk({ '/opt/podman/bin/podman': '/opt/podman/bin/podman' }));
  assert.equal((await RT.choose(all, () => assert.fail('asked'))).id, 'podman');
});

test('BROK_BOX_RUNTIME names the only runtime Brok may use, and none means none', t => {
  t.after(() => { process.env.BROK_BOX_RUNTIME = 'none'; C.set({ boxRuntime: '' }); });
  C.set({ boxRuntime: '' });
  const here = disk({ '/usr/local/bin/docker': DESKTOP_REAL, [DESKTOP_REAL]: DESKTOP_REAL, '/opt/podman/bin/podman': '/opt/podman/bin/podman' });
  assert.equal(RT.current(here), null, 'the tests run with none');
  process.env.BROK_BOX_RUNTIME = 'podman';
  assert.equal(RT.current(here).id, 'podman');
  process.env.BROK_BOX_RUNTIME = 'orbstack';
  assert.equal(RT.current(here), null, 'named but not installed');
  delete process.env.BROK_BOX_RUNTIME;
  assert.ok(['docker', 'podman'].includes(RT.current(here).id));
});

test('running with nothing installed fails in words, without starting anything', async () => {
  const r = await RT.run(null, ['info']);
  assert.equal(r.ok, false);
  assert.match(r.err, /None of Docker, OrbStack or Podman is installed/);
  assert.equal(await RT.up(null), false);
});

test('a command is run with its own folder first on PATH, so its helpers are found', () => {
  const dirs = RT.env({ bin: '/opt/podman/bin/podman' }).PATH.split(':');
  assert.equal(dirs[0], '/opt/podman/bin');
});
