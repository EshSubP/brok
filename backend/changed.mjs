// Judges a watch (watch.mjs) without any AI: what changed between two looks, and whether that is what the user asked to
// hear about. The conditions a watch can have, their limits and their words are all here.
const MONEY = /[£$€¥₹₩₺₽]|\b(USD|EUR|GBP|INR|JPY|CAD|AUD|CHF|SEK|NOK|DKK|PLN|Rs\.?)\b/i;
const NUM = /\d(?:[\d.,'’\u00a0\u202f ]{0,30}\d)?/;
export function numberIn(text) {
  const near = new RegExp(`(?:${MONEY.source})\\s*(${NUM.source})|(${NUM.source})\\s*(?:${MONEY.source})`, 'i').exec(text), hit = near ? near[0] : NUM.exec(text)?.[0];
  if (!hit) return null;
  let s = NUM.exec(hit)[0].replace(/[\s'’\u00a0\u202f]/g, '');
  const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replaceAll(',', '') : s.replaceAll('.', '').replace(',', '.');
  else if (comma >= 0) s = /^\d{1,3}(,\d{2,3})*,\d{3}$/.test(s) ? s.replaceAll(',', '') : s.replace(',', '.').replaceAll(',', '');
  else if (dot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s) && (/€|EUR/i.test(text) || s.split('.').length > 2)) s = s.replaceAll('.', '');
  const n = parseFloat(s); return Number.isFinite(n) ? n : null;
}
export const isMoney = t => MONEY.test(t) && numberIn(t) !== null;
export const shape = l => l.replace(/\d+/g, '#').toLowerCase();
const lines = (t, skip) => String(t).split('\n').filter(l => l && !skip.has(shape(l)));
export function differ(from, to, noisy = []) {
  const skip = new Set(noisy), a = lines(from, skip), b = lines(to, skip), had = new Set(a), has = new Set(b);
  return { gone: a.filter(l => !has.has(l)), added: b.filter(l => !had.has(l)) };
}
export function noise(a, b) { const d = differ(a, b); return [...new Set([...d.gone, ...d.added].map(shape))].slice(0, 200); }

export const NEEDS_VALUE = ['below', 'above', 'has', 'lacks'];
export const CONDS = ['any', 'big', 'lower', 'higher', 'below', 'above', 'has', 'lacks', 'new'];
const NUMBERS = ['lower', 'higher', 'below', 'above'];
// A condition as it is kept: { is } or { is, value }.
export function condition(is, value) {
  if (!CONDS.includes(is)) throw new Error('Unknown choice');
  if (!NEEDS_VALUE.includes(is)) return { is };
  if (NUMBERS.includes(is)) { const n = typeof value === 'number' ? value : numberIn(String(value ?? '')); if (!Number.isFinite(n)) throw new Error('Type a number, such as 900.'); return { is, value: n }; }
  const v = String(value ?? '').trim().slice(0, 200); if (!v) throw new Error('Type the words to look for.');
  return { is, value: v };
}
// Below, what is watched is { kind, part, text, list }: list says it is a list of things, such as a feed or an inbox.
// The same condition, or an error when it could never be met there.
export function suited(cond, { kind, text = '', list }) {
  if (kind === 'email' && cond.is !== 'new') throw new Error('A watch on email can only tell about new emails.');
  if (cond.is === 'new' && !list) throw new Error('There is no list there, so nothing new could be picked out.');
  if (NUMBERS.includes(cond.is) && numberIn(text) === null) throw new Error('There is no number there to compare. Choose the part that has it.');
  return cond;
}
// The conditions worth offering, the most likely first.
export function choicesFor({ kind, part, text = '', list }) {
  if (kind === 'email') return [{ is: 'new' }];
  if (list) return [{ is: 'new' }, { is: 'any' }];
  if (!part) return [{ is: 'any' }, { is: 'big' }];
  const n = numberIn(text);
  if (n !== null && (isMoney(text) || /^\D{0,12}[\d.,]+\D{0,24}$/.test(text))) {
    const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, Math.abs(n)))) - 1), under = Math.max(0, Math.floor(n * .92 / step) * step);
    return [{ is: 'lower' }, ...(under && under < n ? [{ is: 'below', value: under }] : []), { is: 'higher' }, { is: 'any' }];
  }
  return [{ is: 'any' }, ...(text && text.length <= 60 ? [{ is: 'lacks', value: text }] : [])];
}
const amount = (v, like) => { const sign = /[£$€¥₹₩₺₽]/.exec(like)?.[0]; return sign ? `${sign}${Number(v).toLocaleString('en-GB')}` : String(v); };
export function sayCondition(c, { kind, text = '' }) {
  const cash = isMoney(text), said = `“${String(c.value).slice(0, 40)}”`;
  return { any: 'It changes at all', big: 'Something big changes', lower: cash ? 'It gets cheaper' : 'It goes down', higher: cash ? 'It gets dearer' : 'It goes up', below: `It is under ${amount(c.value, text)}`, above: `It is over ${amount(c.value, text)}`,
    has: `It says ${said}`, lacks: `It no longer says ${said}`, new: kind === 'email' ? 'A new email arrives' : 'Something new appears' }[c.is];
}

const holds = (cond, text) => {
  const n = numberIn(text), v = String(cond.value ?? '').toLowerCase(), low = text.toLowerCase();
  return cond.is === 'below' ? n !== null && n < Number(cond.value) : cond.is === 'above' ? n !== null && n > Number(cond.value) : cond.is === 'has' ? low.includes(v) : cond.is === 'lacks' ? !low.includes(v) : false;
};
export function judge({ cond, seen, noisy }, now) {
  if (now.items && (cond.is === 'new' || !seen.text)) {
    const known = new Set(seen.keys || []), fresh = now.items.filter(i => !known.has(i.key));
    return { moved: fresh.length > 0, tell: fresh.length > 0, added: fresh.map(i => i.text), gone: [], met: false };
  }
  const d = differ(seen.text || '', now.text, noisy), moved = d.gone.length + d.added.length > 0;
  if (NEEDS_VALUE.includes(cond.is)) { const met = holds(cond, now.text), tell = met && !seen.met; return { ...d, moved: moved || tell, met, tell, blind: NUMBERS.includes(cond.is) && numberIn(now.text) === null }; }
  if (['lower', 'higher'].includes(cond.is)) { const a = numberIn(seen.text || ''), b = numberIn(now.text); return { ...d, moved, met: false, blind: b === null, tell: a !== null && b !== null && (cond.is === 'lower' ? b < a : b > a) }; }
  if (cond.is === 'big') { const size = [...d.gone, ...d.added].join('').length; return { ...d, moved, met: false, tell: moved && size >= 120 }; }
  return { ...d, moved, met: false, tell: moved };
}
export const starts = (cond, text) => (NEEDS_VALUE.includes(cond.is) ? holds(cond, text) : false);

const KEY = ['identifier', 'id', 'url', 'key', 'uuid', 'number'], LABEL = ['title', 'name', 'subject', 'summary', 'identifier', 'text', 'description'];
const pick = (o, names) => { for (const n of names) { const v = o[n]; if (typeof v === 'string' && v.trim() || typeof v === 'number') return String(v); if (v && typeof v === 'object' && typeof v.name === 'string') return v.name; } return ''; };
export function itemsIn(value) {
  let v = value;
  if (typeof v === 'string') { const s = v.trim(); if (!/^[[{]/.test(s)) return null; try { v = JSON.parse(s); } catch { return null; } }
  let best = null, left = 4000;
  const walk = (x, deep) => {
    if (!x || typeof x !== 'object' || deep > 6 || left-- < 0) return;
    if (Array.isArray(x)) {
      const objs = x.filter(o => o && typeof o === 'object' && !Array.isArray(o)), named = objs.filter(o => pick(o, KEY));
      if (x.length && named.length >= x.length * .8 && (!best || deep < best.deep)) best = { deep, list: named };
      if (!x.length && deep <= 2 && !best) best = { deep: 9, list: [] };
    }
    for (const y of Object.values(x)) walk(y, deep + 1);
  };
  walk(v, 0);
  return best && best.list.slice(0, 500).map(o => ({ key: pick(o, KEY), text: pick(o, LABEL).replace(/\s+/g, ' ').slice(0, 200) }));
}
