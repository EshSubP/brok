// The container apps a Bot's computer can run in. box.mjs only ever goes through this file, so a new one is added
// here: nothing else names a runtime, its command or how it starts.
//
// A runtime is { id, name, cli, spots, app, up, extra, start }.
//   cli    its command. The first runtime with that command is also looked for on PATH
//   spots  where the command sits when PATH lacks it (the background service starts with a bare PATH)
//   app    its Mac app, if it has one. A command that is a link into another runtime's app belongs to that one
//   up     arguments that print a version only while its service answers
//   extra  arguments its `run` needs on top of the shared ones
//   start  asks its service to start, without waiting for it to answer. Absent where Brok cannot start it
// found() adds bin, the command's full path.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import * as C from './config.mjs';
import * as P from './platform.mjs';

const home = (...parts) => path.join(P.HOME, ...parts);
const sh = (bin, args, timeout) => new Promise((ok, no) => execFile(bin, args, { timeout }, e => e ? no(e) : ok()));
const openApp = r => { const at = '/Applications/' + r.app; return sh('/usr/bin/open', fs.existsSync(at) ? ['-g', at] : ['-ga', r.name], 30_000); };
// OrbStack's app can stay open with its engine stopped, and opening it again does not start the engine. Its own
// orbctl, which sits beside its docker command, starts both.
const orbStart = r => sh(path.join(path.dirname(real(r.bin)), '../bin/orbctl'), ['start'], 60_000).catch(() => openApp(r));
const DOCKER_UP = ['info', '--format', '{{.ServerVersion}}'];
// The box image runs as its own user, id 1000. Rootless Podman maps that to nobody on this computer, so the shared
// library folder would be read only: keep-id makes it the person running Brok instead.
const PODMAN_USER = ['--userns=keep-id:uid=1000,gid=1000'];

export const ALL = [
  { id: 'docker', name: 'Docker', cli: 'docker', app: 'Docker.app', up: DOCKER_UP, start: P.MAC ? openApp : null,
    spots: ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', '/usr/bin/docker', home('.docker/bin/docker'), '/Applications/Docker.app/Contents/Resources/bin/docker'] },
  { id: 'orbstack', name: 'OrbStack', cli: 'docker', app: 'OrbStack.app', up: DOCKER_UP, start: P.MAC ? orbStart : null,
    spots: [home('.orbstack/bin/docker'), '/Applications/OrbStack.app/Contents/MacOS/xbin/docker'] },
  { id: 'podman', name: 'Podman', cli: 'podman', up: ['info', '--format', '{{.Version.Version}}'], extra: PODMAN_USER,
    start: P.MAC ? r => sh(r.bin, ['machine', 'start'], 180_000) : null,
    spots: ['/opt/podman/bin/podman', '/opt/homebrew/bin/podman', '/usr/local/bin/podman', '/usr/bin/podman'] },
];
export const NAMES = ALL.map(r => r.name).join(', ').replace(/, ([^,]+)$/, ' or $1');

const real = f => { try { return fs.realpathSync(f); } catch { return f; } };
const onPath = cli => (process.env.PATH || '/usr/bin:/bin').split(':').filter(Boolean).map(d => path.join(d, cli)).find(f => fs.existsSync(f)) || null;
const DISK = { exists: f => fs.existsSync(f), real, which: onPath };

// The runtimes installed here, in the order of ALL.
export function found(probe = DISK) {
  return ALL.flatMap(r => {
    const theirs = ALL.filter(o => o !== r && o.app).map(o => `/${o.app}/`);
    const mine = f => !!f && probe.exists(f) && !theirs.some(app => probe.real(f).includes(app));
    const named = ALL.find(o => o.cli === r.cli) === r ? probe.which(r.cli) : null;
    const bin = r.spots.find(mine) || (mine(named) ? named : null);
    return bin ? [{ ...r, bin }] : [];
  });
}

// BROK_BOX_RUNTIME names the only runtime Brok may use, by id. Any other word, such as none, leaves it with no runtime.
const allowed = probe => { const only = process.env.BROK_BOX_RUNTIME; return found(probe).filter(r => !only || r.id === only); };
// Which one Brok uses: the one its image was built in, else the one last seen answering, else the first installed.
let answering = '';
const kept = all => all.find(r => r.id === C.get().boxRuntime);
const pick = all => kept(all) || all.find(r => r.id === answering) || all[0] || null;
export const current = probe => pick(allowed(probe));
export const keep = r => { if (r) C.set({ boxRuntime: r.id }); };

// As current(), but with several installed and none kept yet, one that answers now wins over one that does not.
export async function choose(all = allowed(), isUp = up) {
  const now = pick(all);
  if (all.length < 2 || kept(all) || await isUp(now)) return now;
  for (const r of all) if (r !== now && await isUp(r)) { answering = r.id; return r; }
  return now;
}

export const env = r => ({ ...process.env, PATH: [...new Set([path.dirname(r.bin), path.dirname(real(r.bin))]), process.env.PATH || '/usr/bin:/bin'].join(':') });
export const run = (r, args, timeout = 60_000) => new Promise(res => {
  if (!r) return res({ ok: false, out: '', err: `None of ${NAMES} is installed` });
  execFile(r.bin, args, { timeout, env: env(r) }, (e, out, err) => res({ ok: !e, out: String(out).trim(), err: String(err) }));
});
export async function up(r, timeout = 5000) { const x = await run(r, r?.up, timeout); return x.ok && x.out.length > 0; }
