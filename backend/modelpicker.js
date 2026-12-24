// One model picker for the chat and for Settings: a rail of sources, and the models of the one you are on.
//   sources(M, week) -> [{ id, name, note, state, logo, glyph, tag, there }], everywhere a model can come from; badge(source) draws its icon
//   choices(M, source, { svc, list, q, main, accounts, older }) -> [{ b, name, note, src, tag, off, svc } or { head, note } or { fold, name, open }], what that source offers
//   create(o) -> { open(), html(), does, keys(e) }, with o: { data(), week(), current(), main(), none(), accounts(), redraw(), choose(brain), addKey(), more() }
//   show(anchor, o) opens it as a popover; o also takes label and load()
window.ModelPicker = (() => {
  const { esc, ICONS, paint, wire } = Kit, G = BrokLogos;
  const SERVICE = { anthropic: 'Anthropic', deepgram: 'Deepgram', google: 'Google Gemini', openai: 'OpenAI', openrouter: 'OpenRouter', groq: 'Groq', xai: 'xAI', fal: 'fal', replicate: 'Replicate' };
  const NO_CREDITS = 'Usage credits are off for this login';
  const GLYPH = { key: 'M11 12l8-8M16 7l3 3M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', local: 'M4 5h16v11H4zM9 20h6M12 16v4' };
  const RAIL_STEP = 40, FOCUS_MS = 40, RECHECK_MS = 1200, RECHECKS = 4;

  const img = (src, n = 15) => `<img src="${src}" width="${n}" height="${n}" alt="">`;
  const icon = (src, tag, n = 18) => src ? img(src, n) : `<span class="mtag" aria-hidden="true">${esc(String(tag || '?').slice(0, 2).toUpperCase())}</span>`;
  const glyph = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const badge = s => s.glyph ? glyph(s.glyph) : icon(s.logo, s.tag);
  const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const family = m => /qwen/i.test(m) ? G.Qwen : /gpt|^o\d/i.test(m) ? G.OpenAI : /gem(ma|ini)/i.test(m) ? G['Google Gemini'] : /grok/i.test(m) ? G.xAI : /claude|fable|opus|sonnet|haiku/i.test(m) ? G.Anthropic : G.Ollama;
  const mark = b => b.via === 'plan' ? G.Claude : b.via === 'cli' ? G[b.logo] || (b.model ? family(b.model) : '') : b.via === 'key' ? G[SERVICE[b.provider]] : b.via === 'server' ? G['LM Studio'] : family(b.model);
  const sourceOf = b => b?.via === 'cli' ? `cli:${b.provider}` : b?.via || 'plan';
  const same = (a, b) => !!a && !!b && a.via === b.via && a.model === b.model && (a.provider || '') === (b.provider || '') && (b.account === undefined || (a.account || '') === b.account);
  const isClaude = b => b?.via === 'plan' || b?.provider === 'anthropic';
  const isOlder = (M, b) => isClaude(b) && M.claudeModels.some(m => m.older && m.id === b.model);
  const title = b => `${b.harness && !b.model ? b.harness : b.name}${b.who ? ` · ${b.who}` : ''}`;
  const planNote = a => [a.plan && `${a.plan[0].toUpperCase()}${a.plan.slice(1)} plan`, a.out && 'Used up for now'].filter(Boolean).join('. ');

  function sources(M, week) {
    const w = week?.weekly, ready = M.ollama.models.filter(m => m.ready).length;
    return [
      { id: 'plan', name: 'Claude plan', note: w ? `${100 - w.percent}% left this week` : 'Included in your plan', state: M.claude ? 'Ready' : 'Not connected', logo: G.Claude, there: true },
      { id: 'key', name: 'API keys', note: 'Pay for what you use', state: M.keys.map(k => k.name).slice(0, 2).join(', ') || 'None yet', glyph: GLYPH.key, there: true },
      { id: 'local', name: 'This computer', note: 'Free and private', state: M.ollama.running ? `${count(ready, 'model')} ready` : 'Ollama is not running', glyph: GLYPH.local, there: true },
      { id: 'server', name: 'Your server', note: 'Its own models', state: count(M.server.models.length, 'model'), logo: G['LM Studio'], there: !!M.server.url },
      ...Object.entries(M.clis || {}).map(([id, c]) => ({ id: `cli:${id}`, name: c.name, note: c.installed ? c.note : 'Not on this computer', state: !c.installed ? 'Not installed' : c.ready ? 'Ready' : c.problem, logo: G[c.logo], tag: id, there: c.installed })),
    ];
  }

  function cliChoices(id, c) {
    const of = (model, name, note) => ({ b: { via: 'cli', provider: id, model }, name, note, src: mark({ via: 'cli', logo: c.logo, model }), tag: id });
    if (!c.ready) return [{ ...of('', c.problem, `${c.fix}, then come back`), b: null, off: 1 }];
    return [of('', 'Its usual model', `The one ${c.name} itself is set to use`), ...c.models.map(m => of(m.id, m.name, m.note))];
  }
  function localChoices(O) {
    if (!O.running) return [{ off: 1, name: 'Ollama is not running', note: 'Open Ollama, then come back', src: G.Ollama }];
    const have = O.models.filter(m => m.ready);
    if (!have.length) return [{ off: 1, name: 'No open models yet', note: 'Download one in Settings, Models', src: G.Ollama }];
    return have.map(m => ({ b: { via: 'local', model: m.id }, off: !m.tools, name: m.id, note: !m.tools ? 'Cannot use tools, so a Bot could only chat' : m.need > O.memGB - 7 ? `Uses tools. Tight on ${O.memGB} GB` : 'Uses tools. Runs on this computer', src: family(m.id) }));
  }
  // Claude's newest models, then a row that unfolds the earlier ones.
  const claudes = (M, older) => M.claudeModels.filter(m => older || !m.older);
  const fold = (M, older) => M.claudeModels.some(m => m.older) ? [{ fold: 'older', name: older ? 'Hide earlier versions' : 'Earlier versions', open: older }] : [];
  function planChoices(M, logins, older) {
    if (!M.claude) return [{ off: 1, name: 'Claude Code is not installed', note: 'Install it to use a Claude plan', src: G.Claude }];
    const of = (login, named) => claudes(M, older).map(m => {
      const off = m.credits && login?.credits === false;
      return { b: { via: 'plan', model: m.id, ...(named ? { account: login.id } : {}) }, name: m.name, note: off ? NO_CREDITS : m.note, off, src: G.Claude };
    });
    return [...(logins.length > 1 ? logins.flatMap(a => [{ head: a.name, note: planNote(a) }, ...of(a, true)]) : of(logins[0], false)), ...fold(M, older)];
  }
  function choices(M, source, { svc = '', list = null, q = '', main = false, accounts = true, older = false } = {}) {
    if (source === 'plan') return planChoices(M, accounts ? M.accounts || [] : [], older);
    if (source.startsWith('cli:')) return cliChoices(source.slice(4), M.clis[source.slice(4)]);
    if (source === 'server') return M.server.models.map(m => ({ b: { via: 'server', model: m }, name: m, note: 'On your server', src: G['LM Studio'] }));
    if (source === 'local') return localChoices(M.ollama);
    if (svc) return (list || []).filter(m => m.toLowerCase().includes(q.toLowerCase())).slice(0, 60).map(m => ({ b: { via: 'key', provider: svc, model: m }, name: m, note: '', src: G[SERVICE[svc]] }));
    return M.keys.flatMap(k => k.id === 'anthropic' ? [...claudes(M, older).map(m => ({ b: { via: 'key', provider: 'anthropic', model: m.id }, name: m.name, note: 'Anthropic', src: G.Anthropic })), ...fold(M, older)]
      : [{ svc: k.id, name: k.name, note: main ? 'Choose any model on your key' : 'Files, commands and web. No browser of its own', src: G[SERVICE[k.id]] }]);
  }

  function create(o) {
    const s = { src: 'plan', svc: '', list: null, err: '', q: '', older: null };
    const open = () => Object.assign(s, { src: sourceOf(o.current()), svc: '', list: null, err: '', q: '', older: null });
    const option = (opt, cur) => opt.fold ? `<button type="button" class="op1 dim" data-k="fold ${esc(opt.fold)}" data-do="${esc(opt.fold)}" aria-expanded="${!!opt.open}"><span class="g">${esc(opt.name)}</span></button>` : opt.head ? `<div class="acct" data-k="${esc(`login ${opt.head}`)}"><b>${esc(opt.head)}</b>${opt.note ? `<small>${esc(opt.note)}</small>` : ''}</div>` : `<button type="button" class="op1" data-k="${esc(`${opt.b?.account || ''} ${opt.svc || opt.name}`)}" ${opt.off ? 'disabled' : ''} data-do="${opt.svc ? 'svc' : 'choose'}" data-v="${esc(opt.svc || JSON.stringify(opt.b || {}))}"${opt.note ? ` title="${esc(opt.note)}"` : ''}>${icon(opt.src, opt.tag)}<span class="g"><span class="nm">${esc(opt.name)}</span>${opt.note ? `<small>${esc(opt.note)}</small>` : ''}</span>${same(cur, opt.b) ? ICONS.tick() : ''}</button>`;
    function html() {
      const M = o.data();
      if (!M) return '<div class="mpk one"><p class="dim none">Looking at what you have…</p></div>';
      const all = sources(M, o.week?.()).filter(x => x.there), at = Math.max(0, all.findIndex(x => x.id === s.src)), on = all[at], cur = o.current(), none = on.id === 'plan' && o.none?.();
      const older = s.older ?? isOlder(M, cur);
      const rail = all.map(x => `<button type="button" class="rl" data-do="rail" data-v="${esc(x.id)}" aria-pressed="${x === on}" aria-label="${esc(x.name)}" title="${esc(x.name)}">${badge(x)}</button>`).join('');
      const head = s.svc ? `<div class="back"><button type="button" class="lnk" data-do="svcBack">${esc(SERVICE[s.svc])}</button><input class="fld" id="svcq" placeholder="Find a model" aria-label="Find a model" data-in="svcFind" value="${esc(s.q)}"></div>`
        : `<div class="mh"><b>${esc(on.name)}</b><small>${esc(on.note)}</small></div>`;
      const wait = s.svc && !s.list ? `<p class="dim none">${s.err ? esc(s.err) : 'Asking for the list…'}</p>` : '';
      const clear = none ? `<button type="button" class="op1" data-k="same" data-do="choose" data-v="same"><span class="g"><span class="nm">${esc(none.name)}</span>${none.note ? `<small>${esc(none.note)}</small>` : ''}</span>${cur ? '' : ICONS.tick()}</button>` : '';
      const add = on.id === 'key' && !s.svc && o.addKey ? '<button type="button" class="op1 dim" data-k="addKey" data-do="addKey"><span class="g">Add another key</span></button>' : '';
      const more = o.more ? '<button type="button" class="op1 dim ft" data-do="more"><span class="g">Model settings</span></button>' : '';
      return `<div class="mpk"><div class="rail" role="group" aria-label="Where the model comes from"><div class="glide" style="transform:translateY(${at * RAIL_STEP}px)"></div>${rail}</div>
        <div class="pane">${head}<div class="opts" data-k="${esc(on.id + s.svc)}">${wait}${clear}${choices(M, on.id, { ...s, older, main: !!o.main?.(), accounts: o.accounts?.() !== false }).map(x => option(x, cur)).join('')}${add}</div>${more}</div></div>`;
    }
    async function service(id) {
      Object.assign(s, { svc: id, list: null, err: '', q: '' }); o.redraw();
      try { const r = await api('key-models', { id }); if (s.svc === id) s.list = r.models; } catch (e) { s.err = e.message; }
      o.redraw(); setTimeout(() => document.getElementById('svcq')?.focus({ preventScroll: true }), FOCUS_MS);
    }
    const does = {
      rail: v => { Object.assign(s, { src: v, svc: '' }); o.redraw(); }, svc: service, svcBack: () => { s.svc = ''; o.redraw(); }, svcFind: v => { s.q = v; o.redraw(); },
      choose: v => o.choose(v === 'same' ? null : JSON.parse(v)), addKey: () => o.addKey(), more: () => o.more(),
      older: () => { s.older = !(s.older ?? isOlder(o.data(), o.current())); o.redraw(); },
    };
    function keys(e) {
      const box = e.target.closest?.('.mpk .opts, .mpk .rail'), all = box && [...box.querySelectorAll('button:not(:disabled)')];
      if (all && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); all[(all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus(); return true; }
      if (box && /^Arrow(Left|Right)$/.test(e.key) && e.target.nodeName !== 'INPUT') { e.preventDefault(); box.closest('.mpk').querySelector(e.key === 'ArrowLeft' ? '.rl[aria-pressed=true]' : '.op1:not(:disabled)')?.focus(); return true; }
      return false;
    }
    return { open, html, does, keys };
  }

  let pop = null;
  function hide() {
    if (!pop) return;
    const { el, anchor, off } = pop; pop = null; off();
    el.classList.remove('open'); anchor.setAttribute('aria-expanded', 'false'); anchor.focus({ preventScroll: true });
    setTimeout(() => el.remove(), 160);
  }
  function show(anchor, o) {
    if (pop) { const again = pop.anchor === anchor; hide(); if (again) return; }
    const el = document.createElement('div'), r = anchor.getBoundingClientRect(), up = r.top > innerHeight / 2;
    el.className = `bk mpop${up ? ' up' : ''}`; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', o.label || 'Choose a model');
    el.style.right = `${Math.max(8, innerWidth - r.right)}px`; el.style[up ? 'bottom' : 'top'] = `${up ? innerHeight - r.top + 8 : r.bottom + 8}px`;
    const draw = () => { if (pop?.el === el) paint(el, p.html()); };
    const p = create({ ...o, redraw: draw, choose: async b => { hide(); await o.choose(b); }, addKey: o.addKey && (() => { hide(); o.addKey(); }), more: o.more && (() => { hide(); o.more(); }) });
    const away = e => { if (!el.contains(e.target) && !anchor.contains(e.target)) hide(); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); hide(); } else if (p.keys(e)) e.stopPropagation(); };
    addEventListener('pointerdown', away, true); addEventListener('keydown', key, true);
    pop = { el, anchor, off: () => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', key, true); } };
    wire(el, p.does); document.body.append(el); anchor.setAttribute('aria-expanded', 'true');
    p.open(); draw();
    requestAnimationFrame(() => { el.classList.add('open'); el.querySelector('.op1:not(:disabled)')?.focus({ preventScroll: true }); });
    const renew = left => o.load?.().then(() => { draw(); if (left && pop?.el === el && Object.values(o.data()?.clis || {}).some(c => c.checking)) setTimeout(() => renew(left - 1), RECHECK_MS); });
    renew(RECHECKS);
  }

  return { SERVICE, img, icon, badge, family, mark, sourceOf, same, title, planNote, sources, choices, create, show, hide };
})();
