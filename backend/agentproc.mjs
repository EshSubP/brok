// What the agent CLI drivers share: the PATH their tools need, one-off commands, and the life of one turn's process.
import { execFile } from 'node:child_process';
import path from 'node:path';

export const toolPath = (bin, base = process.env.PATH || '/usr/bin:/bin') => `${path.dirname(bin)}:${base}`;
export const text = v => typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);

export const run = (bin, args, ms = 15_000) => new Promise(res => {
  if (!bin) return res({ ok: false, out: '' });
  execFile(bin, args, { timeout: ms, env: { ...process.env, PATH: toolPath(bin) } }, (e, out, err) => res({ ok: !e, out: String(out || '') + String(err || '') }));
});

// One turn of an agent CLI. `done` resolves once with { ok, stopped, error }, however the process ends.
export function turnOf(name) {
  let child = null, over = false, stopped = false, finish;
  const done = new Promise(res => { finish = res; });
  function end(result) {
    if (over) return;
    over = true;
    try { child?.stdin.end(); } catch {}
    setTimeout(() => { try { child?.kill(); } catch {} }, 1500).unref();
    finish({ stopped, ...result });
  }
  function watch(proc) {
    child = proc;
    let err = ''; proc.stderr.on('data', d => { err = (err + d).slice(-2000); });
    proc.on('error', e => end({ ok: false, error: `${name} could not start (${e.code || e.message}).` }));
    proc.on('close', () => end({ ok: stopped, error: stopped ? '' : `${name} stopped early. ${err.trim().split('\n').slice(-1)[0] || ''}`.trim() }));
    return proc;
  }
  return {
    done, end, watch,
    get over() { return over; }, get stopped() { return stopped; }, get pid() { return child?.pid || 0; },
    stopping(ms = 4000) { stopped = true; setTimeout(() => end({ ok: true }), ms).unref(); },
  };
}

// A turn that could not begin, in the shape a driver returns.
export const noTurn = error => ({ done: Promise.resolve({ ok: false, stopped: false, error }), stop() {}, steer: () => false, pid: 0 });
