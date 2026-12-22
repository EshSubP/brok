window.meetKit = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SAID_MS = 1400, POP_MS = 12000, LAST_WORDS = 16;
  const s = { m: null, seenAt: 0, pop: 0, asked: '', done: null, doneUntil: 0, up: '', marked: false, gave: '', shown: '' };
  const wave = '<span class="mwv" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  const mode = () => s.m?.mode || '';
  const deaf = () => s.m.hears.mic === false && !s.m.hears.call;
  const secs = () => s.m.secs + (s.m.paused || deaf() || (s.m.hears.mic === null && s.m.hears.call === null) ? 0 : (Date.now() - s.seenAt) / 1000);
  const clock = () => { const n = secs(); return `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`; };
  const rec = () => `<span class="mrec${s.m.paused ? ' off' : ''}"></span>`;
  const count = (n, one, more) => `${n} ${n === 1 ? one : more}`;

  function take(m) {
    const was = mode();
    s.m = m || null; s.seenAt = Date.now();
    if (mode() === 'ask' && s.asked !== m.app) { s.asked = m.app; s.pop = Date.now() + POP_MS; }
    if (mode() !== 'ask') s.asked = '';
    if (mode() !== 'live') { s.up = ''; s.marked = false; s.shown = ''; }
    if (mode() === 'done' && s.done?.id !== m.id) { s.done = m; s.doneUntil = Date.now() + POP_MS; s.gave = ''; }
    return mode() !== was && ['ask', 'done'].includes(mode());
  }
  function view(hovering, last) {
    if (mode() === 'ask' && (Date.now() < s.pop || hovering)) return 'meetAsk';
    if (s.done && mode() !== 'live' && (Date.now() < s.doneUntil || (hovering && last === 'meetDone'))) return 'meetDone';
    return mode() === 'live' && hovering ? 'meet' : '';
  }
  const line = () => (mode() === 'live' || mode() === 'writing');

  function closed(cam, needs) {
    if (mode() === 'writing') return { w: cam + 180, h: 34, r: 14, html: `<div class="ears wide"><span class="ear" style="font-weight:500;color:#ff9fcf">Brok is <span class="sf" style="font-size:14px">writing</span></span>${wave}</div>` };
    return { w: cam + 160, h: 34, r: 14, html: `<div class="ears wide"><span class="ear num">${rec()}<span class="mck"></span></span>${needs || (s.m.paused ? '<span class="ear" style="font-size:11px;color:#c9c9d0">Paused</span>' : wave)}</div>` };
  }
  const head = (face, title, sub) => `<div class="in" style="--d:0;display:flex;align-items:center;gap:12px">${face}<div style="flex:1;min-width:0"><div class="mtt">${title}</div><div class="mts">${sub}</div></div></div>`;
  const wrap = (html) => `<div class="body" style="padding:44px 18px 18px;display:flex;flex-direction:column;gap:14px">${html}</div>`;
  const btn = (act, text, cls = '', more = '') => `<button class="btn ${cls}" data-act="${act}"${more}>${text}</button>`;

  function ask(face) {
    const app = esc(s.m.app);
    return { w: 480, r: 28, sh: .5, html: wrap(`${head(face, s.m.title ? `${esc(s.m.title)} has started` : `You are in a call on ${app}`, 'Shall I take notes? Nothing joins the call.')}
      <div class="in" style="--d:1;display:flex;gap:6px;align-items:center">${btn('meet-take', 'Take notes', 'pri')}${btn('meet-no', 'Not now')}<span style="flex:1"></span>${btn('meet-never', `Never on ${app}`, 'mq')}</div>`) };
  }
  function live() {
    const m = s.m, trouble = m.trouble || (deaf() ? 'Brok cannot hear anything. Allow the microphone in Settings, This Mac.' : '');
    return { w: 480, r: 28, sh: .5, html: `<div class="ears" style="padding:0 16px"><span class="ear num">${rec()}<span class="mck"></span></span>${m.paused ? '' : wave}</div><div class="body" style="padding:8px 18px 18px;display:flex;flex-direction:column">
      <div class="in mts" style="--d:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.title || 'Meeting notes')}</div>
      <p class="msaid in" style="--d:1">${trouble ? `<span style="color:#ffc06b">${esc(trouble)}</span>` : ''}</p>
      <div class="mfold${s.up ? ' open' : ''}${s.up && s.up === s.upSeen ? ' still' : ''}"><div><p>${esc(s.up === 'wait' ? 'Reading back…' : s.up)}</p></div></div>
      <div class="in" style="--d:2;display:flex;gap:6px;margin-top:14px">${btn('meet-mark', s.marked ? 'Marked' : 'Mark this moment', 'pri mwide')}${btn('meet-up', s.up && s.up !== 'wait' ? 'Close' : 'Catch me up')}${btn('meet-open', 'Open')}<span style="flex:1"></span>${btn('meet-stop', 'Stop')}</div></div>` };
  }
  function done(face) {
    const d = s.done, facts = [d.decisions && count(d.decisions, 'decision', 'decisions'), d.yours && count(d.yours, 'thing for you', 'things for you'), d.theirs && `${d.theirs} for others`].filter(Boolean).join(', ');
    return { w: 480, r: 28, sh: .5, html: wrap(`${head(face, 'Your notes are ready', esc(facts || d.title))}
      <div class="in" style="--d:1;display:flex;gap:6px">${btn('meet-notes', 'Open notes', 'pri')}${d.offer ? btn('meet-give', s.gave || `Give ${esc(d.offer.bot)} “${esc(d.offer.task.length > 34 ? d.offer.task.slice(0, 33).trimEnd() + '…' : d.offer.task)}”`, '', ` title="${esc(d.offer.task)}"${s.gave ? ' disabled' : ''}`) : ''}</div>`) };
  }

  function fill(box) {
    for (const el of box.querySelectorAll('.mck')) if (el.textContent !== clock()) el.textContent = clock();
    const p = box.querySelector('.msaid'); if (!p || p.firstElementChild?.tagName === 'SPAN' && !p.dataset.said && p.textContent.startsWith('Brok ')) return;
    const l = s.m?.lines?.at(-1), words = l ? l.text.split(' ').slice(-LAST_WORDS) : [], text = l ? `${l.who}|${words.join(' ')}` : '';
    if (p.dataset.said === text) return;
    const before = s.shown.split('|')[1]?.split(' ') || [], same = s.shown.split('|')[0] === l?.who;
    const old = new Set(same ? before : []);
    p.dataset.said = s.shown = text;
    p.innerHTML = l ? `<b>${esc(l.who)}</b> ${words.map((w) => `<span class="${old.has(w) ? '' : 'new'}">${esc(w)}</span>`).join(' ')}` : '<span class="mts">Listening. The last words show here.</span>';
  }

  const op = (base, name, body = {}) => fetch(`${base}/brok/app/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => { const j = await r.json(); if (j.error) throw new Error(j.error); return j; });
  async function act(a, { base, open, render, soon, tell }) {
    const run = (name, body) => op(base, name, body).then((r) => { soon(); return r; });
    try {
      if (a === 'meet-take') { const m = s.m; s.m = null; render(); return void await run('meet-start', { app: m.app, title: m.title }); }
      if (a === 'meet-no' || a === 'meet-never') { s.m = null; render(); return void await run('meet-not-now', { never: a === 'meet-never' }); }
      if (a === 'meet-mark') { s.marked = true; s.upSeen = s.up; render(); setTimeout(() => { s.marked = false; render(); }, SAID_MS); return void await run('meet-mark'); }
      if (a === 'meet-up') { if (s.up) { s.up = ''; return render(); } s.up = 'wait'; render(); try { s.up = (await run('meet-catch-up')).text; } catch (e) { s.up = ''; throw e; } finally { render(); } return; }
      if (a === 'meet-stop') { s.m = { mode: 'writing' }; render(); return void await run('meet-stop'); }
      if (a === 'meet-open') return open({ page: 'meeting' });
      if (a === 'meet-notes') { s.doneUntil = 0; return open({ page: 'meeting', item: s.done.id }); }
      if (a === 'meet-give') { const d = s.done; s.gave = `${d.offer.bot} is on it`; s.doneUntil = Date.now() + 4000; render(); try { await run('meet-give', { id: d.id, todo: d.offer.todo, botId: d.offer.botId }); } catch (e) { s.gave = ''; render(); throw e; } }
    } catch (e) { tell(e.message); }
  }
  return { take, view, line, closed, ask, live, done, fill, act, isLive: () => mode() === 'live', now: () => (mode() === 'live' ? s.m : null) };
})();
