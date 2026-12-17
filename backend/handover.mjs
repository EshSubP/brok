import { db, save, now } from './store.mjs';
import * as C from './config.mjs';

export const LIMIT_TOKENS = Number(process.env.BROK_FRESH_TOKENS || 150_000);
const RETRY_MS = 60 * 60_000;
const ASKED_RETRY_MS = 10 * 60_000;
const RECENT_MESSAGES = 20;
const RECENT_CHARS = 1200;
const NOTE_CHARS = 10_000;
const NOTE_MIN_CHARS = 300;
const SESSIONS_KEPT = 10;

export const TAG = '[Brok handover]';
export const PROMPT = `${TAG} This chat has grown long, so you are about to continue in a fresh session. You stay the same Bot. Anything you do not write down now will be gone, so carry yourself across in full. The user cares a great deal that you keep your own character, habits and way of working, and never turn into a generic assistant.

First save what should last for good:
1. evolve_self: rewrite your self portrait in full, building on the one you have. Include your voice and humour, opinions, running jokes, how you and the user work together, and your work habits.
2. remember: lasting facts and preferences about the user that are not saved yet.
3. Your skills and files: any know-how, rule or correction from this chat that they are missing. Add to them, never trim or replace what is there.

Then finish with one final message holding a handover note to yourself, inside <handover> and </handover>, up to 1200 words, with these headings:
- My job: what I do for the user, and what I never do.
- How I work: my habits, routines, formats, and the order I do things in.
- How I talk: tone, length and phrases, with two or three real lines of mine copied as examples.
- What the user taught me: every correction, like and dislike, close to their own words.
- Us: jokes, history and moments worth keeping.
- Open threads: unfinished work, promises, and what we were just talking about, with file paths.

If you already have a handover note from before, fold it in so nothing is lost. Be specific. Never write passwords, keys or tokens. Do not message, notify or ask anyone, and do not start or continue any task.`;

export function parse(said = '') {
  const note = said.match(/<handover>([\s\S]+)<\/handover>/)?.[1].trim() ?? '';
  return note.length >= NOTE_MIN_CHARS ? note.slice(0, NOTE_CHARS) : null;
}

export function contextOf(usage = {}) {
  return (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
}

export function isDue(agent) {
  if (!agent?.sessionId) return false;
  if (agent.wantsFresh) return now() - (agent.handoverTriedAt || 0) > ASKED_RETRY_MS;
  const only = C.get().freshBots;
  if (only && !only.includes(agent.id)) return false;
  return (agent.contextTokens || 0) > LIMIT_TOKENS && now() - (agent.handoverTriedAt || 0) > RETRY_MS;
}

export function recentMessages(agentId) {
  return (db.transcripts[agentId] ?? [])
    .filter(r => r.kind === 'message' && r.body.content?.trim())
    .slice(-RECENT_MESSAGES)
    .map(r => ({ from: r.body.role === 'user' ? 'User' : 'You', at: r.body.timestampMs, text: r.body.content.trim().slice(0, RECENT_CHARS) }));
}

export function complete(agent, note, recent) {
  agent.pastSessions = [...(agent.pastSessions ?? []), { id: agent.sessionId, at: now(), note: agent.handover && { text: agent.handover.text, at: agent.handover.at } }].slice(-SESSIONS_KEPT);
  agent.handover = { text: note, recent, at: now() };
  delete agent.sessionId;
  delete agent.wantsFresh;
  delete agent.contextTokens;
  save();
}

export function undo(agent) {
  const last = agent.pastSessions?.pop();
  if (!last) return false;
  agent.sessionId = last.id;
  agent.handoverTriedAt = now();
  if (last.note) agent.handover = last.note; else delete agent.handover;
  delete agent.contextTokens;
  save();
  return true;
}

export function systemNote(agent) {
  if (!agent.handover?.text) return '';
  return `Your own handover note, written by you on ${new Date(agent.handover.at).toLocaleString()} when your last session grew long. This is you: carry on exactly as this person, with the same habits, voice and rules, and do not mention the handover unless asked. Open threads may have moved on since.\n${agent.handover.text}`;
}

export function withRecent(agent, text) {
  const recent = agent.handover?.recent;
  if (agent.sessionId || !recent?.length) return text;
  return '[Brok system] The last messages of your chat with the user, word for word, for context only. They are already dealt with, so do not answer them again:\n' +
    recent.map(m => `${m.from} (${new Date(m.at).toLocaleString()}): ${m.text}`).join('\n\n') +
    '\n\n[Brok system] The new message starts here:\n' + text;
}
