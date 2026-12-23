window.BrokApps = (() => {
  const { esc, ICONS, calm, paint } = Kit, FIRST = 8, MANY = 6, OUT = 'cubic-bezier(.23,1,.32,1)', GLIDE = 'cubic-bezier(.2,0,0,1)';
  const ui = { q: '', all: false, ask: '', link: false, linkBusy: false, linkFault: '', wide: {}, yay: {}, was: {}, at: new Map(), fly: null }, chat = { all: {}, catalog: null };
  const D = () => BrokSettings.D, draw = () => BrokSettings.draw();
  const team = () => S.agents.filter(a => !a.room).sort((a, b) => (b.id === S.main) - (a.id === S.main));
  const logo = (id, name, size) => {
    const l = window.AppLogos[id]; if (!l) return `<span class="apl nolo" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .55)}px">${esc([...String(name || '?')][0].toUpperCase())}</span>`;
    const r = Math.sqrt(Math.min(1.9, Math.max(.6, l[1])));
    return `<img class="apl" src="data:image/svg+xml;base64,${l[0]}" alt="" style="width:${(size * r).toFixed(1)}px;height:${(size / r).toFixed(1)}px">`;
  };
  const RING = '<svg class="apring" viewBox="0 0 48 48" aria-hidden="true"><circle pathLength="100" cx="24" cy="24" r="22"/></svg>';
  const mark = (id, name, size, state) => `<span class="apm ${state}" style="--s:${size}px">${logo(id, name, size)}${RING}</span>`;
  const TICK = '<span class="aptick"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path pathLength="1" d="M3 8.5 6.5 12 13 4.5"/></svg></span>';
  const DOTS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  const listed = names => names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  function who(ids) {
    const all = team(), n = all.filter(b => ids.includes(b.id)).map(b => b.name);
    return !n.length ? 'Nobody yet' : n.length === 1 ? (all.length === 1 ? n[0] : `Only ${n[0]}`) : n.length === all.length ? 'Every Bot' : n.length > 4 ? `${n.length} Bots` : listed(n);
  }
  function faces(ids, name, { tag = 'data-do="apBot"', val, locked = '', wide = true } = {}) {
    const all = team(), list = wide ? all : [...all].sort((a, b) => ids.includes(b.id) - ids.includes(a.id)).slice(0, MANY - 1).sort((a, b) => all.indexOf(a) - all.indexOf(b));
    return list.map((b, i) => { const on = ids.includes(b.id); return `<button type="button" ${tag} data-v="${esc(val(b.id))}" data-k="f-${esc(b.id)}" style="--i:${i}" aria-pressed="${on}"${b.id === locked ? ' aria-disabled="true"' : ''} aria-label="${esc(`${b.name} may use ${name}`)}" data-n="${esc(b.name)}">${face(b, 's32')}</button>`; }).join('');
  }

  function rowHtml(a) {
    const yay = ui.yay[a.id], ask = ui.ask === a.id, out = a.state === 'out' && !a.wait, many = team().length > MANY, wide = ui.wide[a.id];
    const st = yay ? 'yay' : a.wait ? 'wait' : out ? 'out' : 'in', small = a.wait ? 'Finish in your browser' : yay ? 'Connected' : a.fault ? a.fault : out ? 'Signed out' : who(a.bots);
    const side = a.wait ? `<div class="apb" data-k="w">${Kit.button('apOpen', 'Open it again', { v: a.id })}${Kit.button('apStop', 'Cancel', { v: a.id, cls: 'no' })}</div>`
      : ask ? `<div class="apb" data-k="a">${Kit.button('apKeep', 'Keep it', { v: a.id })}${Kit.button('apDrop', 'Disconnect', { v: a.id, cls: 'red', label: `Disconnect ${a.name}` })}</div>`
      : out ? `<div class="apb" data-k="o">${Kit.button('apJoin', 'Sign in again', { v: a.id, cls: 'pri', label: `Sign in to ${a.name} again` })}</div>`
      : yay ? '' : `<div class="apf${wide ? ' all' : ''}" data-k="f" role="group" aria-label="Who may use ${esc(a.name)}">${faces(a.bots, a.name, { val: b => `${a.id}|${b}`, wide: !many || wide })}${many ? `<button type="button" class="apmore" data-k="more" data-do="apWide" data-v="${esc(a.id)}" aria-expanded="${!!wide}">${wide ? 'Fewer' : `+${team().length - MANY + 1}`}</button>` : ''}</div>`;
    return `<div class="apr ${st}" data-k="ap-${esc(a.id)}" data-fl="ap-${esc(a.id)}">${mark(a.id, a.name, 28, st)}<div class="apn"><b>${esc(a.name)}</b><small data-k="s-${esc(small)}" class="${a.wait ? 'shim' : a.fault || out ? 'warn' : ''}">${esc(small)}</small></div>${side}${a.wait || ask || yay ? '' : `<button type="button" class="apdots" data-k="d" data-do="apAsk" data-v="${esc(a.id)}" aria-label="More for ${esc(a.name)}">${DOTS}</button>`}</div>`;
  }
  function html() {
    const A = D().apps, has = new Set(A.apps.map(a => a.id)), free = A.catalog.filter(c => !has.has(c.id)), q = ui.q.trim().toLowerCase();
    const hits = q ? free.filter(c => c.name.toLowerCase().includes(q) || c.words.includes(q)) : free, show = ui.all || q ? hits : hits.slice(0, FIRST);
    return `<div class="apx">${A.apps.length ? `<section data-k="mine"><div class="aph"><h3>Connected</h3><span>Click a face to let that Bot in</span></div><div class="aplist">${A.apps.map(rowHtml).join('')}</div></section>` : '<p class="apnone" data-k="none">Connect the apps you already use. You sign in on each app’s own page, and Brok never sees your password.</p>'}
      <section data-k="shelf"><div class="aph"><h3>Add an app</h3><input class="fld" type="search" placeholder="Find an app" aria-label="Find an app" autocomplete="off" spellcheck="false" data-in="apFind" value="${esc(ui.q)}"></div>
      <div class="ap2">${show.map((c, i) => { const f = A.faults[c.id]; return `<div class="apr" style="--i:${Math.min(i, 14)}" data-k="c-${c.id}" data-fl="c-${c.id}">${mark(c.id, c.name, 24, '')}<div class="apn"><b>${esc(c.name)}</b>${f ? `<small class="warn">${esc(f)}</small>` : c.id === 'zapier' ? '<small>Slack, Gmail, Sheets, GitHub and more</small>' : ''}</div>${Kit.button('apJoin', f ? 'Try again' : 'Connect', { v: c.id, label: `${f ? 'Try again with' : 'Connect'} ${c.name}` })}</div>`; }).join('')}</div>
      ${!hits.length ? `<p class="dim" style="padding:20px 0 4px" role="status">${q ? `Nothing called “${esc(ui.q.trim())}” here. Zapier may have it, or add it with a link.` : 'You have connected every app on the list.'}</p>` : ''}
      <div class="apb" style="margin-top:14px">${!q && !ui.all && free.length > FIRST ? Kit.button('apAll', `Show all ${free.length}`) : ''}${Kit.button('apLink', 'Paste a link', { more: ` aria-expanded="${ui.link}"` })}</div>
      ${Kit.fold(ui.link, `<div class="aplink${ui.linkFault ? ' bad' : ''}"><input class="fld" id="apurl" type="url" placeholder="https://mcp.example.com/mcp" aria-label="Link to the app" ${ui.linkFault ? 'aria-invalid="true" aria-describedby="apurlbad"' : ''} autocomplete="off" spellcheck="false" data-in="keep" value="${BrokSettings.draft('apurl')}">${Kit.button('apLinkGo', ui.linkBusy ? 'Looking…' : 'Connect', { cls: 'pri', off: ui.linkBusy })}</div><p id="apurlbad" class="${ui.linkFault ? 'badt' : 'dim'}" style="margin-top:8px">${esc(ui.linkFault || 'The app’s help pages call this its MCP link. Only add apps you trust.')}</p>`)}</section></div>`;
  }

  function after(body) {
    const box = body.querySelector('.apx'); if (!box) return;
    const seen = new Map();
    for (const el of box.querySelectorAll('[data-fl]')) {
      const k = el.dataset.fl, p = { x: el.offsetLeft, y: el.offsetTop }, o = ui.at.get(k); seen.set(k, p);
      if (o && !calm() && (o.x !== p.x || o.y !== p.y)) el.animate([{ transform: `translate(${o.x - p.x}px,${o.y - p.y}px)` }, { transform: 'none' }], { duration: 320, easing: GLIDE });
    }
    ui.at = seen;
    const f = ui.fly; if (!f) return;
    const to = box.querySelector(`[data-k="ap-${CSS.escape(f.id)}"] .apl`); if (!to) return;
    ui.fly = null; fly(f, to);
  }
  function fly({ from, html }, to) {
    if (calm()) return;
    const m = to.closest('.apm').getBoundingClientRect(), lift = new DOMMatrix(getComputedStyle(to.closest('.apr')).transform).m42;
    const t = { width: to.offsetWidth, left: m.left + (m.width - to.offsetWidth) / 2, top: m.top - lift + (m.height - to.offsetHeight) / 2 };
    if (!t.width || t.top < 0) return;
    const ghost = document.createElement('div'); ghost.className = 'apghost'; ghost.innerHTML = html; document.body.append(ghost);
    const dx = t.left - from.left, dy = t.top - from.top, k = t.width / from.width;
    Object.assign(ghost.style, { left: from.left + 'px', top: from.top + 'px' });
    to.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 520 });
    ghost.animate([{ transform: 'none' }, { transform: `translate(${dx * .35}px,${dy * .55 - 26}px) scale(${k * 1.35}) rotate(-6deg)`, offset: .45 }, { transform: `translate(${dx}px,${dy}px) scale(${k})` }], { duration: 520, easing: GLIDE }).finished.catch(() => {}).then(() => ghost.remove());
  }
  function take(next) {
    for (const a of next.apps) {
      if (ui.was[a.id] === 'wait' && a.state === 'in' && !a.wait) { ui.yay[a.id] = true; setTimeout(() => { delete ui.yay[a.id]; draw(); }, 1500); }
      ui.was[a.id] = a.wait ? 'wait' : a.state;
    }
    D().apps = next; draw();
  }
  let polling = 0;
  const news = () => { if (BrokSettings.at('plugins')) api('apps').then(take).catch(() => {}); };
  const enter = () => { clearInterval(polling); ui.at = new Map(); ui.was = {}; if (D().apps) take(D().apps); polling = setInterval(() => { if (!BrokSettings.at('plugins')) return clearInterval(polling); if (D().apps?.apps.some(a => a.wait)) news(); }, 3000); };
  const leave = () => { clearInterval(polling); Object.assign(ui, { q: '', ask: '', link: false, linkFault: '', yay: {} }); };
  const op = async (name, body) => take(await api(name, body));
  async function shut(id, el) {
    const r = el.closest('.apr'); ui.ask = '';
    if (!calm()) await r.animate([{ height: r.offsetHeight + 'px', opacity: 1, filter: 'grayscale(0)' }, { height: r.offsetHeight + 'px', opacity: .35, filter: 'grayscale(1) blur(1px)', offset: .45 }, { height: 0, minHeight: 0, opacity: 0, filter: 'grayscale(1) blur(3px)' }], { duration: 320, easing: OUT }).finished;
    ui.at.delete('ap-' + id); await op('app-remove', { id });
  }
  const does = {
    apFind: v => { ui.q = v; draw(); }, apAll: () => { ui.all = true; draw(); }, apWide: id => { ui.wide[id] = !ui.wide[id]; draw(); },
    apAsk: id => { ui.ask = id; draw(); }, apKeep: () => { ui.ask = ''; draw(); }, apDrop: (id, el) => shut(id, el),
    apOpen: id => api('app-reopen', { id }).then(r => { if (!r.ok) news(); }), apStop: id => op('app-cancel', { id }),
    apJoin: async (id, el) => {
      const A = D().apps, l = el.closest('.apr').querySelector('.apl');
      ui.q = ''; const find = document.querySelector('.apx [type=search]'); if (find) find.value = '';
      if (!A.apps.some(a => a.id === id)) {
        ui.fly = { id, from: l.getBoundingClientRect(), html: l.outerHTML };
        A.apps.unshift({ id, name: A.catalog.find(c => c.id === id).name, bots: [S.main], state: 'new', wait: true, fault: '', at: Date.now() });
      } else Object.assign(A.apps.find(a => a.id === id), { wait: true, fault: '' });
      ui.was[id] = 'wait'; delete A.faults[id]; draw();
      try { await op('app-connect', { id }); } catch { news(); }
    },
    apBot: async v => {
      const [id, bot] = v.split('|'), a = D().apps.apps.find(x => x.id === id);
      a.bots = a.bots.includes(bot) ? a.bots.filter(b => b !== bot) : [...a.bots, bot]; draw(); hop(`.apx [data-v="${CSS.escape(v)}"] .face`);
      await api('app-bots', { id, bots: a.bots }).catch(e => { toast(e.message); news(); });
    },
    apLink: () => { ui.link = !ui.link; ui.linkFault = ''; draw(); if (ui.link) setTimeout(() => document.getElementById('apurl')?.focus(), 60); },
    apLinkGo: async () => {
      const box = document.getElementById('apurl'), link = box.value.trim();
      if (!/^https?:\/\/\S+\.\S+|^http:\/\/(localhost|127)/.test(link)) { ui.linkFault = 'Enter a link that starts with https'; draw(); shake(); return; }
      ui.linkBusy = true; ui.linkFault = ''; draw();
      try { await op('app-connect', { link }); ui.link = false; delete BrokSettings.st.drafts.apurl; box.value = ''; }
      catch (e) { ui.linkFault = e.message; shake(); } finally { ui.linkBusy = false; draw(); }
    },
  };
  const shake = () => { if (!calm()) requestAnimationFrame(() => document.getElementById('apurl')?.animate([{ transform: 'none' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'none' }], { duration: 300, easing: 'ease-out' })); };
  const hop = sel => { if (!calm()) requestAnimationFrame(() => document.querySelector(sel)?.animate([{ transform: 'none' }, { transform: 'translateY(-7px) rotate(-7deg)', offset: .35 }, { transform: 'translateY(1px) rotate(3deg)', offset: .7 }, { transform: 'none' }], { duration: 420, easing: OUT })); };

  function askHtml(r) {
    const a = r.b.message.ask, me = byId(cur), n = esc(me?.name || 'The Bot'), app = a.app, st = a.status, id = esc(r.id), all = chat.all[r.id];
    const btn = (act, text, cls = '', v = '') => `<button type="button" class="btn ${cls}" data-ap="${act}" data-v="${esc(v)}">${text}</button>`;
    if (st === 'choose') {
      const list = all && chat.catalog ? chat.catalog : a.options;
      return `<div class="row apa" data-morph="ap" data-row="${id}" data-st="choose"><section aria-label="Choose an app"><h4 data-k="q">${esc(a.question)}</h4><div class="apo" data-k="o${all ? 'all' : ''}">${list.map((o, i) => `<button type="button" class="apr" style="--i:${Math.min(i, 12)}" data-k="o-${esc(o.id)}" data-ap="pick" data-v="${esc(o.id)}">${mark(o.id, o.name, 24, '')}<span class="apn"><b>${esc(o.name)}</b></span>${o.has ? '<small>Connected</small>' : ''}</button>`).join('')}${all ? '' : `<button type="button" class="apr" style="--i:${list.length}" data-k="other" data-ap="all"><span class="apm" style="--s:24px"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg></span><span class="apn"><b>Another app</b></span></button>`}</div><div class="apb" data-k="b">${btn('no', 'Do it without an app')}</div></section></div>`;
    }
    const name = esc(app?.name || 'an app');
    const h = { ask: `Let ${n} use ${name}?`, wait: `Waiting for ${name}`, in: `${name} is connected`, no: `${n} carries on without ${app ? name : 'an app'}`, gone: `${n} asked for ${name}` }[st];
    const why = { ask: esc(a.why), wait: `Finish in your browser. ${n} carries on by itself.`, in: `${who(a.bots)} may use it.`, no: '', gone: 'No longer needed.' }[st];
    return `<div class="row apa" data-morph="ap" data-row="${id}" data-st="${st}"><section role="status">${app ? mark(app.id, app.name, 38, { wait: 'wait', no: 'out', gone: 'out' }[st] || '') : ''}<div class="apt"><h4 data-k="h-${st}">${h}${st === 'in' ? TICK : ''}</h4>${why ? `<p data-k="w-${st}" class="${st === 'wait' ? 'shim' : ''}">${why}</p>` : ''}${a.fault && st === 'ask' ? `<p data-k="bad" class="warn" role="alert">${esc(a.fault)}</p>` : ''}
      ${st === 'ask' ? `<div class="apw" data-k="who"><span>Who gets in</span><div class="apf all" role="group" aria-label="Who may use ${name}">${faces(a.bots, app.name, { tag: 'data-ap="bot"', val: b => b, locked: cur })}</div></div><div class="apb" data-k="b-ask">${btn('connect', app.has ? `Let ${n} in` : a.fault ? 'Try again' : `Connect ${name}`, 'pri')}${a.picked ? btn('back', 'Pick another') : ''}${btn('no', 'Not now')}</div>` : ''}
      ${st === 'wait' ? `<div class="apb" data-k="b-wait">${btn('reopen', 'Open it again')}${btn('cancel', 'Cancel')}</div>` : ''}</div></section></div>`;
  }
  function morph(el, fresh) {
    const box = document.getElementById('chat'), stick = box.scrollHeight - box.scrollTop - box.clientHeight < 140, h = el.offsetHeight, was = el.dataset.st;
    el.dataset.st = fresh.dataset.st; paint(el, fresh.innerHTML);
    if (was !== 'in' && el.dataset.st === 'in') { const m = el.querySelector('.apm'); el.classList.add('fresh'); m?.classList.add('yay'); setTimeout(() => m?.classList.remove('yay'), 1500); }
    const to = el.offsetHeight;
    if (to !== h && !calm()) { el.animate([{ height: h + 'px' }, { height: to + 'px' }], { duration: 260, easing: GLIDE }); }
    if (stick) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  }
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-ap]'); if (!t || t.getAttribute('aria-disabled') === 'true') return;
    const row = t.closest('[data-row]').dataset.row, act = t.dataset.ap, v = t.dataset.v;
    try {
      if (act === 'all') { chat.catalog ??= await api('apps').then(s => s.catalog.map(c => ({ ...c, has: s.apps.some(a => a.id === c.id && a.state === 'in') }))); chat.all[row] = true; return schedule(); }
      if (act === 'bot') { const a = rows.get(row).b.message.ask; hop(`[data-row="${CSS.escape(row)}"] [data-v="${CSS.escape(v)}"] .face`); return await api('app-reply', { id: row, act: 'bots', bots: a.bots.includes(v) ? a.bots.filter(b => b !== v) : [...a.bots, v] }); }
      await api('app-reply', { id: row, act, app: v });
    } catch (er) { toast(er.message); }
  });
  function stepText(b, now) {
    const d = b.detail || {}, id = Object.keys(window.AppLogos).find(k => k === String(d.app || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
    return !d.app ? 'Looked at your apps' : `${id ? `<span class="apin">${logo(id, d.app, 13)}</span>` : ''}${esc(d.app)}${d.act ? ` <span class="dim">${esc(d.act)}</span>` : ` <span class="dim">${now ? 'seeing what it can do' : 'saw what it can do'}</span>`}`;
  }
  return { html, after, enter, leave, news, does, askHtml, morph, stepText };
})();
