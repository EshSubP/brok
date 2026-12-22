(() => {
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pointer = document.getElementById('pointer');
let pointerTimer = null;
window.mascot.onPointer((p) => {
  clearTimeout(pointerTimer);
  if (!p) { pointer.dataset.on = '0'; return; }
  const arriving = pointer.dataset.on !== '1';
  pointer.classList.toggle('still', arriving);
  pointer.style.transitionDuration = p.glide && !arriving ? `${p.glide}ms, 150ms` : '';
  pointer.style.transform = `translate(${p.x}px, ${p.y}px)`;
  pointer.querySelector('.tag').textContent = p.hold ? p.label : '';
  pointer.dataset.on = '1';
  pointerTimer = setTimeout(() => { pointer.dataset.on = '0'; }, p.hold ? 7000 : 4000);
});

const marksLayer = document.getElementById('marks'), marksSvg = marksLayer.querySelector('svg'), notesLayer = document.getElementById('notes');
const MARKS_LAST_MS = 30000, PAD = 6;
let marksTimer = null;
const wob = (n = 2.2) => (Math.random() - 0.5) * n;
const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

function boxPath({ x, y, w, h }) {
  const l = x - PAD, t = y - PAD, r = x + w + PAD, b = y + h + PAD, c = Math.min(14, (b - t) / 3);
  return `M${l + c + wob()} ${t + wob()} L${r - c + wob()} ${t + wob()} Q${r} ${t} ${r + wob()} ${t + c} L${r + wob()} ${b - c} Q${r} ${b} ${r - c} ${b + wob()} L${l + c} ${b + wob()} Q${l} ${b} ${l + wob()} ${b - c} L${l + wob()} ${t + c} Q${l} ${t} ${l + c + 8} ${t + wob(4)}`;
}
function underPath({ x, y, w, h }) {
  const b = y + h + 4;
  return `M${x - 2} ${b + wob()} Q${x + w / 2} ${b + 3 + wob(3)} ${x + w + 2} ${b - 1 + wob()}`;
}
function arrowPath({ x, y, w, h }) {
  const fromLeft = x > 160, fromBelow = y < 120, sx = fromLeft ? x - 110 : x + w + 110, sy = fromBelow ? y + h + 70 : y - 70;
  const ex = fromLeft ? x - 6 : x + w + 6, ey = y + h / 2;
  const mx = (sx + ex) / 2 + (fromLeft ? -10 : 10), my = fromBelow ? Math.max(sy, ey) + 18 : Math.min(sy, ey) - 18;
  const ang = Math.atan2(ey - my, ex - mx), k = 13;
  const head = (d) => `M${ex} ${ey} L${ex - k * Math.cos(ang + d)} ${ey - k * Math.sin(ang + d)}`;
  return { body: `M${sx} ${sy} Q${mx} ${my} ${ex} ${ey}`, head: `${head(0.5)} ${head(-0.5)}`, start: { x: sx, y: sy } };
}

function inkLine(d) {
  const path = svgEl('path', { d, class: 'ink' });
  marksSvg.append(path);
  const len = Math.ceil(path.getTotalLength());
  path.style.strokeDasharray = len;
  path.style.setProperty('--len', len);
  return path;
}

function noteAt(text, left, top, from = 'top left', above = null) {
  const n = document.createElement('div');
  n.className = 'note';
  n.textContent = text;
  n.style.setProperty('--from', from);
  notesLayer.append(n);
  const r = n.getBoundingClientRect();
  n.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, left)) + 'px';
  const fits = top + r.height + 8 <= innerHeight;
  if (!fits && above !== null) n.style.setProperty('--from', 'bottom left');
  n.style.top = Math.max(8, fits || above === null ? Math.min(innerHeight - r.height - 8, top) : above - r.height) + 'px';
}

const INKS = {
  pink: ['#FF2D96', '#d0207c', 'rgba(255,45,150,.2)', '#fff'],
  yellow: ['#FFC21A', '#FFC21A', 'rgba(255,194,26,.28)', '#1a1200'],
  green: ['#2FD27A', '#15803d', 'rgba(47,210,122,.22)', '#fff'],
  blue: ['#3B9BFF', '#1d5fd1', 'rgba(59,155,255,.22)', '#fff'],
  red: ['#FF4545', '#c81e1e', 'rgba(255,69,69,.22)', '#fff'],
  orange: ['#FF8A1F', '#c25a00', 'rgba(255,138,31,.24)', '#fff'],
  purple: ['#B26BFF', '#7e22ce', 'rgba(178,107,255,.24)', '#fff'],
};
function tint(el, color) {
  const c = INKS[color];
  if (!c || color === 'pink') return el;
  el.style.setProperty('--ink', c[0]); el.style.setProperty('--paper', c[1]); el.style.setProperty('--wash', c[2]); el.style.setProperty('--on', c[3]);
  return el;
}
function drawMark(m) {
  const before = new Set([...marksSvg.children, ...notesLayer.children]);
  paintMark(m);
  for (const el of [...marksSvg.children, ...notesLayer.children]) if (!before.has(el)) tint(el, m.color);
}
function paintMark(m) {
  if (m.kind === 'highlight') marksSvg.append(svgEl('rect', { x: m.x - 3, y: m.y - 2, width: m.w + 6, height: m.h + 4, rx: 5, class: 'glow' }));
  if (m.kind === 'box') inkLine(boxPath(m));
  if (m.kind === 'underline') inkLine(underPath(m));
  if (m.kind === 'ring') marksSvg.append(svgEl('rect', { x: m.x - PAD, y: m.y - PAD, width: m.w + PAD * 2, height: m.h + PAD * 2, rx: 10, class: 'ring' }));
  if (m.kind === 'arrow') {
    const a = arrowPath(m);
    inkLine(a.body); inkLine(a.head);
    if (m.text) noteAt(m.text, a.start.x - 40, m.y < 120 ? a.start.y + 8 : a.start.y - 36, m.y < 120 ? 'top center' : 'bottom center');
    return;
  }
  if (m.text) noteAt(m.text, m.x, m.y + m.h + PAD + 8, 'top left', m.y - PAD - 8);
}

const shift = { x: 0, y: 0 };
function placeLayers() { const t = shift.x || shift.y ? `translate(${shift.x}px, ${shift.y}px)` : ''; marksSvg.style.transform = t; notesLayer.style.transform = t; }
window.mascot.onMarksShift?.((d) => { shift.x += d.dx; shift.y += d.dy; placeLayers(); });
function clearMarks() { marksSvg.replaceChildren(); notesLayer.replaceChildren(); shift.x = 0; shift.y = 0; placeLayers(); }
function fadeMarks() {
  marksLayer.dataset.on = '0'; notesLayer.dataset.on = '0';
  marksTimer = setTimeout(clearMarks, 450);
}
const glowEl = Object.assign(document.createElement('div'), { id: 'glow' });
glowEl.setAttribute('aria-hidden', 'true');
document.body.append(glowEl);
window.mascot.onGlow?.((on) => { glowEl.dataset.on = on ? '1' : '0'; });
let picked = null;
window.mascot.onSelection?.((b) => {
  const old = picked; picked = null;
  if (old) { old.classList.add('gone'); setTimeout(() => old.remove(), 260); }
  if (!b) return;
  const el = document.createElement('div');
  el.className = 'pickglow' + (b.done ? ' done' : ''); el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `left:${b.x - 5}px;top:${b.y - 4}px;width:${b.w + 10}px;height:${b.h + 8}px`;
  el.innerHTML = '<i></i>';
  document.body.append(el);
  if (b.done) setTimeout(() => el.remove(), 900); else picked = el;
});
window.mascot.onMarks((m) => {
  clearTimeout(marksTimer);
  if (!m || m.clear) { fadeMarks(); return; }
  if (m.replace) clearMarks();
  if (shift.x || shift.y) { for (const k of m.add || []) { k.x -= shift.x; k.y -= shift.y; } }
  for (const mark of m.add || []) drawMark(mark);
  marksLayer.dataset.on = '1'; notesLayer.dataset.on = '1';
  marksTimer = setTimeout(fadeMarks, m.forMs || MARKS_LAST_MS);
});

let card = null, onChange = () => {}, talk = () => {};
const CHECK = '<svg width="9" height="9" viewBox="0 0 9 9"><path d="M1.5 4.8l2 2 4-5" stroke="#000" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';
function cardMarkdown(c) {
  const out = [`# ${c.title}`];
  if (c.takeaway) out.push(`**${c.takeaway}**`);
  if (c.text) out.push(c.text);
  if (c.metrics) out.push(c.metrics.map((m) => `- **${m.label}:** ${m.value}${m.note ? ` (${m.note})` : ''}`).join('\n'));
  if (c.items) out.push(c.items.map((i) => (i.done === undefined ? '- ' : i.done ? '- [x] ' : '- [ ] ') + i.text).join('\n'));
  if (c.bars) out.push(c.bars.map((b) => `- ${b.label}: ${b.value}${c.unit ? ' ' + c.unit : ''}`).join('\n'));
  if (c.table) {
    const row = (r) => '| ' + r.map((v) => String(v).replace(/\|/g, '\\|')).join(' | ') + ' |';
    out.push([row(c.table.columns), row(c.table.columns.map(() => '---')), ...sortedRows(c.table, c.sort).map(row)].join('\n'));
  }
  return out.join('\n\n') + '\n';
}
function cardCsv(t) {
  const cell = (raw) => { const s = String(raw), v = /^[=+\-@\t\r]/.test(s) && !/^[-+]?\d[\d,.]*%?$/.test(s) ? `'${s}` : s; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  return [t.columns, ...t.rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
const unitOf = (c, n) => { const v = Math.abs(n).toLocaleString('en-GB'), sign = n < 0 ? '\u2212' : ''; return c.unit && /^[£$€¥]$/.test(c.unit) ? sign + c.unit + v : sign + v + (c.unit ? ' ' + c.unit : ''); };
const numberOf = (v) => { const n = parseFloat(String(v).replace(/[£$€¥,%\s]/g, '').replace('\u2212', '-')); return Number.isFinite(n) ? n : null; };
function sortedRows(t, sort) {
  if (!sort) return t.rows;
  const { col, dir } = sort, nums = t.rows.every((r) => numberOf(r[col]) !== null || r[col] === '');
  return [...t.rows].sort((a, b) => dir * (nums ? (numberOf(a[col]) ?? -Infinity) - (numberOf(b[col]) ?? -Infinity) : String(a[col]).localeCompare(String(b[col]), 'en-GB', { numeric: true })));
}
const bodyRows = (c) => sortedRows(c.table, c.sort).map((r) => `<tr>${r.map((v) => `<td title="${esc(v)}">${esc(v)}</td>`).join('')}</tr>`).join('');
const headCells = (c) => c.table.columns.map((h, i) => { const on = c.sort?.col === i, dir = on ? (c.sort.dir > 0 ? 'ascending' : 'descending') : 'none'; return `<th aria-sort="${dir}"><button data-card="sort" data-i="${i}">${esc(h)}<i aria-hidden="true">${on ? (c.sort.dir > 0 ? '\u2191' : '\u2193') : ''}</i></button></th>`; }).join('');
const ICON = {
  arrow: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5h6M5.5 2.5 8 5 5.5 7.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5.3 4.1 7.4 8 2.8" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><rect x="4" y="4" width="7.5" height="7.5" rx="2" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M8.5 2.2A1.6 1.6 0 0 0 7 1.5H3.2A1.7 1.7 0 0 0 1.5 3.2V7a1.6 1.6 0 0 0 .7 1.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>',
  save: '<svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><path d="M6.5 1.8v6.6M3.8 5.8l2.7 2.7 2.7-2.7M2 10.8h9" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  mic: '<svg width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><rect x="3.3" y="1" width="4.4" height="7" rx="2.2" fill="currentColor"/><path d="M1.5 6.3a4 4 0 0 0 8 0M5.5 10.4V12" stroke="currentColor" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>',
};
function itemRow(i, n) {
  const doList = !!i.do;
  const lead = i.done !== undefined
    ? `<button class="sd ${i.done ? 'on' : ''}" data-card="tick" data-i="${n}" role="checkbox" aria-checked="${i.done}" aria-label="${esc(i.text)}">${CHECK}</button>`
    : doList ? `<span class="num ${i.sent ? 'on' : ''}">${i.sent ? ICON.check : n + 1}</span>` : '<span class="bl"></span>';
  const go = doList ? `<button class="go${i.sent ? ' sent' : ''}" data-card="do" data-i="${n}" ${i.sent ? 'disabled' : ''}>${i.sent ? 'On it' : `${esc(i.do.label)}${ICON.arrow}`}</button>` : '';
  return `<li class="${i.done ? 'done' : ''}${doList ? ' pick' : ''}${i.sent ? ' sent' : ''}${i.isNew ? ' new' : ''}">${lead}<span class="itx">${esc(i.text)}</span>${go}</li>`;
}
function metaOf(c) {
  const items = c.items || [], ticks = items.filter((i) => i.done !== undefined);
  const what = ticks.length ? `${ticks.filter((i) => i.done).length} of ${ticks.length} done` : items.some((i) => i.do) ? `${items.length} to pick from` : '';
  const when = c.at ? new Date(c.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
  return [what, when && `from ${when}`].filter(Boolean).join(' · ');
}
function cardHtml() {
  const c = card;
  if (!c) return '';
  const parts = [];
  if (c.takeaway) parts.push(`<div class="tk">${esc(c.takeaway)}</div>`);
  if (c.metrics) parts.push(`<div class="mt">${c.metrics.map((m) => `<div title="${esc([m.label, m.value, m.note].filter(Boolean).join('\n'))}"><span>${esc(m.label)}</span><b>${esc(m.value)}</b>${m.note ? `<em>${esc(m.note)}</em>` : ''}</div>`).join('')}</div>`);
  if (c.text) parts.push(`<div class="tx">${esc(c.text)}</div>`);
  if (c.items) parts.push(`<ul class="it">${c.items.map(itemRow).join('')}</ul>`);
  if (c.bars) {
    const top = Math.max(...c.bars.map((b) => Math.abs(b.value)), 1e-9);
    parts.push(`<div class="br">${c.bars.map((b) => `<div><span title="${esc(b.label)}">${esc(b.label)}</span><i><u style="width:${Math.max(2, Math.abs(b.value) / top * 100).toFixed(1)}%"></u></i><b>${esc(unitOf(c, b.value))}</b></div>`).join('')}</div>`);
  }
  if (c.table) parts.push(`<div class="tb"><table><thead><tr>${headCells(c)}</tr></thead><tbody>${bodyRows(c)}</tbody></table></div>`);
  const acts = (c.actions || []).map((a, n) => `<button class="btn${n ? '' : ' pri'}" data-card="act" data-i="${n}" ${c.sentAct !== undefined ? 'disabled' : ''}>${c.sentAct === n ? 'Sent' : esc(a.label)}</button>`).join('');
  const done = (what) => c.flash?.what === what;
  const meta = metaOf(c);
  return `<div class="cardbox">
    <div class="chd"><div class="ct">${esc(c.title)}</div>${meta ? `<div class="cm">${esc(meta)}</div>` : ''}</div>
    <div class="cb">${parts.join('')}</div>
    ${acts ? `<div class="cf acts">${acts}</div>` : ''}
    <div class="cf">
      <button class="ask" data-card="talk">${ICON.mic}Ask Brok to change this</button>
      <span class="keep">
        <button class="ib${done('copy') ? ' ok' : ''}" data-card="copy" title="${done('copy') ? 'Copied' : 'Copy as text'}" aria-label="Copy as text">${done('copy') ? ICON.check : ICON.copy}</button>
        <button class="ib${done('save') ? ' ok' : ''}" data-card="save" title="${done('save') ? 'Saved to Downloads' : c.table ? 'Download as CSV' : 'Download'}" aria-label="Download">${done('save') ? ICON.check : ICON.save}</button>
      </span>
    </div>
  </div>`;
}
function ticked(c) {
  const list = (c.items || []).filter((i) => i.done !== undefined);
  if (!list.length) return '';
  const yes = list.filter((i) => i.done).map((i) => i.text), no = list.filter((i) => !i.done).map((i) => i.text);
  return ` Ticked: ${yes.join('; ') || 'nothing'}. Not ticked: ${no.join('; ') || 'nothing'}.`;
}
const fromCard = (c, send) => `${send}\n(From your card "${c.title}".${ticked(c)})`;
const report = (extra = {}) => { if (card?.id) window.mascot.cardState({ id: card.id, done: (card.items || []).map((i) => i.done), ...extra }); };
function closeCard() { report({ gone: true }); card = null; onChange(); }
function putAway() { if (card && card.open) { card.open = false; onChange(); } }
window.mascot.onCard((c) => {
  if (!c) { card = null; return onChange(); }
  const next = { ...JSON.parse(JSON.stringify(c)), at: Date.now() };
  if (card && c.id && card.id === c.id) {
    next.at = card.at; next.open = card.open; next.sort = card.sort;
    for (const i of next.items || []) { const was = (card.items || []).find((o) => o.text === i.text); if (was?.sent) i.sent = true; }
    for (const i of next.items || []) if (!(card.items || []).some((o) => o.text === i.text)) i.isNew = true;
    setTimeout(() => { if (card === next) { for (const i of next.items || []) delete i.isNew; onChange(); } }, 1400);
  }
  card = next;
  onChange();
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('.cardbox [data-card], [data-card="close"]');
  if (!b || !card) return;
  e.stopPropagation();
  const what = b.dataset.card, n = Number(b.dataset.i), c = card;
  if (what === 'close') return putAway();
  if (what === 'tick') { c.items[n].done = !c.items[n].done; report(); return onChange(); }
  if (what === 'talk') return talk();
  if (what === 'sort') { c.sort = c.sort?.col === n ? { col: n, dir: -c.sort.dir } : { col: n, dir: 1 }; return onChange(); }
  if (what === 'do' || what === 'act') {
    const a = what === 'do' ? c.items[n].do : c.actions[n];
    if (!a || (what === 'do' ? c.items[n].sent : c.sentAct !== undefined)) return;
    window.mascot.cardSend(fromCard(c, a.send));
    if (what === 'do') c.items[n].sent = true; else c.sentAct = n;
    onChange();
    if (what === 'act') setTimeout(() => { if (card === c) closeCard(); }, 900);
    return;
  }
  if (what === 'copy') window.mascot.copyText(cardMarkdown(c));
  if (what === 'save') { const csv = !!c.table; await window.mascot.saveCard({ name: c.title, ext: csv ? 'csv' : 'md', text: csv ? cardCsv({ ...c.table, rows: sortedRows(c.table, c.sort) }) : cardMarkdown(c) }).catch(() => {}); }
  c.flash = { what, text: what === 'copy' ? 'Copied' : 'Saved to Downloads' };
  onChange();
  setTimeout(() => { if (c.flash?.what === what) { c.flash = null; onChange(); } }, 1600);
}, true);

window.stage = { cardHtml, hasCard: () => !!card, showing: () => !!card?.open, parked: () => (card && !card.open ? card.title : ''), reopen: () => { if (card) { card.open = true; onChange(); } }, fold: () => { if (card) card.open = false; }, cardTitle: () => card?.title || '', closeCard, set onChange(fn) { onChange = fn; }, set onTalk(fn) { talk = fn; } };
if (window.mascot.standalone) window.mascot.onTopOffset((px) => document.documentElement.style.setProperty('--top-offset', px + 'px'));
})();
