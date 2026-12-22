(() => {
  const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ENT[c]);
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const line = (d, size = 16, w = 1.8) => `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    tick: (size = 16) => line('<path class="ck" pathLength="1" d="m3.5 8.5 3 3 6-6.5"/>', size, 2),
    chev: (size = 11) => line('<path d="M4 6.5 8 10.5l4-4"/>', size),
    close: line('<path d="m3.5 3.5 9 9M12.5 3.5l-9 9"/>', 14),
    find: line('<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>', 14, 1.6),
    play: '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.6 10.4 6 3 10.4z" fill="currentColor"/></svg>',
    pause: '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2h3v8H2zM7 2h3v8H7z" fill="currentColor"/></svg>',
  };

  const keyOf = n => n.nodeType === 1 ? n.getAttribute('data-k') : null;
  const alike = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

  function patchAttrs(a, b) {
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    if ('value' in b && b.hasAttribute('value') && a !== document.activeElement && a.value !== b.value) a.value = b.value;
    if (a.nodeName === 'TEXTAREA' && a !== document.activeElement && a.value !== b.textContent) a.value = b.textContent;
  }
  function patch(a, b) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    patchAttrs(a, b);
    const own = b.getAttribute('data-own');
    if (own !== null && a._own === own) return;
    a._own = own;
    if (a.nodeName === 'TEXTAREA') return;
    children(a, b);
  }
  function children(from, to) {
    const keyed = new Map([...from.children].filter(keyOf).map(n => [keyOf(n), n]));
    let at = from.firstChild;
    for (const n of [...to.childNodes]) {
      const k = keyOf(n), hit = k ? keyed.get(k) : at;
      if (hit && alike(hit, n)) {
        if (hit === at) at = at.nextSibling; else from.insertBefore(hit, at);
        patch(hit, n);
      } else from.insertBefore(n, at);
    }
    while (at) { const next = at.nextSibling; at.remove(); at = next; }
  }
  function paint(el, html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    children(el, t.content);
  }

  const seg = (name, options, value, label) => {
    const at = Math.max(0, options.findIndex(o => o[0] === value));
    return `<div class="seg" role="group" aria-label="${esc(label)}"><i style="width:calc((100% - 6px) / ${options.length});transform:translateX(${at * 100}%)"></i>${options.map(([v, t], i) => `<button type="button" class="${i === at ? 'on' : ''}" aria-pressed="${i === at}" data-do="${name}" data-v="${esc(v)}">${esc(t)}</button>`).join('')}</div>`;
  };
  const toggle = (name, on, label, v = '') => `<button type="button" class="tg${on ? ' on' : ''}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-do="${name}" data-v="${esc(v)}"></button>`;
  const button = (name, text, { v = '', cls = '', off = false, label = '', more = '' } = {}) => `<button type="button" class="b ${cls}" data-do="${name}" data-v="${esc(v)}"${off ? ' disabled' : ''}${label ? ` aria-label="${esc(label)}"` : ''}${more}>${text}</button>`;
  const row = (title, note, right = '', { key = '', left = '', cls = '' } = {}) => `<div class="rw ${cls}"${key ? ` data-k="${esc(key)}"` : ''}>${left}<div class="g"><b>${esc(title)}</b>${note ? `<small>${esc(note)}</small>` : ''}</div>${right}</div>`;
  const fold = (open, inner, key = '') => `<div class="fold${open ? ' open' : ''}"${key ? ` data-k="${esc(key)}"` : ''}><div${open ? '' : ' inert'}>${inner}</div></div>`;
  const wave = '<div class="wv" aria-hidden="true"><i style="--d:-.1s"></i><i style="--d:-.5s"></i><i style="--d:-.3s"></i><i style="--d:-.8s"></i><i style="--d:-.2s"></i></div>';
  const face = (bot, main, size) => `<span class="kf" style="width:${size}px;height:${size}px" data-fk="${esc(bot.id)}" data-own="${esc(bot.id + bot.color + bot.shape)}" aria-hidden="true">${BrokFaces.svgFor(bot, main)}</span>`;

  function wire(root, does) {
    const run = (kind, attr) => e => {
      const el = e.target.closest?.(`[${attr}]`);
      if (!el || !root.contains(el) || el.disabled) return;
      const fn = does[el.getAttribute(attr)];
      if (fn) Promise.resolve(fn(kind === 'click' ? el.dataset.v : el.value, el, e)).catch(er => toast(er.message));
    };
    root.addEventListener('click', run('click', 'data-do'));
    root.addEventListener('input', run('input', 'data-in'));
    root.addEventListener('change', run('change', 'data-ch'));
  }

  window.Kit = { esc, calm, ICONS, paint, seg, toggle, button, row, fold, wave, face, wire };
})();
