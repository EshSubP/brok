import * as DG from './deepgram.mjs';
import * as C from './config.mjs';
import * as API from './apiagent.mjs';

export class NotEntitled extends Error { constructor() { super('Voice is off: add a Deepgram API key in Brok setup.'); this.connectCode = 'permission_denied'; } }

function plain(s) {
  return String(s || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~>|#]/g, '')
    .replace(/\n{2,}/g, '. ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .trim();
}

function longform(text) {
  const t = String(text || '');
  if (t.length > 500) return true;
  const listy = t.split('\n').filter((l) => /^\s*([-*+]|\d+\.)\s+/.test(l)).length;
  if (listy >= 3) return true;
  if (/^#{1,6}\s/m.test(t)) return true;
  return false;
}

const SUMMARY_SYS = `You turn a chat message into what to say OUT LOUD to the person listening. Give a short spoken summary of what you did or found: 1 to 3 sentences, first person, natural and conversational, British English. No markdown, no lists, no URLs, no reading things out item by item. If the message has long detail, you may end by noting the full version is in the chat. Reply with only the spoken line.`;

async function summarise(text) {
  try {
    const out = await API.complete(`${SUMMARY_SYS}\n\n---\n${text.slice(0, 6000)}\n---`);
    const s = plain(out).replace(/^["']|["']$/g, '').trim();
    if (s) return s.slice(0, 700);
  } catch {}
  const p = plain(text);
  const sentences = p.match(/[^.!?]+[.!?]+/g) || [p];
  let s = sentences.slice(0, 2).join(' ').trim().slice(0, 400);
  if (p.length > s.length + 60) s += ' The full details are in the chat.';
  return s;
}

export async function spoken(text) {
  const raw = String(text || '').trim();
  return plain(longform(raw) && C.apiReady() ? await summarise(raw) : raw);
}

export async function speak(text, voiceId) {
  if (!DG.enabled()) throw new NotEntitled();
  return DG.speak(plain(String(text || '').trim()), voiceId);
}

export async function read(text, voiceId) {
  if (!DG.enabled()) throw new NotEntitled();
  const raw = String(text || '').trim();
  if (!longform(raw) || !C.apiReady()) return DG.speak(raw, voiceId);
  const r = await DG.speak(await summarise(raw), voiceId);
  return { ...r, charStartMs: [], charEndMs: [] };
}
