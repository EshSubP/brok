// The agent CLIs a Bot can run on besides Claude Code. The rest of Brok only ever goes through this file, so a new
// one is added in its driver and listed here: nothing in the engine, the model choices or Settings names a CLI.
//
// A harness is { name, logo, bin(), status(), turn(o, h) }.
//   status() -> { installed, ready, version, note, problem, fix, models: [{ id, name, note }] }
//   turn(o, h) -> { done, stop(), steer(text) -> boolean, pid }, where done resolves { ok, stopped, error, limit }
//     o: { id, cwd, text, system, model, thread, env, path, mcp, blocked, hide }
//     h: { onThread(id), onText(delta), onTextEnd(), onTool(id, name, input), onToolDone(id, ok, output),
//          approve(tool, input) -> { behavior: 'allow' | 'deny' }, onUsage(model, { input_tokens, cache_read_input_tokens, output_tokens }) }
import path from 'node:path';
import * as P from './platform.mjs';
import { lastKnown } from './lastknown.mjs';
import { harness as codex } from './codex.mjs';
import { harnesses as acp } from './acp.mjs';

const ALL = { codex, ...acp };

export const get = id => Object.hasOwn(ALL, id) ? ALL[id] : null;
export const nameOf = id => get(id)?.name || 'That agent';
export const logoOf = id => get(id)?.logo || '';
const FRESH_MS = 60_000;
const UNSEEN = name => ({ installed: false, ready: false, version: '', note: '', problem: `${name} could not be checked`, fix: 'Try again in a moment', models: [] });
const seen = lastKnown({ look: id => ALL[id].status(), freshMs: FRESH_MS, file: path.join(P.DATA, 'agent-clis.json') });
// For showing, not for running: each harness as it was last seen, with checking set while it is looked at again.
export const state = async () => Object.fromEntries(await Promise.all(Object.entries(ALL).map(async ([id, h]) => { const s = await seen.get(id); return [id, { name: h.name, logo: h.logo, ...(s.value || UNSEEN(h.name)), checking: s.checking }]; })));

// Throws, in words for the user, when a Bot cannot run on this harness right now.
export async function ready(id) {
  const h = get(id), st = await h?.status();
  if (!st?.installed) throw new Error(`${nameOf(id)} is not installed on this computer. Install it, or choose another model in Settings, Models.`);
  if (!st.ready) throw new Error(`${st.problem}. ${st.fix}, or choose another model in Settings, Models.`);
  return h;
}
