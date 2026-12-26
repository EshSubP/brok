// One job, such as hearing or speaking, the engines that can do it, and which one does it now. hearing.mjs and
// speaking.mjs each keep one of these, so choosing an engine works the same way for both.
//
// Every engine has { id, name, logo, local, auto, gives, needs, ready() }.
//   local: nothing leaves this computer. auto: it may be used without the person having chosen it.
//   gives, needs: a line for Settings, of what it does, and of what is missing while ready() is false.
//   keyed: it needs a key, kept in Settings, Accounts and keys.
//   asks, answers(), answer(values): settings of its own, as [{ id, label, hint }], what is saved now, and saving them.
//   shows(engine): what else Settings is told about each engine of this job.
// The engine the person chose does the job while it is ready. Otherwise the first ready one that is auto does.
import * as C from './config.mjs';

export function registry({ all, setting, job, shows = () => ({}), config = C }) {
  const list = () => Object.values(all);
  const get = id => Object.hasOwn(all, id) ? all[id] : null;
  const chosen = () => { const picked = get(config.get()[setting]); return picked?.ready() ? picked : list().find(e => e.auto && e.ready()) || null; };
  const shown = e => ({ id: e.id, name: e.name, logo: e.logo, local: !!e.local, keyed: !!e.keyed, gives: e.gives, needs: e.needs, ready: !!e.ready(), ...(e.asks ? { asks: e.asks, answers: e.answers() } : {}), ...shows(e) });
  function use(id) {
    const e = get(id);
    if (!e) throw new Error(`Brok does not know that way of ${job}.`);
    if (!e.ready()) throw new Error(`${e.name} is not ready yet. ${e.needs}.`);
    config.set({ [setting]: id });
    return e;
  }
  async function answer(id, values) {
    const e = get(id);
    if (!e?.answer) throw new Error(`Brok does not know that way of ${job}.`);
    await e.answer(values || {});
  }
  return { list, get, chosen, use, answer, state: () => ({ using: chosen()?.id || null, engines: list().map(shown) }) };
}
