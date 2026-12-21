import { db, save, now } from './store.mjs';
import * as MEM from './memory.mjs';
import * as IN from './inbox.mjs';
import { haiku } from './brain.mjs';
import { putCard, cleanCard } from './mac.mjs';

const IDEA_HOUR = 8;
const DAY = 86_400_000;
let busy = false;

const flat = (s, n) => String(s || '').replace(/^\[voice\]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, n);

function recentAsks() {
  return Object.values(db.transcripts || {})
    .flatMap((rows) => rows.filter((r) => r.kind === 'message' && r.body?.role === 'user' && !r.body.fromAgent && r.body.timestampMs > now() - 7 * DAY))
    .sort((a, b) => a.body.timestampMs - b.body.timestampMs)
    .map((r) => flat(r.body.content, 200)).filter(Boolean).slice(-40);
}

async function suggest() {
  const routines = Object.values(db.routines || {}).filter((r) => r.enabled !== false).map((r) => flat(r.name || r.prompt, 80));
  const feed = IN.freshFeed(now() - 2 * DAY).slice(0, 30).map((i) => `${i.botName}: ${flat(i.title || i.message, 140)}`);
  const context = [
    `What the user asked their assistant this week:\n${recentAsks().join('\n') || '(nothing yet)'}`,
    `What the assistant remembers about them:\n${MEM.confirmed().slice(-40).map((m) => flat(m.text, 160)).join('\n') || '(nothing yet)'}`,
    `Already running on a schedule, so do not suggest these:\n${routines.join('\n') || '(none)'}`,
    `Fresh updates from their Bots:\n${feed.join('\n') || '(none)'}`,
  ].join('\n\n');
  const system = [
    "You are Brok, the user's assistant on their Mac, with a team of Bots that can browse, research, write, and use the Mac.",
    'Suggest exactly 3 jobs you could do for them today, each something they would likely be glad to hand over, grounded in what they asked and care about. No generic advice, nothing already scheduled, nothing that sends, buys or deletes on its own.',
    'For each give a title of at most 8 words, and "ask": the exact request as the user would say it to you, in first person, one or two sentences.',
    'UK English. Never use dashes. Reply with JSON only: {"ideas": [{"title": "...", "ask": "..."}]}',
  ].join(' ');
  const raw = await haiku(system, context);
  const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  return (j.ideas || []).map((i) => ({ title: flat(i.title, 70), ask: flat(i.ask, 400) })).filter((i) => i.title && i.ask).slice(0, 3);
}

export async function make({ show = true } = {}) {
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  try {
    db.lastIdeasDay = new Date().toDateString(); save();
    const ideas = await suggest();
    if (!ideas.length) return { ok: false, reason: 'empty' };
    const main = db.settings.mainAgentId;
    IN.add({ botId: main, section: 'done', title: 'Ideas for today', message: ideas.map((i) => `- **${i.title}**: ${i.ask}`).join('\n'), level: 'info', feed: true });
    if (show) {
      const card = { title: 'Three things I could do today', items: ideas.map((i) => ({ text: i.title, do: { label: 'Do it', send: i.ask } })) };
      await putCard(cleanCard(card)).catch(() => {});
    }
    return { ok: true, ideas };
  } finally { busy = false; }
}

export function due() {
  const d = new Date();
  return d.getHours() >= IDEA_HOUR && db.lastIdeasDay !== d.toDateString() && recentAsks().length >= 3;
}

export const maybe = () => { if (due()) make().catch(() => {}); };
