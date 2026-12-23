(() => {
  const { paint } = Kit, calm = () => Kit.calm();
  const TEAM = [['brok', 'Brok', 'magenta', 'teardrop', 'is yours from the start. Say what you need in plain words, and Brok does it or finds a Bot for it.'], ['nova', 'Nova', 'blue', 'pebble', 'would watch the news in your field and tell you what matters.'], ['atlas', 'Atlas', 'violet', 'cloud', 'would look things up properly and show you the sources.'],
    ['dash', 'Dash', 'green', 'square', 'would use websites for you: forms, bookings, boring clicking.'], ['patch', 'Patch', 'orange', 'heart', 'would write code, fix it, and check that it works.'], ['penny', 'Penny', 'yellow', 'flower', 'would read your email, draft replies and keep an eye on your calendar.']];
  const SET = {
    brain: ['A way to think', 'Claude, a key, or a model of its own', 'M15 5v20M15 8c-3-4-9-2-8 2-4 1-4 6-1 8-1 5 5 8 9 5M15 8c3-4 9-2 8 2 4 1 4 6 1 8 1 5-5 8-9 5', 'Pick what your Bots think with', 'You can change this later, even for each Bot.'],
    docker: ['Their own computers', 'Docker', 'M4 6h22v14H4zM11 25h8M15 20v5', 'Give every Bot its own screen', 'With Docker, each Bot gets a small computer and a browser of its own. It can work there while you carry on with yours, and you can look in or take over.'],
    voice: ['Ears and a voice', 'A Deepgram key', 'M15 4a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V8a4 4 0 0 1 4-4zM7 14a8 8 0 0 0 16 0M15 22v4', 'Talk, and hear an answer', 'Speak to Brok, have replies read out, dictate into any app and get notes from your meetings.'],
    mac: ['A hand on your Mac', 'Three permissions', 'M7 5l16 8-7 2-3 7z', 'Let Brok help on your screen', 'Brok can see what you mean, click and type for you, and take dictation. It asks before it sends, buys or deletes anything.'],
    notes: ['Getting to know you', 'A short chat, or your notes', 'M8 4h10l5 5v17H8zM18 4v5h5M12 15h7M12 20h5', 'Let Brok get to know you', 'Then you explain less. Brok can ask you a few short questions, or read notes you already keep.'],
    email: ['Your email', 'Gmail, iCloud, Outlook and others', 'M4 7h22v16H4zM4 8l11 9 11-9', 'Wake up to a sorted inbox', 'Your Bots read new mail, tell you what needs an answer and write the drafts. You press send.'],
  };
  const ASKS = ['Plan my week with me', 'Find three good places for dinner on Friday', 'Tell me what is new in my field', INTERVIEW_SUG];
  const TOUR = [
    { at: '.composer .frame', side: 'up', h: 'Ask in plain words', p: 'This goes to Brok. No commands to learn: say what you want as you would to a colleague.' },
    { at: '.ob .ex .exr', side: 'right', ex: true, h: 'Brok shares out the work', p: 'You see who is doing what, step by step. Then the answer comes back here, in one place.' },
    { at: 'aside .item[data-agent]', all: true, side: 'right', h: 'This is your team', p: 'It starts with Brok, and new Bots show up here. Click a Bot to talk to it yourself, or right click to change its look. A pink dot means it is busy.' },
    { at: '#newBtn', side: 'right', h: 'Hire someone new', p: 'Give your Bot a name, a face and a job. Or tell Brok what you need, and Brok makes one.' },
    { at: '#topright [data-side=computer]', side: 'left', h: 'Watch them work', p: 'Look at a Bot\'s own screen while it works. Take over when you want, then hand it back.' },
    { page: 'tasks', at: '#page .tnew', side: 'down', h: 'They stop when they need you', p: 'Hand over a job here and walk away. Anything only you can decide waits on this page.' },
    { page: 'routines', at: 'aside [data-page=routines]', side: 'right', h: 'Some jobs run by themselves', p: 'Every morning, every Monday, or when an email arrives. Ask any Bot to do something regularly.' },
    { page: 'inbox', at: 'aside [data-page=inbox]', side: 'right', h: 'Nothing gets lost', p: 'While you are away, results and questions wait here. A red number tells you how many.' },
    { notch: true, at: '.ob .nshot', side: 'down', h: 'Brok is always up here', p: 'Move to the top of your screen to see who is busy. Click to talk.', live: 'Look at the top of your screen: I just opened. Any time you want me, move your mouse up there. Click to talk.', keys: true },
  ];
  const TICK = '<svg class="tk" viewBox="0 0 16 16" aria-label="Done"><path d="M3 8.5l3.4 3.4L13 5"/></svg>';
  const KEY = 'brok.welcome';
  let el = null, w = null, s = null, poll = 0, timers = [], busy = false, geoNow = null, back = null;

  const later = (ms, fn) => { const t = setTimeout(fn, ms); timers.push(t); };
  const put = o => { Object.assign(s, o); draw(); };
  const face1 = (id, color, shape, cls = '', extra = '') => `<div class="kf ${cls}" data-fk="ob-${id}" data-own="${id}${color}${shape}"${extra} aria-hidden="true">${BrokFaces.svgFor({ id, color, shape })}</div>`;
  const inner = (id, x, y, size) => { const t = TEAM.find(b => b[0] === id); return BrokFaces.svgFor({ id, color: t[2], shape: t[3] }).replace('<svg ', `<svg class="fc" x="${x}" y="${y}" width="${size}" height="${size}" stroke="none" `); };
  const go = (n, k, ms, delay = 0, easing = 'cubic-bezier(.23,1,.32,1)') => { if (n && !calm()) n.animate(k, { duration: ms, delay, easing, fill: 'backwards' }); };
  const all = q => el ? [...el.querySelectorAll(q)] : [];
  const swap = n => go(n, [{ opacity: 0, transform: 'translateY(5px)', filter: 'blur(3px)' }, {}], 280);

  function enter() {
    let d = 40, gap = 95; for (const n of all('[data-in=rise]')) { go(n, [{ transform: 'translateY(112%) rotate(4deg)' }, { transform: 'none' }], 760, d); d += gap; }
    let h = 260; gap = 105; for (const n of all('[data-in=hop]')) { go(n, [{ transform: 'translateY(170px) scale(.7,1.25)', opacity: 0, offset: 0 }, { transform: 'translateY(-34px) scale(.95,1.07)', opacity: 1, offset: .5 }, { transform: 'translateY(0) scale(1.13,.86)', offset: .72 }, { transform: 'translateY(-7px) scale(.98,1.03)', offset: .87 }, { transform: 'none', offset: 1 }], 820, h, 'ease-out'); h += gap; gap *= .86; }
    let r = 180; gap = 60; for (const n of all('[data-in=row]')) { go(n, [{ opacity: 0, transform: 'translateY(14px)' }, {}], 380, r); r += gap; gap *= .85; }
    for (const n of all('[data-in=fade]')) go(n, [{ opacity: 0 }, {}], 420, 520);
  }
  function scene() {
    all('.art .dr').forEach((n, i) => go(n, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 900, i * 140, 'cubic-bezier(.77,0,.175,1)'));
    all('.art .pop').forEach((n, i) => { n.style.transformBox = 'fill-box'; n.style.transformOrigin = 'center'; go(n, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1.2)', opacity: 1, offset: .6 }, { transform: 'none' }], 420, 420 + i * 60); });
    all('.pane h3,.pane .g').forEach(swap);
  }
  const ART = {
    brain: () => `${inner('brok', 112, 50, 96)}<path class="dr" pathLength="1" d="M104 92C70 92 66 40 34 40M216 92c34 0 38-52 70-52M160 44V16M104 112c-30 0-40 42-68 42M216 112c30 0 40 42 68 42"/><g class="p"><circle class="pop" cx="27" cy="40" r="7"/><circle class="pop" cx="293" cy="40" r="7"/><circle class="pop" cx="160" cy="9" r="7"/><circle class="pop" cx="29" cy="154" r="7"/><circle class="pop" cx="291" cy="154" r="7"/></g>`,
    docker: () => `<path class="dr" pathLength="1" d="M66 20h188a10 10 0 0 1 10 10v100a10 10 0 0 1-10 10H66a10 10 0 0 1-10-10V30a10 10 0 0 1 10-10zM140 140v22M180 140v22M118 164h84M56 44h208"/><path class="dr" pathLength="1" d="M84 68h70M84 84h52M84 112h38"/><rect class="pop" x="186" y="66" width="54" height="40" rx="6"/><circle class="pop p" cx="69" cy="32" r="3"/><path class="ptr" d="M214 88l16 7-7 3-3 7z" fill="#14C36B" stroke="#14C36B"/>${inner('dash', 262, 112, 52)}`,
    voice: () => `<g class="p" stroke-width="5"><path class="wv" style="animation-delay:-80ms" d="M30 80v30"/><path class="wv" style="animation-delay:-310ms" d="M48 64v62"/><path class="wv" style="animation-delay:-190ms" d="M66 74v42"/><path class="wv" style="animation-delay:-420ms" d="M84 50v90"/><path class="wv" style="animation-delay:-120ms" d="M102 70v50"/></g>${inner('brok', 128, 52, 86)}<path class="dr" pathLength="1" d="M232 74c10 12 10 30 0 42M250 60c18 20 18 50 0 70M268 46c26 28 26 70 0 98"/>`,
    mac: () => '<path class="dr" pathLength="1" d="M70 18h180a12 12 0 0 1 12 12v106H58V30a12 12 0 0 1 12-12zM36 152h248c0 10-8 14-16 14H52c-8 0-16-4-16-14z"/><path d="M134 18h52v8a7 7 0 0 1-7 7h-38a7 7 0 0 1-7-7z" fill="#000"/><path class="dr" pathLength="1" d="M86 60h72M86 76h100M86 92h54"/><path class="dr p" pathLength="1" d="M174 104c16-10 62-10 66 4 3 13-52 18-66 7-6-5 1-11 10-14"/><path class="ptr" d="M222 112l16 7-7 3-3 7z" fill="#FF2D96" stroke="#FF2D96"/>',
    notes: () => '<path class="dr" pathLength="1" d="M70 52l62 44M132 96l70-50M202 46l58 34M132 96l24 58M156 154l84-20M260 80l-20 54M132 96l-74 42"/><g fill="#121212"><circle class="pop" cx="70" cy="52" r="9"/><circle class="pop" cx="202" cy="46" r="8"/><circle class="pop" cx="260" cy="80" r="10"/><circle class="pop" cx="156" cy="154" r="8"/><circle class="pop" cx="240" cy="134" r="7"/><circle class="pop" cx="58" cy="138" r="7"/><circle class="pop p" cx="132" cy="96" r="14" fill="#ff9fcf"/></g>',
    email: () => `<path class="dr" pathLength="1" d="M60 36h170a10 10 0 0 1 10 10v96a10 10 0 0 1-10 10H60a10 10 0 0 1-10-10V46a10 10 0 0 1 10-10z"/><path class="dr p" pathLength="1" d="M52 42l84 62a16 16 0 0 0 18 0l84-62"/>${inner('penny', 222, 104, 70)}`,
  };

  const nav = () => `<div class="top${w.mac && window.brokWindow ? ' lights' : ''}">${s.only || s.scr === 'team' || s.sent ? '' : '<button class="bk" data-w="back"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>Back</button>'}${s.only ? '<button class="skip" data-w="done">Close</button>' : s.scr === 'first' ? '' : '<button class="skip" data-w="skip">Skip</button>'}</div>`;
  const title = (cls, lines, style = '') => `<h1 class="${cls}"${style}>${lines.map(l => `<span class="ln"><span data-in="rise">${l}</span></span>`).join('')}</h1>`;
  const crew = () => w.fresh ? TEAM : S.agents.filter(a => !a.room).sort((a, b) => (b.id === S.main) - (a.id === S.main)).slice(0, 7).map(a => { const l = BrokFaces.lookOf(a, S.main); return [a.id, a.name, l.color, l.shape, a.id === S.main ? TEAM[0][4] : a.purpose ? 'is here for this: ' + a.purpose.replace(/\.$/, '').slice(0, 110) + '.' : 'is on your team.']; });

  function teamHtml() {
    const list = crew(), me = s.bot === 'mine', b = list.find(x => x[0] === s.bot) || list[0], main = b[0] === (w.fresh ? 'brok' : S.main), added = !!s.add[b[0]], idea = id => w.fresh && id !== 'brok' && !s.add[id];
    return `<main class="scr wel" data-k="team">${title('h1', w.fresh ? ['Hello. I am <em>Brok.</em>'] : ['Hello. We are', 'your <em>team.</em>'])}${w.fresh ? '<p class="lead" data-in="fade">Start with just me, or add a helper now. You can make your own any time.</p>' : ''}
      <div class="crew" role="group" aria-label="Your Bots">${list.map(([id, name, color, shape]) => `<button data-k="${esc(id)}" class="bot sel${!me && b[0] === id ? ' on' : ''}${idea(id) ? ' idea' : ''}" style="color:${BrokFaces.COLORS[color]}" data-w="bot" data-v="${esc(id)}" aria-pressed="${!me && b[0] === id}"><span class="hopper" data-in="hop">${face1(id, color, shape)}</span><span style="color:${idea(id) ? '#a9a9ab' : '#f5f5f5'}">${esc(name)}</span><small></small></button>`).join('')}
        <button data-k="mine" class="bot sel${me ? ' on' : ''}" style="color:#d9d9db" data-w="bot" data-v="mine" aria-pressed="${me}"><span class="hopper" data-in="hop"><svg viewBox="0 0 40 40" aria-hidden="true"><g class="mine" fill="none" stroke="#d9d9db" stroke-width="1.4" stroke-dasharray="4 4" stroke-linecap="round"><path d="M20 5c9 0 15 6 15 15s-6 15-15 15S5 29 5 20 11 5 20 5z"/></g><path d="M20 14v12M14 20h12" stroke="#f5f5f5" stroke-width="1.8" stroke-linecap="round"/></svg></span><span style="color:#f5f5f5">Yours</span><small></small></button></div>
      <div class="says" aria-live="polite"><p id="obSay"><b>${me ? 'Yours' : esc(b[1])}</b> ${me ? 'are up to you. Pick a face, a name and a job whenever you need one more.' : esc(b[4])}</p>${w.fresh && !me && !main ? `<button class="keep" role="switch" aria-checked="${added}" data-w="keep"><i></i>${added ? 'On your team' : 'Add to my team'}</button>` : ''}</div>
      <button class="b pri big" data-w="start" data-in="fade">${w.fresh ? 'Get started' : 'Look again'} <svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5h11M9.5 4l4.5 4.5L9.5 13"/></svg></button></main>`;
  }

  const order = () => Object.keys(SET).filter(k => w.items[k]);
  const stateOf = k => { const i = w.items[k]; return i.job?.state === 'run' ? ['Working', ''] : i.job?.state === 'you' ? ['Your turn', 'you'] : i.job?.state === 'error' ? ['Try again', 'you'] : k === 'notes' && s.meet && !i.ready ? ['At the end', 'done'] : i.ready || i.any ? ['Ready', 'done'] : k === 'brain' ? ['Needed', 'must'] : s.later[k] ? ['Later', ''] : ['Optional', '']; };
  const isReady = k => w.items[k].ready || w.items[k].any || k === 'notes' && !!s.meet;
  function knowHtml() {
    const { folder: f, vaults, met } = w.about, on = f && !f.missing, chat = met || s.meet, b = (act, t, cls = '') => `<button class="b${cls}" data-w="${act}"${busy ? ' disabled' : ''}>${t}</button>`, tick = t => `<ol><li class="ok">${TICK}<span>${t}</span></li></ol>`;
    const warn = s.warn || (f?.missing ? `The folder ${f.name} is not there any more. Choose it again, or let Brok ask you.` : '');
    const say = t => `<p class="note say">${t}</p>`, open = vaults.length && !on && !chat;
    const body = on ? tick(`Your Bots can read ${esc(f.name)}, in ${esc(f.where)}`) + say(f.count ? 'They only read it. Nothing in it is changed.' : 'It is empty for now. Your Bots read the text and Markdown files you put there, as soon as they are there.')
      : chat ? tick(s.meet ? 'Brok asks you at the end, in the chat' : 'Brok asks you in the chat') + say('Six short questions. You can see and remove what it learns.')
      : open ? `${say(`Obsidian is on ${w.here}. Choose a vault and your Bots can read it.`)}<div class="vaults">${vaults.map(v => `<button data-w="vault" data-v="${esc(v.path)}"><b>${esc(v.name)}</b><span>${esc(v.where)}</span></button>`).join('')}</div>`
      : say('Six short questions in the chat, about a minute. You can see and remove what it learns.');
    const acts = s.typing ? b('folder', 'Use this folder') + b('typed', 'Cancel', ' txt')
      : on ? b('folder', 'Choose another folder', ' txt') + b('forget', 'Stop using it', ' txt')
      : chat ? b('folder', 'I also have a notes folder', ' txt') + (s.meet ? b('unmeet', 'Do not ask me', ' txt') : '')
      : b('meet', open ? 'Let Brok ask me instead' : 'Let Brok get to know me') + b('folder', open ? 'Another folder' : 'I already have a notes folder', ' txt') + b('later', 'Not now', ' txt');
    return `<div class="how know">${body}${s.typing ? '<div class="key"><input id="obKey" data-k="notes" type="text" autocomplete="off" spellcheck="false" aria-label="Folder" placeholder="The folder, for example ~/Notes"></div>' : ''}${warn ? `<p class="warn" role="status">${esc(warn)}</p>` : ''}<div class="acts">${acts}</div></div>`;
  }
  const size = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB';
  function setupHtml() {
    const ks = order(), i = w.items[s.item], j = i.job, S0 = SET[s.item], done = i.ready && !j, auto = s.auto && !i.none, steps = auto ? i.auto : i.hand, left = ks.filter(k => !isReady(k)), ask = j?.ask;
    const brains = [['claude', 'Your Claude subscription', 'The easiest. Uses the plan you already pay for.'], ['key', 'An API key', 'From Anthropic, OpenAI, Google and others. You pay for what you use.'], ['local', `A model on ${w.here}`, w.local ? `Free and private. A ${w.local} GB download, chosen for your ${w.mem} GB of memory.` : `Free and private, but it needs more memory than the ${w.mem} GB here.`]];
    const field = auto ? ask && (ask.key ? { t: 'password', l: ask.key } : ask.text ? { t: 'email', l: ask.text } : null) : i.key ? { t: 'password', l: i.key } : null;
    const main1 = done ? '' : auto ? !j ? ['run', 'Set it up'] : j.state === 'error' ? ['run', 'Try again'] : ask ? ['answer', ask.btn] : null : i.key ? ['save', 'Save'] : ['check', 'Check again'];
    const li = steps.map((t, n) => { const ok = done || (auto && j && n < j.at), now = auto && j && !done && n === j.at; return `<li class="${ok ? 'ok' : now ? 'cur' : ''}">${ok ? TICK : now && j.state === 'run' ? '<span class="spin"></span>' : `<span class="n">${n + 1}</span>`}<span>${esc(t)}</span></li>${now && j.total ? `<div class="pull"><i style="--p:${(j.done / j.total).toFixed(3)}"></i><span>${size(j.done)} of ${size(j.total)}</span></div>` : ''}`; }).join('');
    const warn = s.warn || (auto ? j?.state === 'error' ? j.error : j?.warn : '');
    return `<main class="scr need" data-k="setup"><section>${title('h2', ['What your team <em>needs</em>'])}<p class="sub" data-in="fade">Only the first one is a must. Each of the others teaches your Bots something new, and you can add them any time.</p>
      <div class="rows">${ks.map(k => { const [t, c] = stateOf(k); return `<button class="r" data-k="${k}" data-w="item" data-v="${k}" aria-expanded="${s.item === k}" data-in="row"><svg viewBox="0 0 30 30" aria-hidden="true"><path d="${SET[k][2]}"/></svg><span><b>${SET[k][0]}</b><span class="s">${esc(w.items[k].how || SET[k][1])}</span></span><span class="st ${c}">${t}</span></button>`; }).join('')}</div>
      <div class="foot x">${left.length ? `<button class="b pri" data-w="every"${s.every ? ' disabled' : ''}>${s.every ? 'Setting up, one by one' : 'Set up everything'}</button><button class="b txt" ${s.only ? 'data-w="done">Done for now' : `data-w="to" data-v="tour">${isReady('brain') ? 'Carry on without the rest' : 'I will do this later'}`}</button>` : s.only ? '<button class="b pri" data-w="done">Done</button>' : '<button class="b pri" data-w="to" data-v="tour">Look round</button>'}</div></section>
      <section class="pane" aria-live="polite"><div class="art" aria-hidden="true" data-own="${s.item}"><svg viewBox="0 0 320 190">${ART[s.item]()}</svg></div>
      <h3>${S0[3]}</h3><p class="g">${S0[4]}</p>
      ${s.item === 'brain' ? `<div class="opts" role="radiogroup" aria-label="What your Bots think with">${brains.map(([k, t, n]) => `<button class="opt" role="radio" aria-checked="${s.brain === k}" data-w="brain" data-v="${k}"><i></i><span><b>${t}</b><span>${n}</span></span></button>${k === 'key' && s.brain === 'key' && !done ? `<div class="prov" role="group" aria-label="Whose key">${w.providers.map(p => `<button data-w="prov" data-v="${p.id}" aria-pressed="${s.provider === p.id}">${p.name}</button>`).join('')}</div>` : ''}`).join('')}</div>` : ''}
      ${s.item === 'notes' ? knowHtml() + '</section></main>' : `${done || i.cannot ? '' : `<div class="seg${auto ? '' : ' two'}" role="group" aria-label="How to set this up"><i></i><button aria-pressed="${auto}" aria-selected="${auto}" data-w="auto">Let Brok do it</button><button aria-pressed="${!auto}" aria-selected="${!auto}" data-w="hand">I will do it</button></div>`}
      <div class="how">${done ? `<ol><li class="ok">${TICK}<span>${esc(i.how || 'All set.')}</span></li></ol>${i.after ? `<p class="warn">${esc(i.after)}</p>` : ''}` : `${i.none && (s.auto || i.cannot) ? `<p class="warn" style="margin:0 0 8px">${esc(i.none)}</p>` : ''}${i.cannot ? '' : `<ol>${li}</ol>`}`}
      ${!done && !auto && i.cmd && !i.cannot ? `<div class="cmd"><code>${esc(i.cmd)}</code><button class="b" data-w="copy">${s.copied ? 'Copied' : 'Copy'}</button></div>` : ''}
      ${!done && auto && j?.extra?.help ? `<ol class="help">${j.extra.help.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
      ${!done && (field || (!auto && i.address)) ? `<div class="key">${!auto && i.address ? '<input id="obAddr" type="email" autocomplete="off" spellcheck="false" aria-label="Email address" placeholder="Email address">' : ''}<input id="obKey" data-k="${s.item + (j?.at ?? '')}" type="${field?.t || 'text'}" autocomplete="off" spellcheck="false" aria-label="${field?.l || ''}" placeholder="${field?.l || ''}"></div>` : ''}
      ${!done && warn ? `<p class="warn${j?.state === 'error' ? ' bad' : ''}" role="status">${esc(warn)}</p>` : ''}
      ${done || i.cannot ? '' : `<div class="acts">${main1 ? `<button class="b" data-w="${main1[0]}"${busy ? ' disabled' : ''}>${main1[1]}</button>` : ''}${j && j.state !== 'error' ? '<button class="b txt" data-w="stop">Stop</button>' : s.item !== 'brain' ? '<button class="b txt" data-w="later">Not now</button>' : ''}${i.note ? `<span class="note">${esc(i.note)}</span>` : ''}</div>`}</div></section></main>`}`;
  }

  const stops = () => TOUR.filter(t => w.mac || !t.notch);
  function targetRect(t) {
    const list = [...document.querySelectorAll(t.at)].slice(0, t.all ? 6 : 1).map(n => n.getBoundingClientRect()).filter(r => r.width);
    if (!list.length) return null;
    const x = Math.min(...list.map(r => r.left)), y = Math.min(...list.map(r => r.top));
    return { x, y, w: Math.max(...list.map(r => r.right)) - x, h: Math.max(...list.map(r => r.bottom)) - y };
  }
  let notchOn = false, beat = 0;
  async function notch() {
    const want = !!(el && s.scr === 'tour' && stops()[s.t]?.notch);
    if (want === notchOn) return;
    notchOn = want; clearInterval(beat);
    if (want) beat = setInterval(() => api('welcome-notch', { on: true }).catch(() => {}), 4000);
    const r = await api('welcome-notch', { on: want }).catch(() => null);
    if (want) s.live = r?.shown ? r : null;
  }
  function geoUp(th) {
    const W = innerWidth, H = innerHeight, tw = 316, f = v => v.toFixed(1), keep = (v, a, b) => Math.max(a, Math.min(b, v));
    const bx = keep(s.live.x - screenX, 60, W - 60), low = keep(s.live.y - screenY - (outerHeight - H), 0, H - th - 100), x = keep(bx - tw / 2, 16, W - tw - 16), y = keep(low + 110, 16, H - th - 16);
    const a = [x + tw * .62, y - 8], b = [bx, low + 14], c = [Math.max(a[0], b[0]) + 34, (a[1] + b[1]) / 2], an = Math.atan2(b[1] - c[1], b[0] - c[0]), hd = q => `${f(b[0] - 17 * Math.cos(an + q))} ${f(b[1] - 17 * Math.sin(an + q))}`;
    return { sp: null, tip: [x, y], arrow: `M${f(a[0])} ${f(a[1])}Q${f(c[0])} ${f(c[1])} ${f(b[0])} ${f(b[1])}`, head: `M${hd(.52)}L${f(b[0])} ${f(b[1])}L${hd(-.52)}` };
  }
  function geo(t, r, th) {
    if (t.notch && s.live) return geoUp(th);
    const W = innerWidth, H = innerHeight, P = 7, tw = 316, f = v => v.toFixed(1), keep = (v, a, b) => Math.max(a, Math.min(b, v));
    if (!r) return { sp: null, tip: [(W - tw) / 2, (H - th) / 2] };
    const R = { x: Math.max(3, r.x - P), y: Math.max(5, r.y - P) }; R.w = Math.min(W - 3, r.x + r.w + P) - R.x; R.h = Math.min(H - 3, r.y + r.h + P) - R.y;
    let x, y, side = t.side;
    const gap = Math.min(96, W - 16 - tw - R.x - R.w);
    if (side === 'right' && gap < 20) side = 'down';
    if (side === 'right') { x = R.x + R.w + gap; y = R.y + R.h / 2 - th / 2 + 60; }
    else if (side === 'left') { x = R.x - tw - 110; y = R.y + R.h + 70; }
    else { x = R.x + R.w * .32 - tw / 2; y = side === 'up' ? R.y - th - 78 : R.y + R.h + 78; }
    x = keep(x, 16, W - tw - 16); y = keep(y, 16, H - th - 16);
    const tight = t.side === 'right' && side === 'down' && y < R.y + R.h; if (tight) x = W - tw - 16;
    let a, b;
    if (x > R.x + R.w) { a = [x - 6, y + Math.min(th * .3, 70)]; b = [R.x + R.w + 9, R.h < 70 ? R.y + R.h / 2 : keep(a[1] - 30, R.y + 14, R.y + R.h - 14)]; }
    else if (x + tw < R.x) { a = [x + tw + 6, y + 50]; b = [R.x - 9, R.y + R.h / 2 + 4]; }
    else { const up = y > R.y; a = [x + tw * .42, up ? y - 6 : y + th + 6]; b = [keep(a[0] - 60, R.x + Math.min(40, R.w / 2), R.x + R.w - Math.min(40, R.w / 2)), up ? R.y + R.h + 9 : R.y - 9]; }
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, c = [(a[0] + b[0]) / 2 - dy * .26, (a[1] + b[1]) / 2 + dx * .26], an = Math.atan2(b[1] - c[1], b[0] - c[0]), hl = Math.min(17, L * .3), hd = q => `${f(b[0] - hl * Math.cos(an + q))} ${f(b[1] - hl * Math.sin(an + q))}`, q = Math.min(18, R.h / 2), X = R.x + R.w, Y = R.y + R.h;
    return { sp: R, tip: [x, y], tight, arrow: `M${f(a[0])} ${f(a[1])}Q${f(c[0])} ${f(c[1])} ${f(b[0])} ${f(b[1])}`, head: `M${hd(.52)}L${f(b[0])} ${f(b[1])}L${hd(-.52)}`,
      ring: `M${f(R.x + q + 12)} ${f(R.y - 1)}L${f(X - q)} ${f(R.y - 3)}Q${f(X + 2)} ${f(R.y - 2)} ${f(X + 1)} ${f(R.y + q)}L${f(X)} ${f(Y - q)}Q${f(X)} ${f(Y + 2)} ${f(X - q)} ${f(Y + 1)}L${f(R.x + q)} ${f(Y + 2)}Q${f(R.x - 2)} ${f(Y + 1)} ${f(R.x - 1)} ${f(Y - q)}L${f(R.x)} ${f(R.y + q)}Q${f(R.x)} ${f(R.y + 1)} ${f(R.x + q + 26)} ${f(R.y - 6)}` };
  }
  function exHtml(t) {
    if (t.notch) return s.live ? '' : '<img class="nshot" src="/brok/app/notch-picture" alt="The notch panel, open at the top of a Mac, with two Bots at work">';
    if (!t.ex) return '';
    const r = $('chatWrap').getBoundingClientRect();
    return `<div class="ex" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"><span class="lb">An example</span><p class="u">I am launching my pottery shop on Friday. Can the team help me get ready?</p>
      <div class="exr" style="justify-self:start;display:grid;gap:10px"><span class="st"><svg viewBox="0 0 16 16"><path d="M3 8.5l3.4 3.4L13 5"/></svg><b>2 steps</b> asking Nova and Atlas</span><div><p>Congratulations. I have split it up:<br>Nova is finding places to share the news.<br>Atlas is checking what similar shops charge.</p></div></div>
      <p>Atlas is back: most similar shops charge £24 to £38 for a mug, so your £28 fits well.</p></div>`;
  }
  function tourHtml() {
    const list = stops(), t = list[s.t], g = geoNow || { tip: [innerWidth / 2 - 158, innerHeight / 2 - 100] };
    return `<div data-k="tour">${exHtml(t)}${g.sp ? `<div class="spot" style="left:${g.sp.x}px;top:${g.sp.y}px;width:${g.sp.w}px;height:${g.sp.h}px"></div>` : '<div class="spot" style="left:-60px;top:-60px;width:1px;height:1px"></div>'}${g.arrow ? `<svg class="pen" aria-hidden="true">${g.ring ? `<path class="rg" pathLength="1" d="${g.ring}"/>` : ''}${g.tight ? '' : `<path class="ar line" pathLength="1" d="${g.arrow}"/><path class="ar head" pathLength="1" d="${g.head}"/>`}</svg>` : ''}
      <section class="tip" data-k="tip" style="left:${g.tip[0]}px;top:${g.tip[1]}px" aria-live="polite"><div class="hd">${face1('brok', 'magenta', 'teardrop')}${s.t + 1} of ${list.length}</div><button class="end" data-w="skip">Skip</button><div class="tx"><h3>${t.h}</h3><p>${t.notch && s.live ? t.live : t.p}</p>${t.keys ? '<ul class="keys"><li><kbd>hold ⌥</kbd>dictate into any app</li><li><kbd>⌃ Space</kbd>talk to Brok</li><li><kbd>esc esc</kbd>stop Brok using your Mac</li></ul>' : ''}</div><div class="nav"><button class="b txt" data-w="prev">Back</button><button class="b pri" data-w="next">${s.t === list.length - 1 ? 'Done' : 'Next'}</button></div></section></div>`;
  }
  function place(fresh) {
    if (!el || s.scr !== 'tour') return;
    draw();
    const t = stops()[s.t], tip = el.querySelector('.tip');
    geoNow = geo(t, targetRect(t), tip.offsetHeight); draw();
    if (!fresh) return;
    const q = c => el.querySelector(c), e = 'cubic-bezier(.77,0,.175,1)', k = [{ strokeDashoffset: 1, opacity: 0 }, { opacity: 1, offset: .05 }, { strokeDashoffset: 0, opacity: 1 }];
    go(q('.pen .line'), k, 420, 380, e); go(q('.pen .head'), k, 160, 760); go(q('.pen .rg'), k, 620, 440, e); swap(q('.tip .tx'));
    q('.tip [data-w=next]').focus({ preventScroll: true });
  }
  async function step(n) {
    const list = stops();
    if (n < 0) return to('setup'); if (n >= list.length) return to('first');
    s.t = n; const t = list[n];
    if (t.page) { if (view !== t.page) await openPage(t.page).catch(() => {}); }
    else if (!t.notch && (view !== 'chat' || cur !== S.main)) await openAgent(S.main);
    if (!el || s.scr !== 'tour' || s.t !== n) return;
    if (t.notch) await notch();
    for (let i = 0; i < 20 && !t.ex && !t.notch && !targetRect(t); i++) await new Promise(r => setTimeout(r, 60));
    if (!el || s.t !== n) return;
    place(true);
    const img = el.querySelector('.nshot'); if (img && !img.complete) img.onload = () => place(true);
    remember();
  }

  function firstHtml() {
    const mine = crew().filter(c => !w.fresh || c[0] === 'brok' || s.add[c[0]]), line = s.sent ? mine : crew(), ok = isReady('brain'), left = order().filter(k => !isReady(k));
    const foot = !ok ? '' : left.length ? `Still to add when you like: ${left.map(k => SET[k][0].toLowerCase()).join(', ')}. You will find this list again in Settings, General.` : 'Everything is set up.';
    const ways = w.items.brain.job?.state === 'run' ? 'Your model is still getting ready. You can close this and ask Brok as soon as it says Ready.' : 'Brok has no way to think yet, so there is no one to answer. That is the one thing left to set up.';
    return `<main class="scr fin" data-k="first"><div class="crewline" aria-hidden="true">${line.map(([id, , color, shape], i) => `<span class="hopper${s.sent ? ' bob' : ''}" data-in="hop" style="animation-delay:-${i * 130}ms">${face1(id, color, shape, i ? '' : 'br')}</span>`).join('')}</div>
      ${title('h2', [s.sent ? `${line.length > 1 ? 'They are' : 'Brok is'} <em>on it.</em>` : ok ? 'Now ask for <em>something.</em>' : 'Almost <em>there.</em>'], ' style="font-size:clamp(38px,5.4vw,70px)"')}
      ${w.fresh && !s.sent ? `<p class="grow" data-in="fade">${mine.length > 1 ? 'Your team has started.' : 'You start with Brok.'} Tell Brok what you need, and your team can grow like this.</p>` : ''}
      ${s.sent ? '<div class="reply" aria-live="polite" data-in="fade"><p>You can close the window whenever you like: the answer will find you.</p><button class="b pri" data-w="done">Open Brok</button></div>'
      : ok ? `<div class="asks" role="group" aria-label="Ideas for a first job">${ASKS.map(t => `<button data-w="ask" data-v="${t}" aria-pressed="${s.msg === t}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h13M11 5l5 5-5 5"/></svg>${t}</button>`).join('')}</div>
        <div class="comp"><input id="obMsg" aria-label="Message Brok" placeholder="Or say it in your own words" autocomplete="off" value="${esc(s.msg)}"><button class="go" data-w="send" aria-label="Send to Brok"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 15V3M4 8l5-5 5 5"/></svg></button></div><button class="b txt" data-w="done">Just open Brok</button>`
      : `<div class="reply" data-in="fade"><p>${ways}</p><button class="b pri" data-w="think">Give Brok a way to think</button><button class="b txt" data-w="done">Open Brok anyway</button></div>`}
      <p class="later">${foot}</p></main>`;
  }

  function draw() {
    if (!el) return;
    const tour = s.scr === 'tour';
    el.classList.toggle('touring', tour);
    notch();
    paint(el, tour ? tourHtml() : nav() + (s.scr === 'team' ? teamHtml() : s.scr === 'setup' ? setupHtml() : firstHtml()));
  }
  const remember = () => { if (!w.welcomed) localStorage.setItem(KEY, JSON.stringify({ scr: s.scr, t: s.t, add: s.add, item: s.item, meet: s.meet })); };
  async function look() { const n = await api('welcome', { brain: s.brain }).catch(() => null); if (n && el) { w = n; draw(); } return n; }
  function watch() {
    clearTimeout(poll);
    if (!el) return;
    const on = order().some(k => ['run', 'you'].includes(w.items[k].job?.state));
    if (!on && !s.every) return;
    poll = setTimeout(async () => {
      await look();
      if (!el) return;
      if (s.every) { const j = w.items[s.item].job; if (!j && isReady(s.item)) next(); else if (j ? j.state === 'error' : s.item !== 'notes') s.every = false; draw(); }
      watch();
    }, 900);
  }
  function next() {
    const ks = order(), k = ks.slice(ks.indexOf(s.item) + 1).find(x => !isReady(x) && !s.later[x]);
    if (!k) { s.every = false; return draw(); }
    choose(k); if (k === 'notes') return watch(); if (w.items[k].none) { s.auto = false; return draw(); } run();
  }
  function choose(k) { const moved = s.item !== k; Object.assign(s, { item: k, auto: true, warn: '', copied: false, typing: false }); draw(); const f = $('obKey'); if (f) f.value = ''; if (moved) scene(); }
  async function call1(fn) {
    if (busy) return; busy = true; s.warn = ''; draw();
    try { await fn(); } catch (e) { s.warn = e.message; } finally { busy = false; await look(); draw(); watch(); }
  }
  const run = () => call1(() => api('welcome-run', { item: s.item, brain: s.brain, provider: s.provider }));
  const giveFolder = p => call1(async () => { await api('welcome-save', { item: 'notes', value: p }); s.typing = false; });

  async function to(scr) {
    if (s.scr === 'team' && scr !== 'team' && w.fresh) { await api('welcome-team', { keep: TEAM.slice(1).map(b => b[0]).filter(id => s.add[id]) }).catch(e => toast(e.message)); await refresh(); }
    s.scr = scr; s.from = ''; s.sent = false; s.warn = ''; geoNow = null; timers.forEach(clearTimeout); timers = [];
    el.scrollTop = 0; remember();
    if (scr === 'tour') return step(s.t || 0);
    s.t = 0; if (scr !== 'setup') s.every = false;
    draw(); enter(); if (scr === 'setup') { scene(); look().then(watch); } if (scr === 'first') look(); if (scr === 'team') introduce();
    (el.querySelector('[data-w=start], .r[aria-expanded=true], #obMsg, .fin .b') || el).focus({ preventScroll: true });
  }
  function introduce() {
    s.hands = false; if (calm()) return;
    crew().slice(1).forEach((b, i) => later(3400 + i * 2300, () => { if (!s.hands && el && s.scr === 'team') { put({ bot: b[0] }); swap($('obSay')); } }));
  }
  async function close() {
    if (!el) return;
    const gone = el; el = null; notch(); clearTimeout(poll); timers.forEach(clearTimeout); localStorage.removeItem(KEY);
    $('app').inert = false; gone.classList.add('off'); setTimeout(() => gone.remove(), calm() ? 0 : 230);
    await api('welcome-done').catch(() => {});
    if (view !== 'chat' || cur !== S.main) await openAgent(S.main); else $('input').focus();
    back?.focus?.();
  }

  const DO = {
    to: v => to(v), back: () => { if (s.scr === 'setup') return to('team'); if (s.from === 'team' || s.from === 'setup') return to(s.from); s.t = stops().length - 1; to('tour'); }, skip: () => { const at = s.scr; to('first'); s.from = at; }, start: () => to('setup'), done: async () => { const ask = s.only && s.meet && isReady('brain') && !w.about.met; await close(); if (ask) await interview(); },
    bot: v => { s.hands = true; put({ bot: v }); swap($('obSay')); },
    keep: () => put({ add: { ...s.add, [s.bot]: !s.add[s.bot] } }),
    item: v => { s.every = false; choose(v); watch(); },
    brain: async v => { put({ brain: v, warn: '' }); await look(); watch(); }, prov: v => put({ provider: v }),
    auto: () => put({ auto: true, warn: '' }), hand: () => { s.every = false; put({ auto: false, warn: '' }); },
    copy: () => { navigator.clipboard?.writeText(w.items[s.item].cmd).catch(() => {}); put({ copied: true }); later(1600, () => put({ copied: false })); },
    run, stop: () => { s.every = false; call1(() => api('welcome-stop', { item: s.item })); },
    answer: () => { const f = $('obKey'), v = f?.value.trim(); if (f && !v) return put({ warn: f.type === 'email' ? 'Type your address first.' : 'Paste it into the box first.' }); return call1(async () => { await api('welcome-answer', { item: s.item, value: v || '' }); if (f) f.value = ''; }); },
    save: () => { const v = $('obKey')?.value.trim(), address = $('obAddr')?.value.trim(); if (!v || ($('obAddr') && !address)) return put({ warn: address === '' ? 'Type your address first.' : 'Paste it into the box first.' }); return call1(async () => { await api('welcome-save', { item: s.item, brain: s.brain, provider: s.provider, value: v, address }); $('obKey').value = ''; }); },
    check: () => call1(async () => { const n = await api('welcome-check', { item: s.item, brain: s.brain }); if (!n.items[s.item].ready) throw new Error('Not there yet. Finish the steps above, then check again.'); }),
    folder: async () => { if (window.brokWindow?.pickFolders) { const [p] = await window.brokWindow.pickFolders() || []; if (p) giveFolder(p); return; } if (!s.typing) { put({ typing: true, warn: '' }); return $('obKey').focus(); } const v = $('obKey').value.trim(); if (!v) return put({ warn: 'Type the folder first.' }); return giveFolder(v); },
    vault: v => giveFolder(v), typed: () => put({ typing: false, warn: '' }), forget: () => call1(() => api('notes-forget')),
    meet: () => {
      s.later.notes = false;
      if (s.only && !s.every && isReady('brain')) { s.meet = true; return DO.done(); }
      s.meet = true; s.msg = INTERVIEW_SUG; remember();
      if (s.every) return next();
      if (!s.only) return draw();
      choose('brain'); put({ warn: 'Brok needs a way to think before it can ask you anything. Set this up, then close this screen and Brok asks.' });
    },
    unmeet: () => { s.meet = false; if (s.msg === INTERVIEW_SUG) s.msg = ASKS[0]; remember(); draw(); },
    later: () => { s.later[s.item] = true; if (s.every) return next(); const ks = order(), n = ks[ks.indexOf(s.item) + 1]; if (n) choose(n); else draw(); },
    every: () => { const k = isReady(s.item) || s.later[s.item] ? order().find(x => !isReady(x)) : s.item; if (!k) return to('tour'); s.later = {}; s.every = true; const first = order().find(x => !isReady(x)); choose(first); if (w.items[first].job || first === 'notes') return watch(); run(); },
    prev: () => step(s.t - 1), next: () => step(s.t + 1), think: () => { s.item = 'brain'; to('setup'); },
    ask: v => { put({ msg: v }); const f = $('obMsg'); f.value = v; f.focus(); },
    send: async () => { const v = $('obMsg').value.trim(); if (!v) return $('obMsg').focus(); s.msg = v; try { await api('send', { agentId: S.main, text: v === INTERVIEW_SUG ? INTERVIEW : v }); if (v === INTERVIEW_SUG) { s.meet = false; api('welcome-met').catch(() => {}); } } catch (e) { return toast(e.message); } put({ sent: true }); enter(); el.querySelector('.fin .b').focus(); },
  };

  function keys(e) {
    if (!el) return;
    if (s.scr === 'tour' && !e.metaKey && !e.ctrlKey && ['ArrowRight', 'ArrowLeft', 'Escape'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); return e.key === 'Escape' ? to('first') : step(s.t + (e.key === 'ArrowRight' ? 1 : -1)); }
    if (e.key === 'Enter' && e.target.id === 'obMsg' && !e.isComposing) { e.preventDefault(); DO.send(); }
    if (e.key === 'Enter' && (e.target.id === 'obKey' || e.target.id === 'obAddr')) { e.preventDefault(); el.querySelector('.acts [data-w]:not(.txt)')?.click(); }
    if (e.key === 'Escape' && s.only) { e.preventDefault(); e.stopImmediatePropagation(); return DO.done(); }
    if (e.key === 'Escape' || (e.metaKey && 'kfn,'.includes(e.key))) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  addEventListener('keydown', keys, true);
  addEventListener('resize', () => { if (el && s.scr === 'tour') place(false); });

  async function open({ item } = {}) {
    if (el) return;
    back = document.activeElement; w = await api('welcome', {}); closeModal(); closeMenu(); closeSide();
    let was = null; if (!w.welcomed) try { was = JSON.parse(localStorage.getItem(KEY)); } catch {}
    s = { scr: 'team', bot: w.fresh ? 'brok' : S.main, add: {}, item: 'brain', brain: w.brain, provider: 'anthropic', auto: true, later: {}, every: false, warn: '', copied: false, t: 0, msg: ASKS[0], sent: false, meet: false, typing: false };
    if (w.fresh && w.team.some(t => t.in)) s.add = Object.fromEntries(w.team.filter(t => t.in).map(t => [t.id, true]));
    if (was) Object.assign(s, { add: was.add || {}, item: w.items[was.item] ? was.item : 'brain', t: was.t || 0, ...(was.meet && !w.about.met ? { meet: true, msg: INTERVIEW_SUG } : {}) });
    if (was?.item === undefined) { const k = order().find(x => !isReady(x)); if (k) s.item = k; }
    if (item && w.items[item]) { s.only = true; s.item = item; }
    el = document.createElement('div'); el.className = 'ob'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Getting started with Brok');
    el.addEventListener('click', e => { const t = e.target.closest('[data-w]'); if (t && !t.disabled) DO[t.dataset.w]?.(t.dataset.v); });
    document.body.append(el); $('app').inert = true;
    const scr = s.only ? 'setup' : was?.scr && ['team', 'setup', 'tour', 'first'].includes(was.scr) ? was.scr : 'team';
    if (scr === 'team') { draw(); enter(); introduce(); el.querySelector('[data-w=start]').focus({ preventScroll: true }); } else { s.scr = ''; await to(scr); }
    watch();
  }
  window.BrokWelcome = { open, get showing() { return !!el; } };
})();
