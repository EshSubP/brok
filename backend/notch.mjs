import { db, now } from './store.mjs';
import * as E from './engine.mjs';
import * as BR from './brain.mjs';
import * as IN from './inbox.mjs';
import * as AT from './attention.mjs';
import * as MEM from './memory.mjs';
import * as R from './routines.mjs';
import * as AC from './accounts.mjs';
import * as SI from './speakin.mjs';
import * as MAC from './mac.mjs';
import * as DAY from './day.mjs';

const since = new Map();
let dayAt = 0, dayLast = null;
const dayState = () => { if (Date.now() - dayAt > 15_000) { dayAt = Date.now(); try { dayLast = DAY.notchState(); } catch { dayLast = null; } } return dayLast; };

const STEP_WORDS = [
  [/search/i, 'searching'], [/readWebPage|browse|navigate|screenshot|click|computer/i, 'browsing'], [/read|open/i, 'reading'],
  [/write|edit|save|draft/i, 'writing'], [/runCommand/i, 'running things'], [/message|delegate/i, 'talking to the team'],
  [/image|video/i, 'making media'], [/email/i, 'checking email'], [/plan/i, 'planning'],
];
const wordFor = name => (STEP_WORDS.find(([re]) => re.test(name)) || [null, 'working'])[1];

const face = a => ({ id: a.id, name: a.name, color: a.faceColor || a.avatarColor || '', shape: a.avatarShape || '' });

function nextRoutine() {
  let best = null;
  for (const r of Object.values(db.routines || {})) {
    if (!r.isEnabled || !db.agents[r.agentId]) continue;
    const at = R.nextRun(r.schedule);
    if (at && (!best || at < best.at)) best = { at, name: r.name, botId: r.agentId };
  }
  return best;
}

export function state() {
  const t = now(), running = E.runningIds().filter(id => db.agents[id]);
  for (const id of [...since.keys()]) if (!running.includes(id)) since.delete(id);
  for (const id of running) if (!since.has(id)) since.set(id, t);
  const steps = BR.live(0, []).steps;
  const working = running.map(id => {
    const own = steps.filter(s => s.botId === id && s.at >= since.get(id) - 1000);
    const last = own[own.length - 1];
    return { ...face(db.agents[id]), startedAt: since.get(id), step: last ? last.summary || last.name : 'Thinking',
      word: last ? wordFor(last.name) : 'thinking', steps: own.slice(-6).map(s => s.summary || s.name) };
  });
  const ready = IN.list().filter(i => !i.read && !i.feed && (i.section === 'done' || i.section === 'heads')).slice(0, 3)
    .map(i => ({ id: i.id, botId: i.botId, botName: i.botName, title: i.title || i.message, message: i.message, at: i.at, read: !!i.read, section: i.section }));
  const plan = AC.menuStatus();
  return {
    now: t, main: db.settings.mainAgentId, bots: Object.values(db.agents).filter(a => a.kind !== 2).map(face),
    working, ready, unread: IN.unread(), pending: [...AT.listPending(), ...MEM.pendingItems()],
    plan: { percent: plan.percent, out: plan.out }, next: nextRoutine(), language: SI.current(), mac: MAC.progress(), day: dayState(),
  };
}
