(() => {
  const { esc, ICONS, seg, button, row, fold, face, toggle } = Kit, { D, st, page, load, draw, go, problem, draft } = BrokSettings, G = BrokLogos, MP = ModelPicker;
  const { SERVICE, img, family, mark } = MP;
  const logo = src => `<div class="logo">${src ? img(src, 18) : '<span>?</span>'}</div>`;
  const day = ms => new Date(ms).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const PICK_ROW = 57, POLL_MS = 1000, SWAP_MS = 130, FOCUS_MS = 60;
  const pick = st.pick = { id: '', box: '', y: 0, sw: '' };
  let opener = null, poll = 0;

  const share = () => {
    const sum = {}; let all = 0;
    for (const d of (D.usage?.days ?? []).slice(-30)) for (const [id, v] of Object.entries(d.bots)) { sum[id] = (sum[id] || 0) + v; all += v; }
    return id => all && sum[id] ? (sum[id] / all < .01 ? 'under 1% of usage' : `${Math.round(sum[id] / all * 100)}% of usage`) : '';
  };
  const pill = (id, b, none) => `<button type="button" class="mp${pick.sw === id ? ' sw' : ''}" data-do="pick" data-v="${id}" aria-haspopup="dialog" aria-expanded="${pick.id === id}"><span class="lb">${b ? `${MP.icon(mark(b), b.harness, 15)}<span class="el">${esc(b.name)} <span class="dim">${esc(b.where)}${b.who ? `, ${esc(b.who)}` : ''}</span></span>` : `<span>${none}</span>`}</span>${ICONS.chev()}</button>`;
  const current = () => pick.id === 'routines' ? D.models.routines : D.models.bots.find(b => b.id === pick.id)?.brain;
  const picker = MP.create({
    data: () => D.models, week: () => D.week, current, main: () => !!D.models.bots.find(b => b.id === pick.id)?.main, redraw: draw, choose, addKey: () => go('keys'),
    none: () => pick.id === 'routines' && { name: 'The same model as each Bot', note: 'What most people want' }, accounts: () => pick.id !== 'routines',
  });
  function openPick(id, el) {
    if (pick.id === id) return shut();
    opener = el;
    Object.assign(pick, { id, box: el.closest('.rows').dataset.k, y: el.closest('.rw').offsetTop + PICK_ROW - 5 }); picker.open();
    draw();
    setTimeout(() => { const p = document.querySelector('.bset .pick.open'); p?.scrollIntoView({ block: 'nearest', behavior: Kit.calm() ? 'auto' : 'smooth' }); p?.querySelector('.op1:not(:disabled)')?.focus({ preventScroll: true }); }, FOCUS_MS);
  }
  function shut() { const o = opener; pick.id = ''; draw(); o?.focus({ preventScroll: true }); }
  async function choose(brain) {
    const id = pick.id;
    shut(); pick.sw = id; draw();
    try {
      if (id === 'routines') D.models.routines = (await api('model-routines', { brain })).routines;
      else D.models.bots.find(b => b.id === id).brain = (await api('model-choose', { agentId: id, brain })).brain;
    } finally { setTimeout(() => { pick.sw = ''; draw(); }, SWAP_MS); }
    if (id === cur) window.modelChanged?.();
  }
  const popover = key => { const on = pick.id && pick.box === key; return `<div class="pick${on ? ' open' : ''}"${on ? '' : ' inert'} style="top:${pick.y}px" role="dialog" aria-label="Choose a model">${on ? picker.html() : ''}</div>`; };
  const scrim = () => pick.id ? '<button type="button" class="scrim" data-do="shut" aria-label="Close the model list" tabindex="-1"></button>' : '';

  const OUT = { wait: ['Bots wait until it is back', 'Routines are skipped. Brok still answers you.'], key: ['Bots carry on with your Anthropic key', 'You pay for each run until the plan is back.'], local: ['Bots carry on with', 'Free and slower. They go back to Claude by themselves.'], account: ['Bots carry on with another Claude account', 'Their chats move with them, and they go back by themselves.'] };
  function fit(m, gb) { return m.need > gb ? ['Too big', 'n'] : m.need > gb * .7 ? ['Tight', 'a'] : m.need > gb * .42 ? ['Fits', ''] : ['Room to spare', '']; }
  const minutes = p => p.speed > 0 ? `, ${Math.max(1, Math.round((p.total - p.done) / p.speed / 60))} min left` : '';
  function localModels() {
    const O = D.models.ollama, base = 7, look = O.models.find(m => m.id === st.look) || O.models.find(m => m.ready) || O.models[0], free = Math.round(O.memGB - base - look.need);
    const tone = look.need > O.memGB ? 'var(--bad)' : free < 0 ? 'var(--warn)' : 'var(--pinkt)';
    const note = look.need > O.memGB ? `${look.id} needs about ${look.need} GB, so it cannot run here.` : free < 0 ? `${look.id} needs about ${look.need} GB while it works. Close heavy apps such as Chrome first, or it will be slow.` : `${look.id} leaves about ${free} GB free while a Bot works. You can keep your apps open.`;
    const rows = O.models.map(m => {
      const [word, t] = fit(m, O.memGB), p = O.pull?.id === m.id ? O.pull : null, never = m.need > O.memGB;
      const right = m.ready ? `<span class="okay">${ICONS.tick()}${m.tools ? 'Ready' : 'Chat only'}</span>`
        : p && !p.error ? `<div class="g"><div class="bar"><i style="transform:scaleX(${p.total ? (p.done / p.total).toFixed(3) : 0})"></i></div><small class="num">${p.total ? `${(p.done / 1e9).toFixed(1)} of ${(p.total / 1e9).toFixed(1)} GB${minutes(p)}` : 'Starting…'}</small></div><button type="button" class="lnk" data-do="stopPull">Stop</button>`
        : never ? '<span class="dim">Needs more memory</span>' : button('pull', p?.error ? 'Try again' : 'Download', { v: m.id, off: !!O.pull && !O.pull.error });
      return `<div class="rw hv" data-k="${esc(m.id)}" data-fit="${esc(m.id)}">${logo(family(m.id))}<button type="button" class="g" data-do="look" data-v="${esc(m.id)}"><b>${esc(m.id)}</b><small${p?.error ? ' class="badt"' : ''}>${p?.error ? esc(p.error) : `${m.gb} GB. ${esc(m.note)}`}</small></button><span class="fit"><i class="dot ${t}"></i>${word}</span><div class="act1">${right}</div></div>`;
    }).join('');
    const memW = Math.min(100 - base / O.memGB * 100, look.need / O.memGB * 100).toFixed(1);
    return `<div class="mem" role="img" aria-label="Other apps about ${base} GB, ${esc(look.id)} about ${look.need} GB, of ${O.memGB} GB"><i style="width:${(base / O.memGB * 100).toFixed(1)}%;background:#3a3a3d">Other apps, ${base} GB</i><i style="width:${memW}%;background:${tone};color:#121212">${esc(look.id)}, about ${look.need} GB</i></div><p class="dim num" style="font-size:12.5px;margin-top:8px;min-height:20px">${esc(note)}</p><div style="margin-top:6px">${rows}</div>`;
  }
  function coverRows(M) {
    const on = M.planOut.accounts || [];
    return `<div class="rows" data-k="covers">${(M.covers || []).map(c => row(c.name, on.includes(c.id) ? 'Steps in when another account runs out' : c.current ? 'Your Bots run on this one. It does not step in for the others.' : 'Does not step in', toggle('cover', on.includes(c.id), `${c.name} steps in`, c.id), { key: 'cv' + c.id, left: logo(G.Claude) })).join('')}</div>${on.length ? '' : '<p class="dim" style="font-size:12.5px;margin-top:8px">Turn on at least one account, or Bots will wait.</p>'}`;
  }
  const ABOUT = {
    '': "What thinks for each Bot, and where it runs. Changes apply from the Bot's next turn.",
    plan: 'What your Bots do when the plan is used up, and whether they run through Claude Code.',
    local: 'Open models that run on this computer, or on a model server of your own.',
    cli: name => `${name} runs on this computer with its own sign in. Brok starts it for each Bot you give it to.`,
  };
  const OPENS = { key: 'keys', server: 'models/local' };
  const view = () => { const s = st.sub && D.models && MP.sources(D.models, D.week).find(x => x.id === st.sub); return s && !OPENS[s.id] ? s : null; };
  function sourceRows(M) {
    return MP.sources(M, D.week).filter(s => s.there || s.id.startsWith('cli:')).map(s => `<button type="button" class="rw hv" data-k="${esc(s.id)}" data-do="go" data-v="${esc(OPENS[s.id] || `models/${s.id}`)}"><div class="logo">${MP.badge(s)}</div><div class="g"><b>${esc(s.name)}</b><small>${esc(s.note)}</small></div><span class="dim stat">${esc(s.state)}</span><span class="fwd">${ICONS.chev(12)}</span></button>`).join('');
  }
  function overview(M) {
    const pct = share(), main = M.bots.find(x => x.main)?.id;
    const bots = M.bots.map(b => `<div class="rw" data-k="${b.id}">${face(b, main, 32)}<div class="g"><b>${esc(b.name)}</b><small class="el">${esc(b.purpose)}</small></div><span class="dim num shr">${pct(b.id)}</span>${pill(b.id, b.brain)}</div>`).join('');
    return `${scrim()}<div class="sec"><h3>Each Bot</h3><div class="rows" data-k="bots">${bots}${popover('bots')}</div></div>
      <div class="sec"><h3>Every Bot</h3><div class="rows" data-k="every">${row('Routines', 'Scans and scheduled jobs. A lighter model here saves the most.', pill('routines', M.routines, 'Same as the Bot'), { key: 'rt' })}${popover('every')}</div>
        ${row('Bots without a choice of their own', 'New Bots start with this on your plan', seg('defModel', M.claudeModels.filter(m => !m.credits && !m.older).map(m => [m.id, m.name]), M.defaultModel, 'Model for new Bots'))}</div>
      <div class="sec"><h3>Where models come from</h3><p>Open one to set it up.</p><div class="rows srcs" data-k="srcs">${sourceRows(M)}</div></div>`;
  }
  function planView(M) {
    const w = D.week?.weekly, out = M.planOut, localName = out.model || M.ollama.models.find(m => m.ready && m.tools)?.id;
    const title = out.how === 'local' ? `${OUT.local[0]} ${localName || 'an open model'} on this computer` : OUT[out.how][0];
    const now = row(M.claude ? w ? `${100 - w.percent}% of the week left` : 'Ready' : 'Not connected', w?.resetAt ? `Back to full ${day(w.resetAt)}` : M.claude ? 'Through Claude Code on this computer' : 'Install Claude Code to use a plan', button('go', 'Accounts and keys', { v: 'keys' }), { left: logo(G.Claude) });
    const on = a => M.bots.filter(b => b.brain.via === 'plan' && b.brain.account === a.id).map(b => b.name).join(', ');
    const logins = (M.accounts || []).length > 1 ? `<div class="sec"><h3>Your Claude logins</h3><p>Choose one for a Bot where you choose its model.</p><div class="rows">${M.accounts.map(a => row(a.name, [MP.planNote(a), on(a) ? `Runs ${on(a)}` : 'No Bot runs on it'].filter(Boolean).join('. '), a.current ? '<span class="dim stat">For Bots without a choice</span>' : '', { key: a.id, left: logo(G.Claude) })).join('')}</div></div>` : '';
    return `<div class="sec"><h3>This week</h3>${now}</div>${logins}
      <div class="sec"><h3>When the plan runs out</h3>${row(title, OUT[out.how][1], seg('planOut', [['wait', 'Wait'], ['key', 'Use a key'], ['local', 'This computer'], ['account', 'Other account']], out.how, 'When the plan runs out'))}${out.how === 'account' ? coverRows(M) : ''}</div>
      ${M.claude ? `<div class="sec"><h3>Without Claude Code</h3>${row('Run every Bot straight on a key', "Bots lose their plugins and connectors. Only for when you don't want Claude Code.", toggle('agentMode', M.mode === 'api', 'Run every Bot straight on a key'))}</div>` : ''}`;
  }
  function localView(M) {
    const O = M.ollama, n = M.server.models.length;
    return `<div class="sec"><div class="shd"><div><h3>Open models</h3><p>Pick one to see how it fits in your ${O.memGB} GB of memory before you download it.</p></div>${O.running ? `<span class="dim stat"><i class="dot"></i>Ollama ${esc(O.version)} is running</span>` : '<a class="b" href="https://ollama.com/download" target="_blank">Get Ollama</a>'}</div>${O.running ? localModels() : '<p class="dim" style="margin-top:14px">Ollama runs open models on this computer. Install it and open it, then come back here.</p>'}</div>
      <div class="sec"><h3>A model server of your own</h3><div class="rw">${logo(G['LM Studio'])}<div class="g"><b>Another model server</b><small>${M.server.url ? `Connected, ${n} ${n === 1 ? 'model' : 'models'}` : 'LM Studio, llama.cpp, vLLM and others'}</small></div><input class="fld" id="srv" style="width:230px" placeholder="http://127.0.0.1:1234/v1" aria-label="Server address" data-in="keep" value="${draft('srv', M.server.url)}"><input class="fld" id="srvKey" type="password" autocomplete="off" style="width:130px" placeholder="Key, if needed" aria-label="Server key" data-in="keep" value="${draft('srvKey', '')}">${button('connect', st.srvBusy ? 'Looking…' : M.server.url && (st.drafts.srv ?? M.server.url) === M.server.url ? 'Check again' : 'Connect', { off: st.srvBusy })}</div></div>`;
  }
  function cliView(M, s) {
    const id = s.id.slice(4), c = M.clis[id], users = M.bots.filter(b => b.brain.via === 'cli' && b.brain.provider === id).map(b => b.name);
    const how = c.ready ? [c.note, c.version && `Version ${c.version}`].filter(Boolean).join('. ') : c.installed ? `${c.fix}, then come back` : `Install ${c.name}, then come back`;
    const status = row(c.ready ? 'Ready to use' : c.problem, how, c.ready ? `<span class="okay">${ICONS.tick()}Ready</span>` : '', { left: `<div class="logo">${MP.badge(s)}</div>` });
    const models = c.models.map(m => row(m.name, m.note, '', { key: m.id })).join('');
    return `<div class="sec"><h3>On this computer</h3><div class="rows">${status}${row('Bots that use it', users.join(', ') || 'None yet')}${row('What it costs', `Whatever your ${c.name} sign in is billed. Brok adds nothing.`)}</div></div>
      ${models ? `<div class="sec"><h3>Its models</h3><p>Choose one for a Bot under Each Bot on the Models page.</p><div class="rows">${models}</div></div>` : ''}`;
  }
  function modelsHtml() {
    const M = D.models; if (!M) return problem('models') || '<p class="dim" style="margin-top:22px">Looking at what you have…</p>';
    const s = view();
    return !s ? overview(M) : s.id === 'plan' ? planView(M) : s.id === 'local' ? localView(M) : cliView(M, s);
  }
  function watchPull() {
    clearInterval(poll);
    poll = setInterval(() => { if (!BrokSettings.at('models')) return clearInterval(poll); if (D.models?.ollama.pull && !D.models.ollama.pull.error) load('models'); }, POLL_MS);
  }
  page('models', {
    title: () => view()?.name || 'Models', sub: () => { const s = view(); return !s ? ABOUT[''] : s.id.startsWith('cli:') ? ABOUT.cli(s.name) : ABOUT[s.id]; }, needs: ['models', 'week', 'usage'], html: modelsHtml, enter: watchPull, leave: () => { pick.id = ''; clearInterval(poll); },
    after: b => { if (b._look) return; b._look = 1; b.addEventListener('pointerover', e => { const id = e.target.closest('[data-fit]')?.dataset.fit; if (id && id !== st.look && BrokSettings.at('models')) { st.look = id; draw(); } }); },
    keys: e => { if (!pick.id) return false; if (e.key === 'Escape') { shut(); return true; } return picker.keys(e); },
    does: {
      pick: openPick, shut, ...picker.does,
      look: v => { st.look = v; draw(); }, stopPull: async () => { await api('ollama-stop'); load('models'); },
      pull: async v => { st.look = v; await api('ollama-get', { id: v }); await load('models'); },
      planOut: async v => { D.models.planOut = await api('plan-out', { how: v }); draw(); },
      cover: async id => { const on = D.models.planOut.accounts || []; D.models.planOut = await api('plan-out', { how: 'account', accounts: on.includes(id) ? on.filter(x => x !== id) : [...on, id] }); draw(); },
      defModel: async v => { D.models.defaultModel = v; draw(); await api('model-default', { model: v }); load('models'); },
      agentMode: async (v, el) => { await api('agent-mode', { mode: el.classList.contains('on') ? 'claude' : 'api' }); load('models'); },
      connect: async () => { st.srvBusy = true; draw(); try { await api('server-connect', { url: st.drafts.srv ?? D.models.server.url, key: st.drafts.srvKey }); delete st.drafts.srv; delete st.drafts.srvKey; } finally { st.srvBusy = false; load('models'); } },
    },
  });

  const JOBS = [['thinking', 'Thinking'], ['voice', 'Voice'], ['pictures', 'Pictures'], ['video', 'Video']];
  const SHAPES = [[/^sk-ant-/, 'anthropic'], [/^sk-or-/, 'openrouter'], [/^AIza/, 'google'], [/^gsk_/, 'groq'], [/^xai-/, 'xai'], [/^r8_/, 'replicate'], [/^[0-9a-f]{32,}$/i, 'deepgram'], [/^[0-9a-f-]{20,}:/i, 'fal'], [/^sk-/, 'openai']];
  const kp = { key: '', want: '', saving: 0, last: '', open: '', drop: '', add: '', renaming: '', note: '', link: false };
  const whose = k => (SHAPES.find(([re]) => re.test(k.trim())) ?? [])[1] || kp.want;
  const JOB_NAME = Object.fromEntries(JOBS);
  function found() {
    const id = whose(kp.key), s = D.keys?.find(k => k.id === id);
    const mine = s ? `<b>This is ${/^[aeiox]/i.test(s.name) ? 'an' : 'a'} ${esc(s.name)} key</b><small class="dim">Ends in ${esc(kp.key.trim().slice(-4))}. ${kp.saving === 1 ? 'Asking if it works…' : 'Not saved yet.'}</small>` : '<b>Brok does not know this key</b><small class="dim">Check that you copied all of it, or press Add next to the service below.</small>';
    const text = ['Check and save', 'Checking…', 'Saved'][kp.saving];
    return `<div class="fnd">${logo(s && G[SERVICE[s.id]])}<div class="g">${mine}</div><div class="uns">${s ? s.does.map((j, i) => `<span class="un" data-k="${s.id + j}" style="--d:${60 + i * 45 - i * i * 4}ms">${JOB_NAME[j]}</span>`).join('') : ''}</div>${s ? button('saveKey', `${kp.saving === 2 ? ICONS.tick(15) : ''}<span class="sws" data-k="s${kp.saving}">${text}</span>`, { cls: 'pri wide1', off: kp.saving > 0 }) : ''}</div>`;
  }
  const media = kind => D.media?.[kind] || 'auto';
  function manage(k) {
    if (kp.open !== k.id) return '';
    const m = D.media?.providers.find(p => p.id === k.id);
    const kinds = m ? [['image', 'Make pictures with this key', 'pictures'], ['video', 'Make videos with this key', 'video']].filter(x => m[x[0]]) : [];
    const uses = kinds.map(([kind, t, job]) => `<div class="mg"><span class="g">${t}</span><input class="fld" style="width:220px" aria-label="Model for ${job}" id="md-${k.id}-${kind}" data-ch="mediaModel" data-kind="${k.id}.${kind}" value="${esc(m[kind + 'Model'])}">${Kit.toggle('mediaUse', k.uses.includes(job), t, `${kind}:${k.id}`)}</div>`).join('');
    const think = k.does.includes('thinking') ? `<div class="mg"><span class="g">Choose which Bots think with it</span>${button('go', 'Open Models', { v: 'models' })}</div>` : '';
    return `<div class="mgs">${think}${uses}${k.id === 'deepgram' ? `<div class="mg"><span class="g">Choose Brok's voice</span>${button('go', 'Open Voice', { v: 'voice' })}</div>` : ''}<div class="mg"><a class="g" href="${esc(k.url)}" target="_blank">See it on ${esc(k.name)}</a>${button('want', 'Replace key', { v: k.id })}${button('dropKey', kp.drop === k.id ? `Remove ${esc(k.name)} key` : 'Remove', { v: k.id, cls: 'red' })}</div></div>`;
  }
  function keysTable() {
    const K = D.keys; if (!K) return problem('keys');
    const list = [...K.filter(k => k.last4), ...K.filter(k => !k.last4)];
    return `<div class="scr"><table class="t"><thead><tr><th scope="col" style="width:35%">Service</th>${JOBS.map(j => `<th scope="col" class="c" style="width:11%">${j[1]}</th>`).join('')}<th scope="col" class="e" style="width:21%"><span class="sr-only">Actions</span></th></tr></thead><tbody>${list.map(k => {
      const has = !!k.last4;
      return `<tr data-k="${k.id}" class="${kp.last === k.id ? 'new' : ''}${kp.open === k.id ? ' opn' : ''}"><th scope="row"><div class="nm1">${logo(G[SERVICE[k.id]])}<div><b>${esc(k.name)}</b><small>${has ? `Ends in ${esc(k.last4)}` : 'Not added'}</small></div></div></th>${JOBS.map(([j]) => `<td class="c">${k.uses.includes(j) ? `<span class="mk use" role="img" aria-label="In use">${ICONS.tick(12)}</span>` : k.does.includes(j) ? '<span class="mk can" role="img" aria-label="Can do this"></span>' : ''}</td>`).join('')}<td class="e">${has ? button('manage', kp.open === k.id ? 'Close' : 'Manage', { v: k.id, cls: 'no', more: ` aria-expanded="${kp.open === k.id}"` }) : button('want', 'Add', { v: k.id })}</td></tr>${has ? `<tr class="mr" data-k="m${k.id}"><td colspan="6">${fold(kp.open === k.id, manage(k))}</td></tr>` : ''}`;
    }).join('')}</tbody></table></div>`;
  }
  function accountsHtml() {
    const A = D.accounts; if (!A) return problem('accounts') || '<p class="dim" style="margin-top:12px">Checking who is signed in…</p>';
    const main4 = D.keys?.find(k => k.id === 'anthropic')?.last4;
    return A.accounts.filter(a => a.kind !== 'key' || a.current || a.label || a.last4 !== main4).map(a => {
      const s = a.status || {}, key = a.kind === 'key', plan = s.plan && s.plan[0].toUpperCase() + s.plan.slice(1);
      const name = a.label || s.email || (key ? `Anthropic key ending ${a.last4}` : a.kind === 'default' ? "This computer's Claude login" : 'Claude account');
      const wk = (D.meters?.[a.id] || []).find(m => /week.*all/i.test(m.label)) || D.meters?.[a.id]?.[0];
      const note = !s.loggedIn ? 'Not signed in' : [key ? 'You pay for what is used' : plan ? `${plan} plan` : s.org, a.where ? `in ${a.where}` : '', a.limit ? `out of ${key ? 'credit' : 'usage'} ${a.limit.until ? `until ${day(a.limit.until)}` : 'for now'}` : a.current ? 'your Bots run on this one' : ''].filter(Boolean).join(', ');
      const meter = wk ? `<div style="width:170px"><div class="bar"><i style="transform:scaleX(${Math.min(1, wk.percent / 100)});background:${wk.percent >= 80 ? 'var(--warn)' : '#f5f5f5'}"></i></div><small class="num" style="margin-top:5px">${wk.percent}% ${/week/i.test(wk.label) ? 'of the week' : ''} used</small></div>` : '';
      const right = kp.renaming === a.id ? `<input class="fld" id="ren" aria-label="Name for this account" value="${esc(a.label || '')}" placeholder="Work account" data-ch="renamed">` : a.current ? '<span class="b no" style="cursor:default">In use</span>' : s.loggedIn ? button('useAcct', 'Use this one', { v: a.id }) : '';
      const drop = !a.current && (a.kind === 'brok' || a.kind === 'folder' || key) ? button('dropAcct', kp.drop !== a.id ? 'Remove' : a.kind === 'folder' ? 'Remove, it stays signed in' : 'Sign out and remove', { v: a.id, cls: kp.drop === a.id ? 'red' : 'no' }) : '';
      return `<div class="rw" data-k="${a.id}">${logo(key ? G.Anthropic : G.Claude)}<div class="g"><b>${esc(name)}</b><small>${esc(note[0].toUpperCase() + note.slice(1))}</small></div>${meter}${kp.renaming === a.id ? '' : button('rename', 'Rename', { v: a.id, cls: 'no' })}${drop}${right}</div>`;
    }).join('') + (kp.add ? `<div class="rw" data-k="adding">${logo(G.Claude)}<div class="g"><b>Finish signing in in your browser</b><small>This list updates by itself when you are done</small></div>${Kit.wave}${button('cancelAcct', 'Cancel', { cls: 'no' })}</div>` : '')
      + (kp.note ? `<div class="rw" data-k="note">${logo(G.Claude)}<div class="g"><b>No account was added</b><small>${esc(kp.note)}</small></div>${button('hideNote', 'OK', { cls: 'no' })}</div>` : '')
      + (A.found || []).map(f => `<div class="rw" data-k="found:${esc(f.dir)}">${logo(G.Claude)}<div class="g"><b>${esc(f.email || 'Claude login')}</b><small>Already signed in on this computer, in ${esc(f.where)}</small></div>${button('linkAcct', 'Add this one', { v: f.dir })}</div>`).join('')
      + (kp.link ? `<div class="rw" data-k="linking">${logo(G.Claude)}<div class="g"><input class="fld" id="lnk" style="width:100%" aria-label="Folder with a Claude login" placeholder="~/.claude-work" autocomplete="off" spellcheck="false" data-ch="linked"><small style="margin-top:5px">The folder that Claude login lives in. Brok uses it as it is and never signs it out.</small></div>${button('linkCancel', 'Cancel', { cls: 'no' })}</div>` : '');
  }
  function keysHtml() {
    const typed = kp.key.trim().length > 5, want = kp.want && D.keys?.find(k => k.id === kp.want)?.name;
    return `<div style="margin-top:24px"><div class="paste"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#c4c4c6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/></svg><input type="password" id="anykey" value="${esc(kp.key)}" data-in="typeKey" placeholder="${want ? `Paste your ${esc(want)} key` : 'Paste any key. Brok works out whose it is.'}" aria-label="Paste any key" autocomplete="off">${button('paste', kp.key ? 'Clear' : 'Paste', { cls: kp.key ? 'no' : '' })}</div>${fold(typed, found())}</div>
      <div class="sec"><div class="shd"><h3>Claude accounts</h3><span style="display:flex;gap:18px"><button type="button" class="lnk" data-do="linkOpen"${kp.link ? ' disabled' : ''}>Use a folder</button><button type="button" class="lnk" data-do="addAcct"${kp.add ? ' disabled' : ''}>Add an account</button></span></div>${accountsHtml()}</div>
      <div class="sec"><div class="shd"><div><h3>Keys</h3><p>One key can do several jobs. A filled mark is doing that job now, a ring means it could.</p></div></div>${keysTable()}</div>`;
  }
  const seeKey = () => { const i = document.getElementById('anykey'); i?.closest('.pg').scrollTo({ top: 0, behavior: Kit.calm() ? 'auto' : 'smooth' }); i?.focus({ preventScroll: true }); };
  async function saveKey() {
    if (kp.saving) return;
    kp.saving = 1; draw();
    try {
      const { id } = await api('key-add', { key: kp.key, service: kp.want });
      kp.saving = 2; draw();
      setTimeout(() => { Object.assign(kp, { saving: 0, key: '', want: '', last: id }); document.getElementById('anykey') && (document.getElementById('anykey').value = ''); load('keys'); load('media'); setTimeout(() => { kp.last = ''; }, 2000); }, 900);
    } catch (e) { kp.saving = 0; draw(); throw e; }
  }
  async function addAccount() {
    kp.note = ''; kp.add = (await post('/brok/accounts/add', {})).id; draw();
    const t = setInterval(async () => {
      await load('accounts');
      if (D.accounts?.signingIn.includes(kp.add)) return;
      clearInterval(t);
      const added = D.accounts?.accounts.some(a => a.id === kp.add);
      kp.note = added ? '' : D.accounts?.signInNotes?.[kp.add] || '';
      toast(added ? 'Account added. Choose Use this one to move your Bots to it.' : kp.note ? 'No account was added' : 'Signing in was not finished'); kp.add = ''; load('meters'); draw();
    }, 3000);
  }
  async function linkFolder(dir) {
    await post('/brok/accounts/link', { dir });
    kp.link = false; toast('Account added. Choose Use this one to move your Bots to it.'); load('accounts'); load('meters');
  }
  page('keys', {
    title: 'Accounts and keys', sub: 'Everything Brok signs in to, in one place. Keys stay in the keychain and Bots never see them.', needs: ['keys', 'accounts', 'meters', 'media'], html: keysHtml, leave: () => { Object.assign(kp, { key: '', drop: '', want: '', note: '', link: false }); },
    keys: e => { if (e.key === 'Enter' && e.target.id === 'anykey' && whose(kp.key)) { saveKey().catch(er => toast(er.message)); return true; } return false; },
    does: {
      typeKey: v => { kp.key = v; if (!v) kp.want = ''; draw(); }, saveKey,
      paste: async () => { const i = document.getElementById('anykey'); if (kp.key) { i.value = kp.key = ''; kp.want = ''; } else { const t = await navigator.clipboard.readText().catch(() => ''); if (t.trim() && !/\s/.test(t.trim())) i.value = kp.key = t.trim(); else { toast('Copy a key first, or type it here'); i.focus(); } } draw(); },
      want: id => { Object.assign(kp, { want: id, key: '', open: '' }); draw(); seeKey(); },
      manage: id => { Object.assign(kp, { open: kp.open === id ? '' : id, drop: '' }); draw(); },
      dropKey: async id => { if (kp.drop !== id) { kp.drop = id; return draw(); } kp.drop = ''; await api('key-remove', { id }); kp.open = ''; load('keys'); load('media'); },
      mediaUse: async (v, el) => { const [kind, id] = v.split(':'); await post('/brok/media/set', { [kind]: el.classList.contains('on') ? 'auto' : id }); load('media'); load('keys'); },
      mediaModel: async (v, el) => { await post('/brok/media/set', { models: { [el.dataset.kind]: v.trim() } }); toast('Saved'); load('media'); },
      linkOpen: () => { kp.link = true; draw(); setTimeout(() => document.getElementById('lnk')?.focus(), 40); },
      linkCancel: () => { kp.link = false; draw(); },
      linked: v => (v.trim() ? linkFolder(v.trim()) : (kp.link = false, draw())),
      linkAcct: linkFolder, hideNote: () => { kp.note = ''; draw(); },
      addAcct: addAccount, cancelAcct: async () => { await post('/brok/accounts/cancel', { id: kp.add }); },
      useAcct: async id => { await post('/brok/accounts/select', { id }); toast('Switched. Your Bots keep their chats.'); load('accounts'); load('week'); },
      dropAcct: async id => { if (kp.drop !== id) { kp.drop = id; return draw(); } kp.drop = ''; await post('/brok/accounts/remove', { id }); load('accounts'); },
      rename: id => { kp.renaming = id; draw(); setTimeout(() => document.getElementById('ren')?.focus(), 40); },
      renamed: async v => { const id = kp.renaming; kp.renaming = ''; await post('/brok/accounts/rename', { id, label: v.trim() }); load('accounts'); },
    },
  });
  window.goKeys = () => go('keys');
})();
