(() => {
const ROW = 36, WIDTH = 248, EDGE = 8, LIFT = 26;
const OUT = 'cubic-bezier(.23,1,.32,1)', SPRING = 'cubic-bezier(.34,1.45,.5,1)';
const ICONS = {
  open: ['M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5', 'fly'],
  copy: ['M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1', 'hop'],
  reply: ['M9 14 4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11', 'left'],
  speak: ['M11 5 6 9H3v6h3l5 4z M15.5 8.5a5 5 0 0 1 0 7 M18.5 5.5a9 9 0 0 1 0 13', 'beat'],
  pin: ['M9 4h6l-1 6 3 3v2H7v-2l3-3z M12 15v5', 'stamp'],
  chat: ['M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', 'hop'],
  check: ['M5 12.5 10 17.5 19.5 7', 'draw'],
  tick: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M8.5 12l2.5 2.5 4.5-5', 'draw'],
  edit: ['M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z M13.5 7.5l3 3', 'write'],
  search: ['M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14z M16 16l4.5 4.5', 'look'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'hop'],
  trash: ['M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13', 'shake'],
  screen: ['M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M8 20h8 M12 16v4', 'hop'],
  stop: ['M8 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z', 'shake'],
  pause: ['M9 6v12 M15 6v12', 'beat'],
  play: ['M8 5.5v13l10.5-6.5z', 'right'],
  fresh: ['M20 11a8 8 0 1 0-2.3 6.2 M20 5v6h-6', 'spin'],
  info: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M12 11v6 M12 7.5v.5', 'beat'],
  clock: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M12 7v5l3 2', 'spin'],
  spark: ['M12 3l1.9 5.6a2.5 2.5 0 0 0 1.5 1.5L21 12l-5.6 1.9a2.5 2.5 0 0 0-1.5 1.5L12 21l-1.9-5.6a2.5 2.5 0 0 0-1.5-1.5L3 12l5.6-1.9a2.5 2.5 0 0 0 1.5-1.5z', 'twinkle'],
  less: ['M4 12h5 M15 12h5 M6.5 9 9.5 12l-3 3 M17.5 9l-3 3 3 3', 'squeeze'],
  lang: ['M4 6h9 M8.5 4v2 M11 6c-.8 3.6-3.3 6.4-7 8 M6 9c1.2 2.2 3 3.8 5.5 4.8 M12 20l4-9 4 9 M13.4 17h5.2', 'draw'],
  mic: ['M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z M5 11a7 7 0 0 0 14 0 M12 18v3', 'beat'],
  point: ['M4 3l7 17 2.5-7L21 10.5z', 'left'],
  thumb: ['M7 11l4-7c1.6 0 2.6 1.2 2.2 2.8L12.5 10H18a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 16.7 20H7z M7 11H4v9h3', 'stamp'],
  cut: ['M6 4a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z M6 15a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z M8 8l12 9 M8 16 20 7', 'shake'],
  paste: ['M8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2 M9 3h6v4H9z', 'stamp'],
};
const CSS = `
.cm{position:fixed;z-index:2147483000;width:${WIDTH}px;outline:none;font:500 13px/18px -apple-system,system-ui,sans-serif;letter-spacing:-.005em;-webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;color:#d6d6dc;text-align:left}
.cm *{box-sizing:border-box}
.cm-in{position:relative}
.cm-box{position:relative;background:#0b0b0c;border-radius:16px;padding:6px;box-shadow:0 0 0 1px #ffffff1c,0 20px 50px #000a,0 4px 14px #0006;overflow:hidden}
.cm-peek{position:absolute;left:14px;top:-24px;width:34px;height:34px}
.cm-peek svg{width:100%;height:100%;display:block;overflow:visible}
.cm-page{position:relative}
.cm-head{display:flex;align-items:center;gap:6px;width:100%;border:0;background:none;padding:6px 10px 8px;font:500 12px/16px -apple-system,system-ui,sans-serif;color:#9a9aa3;text-align:left}
.cm-head span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
button.cm-head{cursor:pointer}
.cm-head svg{width:12px;height:12px;flex:none}
.cm-list{position:relative;max-height:min(396px,70vh);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}
.cm-pill{position:absolute;inset:0 0 auto;background:#26262b;opacity:0;transition:opacity .12s ease,background-color .18s ease;pointer-events:none}
.cm-pill.on{opacity:1}
.cm-pill.bad{background:#3a1219}
.cm-row{position:relative;display:flex;align-items:center;gap:10px;width:100%;height:${ROW}px;padding:0 10px;border:0;border-radius:10px;background:none;font:inherit;color:inherit;text-align:left;cursor:default;transition:color .14s ease,transform .16s ${OUT}}
.cm-row:active{transform:scale(.97)}
.cm-row.hot{color:#fff}
.cm-row.risky{color:#ff8a8a}
.cm-row.off{color:#6d6d75}
.cm-row .ic{position:relative;flex:none;width:16px;height:16px;display:grid;place-items:center}
.cm-row .ic svg{width:16px;height:16px;overflow:visible;display:block}
.cm-row .ic .cm-face{width:22px;height:22px;margin:-3px}
.cm-row .ic .cm-face svg{width:100%;height:100%}
.cm-row .tx{position:relative;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cm-row .hint{position:relative;flex:none;font-size:12px;color:#8d8d96}
.cm-row .more{position:relative;flex:none;width:10px;height:10px;opacity:.6;transition:transform .18s ${OUT}}
.cm-row.hot .more{transform:translateX(2px);opacity:1}
.cm-fill{position:absolute;inset:0;border-radius:10px;background:#7a1626}
.cm-ring{position:fixed;z-index:2147482999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:2px solid #ff2d96;pointer-events:none}
.cm-spark{position:fixed;z-index:2147483001;width:5px;height:5px;margin:-2.5px 0 0 -2.5px;border-radius:50%;pointer-events:none}
.cm-toast{position:fixed;left:50%;bottom:28px;z-index:2147483002;transform:translateX(-50%)}
@media (prefers-reduced-motion:no-preference){
.cm-row.hot .ic svg{animation:var(--m,none) .42s ${OUT}}
.cm-row[data-m=draw].hot path,.cm-row[data-m=write].hot path{stroke-dasharray:1;animation:cm-draw .46s ${OUT} both}
}
@keyframes cm-hop{35%{transform:translateY(-3px) rotate(-5deg)}70%{transform:translateY(1px)}}
@keyframes cm-fly{40%{transform:translate(3px,-3px) scale(1.08)}}
@keyframes cm-left{40%{transform:translateX(-4px)}72%{transform:translateX(1px)}}
@keyframes cm-right{40%{transform:translateX(4px)}72%{transform:translateX(-1px)}}
@keyframes cm-beat{30%{transform:scale(1.2)}60%{transform:scale(.95)}}
@keyframes cm-stamp{35%{transform:translateY(-4px) scale(1.08)}65%{transform:translateY(2px) scale(1.05,.9)}}
@keyframes cm-write{25%{transform:translate(2px,-1px) rotate(8deg)}50%{transform:translate(-1px,1px) rotate(-6deg)}75%{transform:translate(1px,0) rotate(3deg)}}
@keyframes cm-look{30%{transform:translate(2px,-2px)}65%{transform:translate(-2px,1px)}}
@keyframes cm-shake{20%{transform:rotate(-12deg)}45%{transform:rotate(10deg)}70%{transform:rotate(-6deg)}}
@keyframes cm-spin{to{transform:rotate(360deg)}}
@keyframes cm-twinkle{40%{transform:rotate(45deg) scale(1.22)}to{transform:rotate(90deg)}}
@keyframes cm-squeeze{40%{transform:scaleX(.66)}72%{transform:scaleX(1.08)}}
@keyframes cm-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
`;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const drawn = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.split(/ (?=M)/).map((p) => `<path pathLength="1" d="${p}"/>`).join('')}</svg>`;
const icon = (name) => drawn((ICONS[name] || ICONS.spark)[0]);
let live = null;

function styles() {
  if (document.getElementById('cm-css')) return;
  const el = document.createElement('style'); el.id = 'cm-css'; el.textContent = CSS; document.head.append(el);
}
function ring(x, y) {
  if (calm.matches) return;
  const el = document.createElement('div'); el.className = 'cm-ring'; el.style.left = x + 'px'; el.style.top = y + 'px';
  document.body.append(el);
  el.animate([{ transform: 'scale(.15)', opacity: .95 }, { transform: 'scale(1)', opacity: 0 }], { duration: 420, easing: OUT }).finished.finally(() => el.remove());
}
function sparks(x, y, colour) {
  if (calm.matches) return;
  for (let i = 0; i < 7; i++) {
    const el = document.createElement('i'), turn = (i / 7) * Math.PI * 2 + .3, far = 15 + (i % 3) * 7;
    el.className = 'cm-spark'; el.style.cssText = `left:${x}px;top:${y}px;background:${colour}`;
    document.body.append(el);
    el.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(turn) * far}px,${Math.sin(turn) * far}px) scale(.3)`, opacity: 0 }], { duration: 380 + (i % 3) * 60, easing: OUT }).finished.finally(() => el.remove());
  }
}

function glide(pill, list) {
  const spot = { top: 0, bottom: ROW, vt: 0, vb: 0, toTop: 0, toBottom: ROW, raf: 0, last: 0 };
  const paint = () => {
    pill.style.height = list.scrollHeight + 'px';
    pill.style.clipPath = `inset(${spot.top.toFixed(2)}px 0 ${(list.scrollHeight - spot.bottom).toFixed(2)}px 0 round 10px)`;
  };
  const step = (now) => {
    const dt = Math.min(.032, (now - spot.last) / 1000 || .016); spot.last = now;
    const down = spot.toTop > spot.top, lead = 900, trail = 420;
    const pull = (at, v, to, k) => { const nv = v + ((to - at) * k - v * 2 * Math.sqrt(k) * .84) * dt; return [at + nv * dt, nv]; };
    [spot.top, spot.vt] = pull(spot.top, spot.vt, spot.toTop, down ? trail : lead);
    [spot.bottom, spot.vb] = pull(spot.bottom, spot.vb, spot.toBottom, down ? lead : trail);
    const still = Math.abs(spot.toTop - spot.top) + Math.abs(spot.toBottom - spot.bottom) < .3 && Math.abs(spot.vt) + Math.abs(spot.vb) < 6;
    if (still) { spot.top = spot.toTop; spot.bottom = spot.toBottom; spot.vt = spot.vb = 0; }
    paint();
    spot.raf = still || !pill.isConnected ? 0 : requestAnimationFrame(step);
  };
  return (top, jump) => {
    spot.toTop = top; spot.toBottom = top + ROW;
    if (jump || calm.matches) { spot.top = spot.toTop; spot.bottom = spot.toBottom; spot.vt = spot.vb = 0; return paint(); }
    if (!spot.raf) { spot.last = performance.now(); spot.raf = requestAnimationFrame(step); }
  };
}

function open(o) {
  styles();
  const before = live ? live.from : document.activeElement;
  if (live) live.close({ quick: true });
  const root = document.createElement('div');
  root.className = 'cm'; root.tabIndex = -1; root.setAttribute('role', 'menu'); root.setAttribute('aria-label', o.title || 'Menu');
  root.innerHTML = `<div class="cm-in">${o.face ? `<span class="cm-peek" aria-hidden="true">${o.face}</span>` : ''}<div class="cm-box"></div></div>`;
  document.body.append(root);
  const inner = root.firstElementChild, box = inner.querySelector('.cm-box'), peek = inner.querySelector('.cm-peek');
  const me = { root, from: before, items: [], hot: -1, sure: -1, done: false, trail: [] };
  let move = null, pill = null, list = null;

  const rowsOf = () => [...list.querySelectorAll('.cm-row')];
  function light(i, { keys } = {}) {
    if (i === me.hot || me.done) return;
    const all = rowsOf(), first = me.hot < 0;
    if (me.sure >= 0 && me.sure !== i) unsure();
    all[me.hot]?.classList.remove('hot');
    me.hot = i;
    pill.classList.toggle('on', i >= 0);
    if (i < 0) return root.removeAttribute('aria-activedescendant');
    all[i].classList.add('hot');
    root.setAttribute('aria-activedescendant', all[i].id);
    pill.classList.toggle('bad', !!me.items[i].risky);
    move(all[i].offsetTop, first);
    if (keys) all[i].scrollIntoView({ block: 'nearest' });
  }
  function unsure() {
    const row = rowsOf()[me.sure]; me.sure = -1;
    if (!row) return;
    row.querySelector('.cm-fill')?.remove();
    row.querySelector('.tx').textContent = row._label; row.style.color = '';
  }
  function askSure(i, row) {
    if (me.sure >= 0) unsure();
    me.sure = i;
    row._label = row.querySelector('.tx').textContent;
    const fill = document.createElement('span'); fill.className = 'cm-fill'; row.prepend(fill);
    const words = row.querySelector('.tx'); words.textContent = 'Click again to be sure'; row.style.color = '#fff';
    if (calm.matches) return;
    fill.animate([{ clipPath: 'inset(0 100% 0 0 round 10px)' }, { clipPath: 'inset(0 0 0 0 round 10px)' }], { duration: 300, easing: OUT });
    words.animate([{ opacity: 0, transform: 'translateY(6px)', filter: 'blur(3px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 220, easing: OUT });
    row.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 280, easing: 'ease-out' });
  }

  function page(items, title, way) {
    const old = box.querySelector('.cm-page'), from = box.offsetHeight;
    const p = document.createElement('div'); p.className = 'cm-page';
    me.items = items.filter(Boolean); me.hot = -1; me.sure = -1;
    const back = me.trail.length > 0;
    p.innerHTML = `${title ? `<${back ? 'button type="button"' : 'div'} class="cm-head">${back ? '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5"/></svg>' : ''}<span>${esc(title)}</span></${back ? 'button' : 'div'}>` : ''}
      <div class="cm-list"><div class="cm-pill"></div>${me.items.map((it, i) => { const how = (ICONS[it.icon] || ICONS.spark)[1]; return `<button type="button" role="menuitem" tabindex="-1" id="cm-${i}" class="cm-row${it.risky ? ' risky' : ''}${it.off ? ' off' : ''}"${it.off ? ' aria-disabled="true"' : ''}${it.sub ? ' aria-haspopup="menu"' : ''} data-m="${how}" style="--m:cm-${how}"><span class="ic">${it.face ? `<span class="cm-face">${it.face}</span>` : icon(it.icon)}</span><span class="tx" title="${esc(it.label.length > 28 ? it.label : '')}">${esc(it.label)}</span>${it.hint ? `<span class="hint">${esc(it.hint)}</span>` : ''}${it.sub ? '<svg class="more" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5 8 6 4.5 9.5"/></svg>' : ''}</button>`; }).join('')}</div>`;
    if (old && way) { old.style.cssText = `position:absolute;left:6px;right:6px;top:6px;pointer-events:none`; for (const el of old.querySelectorAll('[id]')) el.removeAttribute('id'); }
    else old?.remove();
    box.append(p);
    list = p.querySelector('.cm-list'); pill = p.querySelector('.cm-pill'); move = glide(pill, list);
    if (back) p.querySelector('.cm-head').onclick = goBack;
    rowsOf().forEach((row, i) => {
      row.onpointermove = () => light(i);
      row.onclick = (e) => { e.stopPropagation(); choose(i); };
    });
    list.onpointerleave = () => { if (me.sure < 0) light(-1); };
    if (!way) return;
    place();
    if (calm.matches) return old?.remove();
    const to = box.offsetHeight;
    box.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 240, easing: OUT });
    old?.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${way * -26}px)`, filter: 'blur(3px)' }], { duration: 150, easing: OUT, fill: 'forwards' }).finished.finally(() => old.remove());
    p.animate([{ opacity: 0, transform: `translateX(${way * 30}px)`, filter: 'blur(3px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 240, easing: OUT });
  }
  function goBack() { const last = me.trail.pop(); if (last) page(last.items, last.title, -1); }

  let at = null;
  function place() {
    const h = inner.offsetHeight, top = o.face ? LIFT : 0;
    at ??= { right: o.x + WIDTH + EDGE > innerWidth, up: o.y + h + EDGE > innerHeight && o.y - h > EDGE };
    const x = Math.max(EDGE, Math.min(innerWidth - WIDTH - EDGE, at.right ? o.x - WIDTH : o.x));
    const y = Math.max(EDGE + top, Math.min(innerHeight - h - EDGE, at.up ? o.y - h : o.y));
    root.style.left = x + 'px'; root.style.top = y + 'px';
    inner.style.transformOrigin = `${o.x - x}px ${o.y - y}px`;
  }
  function enter() {
    if (calm.matches) return inner.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    const h = box.offsetHeight, w = WIDTH, side = at.right ? 'left' : 'right', edge = at.up ? 'top' : 'bottom';
    const shut = `inset(${edge === 'top' ? h - 30 : 0}px ${side === 'right' ? w - 60 : 0}px ${edge === 'bottom' ? h - 30 : 0}px ${side === 'left' ? w - 60 : 0}px round 15px)`;
    inner.animate([{ opacity: 0, transform: 'scale(.72)' }, { opacity: 1, offset: .3 }, { opacity: 1, transform: 'scale(1)' }], { duration: 300, easing: SPRING });
    box.animate([{ clipPath: shut }, { clipPath: 'inset(-70px -70px -70px -70px round 60px)' }], { duration: 280, easing: OUT });
    const all = rowsOf(), n = all.length;
    all.forEach((row, i) => {
      const k = at.up ? n - 1 - i : i;
      for (const part of [row.querySelector('.ic'), row.querySelector('.tx')]) part.animate([{ opacity: 0, transform: `translateY(${at.up ? 9 : -9}px)`, filter: 'blur(3px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 260, delay: Math.min(120, 26 * Math.sqrt(k * 2)), easing: OUT, fill: 'backwards' });
    });
    peek?.animate([{ transform: 'translateY(28px) rotate(-16deg)' }, { transform: 'none' }], { duration: 460, delay: 70, easing: 'cubic-bezier(.34,1.6,.5,1)', fill: 'backwards' });
    ring(o.x, o.y);
  }

  function choose(i) {
    const it = me.items[i], row = rowsOf()[i];
    if (me.done || !it || it.off) return;
    light(i);
    if (it.sub) { const next = typeof it.sub === 'function' ? it.sub() : it.sub; me.trail.push({ items: me.items, title: me.title }); me.title = it.subTitle || it.label; return page(next, me.title, 1); }
    if (it.risky && me.sure !== i) return askSure(i, row);
    me.done = true;
    const mark = row.querySelector('.ic').getBoundingClientRect();
    sparks(mark.left + 8, mark.top + 8, it.risky ? '#ff5f6e' : '#ff7fbf');
    const wait = calm.matches ? 0 : 170;
    if (wait) {
      pill.animate([{ backgroundColor: '#ff2d96' }, { backgroundColor: '#26262b' }], { duration: 260, easing: 'ease-out' });
      rowsOf().forEach((r, k) => { if (k !== i) r.animate([{ opacity: 1 }, { opacity: .25 }], { duration: 120, fill: 'forwards', easing: 'ease-out' }); });
      row.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.035)' }, { transform: 'scale(1)' }], { duration: 200, easing: OUT });
    }
    setTimeout(() => { close({ chosen: true }); Promise.resolve().then(() => it.run?.()).catch((e) => o.onError?.(e)); }, wait);
  }

  let typed = '', typedAt = 0;
  function keys(e) {
    const n = me.items.length, k = e.key;
    e.stopPropagation();
    if (me.done) return e.preventDefault();
    if (k === 'ArrowDown') light(me.hot < 0 ? 0 : (me.hot + 1) % n, { keys: true });
    else if (k === 'ArrowUp') light(me.hot <= 0 ? n - 1 : me.hot - 1, { keys: true });
    else if (k === 'Home') light(0, { keys: true });
    else if (k === 'End') light(n - 1, { keys: true });
    else if (k === 'Enter' || k === ' ') { if (!e.repeat) choose(me.hot); }
    else if (k === 'ArrowRight') { if (me.items[me.hot]?.sub) choose(me.hot); }
    else if (k === 'ArrowLeft') goBack();
    else if (k === 'Escape') me.trail.length ? goBack() : close();
    else if (k === 'Tab') close();
    else if (k.length === 1 && !e.metaKey && !e.ctrlKey) {
      typed = Date.now() - typedAt < 700 ? typed + k.toLowerCase() : k.toLowerCase(); typedAt = Date.now();
      const hit = me.items.findIndex((it) => it.label.toLowerCase().startsWith(typed)); if (hit >= 0) light(hit, { keys: true });
    } else return;
    e.preventDefault();
  }
  const outside = (e) => {
    if (root.contains(e.target)) return;
    if (e.button !== 2) {
      e.preventDefault(); e.stopPropagation();
      const eat = (c) => { c.preventDefault(); c.stopPropagation(); };
      addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', eat, true), 400);
    }
    close();
  };
  const leave = () => close();
  function close({ quick, chosen } = {}) {
    if (me.shut) return;
    me.shut = true; me.done = true;
    if (live === me) live = null;
    removeEventListener('pointerdown', outside, true); removeEventListener('blur', leave); removeEventListener('resize', leave);
    root.style.pointerEvents = 'none';
    const held = root.contains(document.activeElement);
    const out = quick || calm.matches ? inner.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, fill: 'forwards' })
      : inner.animate(chosen ? [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.86)', filter: 'blur(4px)' }] : [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.94)' }], { duration: chosen ? 170 : 130, easing: 'ease-out', fill: 'forwards' });
    if (held && !quick) me.from?.focus?.({ preventScroll: true });
    out.finished.finally(() => root.remove());
    o.onClose?.({ chosen: !!chosen, replaced: !!quick });
  }
  root.addEventListener('keydown', keys);
  root.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); });
  addEventListener('pointerdown', outside, true); addEventListener('blur', leave); addEventListener('resize', leave);
  me.title = o.title; me.close = close;
  page(o.items, o.title);
  place(); enter();
  live = me;
  root.focus({ preventScroll: true });
  return { close };
}

window.CtxMenu = { open, close: () => live?.close(), isOpen: () => !!live, rect: () => live?.root.getBoundingClientRect() || null, icon };
})();
