// The card a Bot describes and Brok draws in the chat (show_widget): what it may hold, how much of it, and how it reads
// as plain text. shown.js draws it. A card is { title, caption, parts }, and each part has one key, its kind.
import './bridge.js';

export const LIMITS = { card: 32_000, title: 80, caption: 200, parts: 12, text: 4000, rows: 30, label: 80, value: 300, columns: 8, cell: 200, badge: 40, buttons: 6, button: 40, send: 600, alt: 200, picture: 3_000_000, pictures: 3, plain: 6000 };
export const TONES = ['plain', 'good', 'warn', 'bad'];
const PICTURE = /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i;

const oneLine = v => String(v ?? '').replace(/\s+/g, ' ').trim();
export const clip = (v, n = 120) => oneLine(v).slice(0, n);
const str = description => ({ type: 'string', description });
const listOf = (items, description) => ({ type: 'array', items, ...(description ? { description } : {}) });
const shape = (required, properties, description) => ({ type: 'object', required, properties, ...(description ? { description } : {}) });
export const tableShape = (columns, rows) => shape(['columns', 'rows'], { columns: listOf({ type: 'string' }), rows: listOf(listOf({ type: 'string' })) }, `Up to ${columns} columns and ${rows} rows`);

// ---- checking -----------------------------------------------------------------
// Every fault is thrown in words the Bot can act on, naming the place it is in.
const fail = (where, what) => { throw new Error(`${where}: ${what}`); };
function object(v, where, known) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(where, `must be an object with ${known.join(', ')}.`);
  const odd = Object.keys(v).find(k => !known.includes(k));
  if (odd) fail(where, `"${odd.slice(0, 40)}" is not known here. Use only ${known.join(', ')}.`);
  return v;
}
function list(v, where, max, what) {
  if (!Array.isArray(v) || !v.length) fail(where, `must be a list with at least one of the ${what}.`);
  if (v.length > max) fail(where, `at most ${max} ${what}, this has ${v.length}.`);
  return v;
}
function words(v, where, max, { needed = true, lines = false } = {}) {
  if (v != null && !['string', 'number', 'boolean'].includes(typeof v)) fail(where, 'must be text.');
  const s = lines ? String(v ?? '').trim() : oneLine(v);
  if (!s && needed) fail(where, 'is missing.');
  if (s.length > max) fail(where, `at most ${max} characters, this has ${s.length}.`);
  return s;
}
// { [key]: words } when there are any, for a field that may be left out.
const maybe = (key, v, where, max) => { const s = words(v, `${where}.${key}`, max, { needed: false }); return s ? { [key]: s } : {}; };

// ---- the kinds of part ----------------------------------------------------------
const KINDS = {
  text: {
    schema: str('A few lines of Markdown'),
    clean(v, at) {
      const s = words(v, at, LIMITS.text, { lines: true });
      if (/!\[[^\]]*\]\(/.test(s)) fail(at, 'pictures go in an image part, not in Markdown.');
      return s;
    },
    plain: v => v,
  },
  rows: {
    schema: listOf(shape(['label', 'value'], { label: str(''), value: str(''), was: str('Optional: the old value, when this one has changed') }), `Label and value pairs, up to ${LIMITS.rows}`),
    clean: (v, at) => list(v, at, LIMITS.rows, 'rows').map((r, i) => {
      const here = `${at}[${i}]`, { label, value, was } = object(r, here, ['label', 'value', 'was']);
      return { label: words(label, `${here}.label`, LIMITS.label), value: words(value, `${here}.value`, LIMITS.value), ...maybe('was', was, here, LIMITS.value) };
    }),
    plain: v => v.map(r => `${r.label}: ${r.value}${r.was ? ` (was ${r.was})` : ''}`).join('\n'),
  },
  table: {
    schema: tableShape(LIMITS.columns, LIMITS.rows),
    clean(v, at) {
      const t = object(v, at, ['columns', 'rows']);
      const columns = list(t.columns, `${at}.columns`, LIMITS.columns, 'columns').map((c, i) => words(c, `${at}.columns[${i}]`, LIMITS.label, { needed: false }));
      const rows = list(t.rows, `${at}.rows`, LIMITS.rows, 'rows').map((r, y) => {
        const here = `${at}.rows[${y}]`;
        if (list(r, here, LIMITS.columns, 'cells').length > columns.length) fail(here, `has ${r.length} cells for ${columns.length} columns.`);
        return columns.map((_, x) => words(r[x], `${here}[${x}]`, LIMITS.cell, { needed: false }));
      });
      return { columns, rows };
    },
    plain: v => [v.columns, ...v.rows].map(r => r.join(' | ')).join('\n'),
  },
  badge: {
    schema: shape(['label'], { label: str('One to three words'), tone: { type: 'string', enum: TONES } }, 'A small coloured label, for a status'),
    clean(v, at) {
      const { label, tone = 'plain' } = object(v, at, ['label', 'tone']);
      if (!TONES.includes(tone)) fail(`${at}.tone`, `must be one of ${TONES.join(', ')}.`);
      return { label: words(label, `${at}.label`, LIMITS.badge), tone };
    },
    plain: v => `[${v.label}]`,
  },
  progress: {
    schema: shape(['percent'], { percent: { type: 'number', description: '0 to 100' }, label: str('Optional: what is under way') }, 'A progress bar'),
    clean(v, at) {
      const { percent, label } = object(v, at, ['percent', 'label']), n = Number(percent);
      if (percent == null || percent === '' || !(n >= 0 && n <= 100)) fail(`${at}.percent`, 'must be a number from 0 to 100.');
      return { percent: Math.round(n), ...maybe('label', label, at, LIMITS.label) };
    },
    plain: v => `${v.label ? `${v.label}: ` : ''}${v.percent}%`,
  },
  image: {
    schema: shape(['src', 'alt'], { src: str('Path of an image file on this computer, or a data: URL. Not a web address'), alt: str('What it shows') }),
    clean(v, at, { picture }) {
      const { src, alt } = object(v, at, ['src', 'alt']), given = String(src ?? '').trim();
      if (!given) fail(`${at}.src`, 'is missing.');
      if (/^https?:/i.test(given)) fail(`${at}.src`, 'pictures are not loaded from the web. Save the picture to a file and give its path.');
      const url = /^data:/i.test(given) ? given : picture(given);
      if (!PICTURE.test(url)) fail(`${at}.src`, 'must be a PNG, JPEG, GIF, WebP or SVG picture.');
      if (url.length > LIMITS.picture) fail(`${at}.src`, 'the picture is too large. Make it smaller first.');
      return { src: url, alt: words(alt, `${at}.alt`, LIMITS.alt) };
    },
    plain: v => `[picture: ${v.alt}]`,
  },
  buttons: {
    schema: listOf(shape(['label'], { label: str('One to three words'), send: str('What the user says to you by pressing it, in the first person. Leave out to send the label'), open: str('Instead of send: a web link to open') }), `Up to ${LIMITS.buttons}. A press arrives as the user's next message`),
    clean: (v, at) => list(v, at, LIMITS.buttons, 'buttons').map((b, i) => {
      const here = `${at}[${i}]`, { label, send, open } = object(b, here, ['label', 'send', 'open']), name = words(label, `${here}.label`, LIMITS.button);
      if (send && open) fail(here, 'give send or open, not both.');
      if (!open) return { label: name, send: words(send, `${here}.send`, LIMITS.send, { needed: false, lines: true }) || name };
      return { label: name, open: BrokBridge.webLink(open) ?? fail(`${here}.open`, 'must be a web link starting with http:// or https://.') };
    }),
    plain: v => `Buttons: ${v.map(b => b.label).join(', ')}`,
  },
};
export const kinds = Object.keys(KINDS);
const kindOf = part => kinds.find(k => Object.hasOwn(part, k));

export const SCHEMA = {
  title: str('A few words'), caption: str('Optional line under the title'),
  parts: listOf({ type: 'object', properties: Object.fromEntries(kinds.map(k => [k, KINDS[k].schema])) }, `What the card holds, top to bottom, up to ${LIMITS.parts}. Each part has exactly one key, its kind, for example {"rows":[{"label":"Total","value":"£42"}]}`),
};

function cleanPart(part, at, can) {
  const kind = kindOf(object(part, at, kinds));
  if (Object.keys(part).length !== 1) fail(at, `must have exactly one of ${kinds.join(', ')}.`);
  return { [kind]: KINDS[kind].clean(part[kind], `${at}.${kind}`, can) };
}
// The card as it is kept and drawn, or an error that says what to change. picture turns a file path into a data: URL.
export function cleanCard(x, can = { picture: () => '' }) {
  const { title, caption, parts } = object(x, 'card', ['title', 'caption', 'parts']);
  const card = { title: words(title, 'title', LIMITS.title), ...maybe('caption', caption, 'card', LIMITS.caption),
    parts: list(parts, 'parts', LIMITS.parts, 'parts').map((p, i) => cleanPart(p, `parts[${i}]`, can)) };
  if (card.parts.filter(p => p.image).length > LIMITS.pictures) fail('parts', `at most ${LIMITS.pictures} pictures.`);
  const size = JSON.stringify(card, (k, v) => k === 'src' ? '' : v).length;
  if (size > LIMITS.card) fail('card', `at most ${LIMITS.card} characters in all, this has ${size}. Show less, or use show_html.`);
  return card;
}
export function plainCard({ title, caption, parts }) {
  const said = parts.map(p => { const k = kindOf(p); return KINDS[k].plain(p[k]); });
  return [[title, caption].filter(Boolean).join('\n'), ...said].join('\n\n').slice(0, LIMITS.plain);
}
