window.BrokMeet = (() => {
  const { esc, ICONS, paint, wire, seg, toggle, button, row, fold, wave, calm } = Kit;
  const KINDS = [['meeting', 'Meeting'], ['one', 'One to one'], ['interview', 'Interview']];
  const HINT = { meeting: 'A few words are enough. Brok fills in the rest when you stop.', one: 'How are they doing? What is in the way? A few words are enough.', interview: 'What stood out? Brok adds their answers when you stop.' };
  const SAVE_MS = 500, SAID_MS = 1400, GLIDE = 'cubic-bezier(.2,0,0,1)', STEP_MS = 90;
  const s = { page: 'home', home: null, live: null, lines: [], notes: null, pad: null, up: '', marked: false, only: 'full', at: null, playing: false, mail: null, sure: '', q: '', answer: null, busy: '', gone: {}, fresh: false, naming: '', copied: false };
  let root = null, audio = null, tick = 0, saving = 0, seenAt = 0, stick = true;

  const clock = n => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
  const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const hour = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const long = secs => secs < 60 ? 'under a minute' : secs < 5400 ? `${Math.round(secs / 60)} min` : `${Math.floor(secs / 3600)} h ${Math.round(secs % 3600 / 60)} min`;
  const secsNow = () => !s.live ? 0 : s.live.secs + (s.live.paused || s.live.hears.mic === null && s.live.hears.call === null || s.live.hears.mic === false && !s.live.hears.call ? 0 : (Date.now() - seenAt) / 1000);
  const others = m => { const names = Object.values(m.people || {}); return names.length ? `, with ${names.join(' and ')}` : ''; };
  const draw = () => { if (root?.isConnected && view === 'meeting') now(); };

  function nextHtml() {
    const n = s.home.next, set = s.home.settings;
    const ready = set.canHear ? button('start', s.busy === 'start' ? 'Starting…' : 'Start notes', { cls: 'pri tall', off: s.busy === 'start' }) : button('addKey', 'Add a Deepgram key', { cls: 'pri tall' });
    if (!n) return `<div class="mhead"><div class="g"><h2 class="mbig">Meeting notes</h2><p class="dim" style="margin-top:6px">${set.canHear ? 'Write a few words while you talk. Brok listens, and fills in the rest.' : 'Brok listens with Deepgram. Add a key once and you are ready.'}</p></div>${ready}</div>`;
    const mins = Math.round((n.start - Date.now()) / 60000), when = mins <= 0 ? 'Now' : mins < 60 ? `Next, in ${mins} ${mins === 1 ? 'minute' : 'minutes'}` : `Next, at ${hour(n.start)}`;
    const place = /meet\.google/.test(n.where) ? ' on Google Meet' : /zoom\./.test(n.where) ? ' on Zoom' : /teams\./.test(n.where) ? ' on Teams' : n.where && !/^https?:/.test(n.where) ? ` in ${n.where}` : '';
    const b = n.brief, brief = b ? [['Last time', b.last], ['Still open', b.open], ['Be ready for', b.ready]].filter(x => x[1]) : [];
    return `<div class="mhead"><div class="g"><div class="pk num mwhen">${when}</div><h2 class="mbig">${esc(n.title)}</h2><p class="dim num" style="margin-top:6px">${hour(n.start)} to ${hour(n.end)}${esc(place)}${n.who.length ? `, with ${esc(n.who.slice(0, 4).join(', '))}${n.who.length > 4 ? ` and ${n.who.length - 4} more` : ''}` : ''}</p></div>${ready}</div>${brief.length ? `<ul class="mpre" aria-label="Before you go in">${brief.map(([t, v]) => `<li><span class="dim">${t}</span><span>${esc(v)}</span></li>`).join('')}</ul>` : ''}`;
  }
  const tickBox = (on, name, v, label) => `<button type="button" class="mtick${on ? ' on' : ''}" role="checkbox" aria-checked="${on}" aria-label="${esc(label)}" data-do="${name}" data-v="${esc(v)}">${on ? ICONS.tick(15) : ''}</button>`;
  function giveHtml(meet, t) {
    const bot = byId(t.given || t.bot);
    if (t.given && bot) return `<button type="button" class="b no" data-do="openBot" data-v="${bot.id}">${esc(bot.name)} is on it</button>`;
    return bot ? button('give', `Give to ${esc(bot.name)}`, { v: `${meet}:${t.id}` }) : button('giveTo', 'Give to a Bot', { v: `${meet}:${t.id}`, cls: 'no' });
  }
  const whose = t => [t.who === 'you' ? 'You' : t.who, t.when].filter(Boolean).join(', ');
  function homeHtml() {
    const h = s.home; if (!h) return '<div class="mcl"><p class="dim">Loading…</p></div>';
    const todo = h.todo.map(t => { const k = `${t.meet}:${t.id}`, done = !!s.gone[k]; return `<div class="rw" data-k="${k}">${tickBox(done, 'done', k, t.task)}<div class="g"><b${done ? ' class="dim"' : ''}>${esc(t.task)}</b><small>${t.given && byId(t.given) ? `${esc(byId(t.given).name)} will show you before anything is sent` : `${esc(whose(t))}, from ${esc(t.title)}, ${day(t.day)}`}</small></div>${t.who === 'you' || t.given ? giveHtml(t.meet, t) : ''}</div>`; }).join('');
    const past = h.list.map(m => `<button type="button" class="rw hv" data-k="${m.id}" data-do="open" data-v="${m.id}"><span class="g"><b>${esc(m.title)}</b><small class="el">${m.state === 'writing' ? 'Brok is writing the notes…' : esc(m.line)}</small></span><span class="dim num mwhen1">${day(m.at)}, ${long(m.secs)}</span></button>`).join('');
    const a = s.answer;
    return `<div class="mcl fade" data-k="home">${s.live ? `<div class="mhead"><div class="g"><div class="pk num mwhen"><i class="mrec"></i> ${clock(secsNow())}</div><h2 class="mbig">${esc(s.live.title || 'Meeting in progress')}</h2></div>${button('toLive', 'Back to it', { cls: 'pri tall' })}</div>` : nextHtml()}
      <div class="mbox">${h.settings.calendar || !h.settings.mac ? '' : row('See your next meeting here', 'Brok reads your calendar and reminds you what is still open', toggle('calendar', false, 'See your next meeting here'))}${!h.settings.mac ? '' : row('Start by itself when a call begins', h.settings.auto ? 'Nothing joins the call. Brok listens on this computer, so tell the others.' : 'Off, so Brok asks you once in the notch. Nothing ever joins the call.', toggle('auto', h.settings.auto, 'Start by itself when a call begins'))}</div>
      ${h.list.some(m => m.state === 'done') ? `<div class="sec"><form class="mask" data-ask><input id="mq" value="${esc(s.q)}" data-in="q" placeholder="Ask across all your meetings" aria-label="Ask across all your meetings" autocomplete="off">${button('ask', s.busy === 'ask' ? 'Looking…' : a ? 'Clear' : 'Ask', { off: s.busy === 'ask' })}</form>${fold(!!a, a ? `<div class="mans" aria-live="polite"><p>${esc(a.answer).split(' ').map((w, i) => `<span class="w" style="animation-delay:${Math.min(i * 22, 900)}ms">${w}</span>`).join(' ')}</p>${a.refs.length ? `<div class="acts1">${a.refs.map(r => `<button type="button" class="mtm num" data-do="openAt" data-v="${r.id}:${r.at}">${esc(r.title)}, ${esc(r.when)}, ${clock(r.at)}</button>`).join('')}</div>` : ''}</div>` : '')}</div>` : ''}
      ${todo ? `<div class="sec"><h3>Promised in meetings</h3><div style="margin-top:4px">${todo}</div></div>` : ''}
      ${past ? `<div class="sec"><h3>Earlier</h3><div style="margin-top:4px">${past}</div></div><div class="sec">${row('Keep the recordings', 'About 15 MB an hour, only on this computer. Off keeps the written words only.', toggle('keepAudio', h.settings.keepAudio, 'Keep the recordings'))}</div>` : ''}</div>`;
  }

  const wordsHtml = t => t.split(' ').map(w => `<span class="w">${esc(w)}</span>`).join(' ');
  const src = (key, on, heard, t, why) => `<button type="button" class="mp" data-do="source" data-v="${key}" aria-pressed="${on}"><i class="dot ${heard === false ? 'a' : on ? '' : 'n'}"></i>${heard === false ? why : t}</button>`;
  function liveHtml() {
    const L = s.live, deaf = L.hears.mic === false && !L.hears.call, marked = i => L.marks.some(t => t >= s.lines[i].at && t < (s.lines[i + 1]?.at ?? Infinity));
    const trouble = L.trouble || (deaf ? 'Brok cannot hear anything. Allow the microphone in Settings, This Mac.' : '');
    return `<div class="mlv" data-k="live"><div class="mlh"><div class="g"><input class="mtitle" id="mtitle" value="${esc(L.title)}" placeholder="Name this meeting" aria-label="Name this meeting" data-ch="title" autocomplete="off"><span class="dim">${[...new Set(s.lines.map(l => l.who))].slice(0, 5).map(esc).join(', ') || 'Waiting for the first words'}</span></div>
      ${src('mic', L.mic, L.hears.mic, 'Your microphone', 'Microphone is blocked')}${L.host === 'notch' ? src('call', L.call, L.hears.call, 'Sound of the call', 'Cannot hear the call') : ''}
      <div class="mclock">${L.paused || deaf ? '' : wave}<span class="num" id="mclock">${clock(secsNow())}</span></div></div>
      <div class="mtwo"><section aria-label="Your notes"><div class="mpadh"><h3>Your notes</h3>${seg('kind', KINDS, L.kind, 'Kind of notes')}</div><textarea class="mpad" id="mpad" data-in="pad" placeholder="${HINT[L.kind] || HINT.meeting}" aria-label="Your notes">${esc(s.pad ?? L.pad)}</textarea></section>
      <section aria-label="What is being said" class="mtr" id="mtr">${fold(!!s.up, `<div class="mup"><div class="shd"><b>The last five minutes</b><button type="button" class="lnk" data-do="shutUp">Close</button></div><p aria-live="polite">${s.up === 'wait' ? 'Reading back…' : wordsHtml(s.up)}</p></div>`)}${trouble ? `<p class="mwarn" role="status">${esc(trouble)}</p>` : ''}
      ${s.lines.map((l, i) => `<div class="msp" data-k="l${i}"><b>${esc(l.who)}<span class="dim num">${clock(l.at)}</span>${marked(i) ? '<span class="pk w">Marked</span>' : ''}</b><p>${wordsHtml(l.text)}</p></div>`).join('') || `<p class="dim">${L.paused ? 'Paused. Nothing is being written down.' : 'What people say appears here, a moment after they say it.'}</p>`}</section></div>
      <div class="mbar">${button('mark', s.marked ? 'Marked' : 'Mark this moment', { cls: 'mwide' })}${button('catchUp', 'Catch me up', { off: s.up === 'wait' })}${button('pause', L.paused ? 'Carry on' : 'Pause')}<span class="g"></span>${button('stop', s.busy === 'stop' ? 'Stopping…' : 'Stop and write notes', { cls: 'pri', off: s.busy === 'stop' })}</div></div>`;
  }

  const timeChip = at => `<button type="button" class="mtm num${s.at !== null && lineAt(s.at) === lineAt(at) ? ' on' : ''}" data-do="jump" data-v="${at}" aria-label="Go to ${clock(at)} in the transcript">${clock(at)}</button>`;
  const lineAt = at => { const L = s.notes.lines; let i = L.findIndex(l => l.at > at + .5); return i < 0 ? L.length - 1 : Math.max(0, i - 1); };
  function rowsHtml(m) {
    if (!m.notes) return `<div class="msec">${m.mine.map((t, i) => `<div class="mnl me" data-k="me${i}"><span class="tx" data-me="${i}">${esc(t)}</span></div>`).join('')}</div>`;
    let k = 0;
    return m.notes.sections.filter(z => s.only === 'full' || z.rows.some(r => r.mine !== null)).map(z => `<div class="msec" data-k="${z.key}"><h3 class="mst">${z.title}</h3>${z.rows.map((r, i) => {
      const mine = r.mine !== null, open = mine || (s.only === 'full' && !s.hold), t = r.todo && m.notes.todo.find(x => x.id === r.todo), wait = !mine && s.fresh ? Math.round(520 * (1 - .84 ** k++)) : 0;
      return `<div class="madd${open ? ' open' : ''}" data-k="${mine ? 'me' + r.mine : 'a' + i}" style="--d:${wait}ms"><div${open ? '' : ' inert'}><div class="mnl ${mine ? 'me' : 'ai'}"><span class="tx"${mine ? ` data-me="${r.mine}"` : ''}>${esc(r.text)}</span>${t && t.who === 'you' ? giveHtml(m.id, t) : ''}${m.lines.length ? timeChip(r.at) : ''}</div></div></div>`;
    }).join('')}</div>`).join('');
  }
  function mailHtml(m) {
    const w = s.mail; if (!w) return '';
    if (w === 'wait') return '<div class="mmail"><p class="dim">Writing a draft…</p></div>';
    return `<div class="mmail"><label class="mto"><span class="dim">To</span><input class="fld" id="mto" type="email" multiple data-in="mto" value="${esc(w.to)}" placeholder="name@example.com"></label><label class="mto"><span class="dim">Subject</span><input class="fld" id="msub" data-in="msub" value="${esc(w.subject)}"></label><textarea class="fld" id="mbody" rows="7" aria-label="Message" data-in="mbody">${esc(w.body)}</textarea><div class="acts1">${button('toDrafts', s.busy === 'mail' ? 'Saving…' : 'Save to drafts', { cls: 'pri', off: s.busy === 'mail' })}${button('copyMail', 'Copy')}${button('shutMail', 'Close', { cls: 'no' })}</div></div>`;
  }
  function notesHtml() {
    const m = s.notes, writing = m.state === 'writing', L = m.lines, len = Math.max(m.secs, 1), pos = s.at ?? 0;
    const legend = m.missing ? 'Brok lost the line for part of this meeting, so some words are missing here. The recording has all of it.' : writing ? 'These are your own words. Brok is adding the rest.' : m.error || `${m.mine.length ? 'White is what you wrote. Grey is what Brok added. ' : ''}${m.audio ? 'Press a time to hear it.' : L.length ? 'Press a time to read what was said.' : ''}`;
    return `<div class="mlv two${s.fresh ? ' fr' : ''}" data-k="notes"><div class="mlh"><button type="button" class="lnk" data-do="home">All meetings</button><span class="g"></span>${writing ? '<span class="pk w" role="status">Brok is <span class="sf1" style="font-size:16px">writing</span> your notes</span>' : ''}${m.state === 'failed' && !/heard/.test(m.error) ? button('again', 'Try again') : ''}${m.missing && m.state === 'done' ? button('again', 'Write down the rest') : ''}${m.notes ? `${button('copy', s.copied ? 'Copied' : 'Copy')}${button('draft', 'Draft a follow up', { cls: 'pri', more: ` aria-expanded="${!!s.mail}"` })}` : ''}</div>
      <div class="mtwo wide"><section aria-label="Notes" class="mnotes"><input class="mtitle big" id="ntitle" value="${esc(m.title === 'Meeting' && writing ? '' : m.title)}" placeholder="Meeting" aria-label="Name of this meeting" data-ch="rename" autocomplete="off"><p class="dim num" style="margin-top:4px">${day(m.at)}, ${hour(m.at)}, ${long(m.secs)}${esc(others(m))}</p>
      ${fold(!!s.mail, mailHtml(m))}<div class="mleg"><p class="dim">${esc(legend)}</p>${m.notes && m.mine.length ? seg('only', [['full', 'Full notes'], ['mine', 'Only mine']], s.only, 'Show') : ''}</div>${rowsHtml(m)}
      ${writing ? '' : `<div class="mend">${m.audio ? button('dropAudio', s.sure === 'audio' ? 'Delete the recording' : 'Delete recording', { cls: s.sure === 'audio' ? 'red' : 'no' }) : ''}${button('remove', s.sure === 'all' ? 'Delete notes, words and recording' : 'Delete meeting', { cls: s.sure === 'all' ? 'red' : 'no' })}</div>`}</section>
      <section aria-label="Transcript" class="mtr2" id="mtr2">${L.length ? `<div class="mplay">${m.audio ? button('play', s.playing ? ICONS.pause : ICONS.play, { cls: 'ic1', label: s.playing ? 'Pause' : 'Play the recording' }) : ''}<input type="range" class="mseek" min="0" max="${len}" step="1" value="${Math.round(pos)}" style="--v:${(pos / len * 100).toFixed(1)}%" aria-label="Place in the meeting" data-in="seek"><span class="num dim">${clock(pos)} / ${clock(len)}</span></div>` : '<p class="dim">Nothing was said out loud.</p>'}
      ${L.map((l, i) => `<div class="msp${s.at !== null && lineAt(s.at) === i ? ' hit' : ''}" data-k="t${i}" data-line="${i}"><b>${s.naming === l.key + i ? `<input class="fld mname" id="mname" value="${esc(m.people[l.key] || '')}" placeholder="Name" aria-label="Who is this?" data-ch="named" data-key="${l.key}">` : `<button type="button" class="mwho" data-do="name" data-v="${l.key + i}" title="Name this person">${esc(l.who)}</button>`}<span class="dim num">${clock(l.at)}</span></b><p>${esc(l.text)}</p></div>`).join('')}</section></div></div>`;
  }

  function places() { return new Map([...root.querySelectorAll('[data-me]')].map(e => [e.dataset.me, e.getBoundingClientRect()])); }
  function glide(from) {
    if (calm()) return;
    for (const e of root.querySelectorAll('[data-me]')) {
      const f = from.get(e.dataset.me), t = e.getBoundingClientRect(); if (!f || (Math.abs(f.left - t.left) < 1 && Math.abs(f.top - t.top) < 1)) continue;
      e.animate([{ transform: `translate(${f.left - t.left}px,${f.top - t.top}px)` }, { transform: 'none' }], { duration: 620, easing: GLIDE, delay: e.dataset.me * 35, fill: 'backwards' });
    }
  }
  function padPlaces() {
    const pad = document.getElementById('mpad'); if (!pad) return new Map();
    const box = pad.getBoundingClientRect(), out = new Map(); let n = 0;
    const ruler = Object.assign(document.createElement('div'), { className: 'mpad ruler' }); ruler.style.width = pad.clientWidth + 'px'; pad.parentElement.append(ruler);
    pad.value.split('\n').forEach(t => { const line = document.createElement('div'); line.textContent = t || ' '; ruler.append(line); if (t.trim()) out.set(String(n++), { left: box.left, top: box.top + line.offsetTop - pad.scrollTop + 3 }); });
    ruler.remove();
    return out;
  }
  function now(from) {
    const box = root.querySelector('.mhost'), tr = document.getElementById('mtr'); if (tr) stick = tr.scrollHeight - tr.scrollTop - tr.clientHeight < 80;
    paint(box, s.page === 'live' && s.live ? liveHtml() : s.page === 'notes' && s.notes ? notesHtml() : homeHtml());
    if (from) glide(from);
    const t2 = document.getElementById('mtr'); if (t2 && stick && !s.up) t2.scrollTop = t2.scrollHeight;
  }
  function to(page, more = {}) { Object.assign(s, { page, sure: '', naming: '' }, more); if (page !== 'notes') quiet(); now(); root.querySelector('.mhost').scrollTop = 0; }

  function quiet() { audio?.pause(); audio = null; s.playing = false; s.at = null; }
  function player() {
    if (audio) return audio;
    audio = new Audio('/brok/app/meeting-audio?id=' + s.notes.id);
    BrokEars.aim(audio);
    audio.ontimeupdate = () => { const was = s.at === null ? -1 : lineAt(s.at); s.at = audio.currentTime; draw(); if (lineAt(s.at) !== was) follow(); };
    audio.onended = audio.onpause = () => { s.playing = false; draw(); };
    return audio;
  }
  function follow() { const box = document.getElementById('mtr2'), el = box?.querySelector(`[data-line="${lineAt(s.at)}"]`); if (el) box.scrollTo({ top: el.offsetTop - 150, behavior: calm() ? 'auto' : 'smooth' }); }

  async function loadHome() {
    const h = await api('meet-home'); s.home = h; adopt(h.live);
    if (h.live && !s.lines.length) s.lines = h.live.lines;
    renderList();
    if (s.page === 'home') draw();
  }
  const wants = m => { MeetRec.sync(m, 'window'); };
  function adopt(L) {
    const was = s.live; s.live = L; seenAt = Date.now(); wants(L);
    if (was && !L && s.page === 'live') endedElsewhere(was.id);
    if (!L) { s.lines = []; s.pad = null; s.up = ''; }
  }
  async function endedElsewhere(id) { if (s.busy === 'stop') return; await flushPad().catch(() => {}); await show(id, padPlaces()); }
  function news(L) {
    const began = !s.live && L;
    adopt(L);
    if (L) { if (s.lines.length < L.from) { s.lines = []; return loadHome(); } s.lines = s.lines.slice(0, L.from).concat(L.lines); }
    if (began) { if (view === 'meeting' && s.page === 'home') to('live'); renderList(); }
    else if (!L) { renderList(); if (view === 'meeting' && s.page === 'home') loadHome(); }
    if (s.page === 'notes' && s.notes?.state === 'writing') return check();
    draw();
  }
  async function check() {
    const m = await api('meet-get', { id: s.notes.id }).catch(() => null); if (!m || s.notes?.id !== m.id || m.state === 'writing') return;
    const from = places();
    Object.assign(s, { notes: m, fresh: !!m.notes, hold: !!m.notes && !calm() });
    now(from);
    if (s.hold) setTimeout(() => { s.hold = false; draw(); setTimeout(() => { s.fresh = false; draw(); }, 1200); }, STEP_MS);
  }
  async function show(id, from, at) {
    const m = await api('meet-get', { id });
    quiet();
    Object.assign(s, { page: 'notes', notes: m, only: 'full', mail: null, fresh: !!from, hold: false, sure: '', naming: '', at: at ?? null });
    now(from); if (!from) root.querySelector('.mnotes').scrollTop = 0;
    if (at !== undefined) follow();
  }
  async function flushPad() { clearTimeout(saving); if (s.pad !== null && s.live) await api('meet-set', { pad: s.pad }); }
  const sureOf = k => { if (s.sure === k) { s.sure = ''; return true; } s.sure = k; draw(); setTimeout(() => { if (s.sure === k) { s.sure = ''; draw(); } }, 5000); return false; };
  const during = async (k, fn) => { s.busy = k; draw(); try { return await fn(); } finally { s.busy = ''; draw(); } };
  const plainNotes = m => [`${m.title}, ${day(m.at)}`, ...m.notes.sections.map(z => `${z.title}\n${z.rows.map(r => `• ${r.text}`).join('\n')}`)].join('\n\n');

  const does = {
    start: () => during('start', async () => { const r = await api('meet-start', {}); s.lines = []; adopt(r.live); to('live'); renderList(); setTimeout(() => document.getElementById('mpad')?.focus(), 60); }),
    addKey: () => openSettings('keys'), toLive: () => to('live'), home: () => { to('home', { notes: null }); loadHome(); },
    calendar: async () => { s.home.settings = await api('meet-settings', { calendar: true }); setTimeout(loadHome, 1800); draw(); },
    auto: async () => { s.home.settings = await api('meet-settings', { auto: !s.home.settings.auto }); draw(); }, keepAudio: async () => { s.home.settings = await api('meet-settings', { keepAudio: !s.home.settings.keepAudio }); draw(); },
    q: v => { s.q = v; },
    ask: () => { if (s.answer) { s.answer = null; s.q = ''; document.getElementById('mq').value = ''; return draw(); } if (!s.q.trim()) return document.getElementById('mq').focus(); return during('ask', async () => { s.answer = await api('meet-ask', { q: s.q }); }); },
    open: id => show(id), openAt: v => { const [id, at] = v.split(':'); return show(id, null, +at); }, openBot: id => openAgent(id),
    done: async v => { const [id, todo] = v.split(':'); s.gone[v] = !s.gone[v]; draw(); await api('meet-done', { id, todo, done: s.gone[v] }); },
    give: v => giveNow(v), giveTo: (v, el) => popMenu(el, `<div class="lbl">Give it to</div>${S.agents.filter(a => !a.room).map(a => `<button data-meet-give="${v}:${a.id}">${face(a, 's24')}${esc(a.name)}</button>`).join('')}`, 'right'),
    title: v => api('meet-set', { title: v }), kind: v => { s.live.kind = v; draw(); return api('meet-set', { kind: v }); },
    source: k => { const L = s.live; if (L.hears[k] === false) return openSettings('mac'); L[k] = !L[k]; wants(L); draw(); return api('meet-set', { [k]: L[k] }); },
    pad: v => { s.pad = v; clearTimeout(saving); saving = setTimeout(() => flushPad().catch(() => {}), SAVE_MS); },
    mark: async () => { await api('meet-mark'); s.marked = true; draw(); setTimeout(() => { s.marked = false; draw(); }, SAID_MS); },
    catchUp: async () => { if (s.up) { s.up = ''; return draw(); } s.up = 'wait'; draw(); document.getElementById('mtr').scrollTop = 0; try { s.up = (await api('meet-catch-up')).text; } catch (e) { s.up = ''; throw e; } finally { draw(); } }, shutUp: () => { s.up = ''; draw(); },
    pause: () => { const L = s.live; L.secs = secsNow(); L.paused = !L.paused; seenAt = Date.now(); wants(L); draw(); return api('meet-set', { paused: L.paused }); },
    stop: () => during('stop', async () => { await flushPad(); const m = await api('meet-stop'), from = padPlaces(); quiet(); adopt(null); Object.assign(s, { page: 'notes', notes: m, only: 'full', mail: null, fresh: true, busy: '' }); now(from); renderList(); if (m.state !== 'writing') check(); }),
    again: async () => { s.notes = await api('meet-write', { id: s.notes.id }); draw(); }, only: v => { s.only = v; s.fresh = false; draw(); },
    jump: v => { s.at = +v; if (s.notes.audio) { const a = player(); a.currentTime = +v; a.play().then(() => { s.playing = true; draw(); }, () => {}); } draw(); follow(); },
    play: () => { const a = player(); if (s.playing) return a.pause(); if (s.at) a.currentTime = s.at; return a.play().then(() => { s.playing = true; draw(); }); },
    seek: v => { s.at = +v; if (audio) audio.currentTime = +v; draw(); follow(); },
    name: k => { s.naming = k; draw(); setTimeout(() => document.getElementById('mname')?.focus(), 30); }, named: async (v, el) => { s.naming = ''; s.notes = await api('meet-person', { id: s.notes.id, key: el.dataset.key, name: v }); draw(); },
    rename: async v => { await api('meet-title', { id: s.notes.id, title: v }); s.notes.title = v.trim() || s.notes.title; draw(); },
    copy: async () => { await navigator.clipboard.writeText(plainNotes(s.notes)); s.copied = true; draw(); setTimeout(() => { s.copied = false; draw(); }, SAID_MS); },
    draft: async () => { if (s.mail) { s.mail = null; return draw(); } s.mail = s.notes.mail || 'wait'; draw(); if (s.mail === 'wait') try { s.mail = (await api('meet-draft', { id: s.notes.id })).mail; } catch (e) { s.mail = null; throw e; } finally { draw(); } },
    mto: v => { s.mail.to = v; }, msub: v => { s.mail.subject = v; }, mbody: v => { s.mail.body = v; }, shutMail: () => { s.notes.mail = s.mail; s.mail = null; draw(); },
    toDrafts: () => during('mail', async () => { toast((await api('meet-mail', { id: s.notes.id, ...s.mail })).text); }), copyMail: async () => { await navigator.clipboard.writeText(s.mail.body); toast('Copied'); },
    dropAudio: async () => { if (!sureOf('audio')) return; quiet(); await api('meet-drop-audio', { id: s.notes.id }); s.notes.audio = false; draw(); },
    remove: async () => { if (!sureOf('all')) return; await api('meet-delete', { id: s.notes.id }); toast('Meeting deleted'); does.home(); },
  };
  async function giveNow(v) {
    const [id, todo, botId] = v.split(':'), r = await api('meet-give', { id, todo, botId });
    toast(`${r.bot} is on it and will show you first`);
    if (s.page === 'notes') s.notes = await api('meet-get', { id }); else s.home = await api('meet-home');
    draw();
  }
  addEventListener('click', e => { const b = e.target.closest?.('[data-meet-give]'); if (b) { closeMenu(); giveNow(b.dataset.meetGive).catch(er => toast(er.message)); } });

  function open({ item } = {}) {
    showPage('frame-page'); view = 'meeting';
    const p = $('page');
    p.innerHTML = '<div class="bk meet"><div class="mhost"></div></div>';
    root = p.firstElementChild;
    wire(root, does);
    root.addEventListener('submit', e => { e.preventDefault(); if (s.answer) s.answer = null; does.ask()?.catch?.(er => toast(er.message)); });
    root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.mtitle, .mname')) e.target.blur(); if (e.key === 'Escape' && s.naming) { e.stopPropagation(); s.naming = ''; draw(); } });
    s.page = s.live ? 'live' : 'home'; now();
    loadHome().then(() => { if (item) return show(item); if (s.live && s.page === 'home') to('live'); }).catch(e => toast(e.message));
  }
  setInterval(() => { if (!s.live) return; const t = clock(secsNow()); for (const id of ['mclock', 'mside']) { const el = document.getElementById(id); if (el && el.textContent !== t) el.textContent = t; } }, 500);
  const badge = () => (s.live ? `<span class="mside num"><i class="mrec${s.live.paused ? ' off' : ''}"></i><span id="mside">${clock(secsNow())}</span></span>` : '');
  return { open, news, badge, boot: () => api('meet-home').then(h => { if (h.live) { adopt(h.live); s.lines = h.live.lines; renderList(); } }).catch(() => {}) };
})();
