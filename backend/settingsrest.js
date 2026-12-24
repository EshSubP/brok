(() => {
  const { esc, ICONS, seg, button, row, fold, toggle, face } = Kit, { D, st, page, load, draw, go, problem, draft } = BrokSettings;
  const later = '<p class="dim" style="margin-top:18px">Loading…</p>';
  const field = (id, value, { hint = '', label, width = '', kind = 'text', area = 0, save = '', more = '' }) => area
    ? `<textarea class="fld" id="${id}" rows="${area}" placeholder="${esc(hint)}" aria-label="${esc(label)}" data-in="keep"${save ? ` data-ch="${save}"` : ''}${more}>${draft(id, value)}</textarea>`
    : `<input class="fld" id="${id}" type="${kind}"${width ? ` style="width:${width}"` : ''} placeholder="${esc(hint)}" aria-label="${esc(label)}" autocomplete="off" data-in="keep"${save ? ` data-ch="${save}"` : ''}${more} value="${draft(id, value)}">`;
  const val = id => (st.drafts[id] ?? document.getElementById(id)?.value ?? '').trim();
  const size = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
  const when1 = ms => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  let sure = '';
  const confirmFirst = id => { if (sure === id) { sure = ''; return true; } sure = id; draw(); setTimeout(() => { if (sure === id) { sure = ''; draw(); } }, 5000); return false; };

  page('general', {
    title: 'General', sub: 'You, the app and updates.', needs: ['upd'],
    html: () => {
      const v = D.upd, pref = (k, d, t, n) => row(t, n, toggle('pref', prefOn(k, d), t, `${k}:${d ? 1 : 0}`), { key: k });
      const note = !v ? 'Checking…' : v.available ? `Version ${v.latest} is ready to install` : v.error ? 'Could not check for updates just now' : 'You have the latest version';
      return `<div class="sec"><h3>You</h3>${row('Your name', 'What your Bots call you', field('gname', S.name, { hint: 'Your first name', label: 'Your name', width: '220px', save: 'myName', more: ' maxlength="40"' }))}${row('Let Brok get to know you', 'A short chat, one question at a time. You can see and remove what it learns.', '<button type="button" class="b" data-act="interview">Start</button>')}${row('Getting started', 'What your team needs, and a look round the app.', button('welcome', 'Open'))}</div>
        <div class="sec"><h3>Typing</h3>${pref('spell', true, 'Check spelling while typing', '')}${pref('cmdEnter', false, 'Send with ⌘↵', 'Enter starts a new line instead')}</div>
        <div class="sec"><h3>This version</h3>${row(`Brok ${v?.current || ''}`, note, v?.available ? '<button type="button" class="b pri" data-act="update">Update</button>' : button('checkUpd', st.checking ? 'Checking…' : 'Check for updates', { off: st.checking }))}</div>`;
    },
    does: {
      welcome: () => BrokWelcome.open(),
      myName: async v => { await api('profile', { firstName: v.trim() }); delete st.drafts.gname; await refresh(); },
      pref: v => { const [k, d] = v.split(':'); PREF.set(k, prefOn(k, d === '1') ? '0' : '1'); applyPrefs(); draw(); },
      checkUpd: async () => { st.checking = true; draw(); try { await post('/brok/update/check', {}); await loadUpdate(); } finally { st.checking = false; load('upd'); } },
    },
  });

  const ACC = [['ask', 'Ask first'], ['auto', 'Ask if risky'], ['full', 'Never ask']], NOT = [['all', 'Everything'], ['important', 'Important'], ['mute', 'Nothing']];
  const TELLS = { all: 'Tells you about everything', important: 'Tells you about important things', mute: 'Keeps everything in the inbox' };
  const money = v => '$' + v.toFixed(2);
  function botHtml(b, main) {
    const lead = b.id === main, open = st.bot === b.id, acc = b.access || 'auto', paused = b.paused || D.bots.pausedAll && !lead;
    const ln = (t, n, right) => `<div class="ln"><span class="g">${t}${n ? `<small>${n}</small>` : ''}</span>${right}</div>`;
    const inner = open ? `<div class="bb">
      ${ln('Before it acts', '', seg('access', ACC, acc, `What ${b.name} does before it acts`))}${ln('Tells you about', '', seg('notify', NOT, b.notify || 'all', `What ${b.name} tells you about`))}
      <label class="stk">When it messages you first${field('reach-' + b.id, b.reach, { area: 2, label: `When ${b.name} messages you first`, hint: 'For example: only posts over 50 likes, at most twice a day', save: 'reach', more: ` data-id="${b.id}" maxlength="1200"` })}</label>
      ${ln('Model', D.models ? `${esc(D.models.bots.find(x => x.id === b.id)?.brain.name || '')} ${esc(D.models.bots.find(x => x.id === b.id)?.brain.where || '')}` : '', button('go', 'Change', { v: 'models' }))}
      ${lead ? '' : `${ln('Website logins', 'Shared means it is signed in wherever your other Bots are', seg('logins', [['shared', 'Shared'], ['private', 'Only its own']], b.logins, 'Website logins'))}
      ${ln('Spending limit', `Used today ${money(b.spent.day)}, this month ${money(b.spent.month)}`, `<label class="lim">A day $ ${field('cd-' + b.id, b.cap.day || '', { label: 'Limit a day', hint: 'None', width: '72px', save: 'cap', more: ` inputmode="decimal" data-id="${b.id}" data-cap="capDay"` })}</label><label class="lim">A month $ ${field('cm-' + b.id, b.cap.month || '', { label: 'Limit a month', hint: 'None', width: '72px', save: 'cap', more: ` inputmode="decimal" data-id="${b.id}" data-cap="capMonth"` })}</label>`)}
      ${ln('Tools it may not use', 'Such as Bash, WebSearch or mcp__server', field('bt-' + b.id, b.blockedTools.join(', '), { label: 'Blocked tools', hint: 'None', width: '260px', save: 'blocked', more: ` data-id="${b.id}"` }))}
      ${ln(b.paused ? 'Paused' : 'Working', 'A paused Bot stops now, and its routines wait', button('pauseBot', b.paused ? 'Resume' : 'Pause', { v: b.id }))}`}</div>` : '';
    return `<div class="bt1" data-k="${b.id}"><button type="button" class="bh" data-do="foldBot" data-v="${b.id}" aria-expanded="${open}">${face(b, main, 34)}<span class="g"><b>${esc(b.name)}</b><small class="el">${paused ? 'Paused. ' : ''}${ACC.find(a => a[0] === acc)[1]}. ${TELLS[b.notify || 'all']}.</small></span><span class="turn">${ICONS.chev(14)}</span></button>${fold(open, inner)}</div>`;
  }
  const setBot = async patch => { try { await post('/brok/bots/set', patch); } finally { load('bots'); } };
  const mine = () => D.bots.bots.find(b => b.id === st.bot);
  page('bots', {
    title: 'Bots', sub: 'How much each Bot can do before it asks, and when it speaks up.', needs: ['bots', 'models'],
    html: () => { const B = D.bots; if (!B) return problem('bots') || later; return `<div style="margin-top:18px">${B.bots.map(b => botHtml(b, B.main)).join('')}</div><div class="sec"><h3>All of them</h3>${row(B.pausedAll ? 'Every Bot is paused' : 'Pause every Bot', B.pausedAll ? 'Routines wait too. Brok still answers you.' : 'Stops their work now and holds their routines. Brok still answers you.', button('pauseAll', B.pausedAll ? 'Resume every Bot' : 'Pause every Bot', { cls: B.pausedAll ? 'pri' : '' }))}</div>`; },
    does: {
      foldBot: id => { st.bot = st.bot === id ? '' : id; draw(); }, access: v => { mine().access = v; draw(); return setBot({ id: st.bot, access: v }); }, notify: v => { mine().notify = v; draw(); return setBot({ id: st.bot, notify: v }); }, logins: v => { mine().logins = v; draw(); return setBot({ id: st.bot, logins: v }); },
      reach: async (v, el) => { await setBot({ id: el.dataset.id, reach: v }); toast('Saved'); }, cap: async (v, el) => { await setBot({ id: el.dataset.id, [el.dataset.cap]: v }); delete st.drafts[el.id]; toast('Limit saved'); },
      blocked: async (v, el) => { await setBot({ id: el.dataset.id, blockedTools: v }); delete st.drafts[el.id]; toast('Saved'); }, pauseBot: id => setBot({ id, paused: !mine().paused }),
      pauseAll: async () => { await post('/brok/bots/pause-all', { paused: !D.bots.pausedAll }); load('bots'); refresh(); },
    },
  });

  const FIRST_VOICES = 4, SAMPLE = "Hello, it's Brok. Your morning looks clear until ten, so I left the notes from yesterday on your desk.", FLUX = /^flux-/;
  const STYLES = [['very casual', 'As I text'], ['casual', 'Casual'], ['formal', 'Formal']], STYLE_NOTE = { 'very casual': 'lowercase, flowing, few full stops', casual: 'Relaxed, with normal capitals', formal: 'Full sentences, for documents' };
  let player = null;
  function hush() { player?.stop(); player = null; st.playing = ''; draw(); }
  async function hear(id) {
    const again = st.playing === id; hush(); if (again) return;
    const sound = BrokSpeaker.prepare(SAMPLE, { voice: id }), mine = player = BrokSpeaker.play(sound);
    st.playing = id; draw(); await mine.ended;
    if (player === mine) hush();
    if (sound.failed) toast('That voice could not be played just now');
  }
  page('voice', {
    title: 'Voice', sub: 'How Brok hears you, sounds, and writes what you say.', needs: ['status', 'prefs', 'voices'], enter: body => VoiceCheck.enter(body), after: body => VoiceCheck.after(body), leave: () => { hush(); VoiceCheck.leave(); },
    html: () => {
      const s = D.status, P = D.prefs; if (!s) return VoiceCheck.html();
      const using = s.voice.voiceId || 'flux-cole-en', all = D.voices || [], list = st.allVoices ? all : [...all.filter(v => v.id === using), ...all.filter(v => v.id !== using)].slice(0, FIRST_VOICES), sp = st.speed ?? s.voice.speed ?? 1.1;
      const voices = list.map(v => { const n = v.name.replace(/ \(.*\)$/, ''), on = st.playing === v.id; return row(n, [v.accent, FLUX.test(v.id) ? 'Starts speaking fastest' : ''].filter(Boolean).join(', '), `${on ? Kit.wave : ''}${v.id === using ? '<span class="b no" style="cursor:default">In use</span>' : button('useVoice', 'Use', { v: v.id })}`, { key: v.id, left: button('hear', `<span class="pic" style="background-image:url('/brok/voice-face?id=${encodeURIComponent(v.id)}')"></span><span class="badge">${on ? ICONS.pause : ICONS.play}</span>`, { v: v.id, cls: 'vface', label: `${on ? 'Stop' : 'Hear'} ${n}` }) }); }).join('');
      const speak = s.voice.deepgram ? `${voices || problem('voices') || later}${all.length > FIRST_VOICES ? `<button type="button" class="lnk" data-do="moreVoices" style="margin-top:8px">${st.allVoices ? 'Show fewer' : `Show all ${all.length} voices`}</button>` : ''}${row('Speed', FLUX.test(using) ? '' : 'This voice has one speed', `<input type="range" min="0.8" max="1.4" step="0.1" value="${sp}" aria-label="Speed" data-in="speed" data-ch="speedDone" style="--v:${((sp - .8) / .6 * 100).toFixed(1)}%"${FLUX.test(using) ? '' : ' disabled'}><span class="num" style="width:36px;text-align:end">${Number(sp).toFixed(1)}×</span>`)}` : row('Brok has no voice yet', 'Add a Deepgram key and Brok can listen and speak', button('go', 'Add a key', { v: 'keys', cls: 'pri' }));
      return `${VoiceCheck.html()}<div class="sec"><h3>Brok's voice</h3><div style="margin-top:4px">${speak}</div></div>
        ${P ? `<div class="sec"><h3>Dictation</h3>${row('Writing style', STYLE_NOTE[P.styles.messages], seg('style', STYLES, P.styles.messages, 'Writing style'))}${row('In email', STYLE_NOTE[P.styles.email], seg('mailStyle', STYLES, P.styles.email, 'Writing style in email'))}${row('Clean up with AI', 'Removes filler words and fixes names', toggle('flag', P.polish, 'Clean up with AI', 'polish'))}${row('Sounds', 'Small cues when Brok listens or finishes', toggle('flag', P.sounds, 'Sounds', 'sounds'))}</div>` : ''}
        <div class="sec"><h3>Who listens</h3>${row('Deepgram', s.voice.deepgram ? 'Live words as you speak. Your key is saved.' : 'Needs a key', '<button type="button" class="lnk" data-do="go" data-v="keys">Manage key</button>', { left: `<div class="logo"><img src="${BrokLogos.Deepgram}" width="18" height="18" alt=""></div>` })}</div>`;
    },
    does: {
      ...VoiceCheck.does, hear, moreVoices: () => { st.allVoices = !st.allVoices; draw(); }, useVoice: async id => { D.status.voice.voiceId = id; draw(); await post('/brok/config', { deepgramVoice: id }); },
      speed: v => { st.speed = +v; draw(); }, speedDone: v => post('/brok/config', { deepgramSpeed: +v }),
      style: async v => { D.prefs = await api('prefs', { styles: { messages: v, other: v } }); draw(); }, mailStyle: async v => { D.prefs = await api('prefs', { styles: { email: v } }); draw(); },
      flag: async v => { D.prefs = await api('prefs', { [v]: !D.prefs[v] }); draw(); },
    },
  });

  const POPULAR = [
    { n: 'GitHub', d: 'Issues, pull requests and code', t: '{"github":{"type":"http","url":"https://api.githubcopilot.com/mcp/","headers":{"Authorization":"Bearer <token>"}}}', h: 'github.com/settings/tokens' },
    { n: 'Bitwarden', d: 'Your password vault, unlocked', t: 'BW_SESSION= npx -y @bitwarden/mcp-server', h: 'bw unlock in a terminal' },
    { n: 'Context7', d: 'Up to date docs for any library', t: 'npx -y @upstash/context7-mcp' },
    { n: 'Brave Search', d: 'Web search with a free key', t: 'BRAVE_API_KEY= npx -y @brave/brave-search-mcp-server', h: 'brave.com/search/api' },
    { n: 'Firecrawl', d: 'Read whole websites', t: 'FIRECRAWL_API_KEY= npx -y firecrawl-mcp', h: 'firecrawl.dev' },
    { n: 'Exa', d: 'Search built for AI', t: 'EXA_API_KEY= npx -y exa-mcp-server', h: 'dashboard.exa.ai' },
    { n: 'Composio', d: 'Hundreds of apps through one link', link: 'your Composio dashboard' }, { n: 'Postiz', d: 'Schedule social posts', link: 'Postiz settings' },
  ];
  const pl = { needs: null, name: '', from: '', key: null, plan: null, busy: '' };
  const plug = (op, body) => post('/brok/plugins/' + op, body || {});
  function serversHtml(P) {
    return P.servers.map(s => `<div class="rw" data-k="s-${esc(s.name)}"><div class="logo">${esc(s.name[0].toUpperCase())}</div><div class="g"><b>${esc(s.name)}</b><small class="el">${esc(s.target)}</small></div><select class="fld" aria-label="Who can use ${esc(s.name)}" data-ch="srvBots" data-name="${esc(s.name)}"><option value="">Every Bot</option>${P.bots.map(b => `<option value="${b.id}"${s.bots.length === 1 && s.bots[0] === b.id ? ' selected' : ''}>Only ${esc(b.name)}</option>`).join('')}</select>${button('srvDrop', sure === 'srv' + s.name ? `Remove ${esc(s.name)}` : 'Remove', { v: s.name, cls: sure === 'srv' + s.name ? 'red' : 'no' })}${toggle('srvOn', s.enabled, `Use ${s.name}`, s.name)}</div>`).join('');
  }
  page('plugins', {
    title: 'Apps', sub: 'What your Bots can work with. They ask you before they change anything.', needs: ['plugins', 'apps'], enter: () => BrokApps.enter(), after: body => BrokApps.after(body), leave: () => { pl.key = null; BrokApps.leave(); },
    html: () => {
      const P = D.plugins; if (!P || !D.apps) return problem('plugins') + problem('apps') || later;
      const k = P.keys, plan = pl.plan;
      return `${BrokApps.html()}
        <div class="sec">${row('Your own servers', P.servers.length ? `${P.servers.length} added` : 'For a service that gives you a key or a command', button('foldOwn', st.own ? 'Close' : 'Show', { more: ` aria-expanded="${!!st.own}"` }))}${fold(st.own, `<div style="padding-top:10px"><p class="dim">Paste a link, a <code>claude mcp add</code> command, an npx, uvx or docker line, or JSON. Brok works out how to run it.</p><div style="margin-top:12px">${field('mcp', '', { area: 3, label: 'Link or command', hint: pl.from ? `Paste the link from ${pl.from}` : 'claude mcp add github -- npx -y @modelcontextprotocol/server-github' })}</div>
        ${fold(!!pl.needs, `<div class="stk" style="padding-top:12px"><span>${esc(pl.name)} needs ${pl.needs?.length === 1 ? 'a key' : 'these keys'}${pl.hint ? `. Get it at ${esc(pl.hint)}` : ''}</span>${(pl.needs || []).map(n => field('need-' + n, '', { label: n, hint: n, kind: 'password' })).join('')}</div>`)}
        <div class="acts1">${button('mcpAdd', pl.busy === 'add' ? 'Adding…' : 'Add', { cls: 'pri', off: pl.busy === 'add' })}${pl.needs ? button('mcpStop', 'Cancel', { cls: 'no' }) : ''}</div></div>
        ${serversHtml(P)}
        <div style="margin-top:18px">${POPULAR.slice(0, st.allPop ? 99 : 4).map(p => row(p.n, p.d, button('popular', 'Add', { v: p.n, label: `Add ${p.n}` }), { key: p.n })).join('')}<button type="button" class="lnk" data-do="morePop" style="margin-top:8px">${st.allPop ? 'Show fewer' : `Show ${POPULAR.length - 4} more`}</button></div>`)}</div>
        <div class="sec"><h3>Talk to your team from other apps</h3><p>Scripts, Shortcuts, Claude Desktop or Cursor can message your Bots. It all stays on this computer.</p>
          ${row('Team key', k.team ? 'Reaches every Bot. Saved for the brok command and other assistants.' : 'Reaches every Bot. Create one to use the brok command.', `${k.team ? button('teamDrop', sure === 'team' ? 'Remove team key' : 'Remove', { cls: sure === 'team' ? 'red' : 'no' }) : ''}${button('teamKey', k.team ? 'Replace' : 'Create')}`)}
          ${fold(!!pl.key, `<div class="stk" style="padding:10px 0"><span>${esc(pl.key?.who)} key. Copy it now, it is not shown again.</span><pre>${esc(pl.key?.key)}</pre><div>${button('copyKey', 'Copy key')}</div></div>`)}
          ${row('Keys for one Bot', 'Reaches only that Bot', button('foldOne', st.oneBot ? 'Close' : 'Show', { more: ` aria-expanded="${!!st.oneBot}"` }))}${fold(st.oneBot, P.bots.map(b => row(b.name, k.bots.includes(b.id) ? 'Has its own key' : 'No key of its own', `${k.bots.includes(b.id) ? button('botKeyDrop', 'Remove', { v: b.id, cls: 'no' }) : ''}${button('botKey', k.bots.includes(b.id) ? 'Replace' : 'Create', { v: b.id })}`, { key: b.id })).join(''))}
          ${row('How to use it', 'Commands to copy', button('foldHow', st.how ? 'Close' : 'Show', { more: ` aria-expanded="${!!st.how}"` }))}${fold(st.how, `<pre>${P.onPath ? '# the brok command is ready in your terminal' : `alias brok='"${esc(P.cli)}"'`}
brok bots
brok ask Brok "Find three good papers on sleep"

# Claude Code, Claude Desktop or Cursor
claude mcp add brok-team -- "${esc(P.mcp)}"
{"mcpServers":{"brok-team":{"command":"${esc(P.mcp)}"}}}

# any script
curl -s http://127.0.0.1:${k.port}/bots/Brok/messages -H "Authorization: Bearer $KEY" -d '{"text":"What is on today?"}'</pre>`)}</div>
        <div class="sec"><h3>Teams</h3><p>Add a ready made team from a GitHub link or a folder. Chats, memories and keys never travel, and routines arrive paused.</p><div class="acts1">${field('team', '', { label: 'Link to a team', hint: 'https://github.com/you/your-teams/tree/main/teams/growth', width: 'min(420px,100%)' })}${button('teamSee', pl.busy === 'see' ? 'Reading…' : 'Look inside', { off: pl.busy === 'see' })}</div>
          ${fold(!!plan, plan ? `<div style="padding-top:14px"><b style="font-weight:600;font-size:15px">${esc(plan.name)}</b>${plan.tagline ? `<p class="dim">${esc(plan.tagline)}</p>` : ''}${plan.bots.map((b, i) => row(b.name, b.skip ? `Left out: ${b.skip}` : b.renamed ? `${b.purpose || ''} You already have a ${b.renamed}, so this one gets a new name.` : b.purpose, '', { key: 'p' + i })).join('')}${plan.rooms.length ? `<p class="dim">Rooms: ${esc(plan.rooms.map(r => r.name).join(', '))}</p>` : ''}${plan.routines.length ? `<p class="dim">Routines, paused: ${esc(plan.routines.map(r => r.name).join(', '))}</p>` : ''}<div class="acts1">${button('teamAdd', 'Add this team', { cls: 'pri' })}${button('teamNo', 'Cancel', { cls: 'no' })}</div></div>` : '')}
          ${row('Share your team', 'A folder with every Bot, their skills, rooms and paused routines', `${field('share', 'My Brok team', { label: 'Name for your team', width: '180px' })}${button('teamOut', 'Export')}`)}</div>`;
    },
    does: {
      morePop: () => { st.allPop = !st.allPop; draw(); }, foldOne: () => { st.oneBot = !st.oneBot; draw(); }, foldHow: () => { st.how = !st.how; draw(); }, foldOwn: () => { st.own = !st.own; draw(); }, ...BrokApps.does,
      popular: n => { const p = POPULAR.find(x => x.n === n), box = document.getElementById('mcp'); Object.assign(pl, { from: p.link || '', hint: p.h || '', needs: null }); st.drafts.mcp = box.value = p.t || ''; draw(); box.closest('.pg').scrollTo({ top: 0, behavior: Kit.calm() ? 'auto' : 'smooth' }); if (p.t) return BrokSettings.addServer(); box.focus({ preventScroll: true }); },
      mcpAdd: () => BrokSettings.addServer(), mcpStop: () => { pl.needs = null; draw(); },
      srvBots: async (v, el) => { await plug('set', { name: el.dataset.name, bots: v ? [v] : [] }); load('plugins'); }, srvOn: async n => { await plug('set', { name: n, enabled: !D.plugins.servers.find(s => s.name === n).enabled }); load('plugins'); },
      srvDrop: async n => { if (!confirmFirst('srv' + n)) return; await plug('remove', { name: n }); load('plugins'); },
      teamKey: async () => { pl.key = { who: 'Team', key: (await plug('team-key')).key }; load('plugins'); }, teamDrop: async () => { if (!confirmFirst('team')) return; await plug('team-key-clear'); pl.key = null; load('plugins'); },
      botKey: async id => { pl.key = { who: D.plugins.bots.find(b => b.id === id).name, key: (await plug('bot-key', { id })).key }; load('plugins'); }, botKeyDrop: async id => { await plug('bot-key-clear', { id }); load('plugins'); },
      copyKey: async () => { await navigator.clipboard.writeText(pl.key.key); toast('Copied'); },
      teamSee: async () => { pl.busy = 'see'; draw(); try { pl.plan = await plug('import-preview', { source: val('team') }); } finally { pl.busy = ''; draw(); } }, teamNo: () => { pl.plan = null; draw(); },
      teamAdd: async () => { const r = await plug('import', { source: val('team') }); pl.plan = null; delete st.drafts.team; toast(`Added ${r.team}: ${r.bots.join(', ') || 'no new Bots'}`); refresh(); draw(); }, teamOut: async () => { const r = await plug('export', { name: val('share') || 'My Brok team' }); toast('Saved in ' + r.file); },
    },
  });
  BrokSettings.addServer = async () => {
    pl.busy = 'add'; draw();
    try {
      const values = Object.fromEntries((pl.needs || []).map(n => [n, val('need-' + n)])), r = await plug('add', { text: val('mcp'), values });
      if (r.needs) { Object.assign(pl, { needs: r.needs, name: r.name }); setTimeout(() => document.getElementById('need-' + r.needs[0])?.focus(), 60); return; }
      for (const n of pl.needs || []) delete st.drafts['need-' + n];
      Object.assign(pl, { needs: null, from: '', hint: '' }); delete st.drafts.mcp; document.getElementById('mcp').value = '';
      toast(`Added ${r.added.join(', ')}. Bots have it from their next turn.`); load('plugins');
    } finally { pl.busy = ''; draw(); }
  };

  const PERMS = [['accessibility', 'Accessibility', 'Types for you and uses apps'], ['screen', 'Screen recording', 'Sees your screen when you ask, and hears the sound of a call'], ['microphone', 'Microphone', 'Hears you and your meetings'], ['calendar', 'Calendars', 'Meetings in Your day and Meeting notes'], ['reminders', 'Reminders', 'Reads and adds your reminders'], ['contacts', 'Contacts', 'Finds who to message or email'], ['disk', 'Full disk access', 'Reads Apple Mail and Messages when you ask']];
  const GOOD = ['granted', 'writeOnly'], FRESH = ['notDetermined', 'not-determined'], PACE = [['careful', 'Careful'], ['normal', 'Normal'], ['fast', 'Fast']], PACE_NOTE = { careful: 'Slow, with a pause after each step, so you can follow', normal: 'A steady pace you can still follow', fast: 'As quick as your apps allow' };
  const config = async patch => { D.status = { ...D.status, ...await post('/brok/config', patch), box: D.status.box }; draw(); };
  let watch = 0;
  page('mac', {
    title: () => BrokSettings.navName('mac'), sub: 'What Brok may use here, and how hard it can work your computer.', needs: ['status', 'perms', 'prefs'], leave: () => clearInterval(watch),
    enter: () => { clearInterval(watch); watch = setInterval(() => { if (!BrokSettings.at('mac')) return clearInterval(watch); if (document.hidden) return; load('perms'); if (D.status?.box.build === 'building' || D.status?.browser?.engine === 'downloading') load('status'); }, 4000); },
    html: () => {
      const s = D.status, p = D.perms; if (!s) return later;
      const m = s.machine, b = s.box, par = st.par ?? s.maxParallel, top = Math.max(12, m.cores), B = b.budget;
      const perms = p ? PERMS.map(([k, t, n]) => { const ok = GOOD.includes(p[k]), fresh = FRESH.includes(p[k]); return row(t, n, ok ? '<span class="okay"><i class="dot"></i>Allowed</span>' : button('allow', fresh ? 'Allow' : 'Open settings', { v: k, label: `${fresh ? 'Allow' : 'Open settings for'} ${t}` }), { key: k }); }).join('') : `<p class="dim" style="margin-top:10px">${D.permsErr ? esc(D.permsErr) : 'Checking…'}</p>`;
      const boxNote = !b.installed ? `Needs ${b.needs}, and none is installed` : !b.running ? `Needs ${b.runtime}, which is not running` : b.imageReady ? 'A small Linux desktop each, asleep when idle' : b.build === 'building' ? 'Setting up, a few minutes, only once' : 'Ready to set up, about 1 GB to download';
      const w = s.browser || {}, webNote = !w.supported ? 'Not available on this kind of computer' : !w.chrome ? 'Needs Google Chrome, which is not installed' : !w.enabled ? `For Bots without a computer of their own. Uses ${w.chrome} out of sight, with its own sign-ins, not yours` : w.engine === 'downloading' ? 'Getting the part that drives the browser, about 20 MB, only once' : w.engine === 'failed' ? `${w.error}. Turn this off and on to try again` : w.engine !== 'ready' ? 'Getting ready' : b.enabled && b.imageReady ? `Ready. A Bot uses its own computer first, and ${w.chrome} when that is not running` : `Each Bot gets ${w.chrome} out of sight, with its own sign-ins, not yours`;
      return `<div class="sec"><h3>Permissions</h3><p>Each one is only used for the job next to it.</p>${perms}</div>
        <div class="sec"><h3>Work</h3>${row('Bots at the same time', par > m.suggestedParallel ? `More than ${m.suggestedParallel} may make this computer hot and slow` : `${m.chip}, ${m.cores} cores, ${m.memGB} GB of memory`, `<input type="range" min="1" max="${top}" value="${par}" aria-label="Bots at the same time" data-in="par" data-ch="parDone" style="--v:${((par - 1) / (top - 1) * 100).toFixed(1)}%"><span class="num" style="width:24px;text-align:end">${par}</span>`)}
          ${row('Put idle chats away', 'Chats not used for this long are archived. Pinned chats and main chats stay.', seg('idleChats', [['0', 'Never'], ['14', '2 weeks'], ['30', '1 month'], ['90', '3 months']], String(s.archiveIdleDays || 0), 'Put idle chats away'))}
          ${row('Give Bots their own computers', boxNote, `${b.enabled && b.running && !b.imageReady && b.build !== 'building' ? button('boxBuild', 'Set up') : ''}${toggle('boxes', b.enabled, 'Give Bots their own computers')}`)}
          ${b.enabled ? row('Computers awake at once', `${B.freeDisk} GB of disk is free. The one idle longest goes to sleep first.`, seg('boxMax', [['0', `Auto, ${B.auto}`], ...[1, 2, 3, 4, 5, 6].map(n => [String(n), String(n)])], String(B.picked ? B.max : 0), 'Computers awake at once')) : ''}
          ${row('Give Bots a browser on this computer', webNote, w.supported && w.chrome ? toggle('hostBrowser', w.enabled, 'Give Bots a browser on this computer') : '')}
          ${row('Let Bots use my Chrome', 'For sites where you are signed in. They open their own tabs.', toggle('chrome', s.useChrome, 'Let Bots use my Chrome'))}</div>
        ${p ? `<div class="sec"><h3>When Brok uses your Mac</h3>${row('Speed', PACE_NOTE[s.mac.speed], seg('macSpeed', PACE, s.mac.speed, 'Speed'))}<label class="stk" style="padding:12px 0"><span style="font-weight:550">Your rules</span>${field('macrules', s.mac.rules, { area: 3, label: 'Your rules', hint: 'For example: use Apple Mail for email. Never touch my Downloads folder.', save: 'macRules', more: ' maxlength="2000"' })}</label>
          ${D.prefs ? row('Right click anywhere with ⌘', 'Rewrite, translate or ask about what you selected', toggle('flag', D.prefs.rightClick, 'Right click anywhere with ⌘', 'rightClick')) + row('Keep track of my day', 'Shows where your time goes in Your day. Stays on this Mac.', toggle('flag', D.prefs.dayTracking, 'Keep track of my day', 'dayTracking')) : ''}</div>` : ''}`;
    },
    does: {
      allow: async k => { await post('/brok/permissions/open', { kind: k }); setTimeout(() => load('perms'), 1500); }, par: v => { st.par = +v; draw(); }, parDone: v => config({ maxParallel: +v }), idleChats: v => config({ archiveIdleDays: +v }),
      boxes: async () => { const on = !D.status.box.enabled; D.status.box.enabled = on; draw(); await post('/brok/config', { boxes: on }); load('status'); }, boxMax: async v => { await post('/brok/bots/set', { boxMax: +v }); load('status'); }, boxBuild: async () => { await post('/brok/box-build', {}); load('status'); },
      hostBrowser: async () => { const on = !D.status.browser.enabled; D.status.browser.enabled = on; draw(); await post('/brok/config', { hostBrowser: on }); load('status'); },
      chrome: () => config({ useChrome: !D.status.useChrome }), macSpeed: v => config({ macSpeed: v }), macRules: async v => { await config({ macRules: v }); toast('Rules saved'); },
    },
  });

  const ASK = 'List every fact you know about me from our past conversations and your memory: my work, projects, preferences, habits, people in my life, and how I like answers. One short fact per line, as a bullet list, no commentary.';
  const bk = { busy: '', open: false };
  const during = async (name, fn) => { bk.busy = name; draw(); try { return await fn(); } finally { bk.busy = ''; draw(); } };
  page('backup', {
    title: 'Backup', sub: 'Your Bots, chats, memories, settings and library, encrypted.', needs: ['backups'],
    html: () => {
      const auto = (D.backups?.backups || []).filter(b => b.auto), B = (n, t, busy, o = {}) => button(n, bk.busy === n ? busy : t, { ...o, off: !!bk.busy });
      return `<div class="sec"><h3>Every day</h3>${row('Automatic backup', auto[0] ? `Last one ${when1(auto[0].at)}, ${size(auto[0].bytes)}. Keeps the last 7 in the Brok folder.` : 'Keeps the last 7 in the Brok folder', B('backNow', 'Back up now', 'Backing up…'))}
        ${row('Go back to an earlier day', 'Brok saves a safety copy first, then opens again', button('backList', bk.open ? 'Close' : 'Choose a backup', { off: !auto.length, more: ` aria-expanded="${bk.open}"` }))}${fold(bk.open, auto.map(b => row(when1(b.at), size(b.bytes), B('backTo', sure === b.name ? 'Go back to this day' : 'Restore', 'Restoring…', { v: b.name, cls: sure === b.name ? 'pri' : '' }), { key: b.name })).join(''))}</div>
        <div class="sec"><h3>Move to another computer</h3><p>One file, locked with a password you choose. API keys and Claude sign ins are not in it, so add those again after.</p><div class="acts1">${field('bpass', '', { label: 'Password for the file', hint: 'Password, at least 8 characters', kind: 'password', width: '280px' })}${B('backOut', 'Export', 'Saving…', { cls: 'pri' })}${B('backIn', sure === 'file' ? 'Replace everything here' : 'Restore from a file', 'Restoring…', { cls: sure === 'file' ? 'red' : '' })}</div></div>
        <div class="sec"><h3>Move in from ChatGPT or Claude</h3><p>Ask it this question, then paste the answer. Brok keeps each line as a memory.</p><pre>${ASK}</pre><div class="acts1">${button('copyAsk', 'Copy question')}</div><div style="margin-top:12px">${field('mem', '', { area: 4, label: 'The answer', hint: 'Paste the answer here' })}</div><div class="acts1">${B('memIn', 'Add to memories', 'Adding…')}</div></div>`;
    },
    does: {
      backList: () => { bk.open = !bk.open; draw(); }, backNow: () => during('backNow', async () => { const r = await post('/brok/backup/now', {}); toast(`Backed up, ${size(r.bytes)}`); load('backups'); }),
      backTo: n => confirmFirst(n) && during('backTo', async () => { await post('/brok/backup/restore-auto', { name: n }); toast('Restored. Brok is opening again.'); }),
      backOut: () => during('backOut', async () => { const r = await post('/brok/backup/export', { pass: val('bpass') }); delete st.drafts.bpass; toast(`Saved to Downloads, ${size(r.bytes)}. Keep the password, it cannot be recovered.`); }),
      backIn: () => { if (!val('bpass')) return toast("Type the file's password first"); return confirmFirst('file') && during('backIn', async () => { const r = await post('/brok/backup/restore-file', { pass: val('bpass') }); if (!r.cancelled) toast('Restored. Brok is opening again.'); }); },
      copyAsk: async () => { await navigator.clipboard.writeText(ASK); toast('Copied'); },
      memIn: () => during('memIn', async () => { const r = await post('/brok/backup/import-memories', { text: val('mem') }); if (r.added) { delete st.drafts.mem; document.getElementById('mem').value = ''; } toast(`Added ${r.added} ${r.added === 1 ? 'memory' : 'memories'}${r.skipped ? `, ${r.skipped} already known` : ''}`); }),
    },
  });
})();
