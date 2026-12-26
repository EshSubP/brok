window.BrokSettings = (() => {
  const { esc, ICONS, paint, wire, calm } = Kit;
  const D = {}, st = { page: '', sub: '', q: '', drafts: {} }, PAGES = {}, DO = {};
  const NAV = [
    ['general', 'General', '', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4'],
    ['models', 'Models', 'Thinking', 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16v4M17 18h4'],
    ['keys', 'Accounts and keys', '', 'M11 12l8-8M16 7l3 3M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'],
    ['usage', 'Usage', '', 'M4 19V11M10 19V5M16 19v-6M22 19H2'],
    ['bots', 'Bots', 'Your Bots', 'M5 9a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM10 11v2M14 11v2'],
    ['voice', 'Voice', '', 'M12 3v11M8 7v4M16 7v4M4 9v1M20 9v1M12 18v3'],
    ['plugins', 'Apps', '', 'M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5'],
    ['mac', 'This Mac', 'This computer', 'M4 5h16v11H4zM9 20h6M12 16v4'],
    ['backup', 'Backup', '', 'M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6zM9 12l2 2 4-4'],
  ];
  const FIND = [['Your name', 'general'], ['Spelling', 'general'], ['Send with command and return', 'general'], ['Updates and version', 'general'], ['Let Brok get to know you', 'general'], ['Getting started and set up', 'general'], ['Notes and Obsidian', 'general'],
    ['Model for a Bot', 'models'], ['Model for routines', 'models'], ['Ollama', 'models/local'], ['Download an open model', 'models/local'], ['LM Studio address', 'models/local'], ['When the plan runs out', 'models/plan'], ['Codex, opencode and other agent apps', 'models'],
    ['Deepgram key', 'keys'], ['Gemini key', 'keys'], ['OpenAI key', 'keys'], ['Claude account', 'keys'], ['Pictures and video', 'keys'], ['Weekly limit', 'usage'], ['Spending limits', 'usage'], ['Usage by Bot', 'usage'],
    ['Notifications', 'bots'], ['Approvals', 'bots'], ['Pause a Bot', 'bots'], ['Blocked tools', 'bots'], ['Shared logins', 'bots'], ['Microphone', 'voice'], ['Speaker', 'voice'], ['Test your voice', 'voice'], ['Background noise', 'voice'], ["Brok's voice", 'voice'], ['Who listens', 'voice'], ['Speech model on this Mac', 'voice/hear:local'], ['Whisper and Parakeet', 'voice/hear:local'], ['Mac voices', 'voice/speak:mac'], ['Speech server', 'voice/speak:server'], ['Dictation style', 'voice'], ['Sounds', 'voice'],
    ['Permissions', 'mac'], ['Screen recording', 'mac'], ['Bot computers', 'mac'], ['Bots at the same time', 'mac'], ['Speed on this Mac', 'mac'], ['Rules for using my Mac', 'mac'], ['Restore a backup', 'backup'], ['Move in from ChatGPT', 'backup'], ['Connect an app', 'plugins'], ['Notion, Linear, Stripe, Jira', 'plugins'], ['Slack, Gmail and Google Sheets', 'plugins'], ['Plugins and MCP servers', 'plugins'], ['Bot API and team key', 'plugins'], ['Share my team', 'plugins']];
  const OLD = { '/brok/setup': 'models', '/brok/setup?view=accounts': 'keys', '/brok/bots-page': 'bots', '/brok/usage-page': 'usage', '/brok/backup-page': 'backup', '/brok/plugins-page': 'plugins', '/brok/media-page': 'keys', '/brok/permissions-page': 'mac' };
  const SRC = {
    models: () => api('models'), keys: () => api('keys').then(r => r.keys), accounts: () => get('/brok/accounts'), meters: () => get('/brok/accounts-usage'), week: () => api('usage-week'), paid: () => api('usage-paid'),
    usage: () => get('/brok/usage-data?days=90'), bots: () => get('/brok/bots'), plugins: () => get('/brok/plugins'), apps: () => api('apps'), perms: () => get('/brok/permissions'), backups: () => get('/brok/backups'), status: () => get('/brok/status'),
    media: () => get('/brok/media'), prefs: () => api('prefs'), voice: () => api('voice'), upd: () => get('/brok/update'),
  };
  const NEAR_LIMIT = 80;
  let root = null, body = null, from = null, queued = 0;

  const flight = {};
  function load(name) {
    return flight[name] ??= SRC[name]().then(v => { if (v?.error) throw new Error(v.error); D[name] = v; D[name + 'Err'] = ''; }, e => { D[name + 'Err'] = e.message; }).catch(e => { D[name + 'Err'] = e.message; }).finally(() => { delete flight[name]; draw(); });
  }
  const pageOf = to => to.split('/')[0];
  const navName = id => id === 'mac' && D.status && !D.perms && D.permsErr && !/Mac/.test(navigator.platform) ? 'This computer' : NAV.find(n => n[0] === id)[1];
  function navHtml() {
    const q = st.q.trim().toLowerCase();
    if (q) {
      const hits = FIND.filter(f => f[0].toLowerCase().includes(q)).slice(0, 9);
      return `<div data-k="hits">${hits.map(([t, id]) => `<button class="ni two" data-do="go" data-v="${id}"><span><span class="el">${esc(t)}</span><small>${navName(pageOf(id))}</small></span></button>`).join('') || '<p class="dim none">No setting has that name. Try a shorter word.</p>'}</div>`;
    }
    let y = 0, at = 0;
    const items = NAV.map(([id, , group, d]) => {
      if (group) y += 28; if (id === st.page) at = y; y += 36;
      const used = id === 'usage' && D.week?.weekly?.percent;
      return `${group ? `<div class="grp">${group}</div>` : ''}<button class="ni${id === st.page ? ' on' : ''}" data-do="go" data-v="${id}"${id === st.page ? ' aria-current="page"' : ''}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>${navName(id)}${used >= NEAR_LIMIT ? `<span class="bd num">${used}%</span>` : ''}</button>`;
    }).join('');
    return `<div class="navl" data-k="nav"><div class="glide" style="transform:translateY(${at}px)"></div>${items}</div>`;
  }
  const said = v => typeof v === 'function' ? v() : v;
  const crumb = () => st.sub ? `<button type="button" class="lnk crumb" data-do="go" data-v="${st.page}">${esc(navName(st.page))}</button>` : '';
  const head = (title, sub = '') => `<div class="hd">${crumb()}<h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;
  const problem = name => D[name + 'Err'] ? `<p class="badt" role="alert" style="margin-top:14px">${esc(D[name + 'Err'])}</p>` : '';

  function draw() {
    if (!root || queued) return;
    queued = requestAnimationFrame(() => { queued = 0; now(); });
  }
  function now() {
    if (!root?.isConnected) return;
    paint(root.querySelector('.navbox'), navHtml());
    const p = PAGES[st.page];
    paint(body, `<div class="fade" data-k="${st.page}/${st.sub}">${head(p.title(), said(p.sub))}${p.html()}</div>`);
    p.after?.(body);
  }
  const settle = () => { if (document.activeElement?.matches('input, textarea, select')) document.activeElement.blur(); };
  function go(to) {
    const [id, sub = ''] = to.split('/');
    settle();
    PAGES[st.page]?.leave?.();
    Object.assign(st, { page: id, sub, q: '' });
    root.querySelector('.find input').value = '';
    now(); body.scrollTop = 0;
    PAGES[id].needs.forEach(load);
    PAGES[id].enter?.(body);
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
  }
  function open(want) {
    const id = OLD[want] || (PAGES[pageOf(want)] ? want : 'general');
    if (root?.isConnected && $('modal').classList.contains('show')) return go(id);
    from = document.activeElement;
    const m = modal(`<div class="bk bset" role="dialog" aria-modal="true" aria-label="Settings"><nav class="nav" aria-label="Settings"><label class="find">${ICONS.find}<input placeholder="Find a setting" aria-label="Find a setting" autocomplete="off" spellcheck="false" data-in="find"></label><div class="navbox"></div></nav><div class="pg"></div><button type="button" class="b no x" data-do="close" aria-label="Close settings">${ICONS.close}</button></div>`);
    m.classList.add('dim');
    root = m.firstElementChild; body = root.querySelector('.pg');
    wire(root, DO);
    addEventListener('keydown', keys, true);
    root.tabIndex = -1;
    if (!D.week) load('week');
    if (!D.status) load('status');
    go(id);
  }
  function leave() {
    if (!root) return;
    settle(); removeEventListener('keydown', keys, true);
    PAGES[st.page]?.leave?.();
    root = body = null; from?.focus?.({ preventScroll: true });
  }
  function keys(e) {
    if (!root?.isConnected) return;
    if (e.key === 'Escape' && $('menu').classList.contains('show')) return;
    if (e.key === 'Escape' && st.q && e.target.closest('.find')) { e.stopPropagation(); e.target.value = st.q = ''; return draw(); }
    if (e.key === 'Enter' && e.target.closest('.find')) return root.querySelector('.navbox .two')?.click();
    if (PAGES[st.page].keys?.(e)) { e.stopPropagation(); return; }
    if (e.key !== 'Tab') return;
    const all = [...root.querySelectorAll('button:not(:disabled),input:not(:disabled),select,textarea,a[href]')].filter(n => n.offsetParent && !n.closest('[inert]'));
    const edge = e.shiftKey ? all[0] : all.at(-1);
    if (document.activeElement === edge || document.activeElement === root && e.shiftKey) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0]).focus(); }
  }
  Object.assign(DO, {
    go: id => go(id), close: () => closeModal(),
    find: v => { st.q = v; draw(); },
    keep: (v, el) => { st.drafts[el.id] = v; },
  });
  const page = (id, def) => { PAGES[id] = { needs: [], sub: '', ...def, title: typeof def.title === 'function' ? def.title : () => def.title || navName(id) }; Object.assign(DO, def.does); };
  const draft = (id, fallback = '') => esc(st.drafts[id] ?? fallback);
  const later = '<p class="dim" style="margin-top:18px">Loading…</p>';
  const field = (id, value, { hint = '', label, width = '', kind = 'text', area = 0, save = '', more = '' }) => area
    ? `<textarea class="fld" id="${id}" rows="${area}" placeholder="${esc(hint)}" aria-label="${esc(label)}" data-in="keep"${save ? ` data-ch="${save}"` : ''}${more}>${draft(id, value)}</textarea>`
    : `<input class="fld" id="${id}" type="${kind}"${width ? ` style="width:${width}"` : ''} placeholder="${esc(hint)}" aria-label="${esc(label)}" autocomplete="off" data-in="keep"${save ? ` data-ch="${save}"` : ''}${more} value="${draft(id, value)}">`;
  const val = id => (st.drafts[id] ?? document.getElementById(id)?.value ?? '').trim();
  const size = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
  // A button that undoes something asks once more: its second press within five seconds goes through. st.sure names it.
  const confirmFirst = id => { if (st.sure === id) { st.sure = ''; return true; } st.sure = id; draw(); setTimeout(() => { if (st.sure === id) { st.sure = ''; draw(); } }, 5000); return false; };
  return { open, leave, page, load, draw, go, D, st, problem, draft, later, field, val, size, confirmFirst, navName, calm, at: id => !!root && st.page === id };
})();
