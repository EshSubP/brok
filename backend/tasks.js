(() => {
  const { esc, calm, paint, ICONS } = Kit;
  const OUT = 'cubic-bezier(.23,1,.32,1)', SLIDE = 'cubic-bezier(.2,0,0,1)';
  const SPRING = 'linear(0,.009,.035 2.1%,.141,.281 6.7%,.723 12.9%,.938 16.7%,1.017,1.077,1.121,1.149 24.3%,1.163,1.154 29.9%,1.129 32.8%,1.051 39.6%,1.017 43.1%,.991,.977 51%,.974 53.8%,.997 69.8%,1.003 76.9%,1)';
  const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  const INKS = ['#FF2D96', '#2A8CFF', '#8B4DFF', '#14C36B', '#FF6A10', '#ff9fcf'];
  const PROP = { files: 'read', web: 'read', mail: 'read', test: 'read', plan: 'sort', talk: 'think', think: 'think', other: 'think', run: 'think', down: 'think' };
  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  let B = { tasks: [], soon: [], needs: 0, now: 0 }, loaded = false, root = null, tab = 'open', sel = null, who = null, text = '', undoId = null, landing = null, pos = {}, left, chain = Promise.resolve(), again = false, clockT = 0, undoT = 0;
  let playAt = 0, held = [0, 0], round = 0, typing = 0, hadCrew = false, gone = new Set();
  const rolled = new WeakMap();

  const $1 = q => root?.querySelector(q), $$ = q => root ? [...root.querySelectorAll(q)] : [];
  const here = () => !!root?.isConnected && view === 'tasks';
  const awake = () => here() && !document.hidden && document.hasFocus();
  const bots = () => S.agents.filter(a => !a.room);
  const bot = id => byId(id) || { id, name: 'Bot' };
  const find = id => B.tasks.find(t => t.id === id);
  const inState = s => B.tasks.filter(t => t.state === s).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const isBusy = id => isLive(id);

  function tface(id, size, at, { busy = false, lid = 1, cls = '' } = {}) {
    const a = bot(id), own = esc([a.id, a.color, a.shape, a.avatarUrl].join('|'));
    return `<span class="kf tf ${cls}" style="width:${size}px;height:${size}px" data-fk="${esc(a.id)}" data-at="${esc(at)}"${busy ? ' data-busy="1"' : ''}${lid < 1 ? ` data-lid="${lid}"` : ''} data-own="${own}" aria-hidden="true">${a.avatarUrl ? `<img src="${esc(a.avatarUrl)}" alt="">` : BrokFaces.svgFor(a, S.main)}</span>`;
  }
  const plain = s => String(s || '').split('\n').map(l => l.replace(/^[#>\-*\s\d.]+/, '').replace(/[*_`]|\[([^\]]*)\]\([^)]*\)/g, '$1').trim()).find(Boolean) || '';
  const clock = t => { const s = Math.max(0, Math.floor((Date.now() - t.startedAt) / 1000)), m = Math.floor(s / 60); return m < 60 ? `${m}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
  const hm = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const dayName = t => { const d = new Date(t), n = new Date(), gap = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(n).setHours(0, 0, 0, 0)) / 864e5); return gap === 0 ? 'Today' : gap === -1 ? 'Yesterday' : gap === 1 ? 'Tomorrow' : gap > 1 && gap < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' }); };
  const word = n => WORDS[n] || String(n);
  const btn = (act, label, v = '', cls = '', more = '') => `<button type="button" class="b ${cls}" data-do="${act}" data-v="${esc(v)}"${more}>${esc(label)}</button>`;
  const PROPS = {
    read: '<path d="M6 8h30M6 16h24M6 24h28"/><g class="m"><circle cx="12" cy="10" r="6" fill="#121212"/><path d="m16.5 14.5 4 4"/></g>',
    sort: '<g stroke="none"><circle class="s1" cx="10" cy="16" r="5" fill="#ff9fcf"/><circle cx="22" cy="16" r="5" fill="#6a6a6e"/><circle class="s2" cx="34" cy="16" r="5" fill="#c4c4c6"/></g>',
    write: '<path class="l" pathLength="1" d="M7 12h26"/><path class="l l2" pathLength="1" d="M7 21h18"/><path class="m" d="m7 11 6-8 3 2-6 8-4 1z" fill="#121212"/>',
    think: '<g stroke="none" fill="#ff9fcf"><circle cx="12" cy="18" r="3.5"/><circle cx="22" cy="18" r="3.5"/><circle cx="32" cy="18" r="3.5"/></g>',
  };
  const prop = kind => { const k = PROP[kind] || 'write'; return `<svg class="tprop ${k}" data-own="${k}" viewBox="0 0 44 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${PROPS[k]}</svg>`; };
  const roll = (k, s) => `<span data-roll="${esc(k)}">${s}</span>`;
  const options = t => t.opts.map((o, i) => btn('opt', o.t, t.id + '|' + i, o.main ? 'pri' : '', o.d ? ` title="${esc(o.d)}"` : '')).join('');

  const rowOpen = (t, cls, inner) => `<div class="trow ${cls}${sel === t.id ? ' on' : ''}" data-k="${esc(t.id)}" data-id="${esc(t.id)}">${inner}</div>`;
  const title = t => `<button type="button" class="t" data-do="open" data-v="${esc(t.id)}">${esc(t.name)}</button>`;
  const needRow = t => rowOpen(t, 'tneed', `${tface(t.agentId, 40, 'need' + t.id)}<div class="g">${title(t)}<p>${esc(t.ask)}</p><div class="tacts">${options(t)}${t.live && !t.opts.length ? btn('chat', 'Open chat', t.agentId) : t.askKind === 'approval' || t.live ? btn('chat', 'Open chat', t.agentId, 'no') : btn('answer', t.opts.length ? 'Say something else' : 'Answer', t.id, t.opts.length ? 'no' : 'pri')}</div></div>`);
  const workRow = t => rowOpen(t, '', `${tface(t.agentId, 40, 'work' + t.id, { busy: true })}<div class="g">${title(t)}<p>${roll('step' + t.id, `<span class="verb">${esc(t.step.verb)}</span> ${esc(t.step.rest)}`)}</p>${t.plan.length > 1 ? `<div class="tsegs" role="img" aria-label="${t.plan.filter(p => p.s === 'done').length} of ${t.plan.length} steps done">${t.plan.map(p => `<i class="${p.s}"></i>`).join('')}</div>` : ''}</div>${prop(t.step.kind)}<span class="tat num" data-clock="${t.startedAt}">${clock(t)}</span>`);
  const nextRow = t => rowOpen(t, '', `${t.state === 'held' ? '<span class="zz" aria-hidden="true"><i>z</i><i>z</i></span>' : ''}${tface(t.agentId, 32, 'next' + t.id, { lid: t.state === 'held' ? .14 : t.picking ? 1 : .45, cls: 'faint', busy: t.picking })}<div class="g">${title(t)}<p>${roll('after' + t.id, esc(t.after))}</p></div>${t.picking ? '' : t.state === 'next' ? btn('first', 'Do this first', t.id) : btn('carry', t.startedAt ? 'Carry on' : 'Start now', t.id)}`);
  const doneRow = t => rowOpen(t, '', `<button type="button" class="ttick" data-do="reopen" data-v="${esc(t.id)}" aria-label="Open “${esc(t.name)}” again" title="Open again">${ICONS.tick(15)}</button><div class="g">${title(t)}<p>${esc((plain(t.result) || (t.ticked ? 'You ticked it off' : 'Finished')).slice(0, 180))}</p></div><span class="tat num">${hm(t.doneAt)}</span>${tface(t.agentId, 28, 'done' + t.id)}`);
  const section = (key, name, list, draw) => list.length ? `<section class="tsec" data-k="s-${key}"><h2 data-id="h-${key}">${name}<span class="num">${roll('n' + key, list.length)}</span></h2><div>${list.map(draw).join('')}</div></section>` : '';

  const ideas = () => {
    const by = re => bots().find(b => b.id !== S.main && re.test(`${b.purpose} ${b.name}`))?.id || S.main, name = id => id === S.main ? 'Brok picks who does it' : `A good one for ${bot(id).name}`;
    return [['Sum up what people wrote to me this week', by(/research|sage/i)], ['Find people who are asking for something like my app', by(/twitter|\bx\b|growth|scout/i)], ['Download last month’s invoices into one folder', by(/computer|browser|pilot/i)]].map(([t, id]) => ({ t, id, n: name(id) }));
  };
  const crewIds = () => { const list = bots().filter(b => b.id !== S.main).slice(0, 6).map(b => b.id); list.splice(Math.ceil(list.length / 2), 0, S.main); return list; };
  const freeHtml = () => `<section class="tfree" data-k="free"><div class="crew">${crewIds().map(id => `<button type="button" class="${id === S.main ? 'big' : ''}" data-do="who" data-v="${esc(id)}" data-k="crew${esc(id)}" aria-label="${id === S.main ? 'Let Brok choose who does it' : `Give ${esc(bot(id).name)} a job`}">${tface(id, id === S.main ? 84 : 56, 'crew')}</button>`).join('')}<i class="ball" data-own="ball" aria-hidden="true"></i></div><h2>${B.tasks.length || !S.live.length ? 'Everyone is free' : 'Nothing on your list'}</h2><p>Hand something over above, or just ask in a chat. Any job that takes more than a minute shows up here by itself.</p></section>
    <section class="tsec" data-k="ideas"><h2>Try one of these</h2><div>${ideas().map((d, i) => `<div class="trow" data-perk="${esc(d.id)}">${tface(d.id, 32, 'idea' + i)}<div class="g"><button type="button" class="t" data-do="idea" data-v="${i}">${esc(d.t)}</button><p>${esc(d.n)}</p></div></div>`).join('')}</div></section>`;
  const soonHtml = () => B.soon.length ? `<section class="tsec" data-k="s-soon"><h2 data-id="h-soon">Coming up by itself</h2><div>${B.soon.map(r => `<div class="trow slim plain" data-k="soon${esc(r.id)}" data-id="soon${esc(r.id)}"><span class="twhen num">${r.at ? `${dayName(r.at)}, ${hm(r.at)}` : 'Each morning'}</span><span class="g el">${esc(r.name)}</span><span class="tat">${esc(bot(r.agentId).name)}</span>${tface(r.agentId, 24, 'soon' + r.id)}</div>`).join('')}</div></section>` : '';
  function doneHtml() {
    const list = B.tasks.filter(t => t.state === 'done').sort((a, b) => b.doneAt - a.doneAt).slice(0, 150), days = new Map();
    for (const t of list) { const d = dayName(t.doneAt); days.has(d) ? days.get(d).push(t) : days.set(d, [t]); }
    return [...days].map(([d, ts]) => `<section class="tsec" data-k="day${esc(d)}" style="margin-top:26px"><h2>${esc(d)}</h2><div>${ts.map(doneRow).join('')}</div></section>`).join('') || '<p class="dim" style="margin-top:44px;text-align:center">Nothing finished yet. Results stay here for 30 days.</p>';
  }
  const hint = () => {
    const a = who || S.main;
    if (a === S.main) return 'Brok gives it to whoever fits best.';
    return bot(a).paused ? `${bot(a).name} is paused, so this waits until you resume them.` : isBusy(a) || inState('next').some(t => t.agentId === a) ? `${bot(a).name} is busy, so this waits its turn.` : `${bot(a).name} is free and starts right away.`;
  };

  function trailHtml(t) {
    const now = t.state === 'work' || t.state === 'need';
    const items = t.plan.length ? t.plan.map(p => ({ c: t.state === 'done' ? 'done' : p.s === 'now' && !now ? 'next' : p.s, t: p.s === 'now' && now && p.v ? p.v : p.t, at: p.at }))
      : t.trail.map((x, i) => ({ c: i === t.trail.length - 1 && now ? 'now' : 'done', t: x.w[0].toUpperCase() + x.w.slice(1), n: [x.n > 1 ? `${x.n} steps` : '', x.s].filter(Boolean).join(' · '), at: x.at }));
    return items.length ? `<h3>${t.state === 'done' ? 'What was done' : 'How it is going'}</h3><ol class="ttrail">${items.map(x => `<li class="${x.c}"><i aria-hidden="true"></i><div>${esc(x.t)}${x.n ? `<p class="el">${esc(x.n)}</p>` : ''}</div><small class="num">${x.at ? hm(x.at) : ''}</small></li>`).join('')}</ol>` : '';
  }
  function stateLine(t) {
    const on = t.plan.findIndex(p => p.s === 'now');
    return { need: 'Waiting for you', work: `Working for <span class="num" data-clock="${t.startedAt}">${clock(t)}</span>${on >= 0 ? `, step ${on + 1} of ${t.plan.length}` : ''}`, next: 'Waiting its turn', held: 'Stopped', open: t.startedAt ? 'Still open' : 'Not started', done: t.doneAt ? `Finished ${dayName(t.doneAt).toLowerCase()} at ${hm(t.doneAt)}` : 'Finished' }[t.state];
  }
  function drawOne() {
    const box = $1('.tone'), t = sel && find(sel);
    root.classList.toggle('two', !!t); box.hidden = !t; if (!t) return;
    const n = bot(t.agentId).name, showRes = t.result && (t.state === 'done' || t.state === 'open' || (t.state === 'need' && t.askKind === 'asked' && t.result.trim() !== t.ask.trim()));
    box.setAttribute('aria-label', t.name);
    paint($1('.toh'), `${tface(t.agentId, 32, 'one', { busy: t.state === 'work', lid: t.state === 'held' ? .14 : 1 })}<div class="g"><b style="font-weight:600">${esc(n)}</b><small>${stateLine(t)}</small></div>${btn('shut', 'Close', '', 'no')}`);
    paint($1('.tob'), `<div data-k="top${esc(t.id)}"><h2>${esc(t.name)}</h2>${t.brief ? `<p class="tbrief">${esc(t.brief)}</p>` : ''}${t.from ? `<p class="dim" style="margin-top:8px">${esc(t.from)} asked for this.</p>` : ''}</div>
      ${t.state === 'need' ? `<div class="task1" data-k="ask${esc(t.id)}"><span class="verb">${esc(n)} asks</span><p>${esc(t.ask)}</p>${t.opts.length ? `<div class="tacts">${options(t)}</div>` : ''}</div>` : ''}
      <div data-k="trail${esc(t.id)}">${trailHtml(t)}</div>
      ${t.log.length ? `<div data-k="log${esc(t.id)}"><h3>Along the way</h3><div class="tsaid">${t.log.slice(-8).map(l => `<p><b>${l.me ? 'You' : esc(n)}</b> <span class="dim num">${hm(l.at)}</span><br>${esc(l.t)}</p>`).join('')}</div></div>` : ''}
      ${showRes ? `<div data-k="res${esc(t.id)}"><h3>${t.state === 'done' ? 'What came out of it' : 'The last word'}</h3><div class="tres" data-own="${esc(t.result.length + t.result.slice(0, 40))}">${md(t.result)}</div></div>` : ''}
      ${t.files.length ? `<div data-k="files${esc(t.id)}"><h3>Made for you</h3>${t.files.map((f, i) => `<div class="trow slim plain"><span class="g el">${esc(f.name)}</span>${btn('file', 'Open', i)}</div>`).join('')}</div>` : ''}`);
    $1('.tof .task').hidden = !!t.live; $1('.tof .task').style.display = t.live ? 'none' : ''; $1('#tkTell').placeholder = `Tell ${n} something`; $1('#tkTell').setAttribute('aria-label', `Tell ${n} something`);
    paint($1('.tofa'), t.live ? btn('chat', 'Open chat', t.agentId, 'no') + (t.state === 'work' ? btn('halt', 'Stop', t.agentId, 'no') : '')
      : t.state === 'done' ? btn('reopen', 'Open again', t.id, 'no') + btn('chat', 'Open chat', t.agentId, 'no') + btn('remove', 'Remove', t.id, 'no')
      : btn('finish', 'Mark as done', t.id, 'no') + btn('chat', 'Open chat', t.agentId, 'no') + (t.state === 'work' ? btn('hold', 'Stop', t.id, 'no') : t.state === 'next' && !t.picking ? btn('first', 'Do this first', t.id, 'no') + btn('remove', 'Remove', t.id, 'no') : ['held', 'open'].includes(t.state) ? btn('carry', t.startedAt ? 'Carry on' : 'Start now', t.id, 'no') + btn('remove', 'Remove', t.id, 'no') : ''));
  }
  function drawWho() {
    paint($1('.twho'), [S.main, ...bots().filter(b => b.id !== S.main).map(b => b.id)].slice(0, 9).map(id => { const on = (who || S.main) === id, l = esc(id === S.main ? 'Let Brok choose' : bot(id).name); return `<button type="button" class="${on ? 'on' : ''}" data-k="${esc(id)}" data-do="who" data-v="${esc(id)}" aria-pressed="${on}" aria-label="${l}" title="${l}">${tface(id, 30, 'who')}</button>`; }).join(''));
    paint($1('.thint'), roll('hint', esc(hint())));
  }
  function draw() {
    const need = inState('need'), work = inState('work'), next = [...inState('next'), ...inState('held'), ...inState('open')], done = B.tasks.filter(t => t.state === 'done').length;
    const bits = [need.length && `${word(need.length)} ${need.length === 1 ? 'needs' : 'need'} you`, work.length && `${word(work.length)} being worked on`, !need.length && !work.length && next.length && `${word(next.length)} waiting`].filter(Boolean);
    paint($1('.thead'), `<div><h1>Tasks</h1><p aria-live="polite">${roll('sum', loaded ? bits.length ? bits.join('. ') + '.' : 'Nothing on right now.' : 'Looking at what is going on.')}</p></div><div class="seg" role="group" aria-label="Show"><i style="width:calc(50% - 3px);transform:translateX(${tab === 'open' ? 0 : 100}%)"></i><button type="button" class="${tab === 'open' ? 'on' : ''}" data-do="tab" data-v="open" aria-pressed="${tab === 'open'}">Open</button><button type="button" class="donetab ${tab === 'done' ? 'on' : ''}" data-do="tab" data-v="done" aria-pressed="${tab === 'done'}">Done${done ? ` <span class="num dim">${roll('done', done)}</span>` : ''}</button></div>`);
    $1('.tnew').hidden = tab !== 'open'; drawWho();
    const bare = loaded && !need.length && !work.length && !next.length;
    paint($1('.tbody'), tab === 'done' ? `<div data-k="done">${doneHtml()}</div>` : `<div data-k="open">${section('need', 'Needs you', need, needRow)}${section('work', 'Being worked on', work, workRow)}${section('next', 'Waiting their turn', next, nextRow)}${bare ? freeHtml() : ''}${loaded ? soonHtml() : ''}</div>`);
    drawOne();
    const crew = !!$1('.crew'); if (crew && !hadCrew) drop(); hadCrew = crew;
    $$('[data-roll]').forEach(e => { const now = { k: e.dataset.roll, t: e.textContent }, was = rolled.get(e); rolled.set(e, now); if (was && was.k === now.k && was.t !== now.t) an(e, [{ opacity: 0, transform: 'translateY(60%)' }, { opacity: 1, transform: 'none' }], { duration: 300 }); });
  }

  function an(e, kf, o) { if (!e || calm()) return Promise.resolve(); return e.animate(kf, { duration: 400, easing: OUT, fill: 'backwards', ...o }).finished.catch(() => {}); }
  const box4 = e => { const a = root.getBoundingClientRect(), r = e.getBoundingClientRect(); return { x: r.left - a.left, y: r.top - a.top, w: r.width, h: r.height }; };
  const stagger = (q, dx, dy, gap) => $$(q).slice(0, 26).forEach((e, k) => an(e, [{ opacity: 0, transform: `translate(${dx}px,${dy}px)` }, { opacity: 1, transform: 'none' }], { duration: 460, delay: k * gap }));
  const hop = (e, high = 14, delay = 0) => an(e, [{ transform: 'none', easing: 'ease-out' }, { transform: 'translateY(2px) scale(1.14,.82)', offset: .18, easing: 'cubic-bezier(.2,.7,.3,1)' }, { transform: `translateY(-${high}px) scale(.92,1.1) rotate(-7deg)`, offset: .48, easing: 'cubic-bezier(.6,0,.9,.4)' }, { transform: 'translateY(0) scale(1.12,.86)', offset: .76, easing: 'ease-out' }, { transform: 'none' }], { duration: 560, easing: 'linear', delay });
  const rowOf = id => $$('.tbody [data-id]').find(e => e.dataset.id === id);
  function measure() { pos = {}; for (const e of $$('.tbody [data-id]')) pos[e.dataset.id] = e.offsetTop; const c = $1('.tcol'); left = c?.offsetWidth ? c.getBoundingClientRect().left : undefined; }
  function glide(heroes) {
    let k = 0;
    for (const e of $$('.tbody [data-id]')) {
      const id = e.dataset.id, d = pos[id] - e.offsetTop; if (id === landing) continue;
      if (pos[id] === undefined) an(e, [{ opacity: 0, transform: 'translateY(-14px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 60 });
      else if (d && heroes.has(id)) { const s = { zIndex: 5, borderRadius: '14px' }; an(e, [{ ...s, background: '#121212', transform: `translateY(${d}px)` }, { ...s, background: '#202022', transform: `translateY(${d * .5}px) translateX(${d > 0 ? 26 : -18}px) scale(1.035)`, offset: .42 }, { ...s, background: '#121212', transform: 'none' }], { duration: 620, easing: SLIDE }); hop(e.querySelector('.tf'), 16, 430); }
      else if (d) an(e, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 480, easing: SLIDE, delay: Math.min(k++ * 22, 160) });
    }
  }
  function burst(e) {
    if (!e || calm()) return; const b = box4(e), x = b.x + b.w / 2, y = b.y + b.h / 2;
    $$('.tcf').forEach((c, k) => { const a = k / 18 * Math.PI * 2, v = 46 + k * 37 % 58, dx = Math.cos(a) * v, dy = Math.sin(a) * v - 34; an(c, [{ opacity: 1, transform: `translate(${x}px,${y}px) scale(.2)`, easing: 'cubic-bezier(.1,.7,.3,1)' }, { opacity: 1, transform: `translate(${x + dx}px,${y + dy}px) rotate(${k * 50}deg)`, offset: .42, easing: 'cubic-bezier(.5,0,.9,.6)' }, { opacity: 0, transform: `translate(${x + dx * 1.25}px,${y + dy + 120}px) rotate(${k * 110}deg) scale(.7)` }], { duration: 1050, easing: 'linear', fill: 'none' }); });
  }
  async function sendOff(id) {
    const row = rowOf(id), to = $1('.donetab'); if (!row || !to || calm() || !row.offsetWidth) return;
    const f = row.querySelector('.tf'); hop(f, 24); burst(f);
    row.querySelector('.t').animate([{ backgroundSize: '0 1.5px', opacity: 1 }, { backgroundSize: '100% 1.5px', opacity: .6 }], { duration: 420, easing: OUT, fill: 'forwards' }); await wait(700);
    if (!row.isConnected) return;
    const a = box4(row), b = box4(to), x = b.x + b.w / 2 - a.x - a.w / 2, y = b.y + b.h / 2 - a.y - a.h / 2;
    await row.animate([{ transform: 'none', opacity: 1, zIndex: 5 }, { transform: `translate(${x * .35}px,${y * .25 - 14}px) scale(.8)`, opacity: 1, offset: .4, zIndex: 5 }, { transform: `translate(${x}px,${y}px) scale(.06)`, opacity: .2, zIndex: 5 }], { duration: 520, easing: 'cubic-bezier(.5,0,.7,.3)', fill: 'forwards' }).finished.catch(() => {});
    an(to, [{ transform: 'none' }, { transform: 'scale(1.22)', offset: .3 }, { transform: 'none' }], { duration: 480 });
  }
  function land(id, from) {
    const row = rowOf(id), fly = $1('.tfly'); landing = null; if (!row || !fly || calm()) return;
    const t = find(id); paint(fly, tface(t.agentId, 40, 'fly') + `<span>${esc(t.name)}</span>`);
    row.scrollIntoView({ block: 'nearest' }); const f = row.querySelector('.tf'), b = box4(f), ms = 760;
    an(row, [{ opacity: 0 }, { opacity: 0, offset: .92 }, { opacity: 1 }], { duration: ms, easing: 'linear' });
    an(fly, [{ opacity: 0, transform: `translate(${from.x}px,${from.y}px) scale(.5)`, easing: OUT }, { opacity: 1, transform: `translate(${from.x + 34}px,${from.y - 30}px) scale(1.12) rotate(-4deg)`, offset: .36, easing: 'cubic-bezier(.6,0,.3,1)' }, { opacity: 1, transform: `translate(${b.x}px,${b.y}px) scale(${b.w / 40})` }], { duration: ms, easing: 'linear', fill: 'none' }).then(() => hop(f, 10));
  }
  function slideCol() { const c = $1('.tcol'); if (!c?.offsetWidth || left === undefined) return; const d = left - c.getBoundingClientRect().left; if (d) an(c, [{ transform: `translateX(${d}px)` }, { transform: 'none' }], { duration: 420, easing: SLIDE }); }
  function openOne(id) {
    const before = sel; sel = id; draw(); if (!before) { slideCol(); an($1('.tone'), [{ opacity: 0, transform: 'translateX(16px)' }, { opacity: 1, transform: 'none' }], { duration: 260 }); } else if (before !== id) hop($1('.toh .tf'), 9);
    if (before !== id) { $1('#tkTell').value = ''; $1('.tob').scrollTop = 0; stagger('.tob > *', 18, 0, 50); $$('.ttrail li').slice(0, 20).forEach((e, k) => { an(e, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 140 + k * 60 }); an(e.querySelector('i'), [{ transform: 'scale(0)' }, { transform: 'none' }], { duration: 700, easing: SPRING, delay: 180 + k * 60 }); }); }
    measure();
  }
  async function shut() { if (!sel) return; const p = $1('.tone'); await an(p, [{ transform: 'none', opacity: 1 }, { transform: 'translateX(40px)', opacity: 0 }], { duration: 160, easing: 'ease-in' }); sel = null; draw(); slideCol(); measure(); }

  const alive = s => s !== 'done';
  async function apply(next) {
    const old = new Map(B.tasks.map(t => [t.id, t])), first = !loaded;
    if (!here()) { B = next; loaded = true; badge(); return; }
    const off = next.tasks.filter(t => t.state === 'done' && old.has(t.id) && alive(old.get(t.id).state)).map(t => t.id);
    if (!first && tab === 'open' && off.length) { if (off.includes(sel)) await shut(); await Promise.all(off.slice(0, 3).map(sendOff)); if (!here()) return; }
    const heroes = new Set(next.tasks.filter(t => old.has(t.id) && old.get(t.id).state !== t.state).map(t => t.id));
    const moved = next.tasks.filter(t => old.has(t.id) && old.get(t.id).agentId !== t.agentId).map(t => t.id);
    if (!first) measure();
    B = next; loaded = true; if (sel && !find(sel)) sel = null;
    draw(); badge();
    if (first) arrive(); else if (tab === 'open') glide(heroes);
    for (const id of moved) hop(rowOf(id)?.querySelector('.tf'), 20);
    measure();
  }
  let fetching = null;
  function refresh() {
    if (fetching) { again = true; return fetching; }
    return fetching = (async () => {
      do { again = false; try { const next = await api('board'); await (chain = chain.then(() => apply(next))); } catch { await wait(400); } } while (again);
    })().finally(() => { fetching = null; });
  }
  function badge() { if (BrokTasks.last !== B.needs) { BrokTasks.last = B.needs; renderList(); } }

  function drop() { playAt = Date.now() + 1500; $$('.crew .tf').forEach((e, k) => an(e, [{ transform: `translateY(-230px) rotate(${k % 2 ? 60 : -60}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 1000, easing: SPRING, delay: 200 + k * 47 % 5 * 110 })); an($1('.ball'), [{ opacity: 0 }, { opacity: 0 }], { duration: 1450 }); rest(); }
  const spot = k => { const b = $$('.crew button')[k], f = b.querySelector('.tf'); return [b.offsetLeft + b.offsetWidth / 2 - 9, b.offsetTop + b.offsetHeight - 24 - f.offsetHeight]; };
  function rest() { const l = $1('.ball'), c = $1('.crew'), big = $1('.crew .big'); if (!l || !c || !big) return; held = [big.offsetLeft + big.offsetWidth / 2 + 46, c.offsetHeight - 24]; l.style.transform = `translate(${held[0]}px,${held[1]}px)`; }
  function gaze(x, y) { const c = $1('.crew'); if (!c || calm()) return; const r = c.getBoundingClientRect(); $$('.crew .tf').forEach(f => { f.gaze = [r.left + x, r.top + y]; }); }
  async function pass(to, tall, spin) {
    const l = $1('.ball'), [a, b] = held, [x, y] = spot(to), up = tall ? 74 : 34 + Math.abs(x - a) * .1, ms = tall ? 980 : 560 + Math.abs(x - a) * .5, peak = Math.max(4, Math.min(b, y) - up);
    const at = p => [a + (x - a) * p, b + (y - b) * p - (2 * (b + y) - 4 * peak) * p * (1 - p)];
    held = [x, y]; l.style.transform = `translate(${x}px,${y}px)`;
    for (let k = 1; k < 7; k++) setTimeout(() => { if (!text && here()) gaze(...at(k / 6)); }, ms * k / 6 - 60);
    const f = $$('.crew .tf')[to];
    if (spin) an(f, [{ transform: 'none' }, { transform: 'translateY(-16px) rotate(180deg)', offset: .5 }, { transform: 'rotate(360deg)' }], { duration: ms * .8, easing: 'ease-in-out' });
    await an(l, Array.from({ length: 13 }, (_, k) => { const [u, v] = at(k / 12); return { transform: `translate(${u}px,${v}px) rotate(${(x - a) * k / 5}deg)` }; }), { duration: ms, easing: 'linear' });
    if (f.isConnected) an(f, [{ transform: 'none' }, { transform: 'translateY(4px) scale(1.12,.84)', offset: .3 }, { transform: 'translateY(-7px) scale(.95,1.07)', offset: .62 }, { transform: 'none' }], { duration: 340 });
  }
  async function game() {
    const me = ++round; let h = 0, n = 0;
    while (me === round && here()) {
      const size = $$('.crew button').length;
      if (size < 2 || calm() || text || !awake() || Date.now() < playAt) { await wait(260); continue; }
      n++; h %= size; let to = Math.floor(Math.random() * size); if (to === h) to = (h + 1) % size;
      if (n % 6 === 0) { for (let k = 0; k < 3 && $1('.crew') && !text && awake(); k++) { await pass(h, k === 2); await wait(20); } continue; }
      await pass(to, n % 4 === 0, n % 4 === 0); h = to; await wait(90);
    }
  }
  function keen(on) {
    const l = $1('.ball'), c = $1('.crew'); if (!l || !c) return;
    if (!on) { playAt = Date.now() + 500; return; }
    l.getAnimations().forEach(a => a.cancel()); const [a, b] = held; rest(); const [x, y] = held;
    an(l, [{ transform: `translate(${a}px,${b}px)`, easing: 'cubic-bezier(.5,0,.9,.5)' }, { transform: `translate(${a + (x - a) * .5}px,${y}px)`, offset: .4, easing: 'cubic-bezier(.1,.6,.4,1)' }, { transform: `translate(${a + (x - a) * .75}px,${y - 34}px)`, offset: .62, easing: 'cubic-bezier(.6,0,.9,.4)' }, { transform: `translate(${x}px,${y}px)` }], { duration: 640, easing: 'linear' });
    gaze(c.offsetWidth * .35, -260); $$('.crew .tf').forEach((e, k) => hop(e, 18, k * 45));
  }
  const crewOf = id => $$('.crew .tf').find(e => e.dataset.fk === id);
  function setText(v) { const was = text; text = v; $1('#tkNew').value = v; heard(was); }
  function heard(was) { if (!was !== !text) keen(!!text); else if (text !== was && text.length % 5 === 0) hop(crewOf(who || S.main), 9); }
  async function fill(v, id) { pickWho(id); const me = typing = Math.random(); if (calm()) setText(v); else for (let k = 2; k <= v.length + 1 && typing === me && here(); k += 2) { setText(v.slice(0, k)); await wait(18); } $1('#tkNew')?.focus(); }
  function pickWho(id) { const was = who; who = id === S.main ? null : id; drawWho(); if (was !== who || $1('.crew')) hop(crewOf(id), 26); hop($$('.twho .tf').find(e => e.dataset.fk === id), 13); }

  function arrive() { stagger('.tbody .tsec h2, .tbody .trow', 0, 22, 34); $$('.twho .tf').forEach((e, k) => hop(e, 12, 200 + k * 60)); }
  function sayUndo(id) { undoId = id; const u = $1('.tundo'); u.hidden = false; an(u, [{ transform: 'translateY(40px) scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 700, easing: SPRING }); clearTimeout(undoT); undoT = setTimeout(() => { if (root) $1('.tundo').hidden = true; }, 6000); }
  async function act(what, id, more = {}) { const r = await api('task-move', { do: what, id, ...more }); if (r.text) toast(r.text); await refresh(); return r; }
  async function press(el, row) {
    if (!row || calm()) return () => {};
    const on = [], keep = (e, kf, d) => e && on.push(e.animate(kf, { duration: d, easing: OUT, fill: 'forwards' }));
    row.querySelectorAll('.tacts .b').forEach(b => b === el ? keep(b, [{ transform: 'scale(.92)' }, { transform: 'scale(1.06)', background: '#ff9fcf', color: '#121212' }], 240) : keep(b, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.9)' }], 160));
    keep(row.querySelector('p'), [{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(4px)' }], 240); await wait(260);
    return () => on.forEach(a => a.cancel());
  }
  const DO = {
    tab: v => { if (v === tab) return; tab = v; draw(); $1('.tlist').scrollTop = 0; stagger('.tbody .tsec h2, .tbody .trow, .tnew .task', v === 'done' ? 36 : -36, 0, 28); measure(); },
    open: v => sel === v ? shut() : openOne(v), shut,
    answer: v => { openOne(v); $1('#tkTell').focus(); },
    who: v => { pickWho(v); $1('#tkNew').focus(); },
    idea: v => { const d = ideas()[+v]; return fill(d.t, d.id); },
    chat: v => openAgent(v),
    first: v => act('first', v), carry: v => act('carry', v), hold: v => act('hold', v), reopen: v => act('reopen', v),
    finish: async v => { const r = await act('finish', v); if (r.undo) sayUndo(v); },
    remove: async v => { const t = find(v); if (t?.state === 'done' || confirm(`Remove “${t?.name}” from your tasks?`)) { await shut(); await act('remove', v); } },
    halt: async v => { await api('interrupt', { agentId: v }); refresh(); },
    undo: async () => { $1('.tundo').hidden = true; await act('undo', undoId); },
    file: async v => { const f = find(sel)?.files[+v]; if (f) await api('reveal', { path: f.path, open: true }); },
    opt: async (v, el) => {
      const cut = v.lastIndexOf('|'), t = find(v.slice(0, cut)), o = t?.opts[+v.slice(cut + 1)]; if (!o || gone.has(t.id)) return;
      if (o.act === 'chat') return openAgent(t.agentId);
      if (o.act === 'computer') { await openAgent(t.agentId); return openTakeover(t.agentId); }
      gone.add(t.id); const back = await press(el, el.closest('.tneed, .task1'));
      try {
        if (o.act === 'carry') await act('carry', t.id);
        else { if (o.act === 'approve') await api('approve', { requestId: t.pid, resolution: o.v }); else await api('widget', { agentId: t.agentId, entryId: t.pid, value: o.v }); await refresh(); toast(`${bot(t.agentId).name} is carrying on`); }
      } finally { back(); gone.delete(t.id); }
    },
  };

  async function hand() {
    const v = text.trim(), box = $1('.tnew .task');
    if (!v) { $1('#tkNew').focus(); return an(box, [0, -7, 7, -4, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: 'ease-in-out' }); }
    const id = who || S.main, from = box4(crewOf(id) || $$('.twho .tf').find(e => e.dataset.fk === id) || box); typing = 0; box.querySelector('.b').disabled = true;
    try { const r = await api('task-hand', { agentId: id, text: v }); landing = r.id; text = ''; $1('#tkNew').value = ''; who = null; await refresh(); land(r.id, from); }
    finally { landing = null; box.querySelector('.b').disabled = false; }
  }
  async function tell() { const i = $1('#tkTell'), v = i.value.trim(); if (!v || !sel) return i.focus(); i.value = ''; try { await act('tell', sel, { text: v }); } catch (e) { i.value = v; throw e; } }

  function second() {
    if (!here()) { clearInterval(clockT); clockT = 0; return; }
    root.classList.toggle('still', !awake());
    if (document.hidden) return;
    $$('[data-clock]').forEach(e => { const v = clock({ startedAt: +e.dataset.clock }); if (e.textContent !== v) e.textContent = v; });
    second.n = (second.n || 0) + 1;
    if (awake() && second.n % 7 === 5) { const l = $$('.tneed > .tf'), e = l[Math.floor(second.n / 7) % l.length]; an(e, [0, -13, 11, -9, 6, 0].map(d => ({ transform: `rotate(${d}deg) translateY(${d ? -3 : 0}px)` })), { duration: 620, easing: 'ease-in-out' }); }
    if (second.n % 5 === 0 && B.tasks.some(t => t.live)) refresh();
  }

  function open(o = {}) {
    if (here()) { if (o.task && find(o.task)) openOne(o.task); return refresh(); }
    showPage('frame-page'); view = 'tasks';
    const p = $('page'); p.innerHTML = `<div class="bk tk"><div class="tlist"><div class="tcol"><header class="thead"></header>
      <div class="tnew"><form class="task"><input id="tkNew" placeholder="What needs doing?" aria-label="What needs doing?" autocomplete="off"><div class="twho" role="group" aria-label="Who should do it"></div><button class="b pri">Hand over<span class="ar" aria-hidden="true">→</span></button></form><p class="thint"></p></div>
      <div class="tbody"></div></div></div>
      <section class="tone" hidden><div class="toh"></div><div class="tob"></div><div class="tof"><form class="task"><input id="tkTell" autocomplete="off"><button class="b pri">Send</button></form><div class="tofa"></div></div></section>
      <div class="tfly" aria-hidden="true"></div>${Array.from({ length: 18 }, (_, k) => `<i class="tcf" aria-hidden="true" style="background:${INKS[k % 6]};border-radius:${['50%', '2px', '50% 50% 50% 0'][k % 3]}"></i>`).join('')}
      <div class="tundo" role="status" hidden><span>Moved to Done</span><button type="button" class="b no" data-do="undo">Undo</button></div></div>`;
    root = p.firstElementChild; hadCrew = false; sel = null; tab = 'open'; $1('#tkNew').value = text;
    Kit.wire(root, DO);
    $1('.tnew .task').onsubmit = e => { e.preventDefault(); hand().catch(er => toast(er.message)); };
    $1('.tof .task').onsubmit = e => { e.preventDefault(); tell().catch(er => toast(er.message)); };
    $1('#tkNew').oninput = e => { typing = 0; const was = text; text = e.target.value; heard(was); };
    root.addEventListener('mouseover', e => { const r = e.target.closest('[data-perk]'); if (r && !r.contains(e.relatedTarget) && !text) hop(crewOf(r.dataset.perk), 20); });
    root.addEventListener('keydown', e => { if (e.key === 'Escape' && sel) { e.stopPropagation(); shut(); } });
    draw(); renderList(); if (loaded) arrive(); measure();
    clearInterval(clockT); clockT = setInterval(second, 1000); game();
    return refresh();
  }
  let newsT = 0;
  const news = () => { clearTimeout(newsT); newsT = setTimeout(refresh, here() ? 60 : 900); };
  window.BrokTasks = { open, news, last: 0, badge: () => B.needs ? `<span class="count">${B.needs}</span>` : '' };
})();
