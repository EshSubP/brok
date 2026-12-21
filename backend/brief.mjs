import { db, save, now } from './store.mjs';
import * as IN from './inbox.mjs';
import * as AT from './attention.mjs';
import { haiku } from './brain.mjs';

const BRIEF_HOUR = 8;
const MAX_ITEMS = 120;
let busy = false;

const line = i => `${i.botName}: ${String(i.title || '').replace(/\s+/g, ' ').slice(0, 120)} | ${String(i.message || '').replace(/\s+/g, ' ').slice(0, 240)}`;

function fallback(list) {
  const top = [...list].sort((a, b) => (b.count || 1) - (a.count || 1) || b.at - a.at).slice(0, 4);
  return { intro: `${list.length} updates came in since the last brief. The newest ones:`, picks: top.map(i => ({ i, why: '' })) };
}

async function choose(list) {
  const system = [
    "You are Brok, the user's team lead, writing their daily brief from the updates their Bots left in the Feed.",
    'Pick the 3 to 5 items most worth their time today: things they can act on, strong opportunities, or real news for their work. Skip repeats and filler.',
    'For each pick give one short reason in plain words, addressed to the user. Then one warm intro sentence that says what kind of day it was.',
    'UK English. Never use dashes. Reply with JSON only: {"intro": "...", "picks": [{"n": number, "why": "..."}]}',
  ].join(' ');
  const taste = IN.tasteNote();
  const raw = await haiku(system + (taste ? '\n\nWhat the user has told you about their taste:\n' + taste : ''), list.map((i, n) => `${n}| ${line(i)}`).join('\n'));
  const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  const picks = (j.picks || []).map(p => ({ i: list[Number(p.n)], why: String(p.why || '').trim() })).filter(p => p.i).slice(0, 5);
  if (!picks.length) throw new Error('no picks');
  return { intro: String(j.intro || '').trim(), picks };
}

export async function make() {
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  try {
    const since = Math.max(db.lastBriefAt || 0, now() - 36 * 3600_000);
    const list = IN.freshFeed(since).slice(0, MAX_ITEMS);
    db.lastBriefDay = new Date().toDateString();
    if (!list.length) { save(); return { ok: false, reason: 'empty' }; }
    let b; try { b = await choose(list); } catch { b = fallback(list); }
    const rest = list.length - b.picks.length;
    const message = [b.intro, '', ...b.picks.map(p => `- **${p.i.title || p.i.message.slice(0, 80)}** (${p.i.botName})${p.why ? `: ${p.why}` : ''}`),
      '', rest > 0 ? `${rest} more ${rest === 1 ? 'update is' : 'updates are'} in your Feed.` : ''].join('\n').trim();
    const main = db.settings.mainAgentId;
    const item = IN.add({ botId: main, section: 'done', title: 'Your daily brief', message, level: 'attention', feed: false });
    IN.markBriefed(list);
    db.lastBriefAt = now(); save();
    AT.pushAlert({ botId: main, botName: 'Brok', title: 'Your daily brief', message: b.intro || `${b.picks.length} things worth your time today.`, kind: 'info', level: 'attention' });
    return { ok: true, id: item.id, picks: b.picks.length, considered: list.length };
  } finally { busy = false; }
}

export function start() {
  const tick = () => {
    const d = new Date();
    if (d.getHours() >= BRIEF_HOUR && db.lastBriefDay !== d.toDateString()) make().catch(() => {});
    import('./ideas.mjs').then((I) => I.maybe()).catch(() => {});
  };
  setInterval(tick, 10 * 60_000);
  setTimeout(tick, 60_000);
}
