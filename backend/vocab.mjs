import fs from 'node:fs';
import path from 'node:path';
import { db, now } from './store.mjs';
import * as T from './transcript.mjs';
import * as TH from './threads.mjs';
import * as P from './platform.mjs';

const FILE = path.join(P.DATA, 'dictation.json');
const COMMON_FILES = ['/usr/share/dict/words', '/usr/share/dict/british-english', '/usr/share/dict/american-english'];
const MAX_TERMS = 90;
const MAX_LEARNED = 80;
const MAX_CHARS = 40;
const FRESH_MS = 5 * 60_000;
const MESSAGES_PER_BOT = 150;
const THIS_CHAT_WEIGHT = 4;
const SAVED_WEIGHT = 6;
const MIN_SCORE = 6;
const ORDINARY = new Set('UK US OK AI API URL PDF PNG JPG CSS HTML JSON MCP CLI UI IST AM PM Mon Tue Wed Thu Fri Sat Sun Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec January February March April May June July August September October November December Monday Tuesday Wednesday Thursday Friday Saturday Sunday GB MB KB TB PR PRs CEO README Downloads Startups Watchlist Library I\'m I\'ve I\'ll I\'d'.split(' '));

let common = null;
function isCommon(word) {
  if (!common) {
    const file = COMMON_FILES.find(f => fs.existsSync(f));
    common = new Set(file ? fs.readFileSync(file, 'utf8').split('\n').filter(w => w === w.toLowerCase()) : []);
  }
  const w = word.toLowerCase();
  return [w, w.replace(/'s$/, ''), w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ies$/, 'y'), w.replace(/e?d$/, ''), w.replace(/d$/, ''), w.replace(/ing$/, ''), w.replace(/ing$/, 'e')].some(x => common.has(x));
}

export function read() {
  try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return { ...d, words: d.words || [], snippets: d.snippets || {}, learned: d.learned || [] }; }
  catch { return { words: [], snippets: {}, learned: [] }; }
}

function canRewrite() {
  if (!fs.existsSync(FILE)) return true;
  try { JSON.parse(fs.readFileSync(FILE, 'utf8')); return true; } catch { return false; }
}

const isVersion = t => /\d\.\d|\.(com|md|json|js|mjs|ts|io|dev)$/i.test(t);
const valid = t => t.length > 1 && t.length <= MAX_CHARS && t.split(/\s+/).length <= 4 && !/[<>{}[\]\\]/.test(t);
const plain = t => String(t || '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ').replace(/https?:\S+/g, ' ').replace(/\S*[/\\_]\S*/g, ' ').replace(/[*#>|]/g, ' ');

function properNames(text) {
  const found = [];
  for (const line of plain(text).split(/\n+|(?<=[.!?:])\s+/)) {
    for (const m of line.matchAll(/@?[\p{L}][\p{L}\p{N}'’.-]*[\p{L}\p{N}]/gu)) {
      const word = m[0].replace(/['’]s$/, '');
      const handle = word.startsWith('@');
      const opensLine = !line.slice(0, m.index).trim();
      const capital = /\p{Lu}/u.test(word);
      if (isVersion(word)) continue;
      if (!handle && (!capital || ORDINARY.has(word) || isCommon(word))) continue;
      if (opensLine && !handle && !/^.\S*\p{Lu}/u.test(word)) continue;
      found.push(handle ? word.slice(1) : word);
    }
  }
  return found;
}

const cache = new Map();
export function terms(agentId = '') {
  const hit = cache.get(agentId);
  if (hit && now() - hit.at < FRESH_MS) return hit.list;
  const score = new Map(), small = new Map();
  const count = (text, weight) => {
    for (const w of plain(text).match(/(?<![\p{L}@.])\p{Ll}[\p{L}\p{N}-]+/gu) || []) small.set(w, (small.get(w) || 0) + weight);
    for (const t of properNames(text)) score.set(t, (score.get(t) || 0) + weight); };
  for (const m of db.memories ?? []) if (m.status !== 'proposed') count(m.text, SAVED_WEIGHT);
  for (const a of Object.values(db.agents)) { count(a.persona, SAVED_WEIGHT); count(TH.get(a.id)?.handover?.text, a.id === agentId ? SAVED_WEIGHT : 1); }
  for (const id of T.ids()) {
    const said = T.tail(id, MESSAGES_PER_BOT * 5).filter(r => r.kind === 'message' && r.body.content).slice(-MESSAGES_PER_BOT);
    for (const r of said) count(r.body.content, id === agentId || TH.botOf(id) === agentId ? THIS_CHAT_WEIGHT : 1);
  }
  const dict = read();
  const names = Object.values(db.agents).map(a => a.name);
  const ranked = [...score].filter(([t, s]) => s >= MIN_SCORE && (t === t.toLowerCase() || (small.get(t.toLowerCase()) || 0) < s / 3)).sort((a, b) => b[1] - a[1]).map(([t]) => t);
  const seen = new Set();
  const list = [...dict.words, ...dict.learned, ...names, ...ranked].map(t => String(t || '').trim())
    .filter(t => valid(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, MAX_TERMS);
  cache.set(agentId, { at: now(), list });
  return list;
}

const IS_PATH = /[/\\_@]|[\p{L}\p{N}]\.[\p{L}\p{N}]/u;
const calmWord = w => (/^\p{Lu}{2,}|\p{Ll}\p{Lu}/u.test(w) ? w : w.toLowerCase());
export function relax(text, keep = []) {
  const kept = keep.filter(k => k && String(text).includes(k));
  if (kept.length) return String(text).split(kept[0]).map(part => relax(part, kept.slice(1))).join(kept[0]);
  return String(text || '')
    .replace(/\S+/g, token => (IS_PATH.test(token) ? token : token.replace(/\p{Lu}[\p{L}\p{N}'’]*/gu, calmWord)))
    .replace(/(^|[^.])\.$/, '$1');
}

export function calmStart(text, before, names = []) {
  const midSentence = /[\p{L}\p{N},;)'"’-]\s*$/u.test(String(before || ''));
  const first = String(text || '').match(/^\p{Lu}\p{Ll}+/u)?.[0];
  return midSentence && first && isCommon(first) && !names.some(n => n.split(' ')[0] === first) ? text[0].toLowerCase() + text.slice(1) : text;
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const soundsClose = (a, b) => distance(a.toLowerCase(), b.toLowerCase()) <= Math.ceil(Math.max(a.length, b.length) * 0.6);

const sound = t => t.toLowerCase().replace(/[^a-z]/g, '').replace(/ph/g, 'f').replace(/ck|q|c/g, 'k').replace(/z/g, 's').replace(/(.)\1+/g, '$1').replace(/(?!^)[aeiouyhw]/g, '');
const MIN_SOUND = 2;
export function soundAlikes(text, list) {
  const words = String(text || '').split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
  const heard = new Set([...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)]);
  const known = new Set(list.map(t => t.toLowerCase()));
  const hints = [];
  for (const h of heard) {
    const ordinary = !h.includes(' ') && h === h.toLowerCase() && isCommon(h);
    if (ordinary || h.split(' ').some(w => known.has(w.toLowerCase()))) continue;
    const s = sound(h), short = s.length < MIN_SOUND && !h.includes(' ') && h.length > 2 && !isCommon(h); if (!s || (s.length < MIN_SOUND && !short)) continue;
    for (const t of list) {
      const near = short ? t.length <= 4 : soundsNear(h.replace(/\s/g, ''), t);
      if (near && sound(t) === s) hints.push(`${h} = ${t}`);
    }
  }
  return hints.slice(0, 12);
}
const soundsNear = (a, b) => distance(a.toLowerCase(), b.toLowerCase()) <= Math.max(1, Math.floor(Math.max(a.length, b.length) * 0.45));

export function corrections(heard, sent) {
  const words = t => String(t || '').split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
  const before = words(heard), after = words(sent);
  if (!before.length || Math.abs(before.length - after.length) > 3) return [];
  const had = new Set(before.map(w => w.toLowerCase())), has = new Set(after.map(w => w.toLowerCase()));
  const dropped = before.filter(w => !has.has(w.toLowerCase()));
  return after.filter((w, i) => w.length > 2 && !had.has(w.toLowerCase()) && !isCommon(w) && /\p{L}/u.test(w)
    && dropped.some(d => Math.abs(before.indexOf(d) - i) <= 2 && soundsClose(d, w)));
}

export function learn(heard, sent) {
  const found = corrections(heard, sent).filter(valid);
  if (!found.length || !canRewrite()) return [];
  const dict = read(), known = new Set([...dict.words, ...dict.learned].map(w => w.toLowerCase()));
  const fresh = found.filter(w => !known.has(w.toLowerCase()));
  if (!fresh.length) return [];
  dict.learned = [...dict.learned, ...fresh].slice(-MAX_LEARNED);
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(dict, null, 2));
  fs.renameSync(FILE + '.tmp', FILE);
  cache.clear();
  return fresh;
}
