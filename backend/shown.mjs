// What a Bot shows in the chat: a card Brok draws (cards.mjs) or a page the Bot wrote (pages.mjs). Each is one row, kept
// with the plain text it reads as and who made it (by), and only that Bot can replace it. Brok makes cards of its own
// with noticeCard, from the same parts: they are marked as Brok's, and no Bot can make or replace one.
import fs from 'node:fs';
import path from 'node:path';
import { rid } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as F from './files.mjs';
import * as CARD from './cards.mjs';
import * as PAGE from './pages.mjs';
import { WORK } from './skills.mjs';

const homeOf = agentId => path.join(WORK, agentId);

// The Bot's own card or page with this id, in the chat it is working in.
function own(agentId, type, id) {
  const row = T.find(TH.here(agentId), String(id)), m = row?.body.message;
  if (m?.type !== type || m.by !== agentId) throw new Error(`id: you have no ${type} with that id in this chat. Leave id out to show a new one.`);
  return row;
}
function put(chat, by, type, what, text, was) {
  const message = { type, [type]: what, text, by, rev: (was?.body.message.rev ?? 0) + 1 };
  return was ? T.update(was.chat, was, { message }) : T.append(chat, { id: rid(`${type}_`), kind: 'send-message', message });
}
const told = (type, row) => `The ${type} is in the chat, where the user sees it. Its id is ${row.entryId}; call this again with that id to replace it. Do not repeat what it says in your reply.`;

function picture(agentId, file) {
  const real = F.readable(file, homeOf(agentId));
  if (!/\.(png|jpe?g|gif|webp|heic|tiff?)$/i.test(real)) throw new Error('image: that file is not a picture.');
  return F.inlineImage(real);
}
function pageFile(agentId, file) {
  const real = F.readable(file, homeOf(agentId));
  if (!F.isInside(real, homeOf(agentId))) throw new Error('path: the page has to be in your own folder.');
  if (!/\.html?$/i.test(real)) throw new Error('path: only .html files can be shown.');
  if (fs.statSync(real).size > PAGE.LIMITS.html) throw new Error(`path: at most ${PAGE.LIMITS.html / 1024} KB. Make the page smaller.`);
  return fs.readFileSync(real, 'utf8');
}

export function showCard(agentId, { id, ...x }) {
  const was = id ? own(agentId, 'card', id) : null;
  const card = CARD.cleanCard(x, { picture: file => picture(agentId, file) });
  return put(TH.here(agentId), agentId, 'card', card, CARD.plainCard(card), was);
}
export function noticeCard(chat, x) {
  const card = CARD.cleanCard(x);
  return put(chat, T.BROK, 'card', card, CARD.plainCard(card));
}
export function showPage(agentId, { id, html, path: file, title, height }) {
  if (html && file) throw new Error('Give html or path, not both.');
  const was = id ? own(agentId, 'page', id) : null;
  const page = PAGE.cleanPage({ html: file ? pageFile(agentId, file) : html, title, height });
  return put(TH.here(agentId), agentId, 'page', page, PAGE.plainPage(page), was);
}
// The page in a chat row, or null when there is none under that id.
export function pageOf(entryId) {
  const m = T.entry(String(entryId || ''))?.body.message;
  return m?.type === 'page' ? m.page : null;
}

const str = description => ({ type: 'string', description });
const { least, usual, most } = PAGE.LIMITS.height;
export const TOOLS = [
  { name: 'show_widget', description: "Show a small card in the chat, drawn by Brok from what you describe. Use it when a few facts are easier to look at than to read: a summary, label and value rows, a table, a status with progress, a few buttons. For anything richer (a diagram, an itinerary, a calculator) use show_html. It asks nothing and does not wait: when you need an answer use ask_user, or ask_form for several fields. A pressed button arrives as the user's next message. Call it again with its id to update it in place. Plain short words, no secrets.",
    inputSchema: { type: 'object', required: ['title', 'parts'], properties: { id: str('Only to replace a card you showed in this chat'), ...CARD.SCHEMA } },
    run: (a, x) => told('card', showCard(a, x)) },
  { name: 'show_html', description: "Show a page you write yourself in the chat, in a sealed frame. Use it for what show_widget cannot draw: a diagram, a chart, an itinerary, a small calculator or tool. Everything must be in the page: inline style and script work, but nothing loads from the internet, so no libraries, web fonts, frames or fetch, and pictures only as data: URLs. Nothing is saved between visits. Short markup already matches the chat: class card, row (two children: label and value), badge (good, warn, bad), btn, soft and num, plain table, h2, input, and the colours var(--text), --t66 (softer), --line, --raise, --blue, --green, --amber, --red on a dark background. In the page, brok.send(text) puts text in the user's message box for them to send and brok.open(url) opens a web link; both work only right after a click. Call it again with its id to replace it. No secrets in it.",
    inputSchema: { type: 'object', required: ['title'], properties: { id: str('Only to replace a page you showed in this chat'), title: str('A few words, shown above the page'), html: str('A fragment or a whole document'), path: str('Instead of html: an .html file in your own folder'), height: { type: 'number', description: `Height in pixels, ${least} to ${most}, usually ${usual}. Taller pages scroll` } } },
    run: (a, x) => told('page', showPage(a, x)) },
];
