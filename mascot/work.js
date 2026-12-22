(() => {
  const LOOP = 4800, WAITING = 6;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sheet = (inner) => `<path class="p" d="M4 1.5h18l10 10V38a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V3.5a2 2 0 0 1 2-2z"/><path class="l" d="M22 1.5v7a3 3 0 0 0 3 3h7"/>${inner}`;
  const screen = (inner) => `<rect class="p" x="1.5" y="6" width="31" height="30" rx="4"/>${inner}`;
  const ITEMS = {
    files: sheet('<path class="l" d="M8 19h18M8 25h18M8 31h11"/>'),
    code: sheet('<path class="a" d="M8 19h9M12 25h13"/><path class="l" d="M20 19h6M8 31h12"/>'),
    plan: sheet('<path class="a" d="M8 19l1.5 1.5 2.5-3M8 27l1.5 1.5 2.5-3"/><path class="l" d="M16 19h10M16 27h10"/>'),
    test: sheet('<path class="a" d="M8 21l2 2 3.5-4M8 31l2 2 3.5-4"/><path class="l" d="M18 21h8M18 31h8"/>'),
    web: screen('<path class="l" d="M2 14h30M6 10h.01M10 10h.01"/><path class="a" d="M7 20h12"/><path class="l" d="M7 26h20M7 31h14"/>'),
    run: screen('<path class="a" d="M8 15l5 5-5 5"/><path class="l" d="M16 26h9"/>'),
    media: screen('<circle class="a" cx="11" cy="15" r="2.5"/><path class="l" d="M3 31l9-8 6 5 5-4 8 7"/>'),
    mail: '<rect class="p" x="1.5" y="10" width="31" height="24" rx="4"/><path class="a" d="M4 13l13 10 13-10"/>',
    talk: '<path class="p" d="M6 8h22a4.5 4.5 0 0 1 4.5 4.5v12A4.5 4.5 0 0 1 28 29H16l-8 7v-7H6a4.5 4.5 0 0 1-4.5-4.5v-12A4.5 4.5 0 0 1 6 8z"/><path class="a" d="M9 16h16"/><path class="l" d="M9 22h10"/>',
    down: '<rect class="p" x="2" y="8" width="30" height="30" rx="5"/><path class="a" d="M17 15v13M11.5 23l5.5 5.5 5.5-5.5"/>',
    build: '<path class="p" d="M17 6l14 7.5v16L17 37 3 29.5v-16z"/><path class="a" d="M3 13.5L17 21l14-7.5"/><path class="l" d="M17 21v16"/>',
  };
  ITEMS.other = ITEMS.files;
  const TICK = '<b><svg viewBox="0 0 13 13"><path d="M3 7l2.5 2.5 4.5-5.5"/></svg></b>';

  const repeat = (n, make) => Array.from({ length: n }, (_, i) => make(i)).join('');
  const CRUMBS = '<span class="wk-crumbs"><i></i><i></i><i></i><i></i></span>';
  const POINTER = '<svg class="wk-pointer" viewBox="0 0 16 18"><path d="M2 2l4.5 12.5 2.3-5.200L14 7z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>';

  function queue(kind) {
    const svg = `<svg viewBox="0 0 34 42">${ITEMS[kind] || ITEMS.other}</svg>`;
    return `${CRUMBS}<div class="wk-line"><span class="wk-item wk-next">${svg}<i></i>${TICK}</span>${repeat(WAITING, () => `<span class="wk-item">${svg}</span>`)}</div>`;
  }
  const ME = [24, 38], NEAR = [166, 35], MATES = [NEAR, [262, 17], [282, 53]];
  const FACTS = [[78, 13], [96, 58], [122, 16], [212, 59], [214, 10], [322, 30]];
  const LINKS = [[ME, NEAR, 'say'], [ME, FACTS[0], 'think'], [ME, FACTS[1], 'think'], [FACTS[0], FACTS[2], 'think'], [FACTS[1], NEAR, 'know'], [FACTS[2], NEAR, 'know'], [NEAR, MATES[1], 'pass'], [NEAR, MATES[2], 'pass'],
    [NEAR, FACTS[3], 'know'], [FACTS[3], MATES[2], 'far'], [NEAR, FACTS[4], 'know'], [FACTS[4], MATES[1], 'far'], [MATES[1], FACTS[5], 'far'], [MATES[2], FACTS[5], 'far']];
  const line = ([a, b, kind]) => `<line class="${kind}" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
  const trip = (kind, a, b, inner = '') => `<i class="${kind}" style="left:${a[0]}px;top:${a[1]}px;--x:${b[0] - a[0]}px;--y:${b[1] - a[1]}px">${inner}</i>`;
  function graph(mates) {
    const lines = LINKS.map(line).join('');
    return `<div class="wk-graph"><svg class="web" viewBox="0 0 340 68">${lines}</svg><svg class="glow" viewBox="0 0 340 68">${lines}</svg>
      ${FACTS.map(([x, y], i) => `<b style="left:${x}px;top:${y}px;--n:${i}"></b>`).join('')}
      ${MATES.map(([x, y], i) => `<span class="mate m${i}" style="left:${x}px;top:${y}px">${mates[i] ? mates[i](i ? 22 : 36, '') : '<em></em>'}</span>`).join('')}
      ${trip('say', ME, NEAR, '<u></u><u></u>')}${trip('pass', NEAR, MATES[1])}${trip('pass', NEAR, MATES[2])}${trip('back', MATES[1], NEAR)}${trip('back', MATES[2], NEAR)}${trip('answer', NEAR, ME, '<u></u><u></u>')}
      <s style="left:${NEAR[0]}px;top:${NEAR[1]}px"></s><s class="home" style="left:${ME[0]}px;top:${ME[1]}px"></s></div>`;
  }
  const SCENES = {
    think: { pose: 'wk-think', html: () => `<div class="wk-dots">${repeat(3, () => '<i></i>')}</div>` },
    code: { pose: 'wk-type', html: () => `<div class="wk-window wk-code">${repeat(4, (i) => `<span class="ln" style="--n:${i}"><i></i><i></i><i></i></span>`)}</div>` },
    web: { pose: 'wk-look', html: () => `<div class="wk-window wk-web"><span class="tabs"><i></i><i></i><i></i></span><div class="page">${repeat(6, (i) => `<span class="${i % 3 ? '' : 'pic'}"></span>`)}</div></div>${POINTER}<span class="wk-click"></span>` },
    down: { pose: 'wk-catch', html: () => `<div class="wk-drop">${repeat(3, (i) => `<span class="wk-block" style="--n:${i}"><svg viewBox="0 0 24 24"><path d="M12 6v11M7 12.500l5 5 5-5"/></svg></span>`)}<b></b></div>` },
    test: { pose: 'wk-look', html: () => `<div class="wk-tests">${repeat(5, (i) => `<span class="t${i}"><svg viewBox="0 0 13 13"><path d="M3 7l2.5 2.5 4.5-5.5"/></svg></span>`)}</div>` },
    talk: { pose: 'wk-hub', html: graph },
  };

  function scene(kind, face, colour, mates = []) {
    const own = SCENES[kind] || { pose: 'wk-gulp', html: () => queue(kind) };
    return `<div class="wk" data-kind="${kind}" style="--c:${colour}" aria-hidden="true">${face(40, own.pose)}${own.html(mates)}</div>`;
  }

  let shown = '', shownKind = '';
  function settle(root, fresh) {
    for (const el of root.querySelectorAll('.wk')) {
      el.style.setProperty('--t', `${-(performance.now() % LOOP)}ms`);
      if (el.dataset.kind !== shownKind && !fresh) el.classList.add('new');
      shownKind = el.dataset.kind;
    }
    const step = root.querySelector('.wk-step'); if (!step) return;
    if (step.textContent !== shown && !fresh) step.classList.add('new');
    shown = step.textContent;
  }

  function hero(w, { d = 0, colour, face, mates, elapsed, done }) {
    const before = w.steps.slice(0, -1).filter((s, i, all) => s !== all[i + 1] && s !== w.step).slice(done ? -done : Infinity);
    const tick = '<span class="sd"><svg width="9" height="9" viewBox="0 0 9 9"><path d="M1.5 4.8l2 2 4-5" stroke="#000" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg></span>';
    return `<button class="wk-hero in" style="--d:${d}" data-act="bot" data-id="${esc(w.id)}" aria-label="${esc(w.name)} is ${esc(w.word)}. See every step">
      <span class="wk-title"><span>${esc(w.name)} is <span class="sf" style="color:${colour}">${esc(w.word)}</span></span><time class="num">${elapsed}</time></span>
      ${scene(w.kind, face, colour, mates)}
      <span class="wk-step" title="${esc(w.step)}">${esc(w.step)}</span>
      ${before.length ? `<span class="wk-done">${before.map((s) => `<span class="step done">${tick}<span>${esc(s)}</span></span>`).join('')}</span>` : ''}
    </button>`;
  }

  window.workKit = { scene, hero, settle };
})();
