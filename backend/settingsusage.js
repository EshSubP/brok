(() => {
  const { esc, seg, button, row, toggle, face } = Kit, { D, st, page, load, draw, problem, draft } = BrokSettings, G = BrokLogos;
  const H = 232, TOP = 112, DAY = 86400_000, SWEEP_MS = 650, BARS = '#4b4b4f';
  const u = { range: 30, sel: '', hover: -1, off: {}, o: {}, wx: -1, raf: 0, drawn: false };
  const usd = v => v >= 100 ? '$' + Math.round(v) : '$' + v.toFixed(2);
  const pct = x => x > 0 && x < 1 ? '<1%' : Math.round(x) + '%';
  const dd = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const clock = ms => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const dayName = (ms, long) => new Date(ms).toLocaleDateString('en-GB', { weekday: long ? 'long' : 'short' });
  const botOf = id => D.usage?.bots.find(b => b.id === id) || { id, name: 'Deleted', color: 'gray', shape: '' };
  const y = v => H - v / TOP * H;

  function curve(cut) {
    const W = D.week, len = 7 * DAY, end = Math.min(len, Date.now() - W.start), n = Math.max(1, Math.ceil(end / W.stepMs));
    const at = (i, w) => Object.entries(W.bots).reduce((a, [id, v]) => a + (v[i] || 0) * (1 - (w[id] || 0)), 0);
    let full = 0; for (let i = 0; i < n; i++) full += at(i, {});
    const Y = [0]; for (let i = 0; i < n; i++) Y.push(Y[i] + (full ? at(i, cut) / full : 1 / n) * W.weekly.percent);
    const X = i => Math.min(i * W.stepMs, end) / len, pts = Y.map((v, i) => `${(X(i) * 1000).toFixed(1)} ${y(v).toFixed(1)}`);
    const read = f => { const i = Math.min(n - 1, Math.floor(f * len / W.stepMs)), a = X(i), b = X(i + 1); return Y[i] + (Y[i + 1] - Y[i]) * Math.min(1, (f - a) / (b - a || 1)); };
    return { line: 'M' + pts.join('L'), area: `M${pts.join('L')}L${(end / len * 1000).toFixed(1)} ${H}L0 ${H}Z`, end: Y[n], gone: end / len, read };
  }
  function weekHtml() {
    const W = D.week;
    if (!W) return problem('week') || '<p class="dim" style="margin-top:18px">Asking Claude how much of the week is used…</p>';
    if (!W.weekly) return '<p class="dim" style="margin-top:18px">This account has no weekly limit to show. Everything your Bots did is below.</p>';
    if (!W.start) return `<div class="uh"><span class="un1 num">${W.weekly.percent}<small>%</small></span><p><b>of this week is used.</b></p></div>`;
    const all = curve({}), C = curve(u.o), any = Object.values(u.off).some(Boolean), rate = C.end / C.gone, over = rate > 100.05, hitAt = W.start + 7 * DAY * 100 / rate, hours = Math.round((W.weekly.resetAt - hitAt) / 3600_000);
    const t2 = C.end >= 100 ? `Your Bots are back ${dayName(W.weekly.resetAt, 1)} at ${clock(W.weekly.resetAt)}.` : over ? `At this pace it runs out ${dayName(hitAt, 1)} around ${clock(hitAt)}, about ${hours} ${hours === 1 ? 'hour' : 'hours'} before the week starts again.` : `The week would end at ${Math.round(rate)}%, with room to spare.`;
    const px = over ? 100 / rate : 1, moved = Object.values(u.o).some(v => v > .01), s = W.session;
    const first = new Date(W.start); first.setHours(24, 0, 0, 0);
    const days = Array.from({ length: 7 }, (_, i) => { const a = first.getTime() + i * DAY, b = Math.min(a + DAY, W.weekly.resetAt); return b - a > DAY / 3 ? `<span style="left:${(((a + b) / 2 - W.start) / (7 * DAY) * 100).toFixed(2)}%">${dayName(a)}</span>` : ''; }).join('');
    let tip = '';
    if (u.wx >= 0) { const past = u.wx <= C.gone, v = past ? C.read(u.wx) : Math.min(100, rate * u.wx), left = (u.wx * 100).toFixed(2), when = W.start + u.wx * 7 * DAY;
      tip = `<div data-k="tip"><i class="hair" style="left:${left}%"></i><i class="hd1" style="left:${left}%;top:${y(v).toFixed(1)}px"></i><div class="tip num" style="left:${Math.max(9, Math.min(91, u.wx * 100))}%;top:${Math.max(-4, y(v) - 66).toFixed(0)}px"><b>${Math.round(v)}%</b> ${past ? 'used' : 'expected'}<br><span class="dim">${dayName(when)}, ${clock(when)}</span></div></div>`; }
    const workers = D.usage?.bots.filter(b => W.bots[b.id]) || [], O = D.models?.ollama;
    return `<div class="uh"><span class="un1 num">${Math.round(C.end)}<small>%</small></span><p><b>${any ? 'is all you would have used.' : 'of this week is used.'}</b> <span class="dim">${t2}</span></p>${s ? `<div class="ses num"><div class="sp1"><span>This session</span><span style="color:#f5f5f5">${s.percent}%</span></div><div class="bar"><i style="transform:scaleX(${s.percent / 100});background:#f5f5f5"></i></div>${s.resetAt ? `<div class="dim" style="margin-top:6px">Starts again at ${clock(s.resetAt)}</div>` : ''}</div>` : ''}</div>
      <div class="wkc" id="wkc" role="img" aria-label="${Math.round(C.end)} percent of the week's plan used with ${Math.round(C.gone * 100)} percent of the week gone">
      <div class="${u.drawn ? '' : 'draw'}" style="position:absolute;inset:0"><svg viewBox="0 0 1000 ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="wf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7fbf" stop-opacity=".38"/><stop offset="1" stop-color="#ff7fbf" stop-opacity=".02"/></linearGradient></defs>
      ${[[100, '#6a6a6d'], [50, '#242426'], [0, '#4a4a4c']].map(([v, c]) => `<path d="M0 ${y(v).toFixed(1)}H1000" stroke="${c}" vector-effect="non-scaling-stroke"/>`).join('')}
      <path d="${all.line}" fill="none" stroke="#7d7d80" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity="${moved ? 1 : 0}"/><path d="${C.area}" fill="url(#wf)"/><path d="${C.line}" fill="none" stroke="#ff7fbf" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <path d="M${(C.gone * 1000).toFixed(1)} ${y(C.end).toFixed(1)}L${(Math.max(C.gone, px) * 1000).toFixed(1)} ${y(Math.min(100, rate)).toFixed(1)}" fill="none" stroke="${over ? '#ffb547' : '#ff9fcf'}" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg></div>
      <span class="lbl" style="left:0;top:5px">All of your plan</span><span class="lbl" style="left:0;top:109px">Half</span><i class="now1${u.drawn ? ' sl' : ''}" style="left:${(C.gone * 100).toFixed(2)}%;top:${y(C.end).toFixed(1)}px"></i>${tip}</div><div class="days" aria-hidden="true">${days}</div>
      ${workers.length ? `<div class="mv"><span style="margin-inline-end:4px">What if these ran on this computer?</span>${workers.map(b => `<button type="button" class="cp${u.off[b.id] ? ' on' : ''}" data-k="${b.id}" aria-pressed="${!!u.off[b.id]}" data-do="whatIf" data-v="${b.id}">${face(b, D.usage.main, 22)}${esc(b.name)}</button>`).join('')}<span style="flex:1"></span>${any ? button('go', O && !O.models.some(m => m.ready) ? 'Get a model' : 'Set it up', { v: 'models', cls: 'pri' }) : ''}</div>` : ''}
      <p class="dim" style="font-size:12.5px;margin-top:10px">The curve follows each Bot's work, scaled to the figure Claude gives. Your own use of Claude counts in it too.</p>`;
  }
  function whatIf(id) {
    u.off[id] = !u.off[id]; const start = { ...u.o }, t0 = performance.now(); cancelAnimationFrame(u.raf);
    const step = t => { const p = Kit.calm() ? 1 : Math.min(1, Math.max(0, (t - t0) / SWEEP_MS)), e = 1 - (1 - p) ** 4; for (const k in u.off) u.o[k] = (start[k] || 0) + ((u.off[k] ? 1 : 0) - (start[k] || 0)) * e; draw(); if (p < 1) u.raf = requestAnimationFrame(step); };
    u.raf = requestAnimationFrame(step);
  }

  const MID = 84, SIDE = 38, SMALL = 9, GAP = 4.5, HALF = [165, 150];
  const spots = r => q => Array.from({ length: 60 }, (_, i) => { const a = i * Math.PI / 30, d = q.r + r + GAP + .5; return { x: q.x + Math.cos(a) * d, y: q.y + Math.sin(a) * d }; });
  function place(r, want, done, tight, snug) {
    const free = p => (!tight || (Math.abs(p.x) + r <= HALF[0] && Math.abs(p.y) + r <= HALF[1])) && !done.some(q => Math.hypot(q.x - p.x, q.y - p.y) < q.r + r + GAP);
    if (want && !snug && free(want)) return want;
    const far = p => want ? Math.hypot(p.x - want.x, p.y - want.y) : Math.hypot(p.x, p.y * 1.35) - (p.x > 0 ? 3 : 0) + (p.y < 0 ? 6 : 0);
    return done.flatMap(spots(r)).filter(free).reduce((a, p) => !a || far(p) < far(a) ? p : a, null);
  }
  function seat(sizes, sel, old, shrink = 1) {
    const was = old?.at[old.sel], give = old?.at[sel], done = [{ id: sel, r: MID, x: 0, y: 0 }];
    const want = id => old && (id === old.sel ? give : old.at[id]) || null;
    const rest = sizes.filter(([id]) => id !== sel).sort((a, b) => (b[0] === old?.sel) - (a[0] === old?.sel) || b[1] - a[1]);
    for (const [id, size] of rest) {
      const r = Math.max(SMALL * shrink, size * shrink), p = place(r, was && want(id), done, shrink > .4, id === old?.sel);
      if (!p) return seat(sizes, sel, old, shrink * .85);
      done.push({ id, r, x: p.x, y: p.y });
    }
    return Object.fromEntries(done.map(d => [d.id, d]));
  }
  function seats(list, big, sel) {
    const key = u.range + list.map(([id, v]) => id + v).join();
    if (u.seats?.key === key && u.seats.sel === sel) return u.seats.at;
    const sizes = list.map(([id, v]) => [id, Math.min(SIDE, Math.sqrt(v / big) * MID)]);
    u.seats = { key, sel, at: seat(sizes, sel, u.seats) };
    return u.seats.at;
  }
  function whoHtml() {
    const U = D.usage; if (!U) return problem('usage');
    const days = U.days.slice(-u.range), tot = d => Object.values(d.bots).reduce((a, b) => a + b, 0), all = days.reduce((a, d) => a + tot(d), 0);
    const range = `<div class="shd"><div><h3>Who used it</h3><p>Choose a Bot to bring it to the middle and see its work.</p></div>${seg('range', [['7', '7 days'], ['30', '30 days'], ['90', '90 days']], String(u.range), 'Period')}</div>`;
    if (!all) return `<div class="sec">${range}<p class="dim" style="margin-top:18px">No work in this time.</p></div>`;
    const sums = {}, runs = {}, by = {};
    for (const d of days) { for (const [id, v] of Object.entries(d.bots)) sums[id] = (sums[id] || 0) + v; for (const [id, v] of Object.entries(d.botRuns || {})) runs[id] = (runs[id] || 0) + v; for (const [s, v] of Object.entries(d.sources)) by[s] = (by[s] || 0) + v; }
    const list = Object.entries(sums).sort((a, b) => b[1] - a[1]), big = list[0][1], sel = sums[u.sel] ? u.sel : list[0][0], name = botOf(sel).name, mine = sums[sel];
    const max = Math.max(...days.map(tot)), step = [.5, 1, 2, 5, 10, 25, 50, 100, 250, 500].find(s => max / s <= 2.6) || Math.ceil(max / 2), top = Math.max(step, Math.ceil(max / step) * step);
    const faces = Object.values(seats(list, big, sel)).sort((a, b) => a.id < b.id ? -1 : 1).map(f => `<button type="button" class="fc${f.id === sel ? ' on' : ' dimd'}" data-k="${f.id}" style="width:${(f.r * 2).toFixed(1)}px;height:${(f.r * 2).toFixed(1)}px;transform:translate(-50%,-50%) translate(${f.x.toFixed(1)}px,${f.y.toFixed(1)}px)" data-do="follow" data-v="${f.id}" aria-label="${esc(botOf(f.id).name)}, ${pct(sums[f.id] / all * 100)}" aria-pressed="${f.id === sel}"><span class="face kf" data-fk="u${f.id}" data-own="${f.id}">${BrokFaces.svgFor(botOf(f.id), U.main)}</span></button>`).join('');
    const who = list.map(([id, v]) => `<button type="button" class="wh${id === sel ? ' on' : ''}" data-k="${id}" data-do="follow" data-v="${id}" aria-pressed="${id === sel}"><span class="el">${esc(botOf(id).name)}</span><span><span class="tr1" style="width:${Math.max(.6, v / big * 100).toFixed(1)}%;background:${id === sel ? '#ff7fbf' : '#5a5a5e'}"></span></span><span class="num e">${pct(v / all * 100)}</span><span class="num dim e">${usd(v)}</span></button>`).join('');
    const worked = days.filter(d => d.bots[sel] > 0), best = worked.reduce((a, d) => !a || d.bots[sel] > a.bots[sel] ? d : a, null);
    const facts = [[name, `${pct(mine / all * 100)} of all work`], [usd(mine), "at Claude's API prices"], [usd(mine / worked.length), 'on a day it works'], [dd(best.day), `busiest day, ${usd(best.bots[sel])}`], [String(runs[sel] || 0), 'times it worked']];
    const cols = days.map((d, i) => { const t = tot(d), k = d.bots[sel] || 0; return `<button type="button" class="col1" data-k="${d.day}" data-hov="${i}" aria-label="${dd(d.day)}, ${usd(t)}, ${esc(name)} ${usd(k)}"><i style="height:${((t - k) / top * 100).toFixed(2)}%;background:${BARS}"></i><i style="height:${(k / top * 100).toFixed(2)}%;background:#ff7fbf"></i></button>`; }).join('');
    const h = days[u.hover], tip = h ? `<div class="tip num" data-k="tip" style="left:${Math.max(9, Math.min(91, (u.hover + .5) / days.length * 100)).toFixed(1)}%"><b>${dd(h.day)}, ${usd(tot(h))}</b><br><span class="dim">${esc(name)}</span> ${usd(h.bots[sel] || 0)}<br><span class="dim">Everyone else</span> ${usd(tot(h) - (h.bots[sel] || 0))}</div>` : '';
    const grid = [step, step * 2].filter(v => v <= top).map(v => `<div class="gl" style="bottom:${(v / top * 100).toFixed(2)}%"><span class="num">$${v}</span></div>`).join('');
    const auto = (by.automation || 0) / all * 100, src = [['user', 'your messages'], ['automation', 'routines'], ['agent', 'Bots asking each other']].filter(([k]) => by[k] / all > .01).map(([k, t]) => `${Math.round(by[k] / all * 100)}% ${t}`).join(', ');
    return `<div class="sec">${range}<div class="duo"><div class="pack">${faces}</div><div>${who}</div></div><div class="facts num">${facts.map(([v, t]) => `<div><b>${esc(v)}</b><span>${t}</span></div>`).join('')}</div>
      <div class="ch" id="uch">${grid}${cols}${tip}</div><div class="num dim ends"><span>${dd(days[0].day)}</span><span>Today</span></div></div>
      ${auto > 25 ? `<div class="sec call"><div><h3>Routines are ${Math.round(auto)}% of all usage</h3><p class="dim">What started the work: ${src}. Run routines on a lighter model, or on this computer, and your plan lasts longer.</p></div>${button('go', 'Choose a model', { v: 'models', cls: 'pri' })}</div>` : ''}`;
  }
  const SERVICE = { anthropic: 'Anthropic', google: 'Google Gemini', openai: 'OpenAI', openrouter: 'OpenRouter', groq: 'Groq', xai: 'xAI' };
  function paidHtml() {
    const P = D.paid; if (!P) return '';
    const names = ids => { const n = ids.map(i => botOf(i).name).filter(x => x !== 'Deleted'); return n.length > 4 ? `${n.slice(0, 4).join(', ')} and ${n.length - 4} more` : n.join(', '); };
    const order = r => r.id === 'plan' ? 0 : r.id === 'local' ? 2 : 1, codex = r => r.id === 'codex', cli = r => r.id.startsWith('cli:');
    return `<div class="sec"><h3>What you pay for</h3><p>The dollar amounts above are the same work at Claude's API prices. This is what is really billed.</p><div style="margin-top:6px">${[...P.paid].sort((a, b) => order(a) - order(b)).map(r => {
      const s = r.id.startsWith('key:') && SERVICE[r.id.slice(4)], logo = `<div class="logo"><img src="${s ? G[s] : r.id === 'local' ? G.Ollama : codex(r) ? G.OpenAI : cli(r) ? G.Ollama : G.Claude}" width="18" height="18" alt=""></div>`;
      const right = r.id === 'plan' ? 'Included in your plan' : r.id === 'local' ? 'Free' : codex(r) ? 'Billed by your Codex sign in' : cli(r) ? 'Billed by its own sign in, if at all' : r.id === 'key:anthropic' ? `${usd(r.usd)} in 30 days` : `Billed by ${s}`;
      return row(r.id === 'plan' ? 'Claude plan' : r.id === 'local' ? 'This computer' : codex(r) ? 'Codex' : cli(r) ? r.id.slice(4) : `${s} key`, names(r.bots), `<span class="num">${right}</span>`, { key: r.id, left: logo });
    }).join('')}${D.keys?.find(k => k.id === 'deepgram')?.last4 ? row('Deepgram key', 'Listening and reading aloud', '<a href="https://console.deepgram.com" target="_blank" style="font-size:13px">See it on Deepgram</a>', { key: 'dg', left: `<div class="logo"><img src="${G.Deepgram}" width="18" height="18" alt=""></div>` }) : ''}</div></div>`;
  }
  function limitsHtml() {
    const c = D.bots?.caps; if (!c) return '';
    const box = (id, t, v) => `<label class="lim">${t} <input class="fld num" id="${id}" style="width:84px" placeholder="No limit" inputmode="decimal" data-in="keep" data-ch="caps" value="${draft(id, v || '')}"></label>`;
    return `<div class="sec"><h3>Limits</h3>${row('Most your Bots can use', `Used today ${usd(c.spent.day)}, this month ${usd(c.spent.month)}. At the limit they stop until the next day or month. Brok keeps answering you.`, box('capD', 'A day $', c.day) + box('capM', 'A month $', c.month))}${row('Tell me when a Bot uses far more than usual', 'Over $5 in a day and three times its average', toggle('spike', D.paid?.spike, 'Tell me when a Bot uses far more than usual'))}</div>`;
  }
  page('usage', {
    title: 'Usage', needs: ['week', 'usage', 'paid', 'bots', 'keys', 'models'], html: () => weekHtml() + whoHtml() + paidHtml() + limitsHtml(), leave: () => { u.drawn = true; cancelAnimationFrame(u.raf); },
    after: b => {
      if (b._use) return; b._use = 1;
      const off = () => { if (u.wx >= 0 || u.hover >= 0) { u.wx = -1; u.hover = -1; draw(); } };
      const move = e => {
        if (!BrokSettings.at('usage')) return;
        const c = e.target.closest('#wkc'), h = e.target.closest('[data-hov]');
        if (c) { const r = c.getBoundingClientRect(); u.wx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); u.hover = -1; return draw(); }
        if (h) { u.wx = -1; if (u.hover !== +h.dataset.hov) { u.hover = +h.dataset.hov; draw(); } return; }
        if (!e.target.closest('#uch')) off();
      };
      b.addEventListener('pointermove', move); b.addEventListener('pointerleave', off); b.addEventListener('focusin', e => { const h = e.target.closest('[data-hov]'); if (h && BrokSettings.at('usage')) { u.hover = +h.dataset.hov; draw(); } });
    },
    does: {
      whatIf, range: v => { u.range = +v; u.hover = -1; draw(); }, follow: id => { u.sel = id; draw(); },
      caps: async () => { await post('/brok/bots/caps', { day: document.getElementById('capD').value, month: document.getElementById('capM').value }); delete st.drafts.capD; delete st.drafts.capM; toast('Limits saved'); load('bots'); },
      spike: async (v, el) => { D.paid.spike = !el.classList.contains('on'); draw(); await api('spike', { on: D.paid.spike }); },
    },
  });
})();
