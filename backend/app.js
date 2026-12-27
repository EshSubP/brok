const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const api = async (op, body) => {
  const r = await fetch('/brok/app/' + op, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'Something went wrong');
  return j;
};
const get = p => fetch(p).then(r => r.json());
const post = (p, b) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || 'Something went wrong'); return j; });
const { COLORS, ALIAS, SHAPES, colorOf, hashOf, svgFor } = BrokFaces;
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
  chev: svg('<path d="m6 9 6 6 6-6"/>'),
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2.5"/></svg>',
  area: svg('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/>'),
  point: svg('<path d="M4 3l7 17 2.5-7L21 10.5z"/>'),
  reply: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  up2: svg('<path d="m18 15-6-6-6 6"/>'),
  down: svg('<path d="m6 9 6 6 6-6"/>'),
  speak: svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>'),
  up: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  screen: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  tasks: svg('<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  fresh: svg('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  inbox: svg('<path d="M4 13h4l2 3h4l2-3h4"/><path d="M5 5h14l1 8v6H4v-6z"/>'),
  brain: svg('<circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="7" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8 8.5l2.5 7.5M16 8.5l-2.5 7.5M8.5 7h7"/>'),
  day: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  meet: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  shield: svg('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/>'),
  wrench: svg('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>'),
  people: svg('<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 4a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  pin: svg('<path d="M12 17v5M7 3h10l-1.5 6 3 4H5.5l3-4z"/>'),
};

let S = { agents: [], main: null, live: [], handoffs: {}, needs: 0, unread: 0, name: '' };
let cur = null, view = 'chat', rows = new Map(), order = [], more = false, unseen = new Set(), openTools = new Set(), shownTool = new Set();
let aboutSel = null, pending = [], picked = {}, sideMode = null, query = '', searchHits = null, model = null;
const byId = id => S.agents.find(a => a.id === id);
const isLive = id => S.live.includes(id);
// cur is the open Bot and curThread the open thread of it, null in its main chat (see chatlist.js). A chat's id is
// the thread's id, or the Bot's id for its main chat.
let curThread = null;
const showAll = new Set(), folds = JSON.parse(localStorage.getItem('brokFolds') || '{}');
const { of: threadsOf, find: threadOf, name: threadName } = ChatList;
const chatId = () => curThread || cur;
const liveIn = (a, chat) => ChatList.liveIn(a, chat, S.live);
const liveHere = () => liveIn(byId(cur), chatId());


const blob = a => svgFor(a, S.main);
let faceN = 0;
const faceKey = (a, dot) => esc([a?.id, a?.avatarUrl, a?.shape, a?.faceColor, a?.avatarColor, a?.color, dot].join('|') + (a?.members || []).map(id => faceKey(byId(id), '')).join());
function face(a, cls = '', dot = '') {
  const d = dot ? `<span class="dot ${dot}"></span>` : '';
  if (a?.avatarUrl) return `<div class="face ${cls}"><img src="${esc(a.avatarUrl)}" alt="">${d}</div>`;
  if (a?.room) {
    const m = (a.members || []).map(byId).filter(Boolean).slice(0, 2);
    return `<div class="face ${cls}" data-own="${faceKey(a, dot)}"><svg viewBox="0 0 40 40">${m.length ? m.map((b, i) => `<g transform="translate(${i ? 15 : 0} ${i ? 14 : 4}) scale(.62)">${blob(b, 'r' + faceN++ + i).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>`).join('') : `<circle cx="20" cy="20" r="15" fill="#2a2a2a"/>`}</svg>${d}</div>`;
  }
  return `<div class="face ${cls}" data-own="${faceKey(a, dot)}" data-fk="${esc(a?.id || '')}">${blob(a, faceN++)}${d}</div>`;
}

BrokFaces.animate({ asleep: () => !document.hasFocus(), key: box => box.dataset.fk + (box.closest('aside') ? ':s' : box.closest('.topbar') ? ':t' : ':m') + (box.dataset.at || ''), working: box => !!(box.dataset.busy || box.querySelector('.dot.work') || (box.closest('.ident') && liveHere())) });
const toast = t => { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2800); };
const GLIDE = 'cubic-bezier(.2,0,0,1)', EASE = 'cubic-bezier(.23,1,.32,1)';
function enter(el, rise = 6) {
  if (!el) return;
  el.enter?.cancel();
  el.enter = el.animate([{ opacity: 0, transform: Kit.calm() || !rise ? 'none' : `translateY(${rise}px)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE });
}
function enterFrame() {
  const p = $('page'), f = p.querySelector('iframe'); if (!f) return;
  f.style.opacity = 0;
  const show = () => { if (f.style.opacity === '') return; f.style.opacity = ''; enter(f); };
  f.addEventListener('load', show, { once: true }); setTimeout(show, 1200);
}
const when = t => { const d = new Date(t), now = new Date(), y = new Date(now - 864e5); const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'Today ' + time; if (d.toDateString() === y.toDateString()) return 'Yesterday ' + time;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + time; };

const { md } = BrokMarkdown;

function answeredWidget(id) { for (const k of order) { const b = rows.get(k)?.b; if (b?.replyTo === id) return b.content; } return null; }

function card(r) {
  const b = r.b, m = b.message || {}, id = r.id, live = liveHere();
  if (b.boxRequestId) {
    const ho = S.handoffs[cur], open = ho && ho.requestId === b.boxRequestId && !b.boxResolution;
    return `<div class="card"><h4>Your turn on my computer</h4><p>${esc(b.boxInstruction)}</p>${open
      ? `<div class="acts"><button class="btn pri" data-act="computer">Open computer</button><button class="btn" data-act="handoff" data-req="${esc(b.boxRequestId)}">I'm done</button><button class="btn" data-act="handoff" data-req="${esc(b.boxRequestId)}" data-dismiss="1">Skip</button></div>`
      : `<div class="done">${b.boxResolution === 'dismissed' ? 'Skipped' : 'Handed back'}</div>`}</div>`;
  }
  if (m.type === 'auto-review-approval') {
    const a = m.approval || {};
    const st = { approved: 'Allowed', always: 'Always allowed', denied: 'Denied', expired: 'No longer needed' }[a.status];
    return `<div class="card"><h4>${esc(a.title || 'Can I do this?')}</h4>${a.cardDescription && a.cardDescription !== a.title ? `<p>${esc(a.cardDescription)}</p>` : ''}${a.command ? `<div class="cmd">${esc(a.command)}</div>` : ''}${st ? `<div class="done">${st}</div>`
      : `<div class="acts"><button class="btn pri" data-act="approve" data-req="${esc(a.requestId)}" data-res="1">Allow</button><button class="btn" data-act="approve" data-req="${esc(a.requestId)}" data-res="3">Always allow</button><button class="btn red" data-act="approve" data-req="${esc(a.requestId)}" data-res="2">Deny</button></div>`}</div>`;
  }
  if (m.type === 'widget') {
    const w = m.widget || {}, ans = answeredWidget(id);
    const sel = picked[id] || [];
    return `<div class="card"><h4>${esc(w.prompt)}</h4>${ans != null ? `<div class="done">You answered: ${esc(ans)}</div>` : `${(w.options || []).map((o, i) => `<button class="opt${sel.includes(o.label) ? ' picked' : ''}" data-act="${w.multiSelect ? 'pick' : 'answer'}" data-val="${esc(o.label)}">${esc(o.label)}${o.description ? `<small>${esc(o.description)}</small>` : ''}</button>`).join('')}
      <div class="acts" style="margin-top:10px">${w.multiSelect ? `<button class="btn pri" data-act="answer-multi">Send</button>` : ''}<button class="btn" data-act="widget-dismiss">Skip</button></div><div class="done" style="margin-top:8px">Or type your own answer below.</div>`}</div>`;
  }
  if (m.type === 'user-form') {
    const f = m.formRequest || {};
    if (b.formResolution) return `<div class="card"><h4>${esc(f.title)}</h4><div class="done">${{ submitted: 'Sent', dismissed: 'Dismissed', escalated: 'You chose to do this yourself', stale: 'No longer needed' }[b.formResolution] || 'Done'}</div></div>`;
    const field = x => {
      const n = `name="${esc(x.id)}"`, ph = x.placeholder ? `placeholder="${esc(x.placeholder)}"` : '', dv = x.defaultValue ? `value="${esc(x.defaultValue)}"` : '';
      const inp = x.type === 'textarea' ? `<textarea ${n} ${ph} rows="3">${esc(x.defaultValue || '')}</textarea>`
        : x.type === 'select' ? `<select ${n}>${(x.options || []).map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select>`
        : x.type === 'checkbox' ? `<input type="checkbox" ${n}>`
        : `<input type="${x.secret ? 'password' : ['email', 'tel', 'date'].includes(x.type) ? x.type : 'text'}" ${n} ${ph} ${dv} autocomplete="off">`;
      return `<label>${esc(x.label)}${x.required ? ' *' : ''}</label>${inp}`;
    };
    return `<form class="card" data-form="${esc(id)}"><h4>${esc(f.title)}</h4>${f.instruction ? `<p>${esc(f.instruction)}</p>` : ''}${(f.fields || []).map(field).join('')}
      <div class="acts" style="margin-top:14px"><button class="btn pri" type="submit">Send</button><button class="btn" type="button" data-act="form-dismiss">Dismiss</button></div><div class="done" style="margin-top:8px">Hidden fields go straight to Brok; the Bot never sees them.</div></form>`;
  }
  if (m.type === 'secret-request') {
    const q = m.secretRequest || {};
    return `<form class="card" data-secret="${esc(id)}"><h4>${esc(q.label)}</h4>${q.description ? `<p>${esc(q.description)}</p>` : ''}${b.secretProvided ? '<div class="done">Saved privately</div>'
      : `<input type="password" name="v" autocomplete="off" placeholder="Paste it here"><div class="acts" style="margin-top:10px"><button class="btn pri" type="submit">Save</button></div><div class="done" style="margin-top:8px">Stored on this computer only; the Bot uses it without seeing it.</div>`}</form>`;
  }
  if (m.type === 'imessage-draft') {
    const d = m.draft || {}, st = b.draftSendState;
    return `<div class="card"><h4>Message to ${esc(d.recipientName || d.to || 'someone')}</h4>${st === 'editable' || !st ? `<textarea data-draft rows="3">${esc(d.body)}</textarea><div class="acts" style="margin-top:10px"><button class="btn pri" data-act="draft-send">Send</button><button class="btn" data-act="draft-discard">Discard</button></div>${b.draftSendError ? `<div class="done" style="color:var(--red)">${esc(b.draftSendError)}</div>` : ''}`
      : `<p>${esc(d.body)}</p><div class="done">${{ sent: 'Sent', sending: 'Sending…', discarded: 'Discarded' }[st] || st}</div>`}</div>`;
  }
  return null;
}


const fileUrl = p => /^(https?:|data:)/.test(p) ? p : '/brok/app/file?path=' + encodeURIComponent(p);
const isImg = n => /\.(png|jpe?g|gif|webp|svg)$/i.test(n || '') || /^data:image\//.test(n || '');
function attachment(url, name) {
  if (isImg(url) || isImg(name)) return `<img class="img" src="${esc(fileUrl(url))}" alt="${esc(name)}">`;
  if (/\.(mp4|webm|mov)$/i.test(name || url)) return `<video class="img" src="${esc(fileUrl(url))}" controls playsinline preload="metadata"></video>`;
  return `<a class="att" href="${esc(fileUrl(url))}" target="_blank">${ICON.file}<span>${esc(name || 'File')}</span></a>`;
}

const INTERVIEW_SUG = 'Get to know me';
const INTERVIEW = 'Get to know me. Ask me one short question at a time, about six in all: what I do, what I want help with, the people and tools I work with, and how I like you to talk to me. Keep each memory you learn with remember, and finish with a short summary of what you now know.';
const sayText = new Map();
let reading = null;
const quoteWho = new Map();
function readActs(id, text, who) {
  if (!text || !String(text).trim()) return '';
  sayText.set(id, text); quoteWho.set(id, who || byId(cur)?.name || 'Brok');
  const on = reading?.id === id;
  return `<div class="msgacts${on ? ' on' : ''}"><button class="mini" data-read="${esc(id)}" aria-label="${on ? 'Stop reading' : 'Read aloud'}">${on ? ICON.stop : ICON.speak}<span>${on ? 'Stop reading' : 'Read aloud'}</span></button><button class="mini" data-quote="${esc(id)}" aria-label="Reply to this message">${ICON.reply}<span>Reply</span></button></div>${followHtml(id)}`;
}

const follow = new Map();
let followFor = '';
function followHtml(id) {
  if (id !== followFor) return '';
  const list = follow.get(id);
  return list?.length ? `<div class="follow">${list.map(t => `<button data-sug="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : '';
}
function wantFollow(id) {
  followFor = id;
  if (!id || follow.has(id)) return;
  follow.set(id, null);
  const chat = chatId();
  api('followups', { agentId: cur, thread: curThread || undefined, rowId: id }).then(j => { follow.set(id, j.replies || []); if (chatId() === chat) schedule(); }).catch(() => follow.delete(id));
}
function lastReplyId() {
  if (liveHere() || byId(cur)?.room) return '';
  for (let i = order.length - 1; i >= 0; i--) {
    const b = rows.get(order[i])?.b;
    if (!b || b.kind === 'tool-call') continue;
    if (b.kind === 'message' && b.role !== 'user' && !b.isStreaming && b.content?.trim()) return order[i];
    if (b.kind === 'send-message' && b.message?.type === 'text') return order[i];
    return '';
  }
  return '';
}

function quoteMsg(id) {
  const text = String(sayText.get(id) || '').replace(/\s+/g, ' ').trim();
  if (!text) return;
  pending = pending.filter(p => !p.quote);
  pending.unshift({ quote: { who: quoteWho.get(id) || 'Brok', text: text.length > 280 ? text.slice(0, 277).trimEnd() + '…' : text } });
  drawChips(); renderComposer(); $('input').focus();
}
function splitQuote(content) {
  const lines = String(content || '').split('\n');
  let n = 0; while (n < lines.length && lines[n].startsWith('> ')) n++;
  if (!n) return null;
  return { quote: lines.slice(0, n).map(l => l.slice(2)).join(' '), rest: lines.slice(n).join('\n').replace(/^\n+/, '') };
}
function setReadButton(id, on) {
  const btn = document.querySelector(`[data-read="${CSS.escape(id)}"]`);
  if (!btn) return;
  btn.parentElement.classList.toggle('on', on);
  btn.setAttribute('aria-label', on ? 'Stop reading' : 'Read aloud');
  btn.innerHTML = `${on ? ICON.stop : ICON.speak}<span>${on ? 'Stop reading' : 'Read aloud'}</span>`;
}
function stopReading() { if (!reading) return; const { id, h } = reading; reading = null; h.stop(); setReadButton(id, false); }
function readAloud(id) {
  const was = reading?.id;
  stopReading();
  if (was === id || !window.BrokSpeaker) return;
  const s = window.BrokSpeaker.prepare(sayText.get(id) || '');
  const h = window.BrokSpeaker.play(s);
  reading = { id, h };
  setReadButton(id, true);
  h.ended.then(() => { if (reading?.h === h) { reading = null; setReadButton(id, false); if (s.failed) toast('Read aloud needs a voice. Choose one in Settings, Voice'); } });
}

function renderRow(r) {
  const b = r.b, a = byId(cur);
  if (b.kind === 'message' && b.role === 'user') {
    if (b.replyTo) return '';
    if (b.fromAgent) { const f = byId(b.fromAgent.id); return `<div class="row"><div class="who">${f ? face(f, 's24') : ''}From ${esc(b.fromAgent.name)}</div><div class="msg text">${md(b.content)}</div></div>`; }
    const said = b.content === INTERVIEW ? INTERVIEW_SUG : String(b.content || '').replace(/^\[voice\] /, ''), q = splitQuote(said);
    const bubble = said ? `<div class="msg">${q ? `<div class="q">${esc(q.quote)}</div>${esc(q.rest)}` : esc(said)}</div>` : '';
    return `<div class="row me">${bubble}${b.waiting && liveHere() ? `<div class="waitnote">${esc(a?.name || 'The Bot')} reads this when its current step ends</div>` : ''}</div>`;
  }
  if (b.kind === 'message') return `<div class="row">${a?.room && b.author ? `<div class="who">${esc(b.author.name)}</div>` : ''}${b.aside ? `<div class="who">Quick answer while ${esc(a?.name || 'it')} works</div>` : ''}<div class="msg text${b.isStreaming ? ' caret' : ''}">${b.isStreaming ? '' : md(b.content)}</div>${b.isStreaming ? '' : readActs(r.id, b.content, a?.room && b.author ? b.author.name : '')}</div>`;
  if (b.kind === 'send-message') {
    const m = b.message || {};
    if (m.type === 'auto-review-approval' && m.approval?.status && m.approval.status !== 'pending') {
      const ap = m.approval, st = { approved: 'Allowed once', always: 'Always allowed', denied: 'Denied', expired: 'Expired' }[ap.status] || ap.status;
      return `<div class="row"><div class="chipcard" title="${esc(ap.command || ap.summary || '')}"><span class="ic">${ICON.shield}</span><b>Auto-review</b><span class="d">${esc(st)} · ${esc(ap.cardDescription || ap.summary || '')}</span></div></div>`;
    }
    if (m.type === 'app-ask') return BrokApps.askHtml(r);
    if (m.type === 'watch-ask') return BrokWatch.askHtml(r);
    if (m.type === 'watch-change') return BrokWatch.changeHtml(r);
    const shown = BrokShown.html(r, (byId(m.by) || a)?.name || 'a Bot'); if (shown) return shown;
    const c = card(r); if (c) return `<div class="row" data-row="${esc(r.id)}">${c}</div>`;
    const who = b.author ? `<div class="who">${byId(b.author.id) ? face(byId(b.author.id), 's24') : ''}${esc(b.author.name)}</div>` : '';
    if (m.type === 'text') return `<div class="row">${who}<div class="msg text">${md(m.content)}</div>${readActs(r.id, m.content, b.author?.name)}</div>`;
    if (m.type === 'attachment') return `<div class="row">${who}${attachment(m.url, m.name)}${m.alt && m.alt !== m.name ? `<div class="notice" style="text-align:left;padding-left:4px">${esc(m.alt)}</div>` : ''}</div>`;
    return '';
  }
  if (b.kind === 'notice' && b.stall && liveHere() && r.id === lastStall()) return `<div class="notice">${esc(b.text || '')}<div class="acts stallacts"><button class="btn" data-act="stall-ask">What's happening?</button><button class="btn" data-act="stop-step">Stop this step</button><button class="btn red" data-act="stop-job">Stop the job</button></div></div>`;
  if (b.kind === 'notice' && Trouble.is(b.text)) return troubleRow(r, a);
  if (b.kind === 'notice' || b.text) return `<div class="notice">${esc(b.text || '')}</div>`;
  return '';
}

const troubleSeen = new Set();
function troubleRow(r, a) {
  const after = order.slice(order.indexOf(r.id) + 1);
  const latest = !liveHere() && after.every(k => rows.get(k)?.b.kind === 'notice' && !Trouble.is(rows.get(k).b.text));
  const fresh = Date.now() - (r.b.timestampMs || 0) < 4000 && !troubleSeen.has(r.id);
  if (fresh) setTimeout(() => troubleSeen.add(r.id), 1200);
  const canRetry = !a?.room && order.slice(0, order.indexOf(r.id)).some(k => { const b = rows.get(k)?.b; return b?.kind === 'message' && b.role === 'user' && !b.fromAgent; });
  return Trouble.html(r.b.text, { name: a?.name || 'The Bot', face: a ? face(a, 's32') : '', latest, fresh, canRetry });
}
async function troubleAct(t) {
  const what = t.dataset.trouble;
  if (what === 'more') return Trouble.more(t);
  if (what === 'copy') { await navigator.clipboard.writeText(t.dataset.raw); return toast('Details copied'); }
  if (what === 'retry') {
    t.disabled = true; t.lastElementChild.textContent = 'Trying again…';
    const e = await api('retry', { agentId: cur, thread: curThread || undefined }).then(x => x.error, x => x.message);
    if (e) { t.disabled = false; t.lastElementChild.textContent = 'Try again'; toast(e); }
    return;
  }
  const go = t.dataset.go;
  if (go === 'model') return $('modelBtn').offsetParent ? modelMenu($('modelBtn')) : openSettings('models');
  if (go === 'fresh') return freshStart();
  return openSettings(go === 'accounts' ? 'keys' : 'models');
}
const lastStall = () => { for (let i = order.length - 1; i >= 0; i--) if (rows.get(order[i])?.b.stall) return order[i]; return null; };
const sinceText = ms => { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, '0')}m`; };
setInterval(() => document.querySelectorAll('#rows [data-since]').forEach(el => { el.textContent = sinceText(Number(el.dataset.since)); }), 1000);

const SIC = {
  read: 'M4.5 2.5h4.5l3 3v8h-7.5z M9 2.5v3h3', run: 'M2.5 3.5h11v9h-11z M5 6.5l2 1.5-2 1.5 M8.5 10h2.5', edit: 'M10.5 2.8l2.7 2.7L6 12.7H3.3V10z',
  search: 'M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M10 10l3.2 3.2', web: 'M8 2.2a5.8 5.8 0 1 1 0 11.6A5.8 5.8 0 0 1 8 2.2z M2.4 8h11.2 M8 2.2c1.9 2 1.9 9.6 0 11.6 M8 2.2c-1.9 2-1.9 9.6 0 11.6',
  down: 'M8 2.5v8 M4.8 7.6 8 10.8l3.2-3.2 M3 13.3h10', check: 'M3.6 8.4l2.8 2.8 6-6.4', x: 'M4.5 4.5l7 7 M11.5 4.5l-7 7',
  test: 'M6 2.5h4 M7 2.5v4L3.6 12.3a1.1 1.1 0 0 0 1 1.7h6.8a1.1 1.1 0 0 0 1-1.7L9 6.5v-4', build: 'M2.5 5.5 8 2.5l5.5 3v5L8 13.5l-5.5-3z M2.5 5.5 8 8.5l5.5-3 M8 8.5v5',
  talk: 'M3 4.5A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5v5A1.5 1.5 0 0 1 11.5 11H7l-3 2.5V11h.5A1.5 1.5 0 0 1 3 9.5z', plan: 'M5.5 4h7 M5.5 8h7 M5.5 12h7 M3 4h.01 M3 8h.01 M3 12h.01',
  more: 'M4 8h.01 M8 8h.01 M12 8h.01', stop: 'M4.5 4.5h7v7h-7z', chev: 'M4.5 6.5 8 10l3.5-3.5', spark: 'M8 2.5v2.2 M8 11.3v2.2 M2.5 8h2.2 M11.3 8h2.2 M4.2 4.2l1.5 1.5 M10.3 10.3l1.5 1.5 M11.8 4.2l-1.5 1.5 M5.7 10.3l-1.5 1.5',
};
const sic = (k, n = 12, w = 1.6) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" aria-hidden="true"><path d="${SIC[k] || SIC.spark}" stroke="currentColor" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TESTS = /\b(npm (run )?test|pnpm test|yarn test|jest|vitest|pytest|go test|cargo test|node --test|mocha|playwright test|rspec|phpunit)\b/;
const DOWNLOADS = /\b(curl|wget|ollama pull|git clone|docker pull|huggingface-cli download|hf download|yt-dlp)\b/;
const INSTALLS = /\b(npm (i|install|ci)|pnpm (i|install|add)|yarn (add|install)|brew install|pip3? install|uv (pip|add|sync)|cargo install|apt(-get)? install|gem install)\b/;
const BUILDS = /\b(npm run build|pnpm build|yarn build|make\b|tsc\b|cargo build|go build|xcodebuild|swift build|vite build|next build|node-gyp|package-mascot|electron-packager)\b/;
const base = f => String(f || '').split('/').filter(Boolean).pop() || '';
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function stepKind(b) {
  if (b.name === 'useApp' || b.name === 'appTools') return 'app';
  const n = b.name || '', cmd = b.detail?.cmd || (n === 'runCommand' ? b.summary : '') || '';
  if (n === 'runCommand') return TESTS.test(cmd) ? 'test' : DOWNLOADS.test(cmd) ? 'down' : INSTALLS.test(cmd) ? 'install' : BUILDS.test(cmd) ? 'build' : 'run';
  if (/^(editFile|writeFile|editNotebook)$/.test(n)) return 'edit';
  if (/^(readFile)$/.test(n)) return 'read';
  if (/^(findFiles|searchFiles)$/.test(n)) return 'search';
  if (/^(searchWeb)$/.test(n)) return 'websearch';
  if (/^(readWebPage)$/.test(n) || /^browser|^playwright|navigate|screenshot|click/i.test(n)) return 'web';
  if (/^(delegateTask|messageBot|askBot)$/.test(n)) return 'talk';
  if (/^(updatePlan|task|listTasks)$/.test(n)) return 'plan';
  return 'other';
}
const KIND = {
  test: ['test', 'testing', 'Running', 'Ran'], down: ['down', 'downloading', 'Downloading with', 'Downloaded with'], install: ['down', 'installing', 'Installing with', 'Installed with'],
  build: ['build', 'building', 'Building with', 'Built with'], run: ['run', 'running commands', 'Running', 'Ran'], edit: ['edit', 'coding', 'Editing', 'Edited'],
  read: ['read', 'reading', 'Reading', 'Read'], search: ['search', 'looking through files', 'Searching', 'Searched'], websearch: ['search', 'researching', 'Searching the web for', 'Searched the web for'],
  web: ['web', 'browsing', 'On', 'Visited'], talk: ['talk', 'checking with a Bot', 'Asking', 'Asked'], plan: ['plan', 'planning', 'Updating the plan', 'Updated the plan'], other: ['spark', 'working', '', ''], app: ['spark', 'working in your apps', 'In', 'In'],
};
const human = n => String(n || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()).toLowerCase().replace(/^./, c => c.toUpperCase());
function stepText(b, now) {
  const k = stepKind(b), [, , ing, ed] = KIND[k], verb = now ? ing : ed, d = b.detail || {};
  const code = t => `<code>${esc(String(t).slice(0, 90))}</code>`;
  if (/^(test|down|install|build|run)$/.test(k)) return `${verb} ${code(String(d.cmd || b.summary || '').split('\n')[0])}`;
  if (k === 'edit' || k === 'read') return `${verb} ${code(base(d.file || b.summary))}`;
  if (k === 'websearch') return `${verb} “${esc(String(d.query || b.summary).slice(0, 80))}”`;
  if (k === 'web') return `${verb} ${esc(hostOf(d.url || b.summary) || human(b.name))}${(d.url || b.summary) && !hostOf(d.url || b.summary) ? ` <span class="dim">${esc(String(b.summary).slice(0, 60))}</span>` : ''}`;
  if (k === 'search') return `${verb} for ${code(d.query || b.summary)}`;
  if (k === 'plan') return verb;
  if (k === 'app') return BrokApps.stepText(b, now);
  return `${esc(human(b.name))}${b.summary ? ` <span class="dim">${esc(String(b.summary).slice(0, 80))}</span>` : ''}`;
}
const durText = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, '0')}m`; };
function testCounts(t) {
  t = String(t || ''); let p = 0, f = 0, m;
  if ((m = t.match(/Tests:\s+(?:(\d+) failed, )?(?:\d+ skipped, )?(\d+) passed/))) { f = +(m[1] || 0); p = +m[2]; }
  else {
    if ((m = t.match(/# pass\s+(\d+)/))) p = +m[1]; if ((m = t.match(/# fail\s+(\d+)/))) f = +m[1];
    if (!p && (m = t.match(/(\d+)\s+(passed|passing)\b/i))) p = +m[1]; if (!f && (m = t.match(/(\d+)\s+(failed|failing)\b/i))) f = +m[1];
  }
  if (!p && !f) return null;
  const names = [...t.matchAll(/(?:✗|✕|×|✖|FAIL|not ok \d+ -)\s+(.{4,90})/g)].map(x => x[1].trim()).filter((v, i, a) => a.indexOf(v) === i).slice(0, 3);
  return { p, f, names };
}
function testHtml(c, fresh) {
  const total = c.p + c.f, n = Math.min(total, 160), fails = Math.max(c.f ? 1 : 0, Math.round(c.f / total * n));
  const at = new Set(Array.from({ length: fails }, (_, i) => Math.floor((i + .5) * n / fails)));
  const cells = Array.from({ length: n }, (_, i) => `<i class="${at.has(i) ? 'f' : 'p'}" style="--i:${i}"></i>`).join('');
  return `<div class="wtest"><div class="wline"><b${fresh ? ` class="count" style="--to:${total}"` : ''}>${fresh ? '' : total}</b><span>tests</span><span class="sep">·</span><span class="ok">${c.p} passed</span>${c.f ? `<span class="sep">·</span><span class="bad">${c.f} failed</span>` : ''}</div><div class="wstrip">${cells}</div>${c.names.length ? `<div class="wfails">${c.names.map(x => `<div>${sic('x', 10, 1.8)}${esc(x)}</div>`).join('')}</div>` : ''}</div>`;
}
function diffHtml(b) {
  const e = b.detail?.edit; if (!e) return '';
  const lines = (t, cls) => String(t || '').split('\n').filter((l, i, a) => l.trim() || i < a.length - 1).slice(0, cls === 'del' ? 3 : 5).map((l, i) => `<div class="${cls}" style="--i:${i}"><i>${cls === 'del' ? '−' : '+'}</i>${esc(l.slice(0, 110)) || ' '}</div>`).join('');
  return `<div class="wcode"><div class="wtab">${sic('read', 11)}${esc(base(b.detail.file))}${e.more ? `<span class="dim">and ${e.more} more change${e.more > 1 ? 's' : ''}</span>` : ''}</div><pre>${lines(e.old, 'del')}${lines(e.new, 'add')}</pre></div>`;
}
let liveRead = null, livePoll = 0, liveFor = '';
const fmtRate = b => b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB/s` : b >= 1e3 ? `${Math.round(b / 1e3)} KB/s` : `${b} B/s`;
function readHtml() {
  const r = liveRead; if (!r?.running) return '<span class="dim">Checking…</span>';
  const quiet = Date.now() - (r.lastActAt || Date.now()), moving = r.cpu >= 5 || r.netBps > 200_000 || quiet < 60_000;
  const bits = [r.netBps > 200_000 ? `<span class="v">${fmtRate(r.netBps)}</span> down on this Mac` : '', r.cpu >= 1 ? `processor <span class="v">${r.cpu}%</span>` : 'processor idle',
    r.commands?.length ? `${r.commands.length} command${r.commands.length > 1 ? 's' : ''} running` : ''].filter(Boolean);
  return `${bits.join('<span class="sep">·</span>')}<span class="health ${moving ? 'go' : 'quiet'}"><i></i>${moving ? 'moving' : `quiet for ${durText(quiet)}`}</span>`;
}
function pollLive() {
  clearTimeout(livePoll);
  const pendingNow = liveHere() && view === 'chat' && order.some(k => rows.get(k)?.b.kind === 'tool-call' && rows.get(k)?.b.status === 'pending');
  if (!pendingNow) { liveRead = null; liveFor = ''; return; }
  const agentId = cur;
  api('live', { agentId }).then(r => { if (cur !== agentId) return; liveRead = r; liveFor = agentId; document.querySelectorAll('#rows .wread').forEach(el => el.innerHTML = readHtml()); }).catch(() => {}).finally(() => { if (cur === agentId) livePoll = setTimeout(pollLive, 2000); });
}
const seenSteps = new Set();
function stepRow(r, list, i, live) {
  const b = r.b, now = b.status === 'pending' && live, failed = b.status === 'failed', stale = b.status === 'pending' && !live, k = stepKind(b);
  const next = list[i + 1]?.b.timestampMs, took = b.doneMs ? b.doneMs - b.timestampMs : next ? next - b.timestampMs : 0;
  const isNew = live && !seenSteps.has(r.id); seenSteps.add(r.id);
  const cls = now ? 'now' : failed ? 'bad' : stale ? 'off' : 'ok', icon = now || stale ? KIND[k][0] : failed ? 'x' : 'check';
  const d = now ? `<span class="d" data-since="${b.timestampMs || Date.now()}">${durText(Date.now() - (b.timestampMs || Date.now()))}</span>` : `<span class="d">${took ? durText(took) : ''}</span>`;
  return `<div class="ws ${cls}${isNew ? ' new' : ''}${shownTool.has(r.id) ? ' show' : ''}" data-tool="${esc(r.id)}"><span class="i">${sic(icon)}</span><span class="t n">${stepText(b, now)}</span>${d}</div>${shownTool.has(r.id) && b.result ? `<pre class="wres">${esc(b.result)}</pre>` : ''}`;
}
function toolHtml(list, live) {
  const id = list[0].id, open = openTools.has(id), a = byId(cur);
  const pend = list.find(r => r.b.status === 'pending'), lastB = (pend || list[list.length - 1]).b, k = stepKind(lastB);
  const failed = list.filter(r => r.b.status === 'failed').length, t0 = list[0].b.timestampMs || 0;
  const tEnd = Math.max(...list.map(r => r.b.doneMs || r.b.timestampMs || 0));
  if (!live) {
    const names = list.map(r => KIND[stepKind(r.b)][1]).filter((v, i, x) => x.indexOf(v) === i).slice(0, 3).join(', ');
    return `<div class="row work done${open ? ' open' : ''}" data-tools="${esc(id)}"><div class="wdone sum"><span class="ck${failed ? ' some' : ''}">${sic(failed ? 'x' : 'check', 11, 2)}</span><b>${list.length} step${list.length > 1 ? 's' : ''}</b><span class="dim">${tEnd > t0 ? durText(tEnd - t0) + ' · ' : ''}${esc(names)}${failed ? ` · ${failed} failed` : ''}</span><span class="chev">${sic('chev', 12)}</span></div>${open ? `<div class="wsteps">${list.map((r, i) => stepRow(r, list, i, false)).join('')}</div>` : ''}</div>`;
  }
  const SHOW = 3, hidden = open ? 0 : Math.max(0, list.length - SHOW);
  const shown = list.slice(hidden);
  const lastEdit = [...list].reverse().find(r => r.b.detail?.edit && (r.b.status === 'pending' || !pend));
  const lastTest = [...list].reverse().find(r => stepKind(r.b) === 'test' && r.b.status !== 'pending');
  const counts = lastTest && testCounts(lastTest.b.result);
  const freshTest = counts && !seenSteps.has('t:' + lastTest.id); if (counts) seenSteps.add('t:' + lastTest.id);
  const extra = (pend ? `<div class="wlive"><div class="wread">${readHtml()}</div>${pend && lastEdit === pend ? diffHtml(pend.b) : ''}</div>` : '')
    + (!pend && lastEdit ? `<div class="wlive">${diffHtml(lastEdit.b)}</div>` : '') + (counts ? `<div class="wlive">${testHtml(counts, freshTest)}</div>` : '');
  const since = pend?.b.timestampMs;
  const head = `<div class="wh">${face(a, 's24')}<h3>${esc(a?.name || 'The Bot')} is <span class="wv">${esc(KIND[k][1])}</span></h3><span class="tm">${since ? `step <b data-since="${since}">${durText(Date.now() - since)}</b> · ` : ''}${t0 ? `<span data-since="${t0}">${durText(Date.now() - t0)}</span>` : ''}</span></div>`;
  const acts = pend ? `<div class="wnext"><button class="wbtn" data-act="stall-ask">${sic('talk', 11)}What's happening?</button><button class="wbtn" data-act="stop-step">${sic('stop', 10)}Stop step</button></div>` : '';
  return `<div class="row work live" data-tools="${esc(id)}">${head}<div class="wsteps">${hidden ? `<div class="ws more sum"><span class="i">${sic('more', 12, 2.2)}</span><span class="t">${hidden} earlier step${hidden > 1 ? 's' : ''}</span><span class="d"></span></div>` : ''}${shown.map((r, i) => stepRow(r, list, i + hidden, true)).join('')}</div>${extra}${acts}</div>`;
}

// A streaming reply only grows at its end, so the blocks before its last blank line are kept and only the rest is drawn
// again. If the kept part leaves a tag open, which would carry over into what follows, the reply is drawn whole instead.
const streams = b => b.kind === 'message' && b.role !== 'user' && b.isStreaming;
function streamBody(row, src) {
  const box = row.querySelector('.msg'), s = src.replace(/\r/g, '');
  let st = box._st;
  if (st?.whole) return void (box.innerHTML = md(s));
  if (!st || !s.startsWith(st.done)) { box.textContent = ''; st = box._st = { done: '', tail: [], tailSrc: null }; }
  const cut = st.done.length + BrokMarkdown.cut(s.slice(st.done.length)), tail = s.slice(cut);
  if (cut === st.done.length && tail === st.tailSrc) return;
  const nodes = (text, end = '') => { const t = document.createElement('template'); t.innerHTML = md(text) + end; return t.content; };
  for (const n of st.tail) n.remove();
  if (cut > st.done.length) {
    const add = nodes(s.slice(st.done.length, cut), '<p>\u0001</p>');
    if (add.lastChild.outerHTML !== '<p>\u0001</p>') { st.whole = true; return void (box.innerHTML = md(s)); }
    add.lastChild.remove(); box.append(add);
  }
  const more = nodes(tail); st.tail = [...more.childNodes]; box.append(more);
  st.done = s.slice(0, cut); st.tailSrc = tail;
}

function patchRows(parts, box = $('rows')) {
  const have = new Map();
  // What is no longer shown goes first, so that nothing left has to move: a moved frame loads its page again.
  const wanted = new Set(parts.filter(([, html]) => html).map(([k]) => k));
  for (const el of [...box.children]) if (wanted.has(el._k)) have.set(el._k, el); else el.remove();
  let at = box.firstChild;
  for (const [k, html, body] of parts) {
    if (!html) continue;
    let el = have.get(k);
    if (!el || el._h !== html) {
      const t = document.createElement('template'); t.innerHTML = html;
      const fresh = t.content.childElementCount === 1 ? t.content.firstElementChild : Object.assign(document.createElement('div'), { innerHTML: html });
      fresh._k = k; fresh._h = html;
      if (el && fresh.dataset.morph && el.dataset.morph) { BrokApps.morph(el, fresh); el._h = html; have.delete(k); if (el === at) at = at.nextSibling; else box.insertBefore(el, at); continue; }
      if (el) { if (el === at) at = fresh; el.replaceWith(fresh); have.delete(k); }
      el = fresh;
    }
    if (body != null) streamBody(el, body);
    have.delete(k);
    if (el === at) at = at.nextSibling; else box.insertBefore(el, at);
  }
}

const find = { open: false, q: '', hits: [], at: 0 };
const canHighlight = typeof Highlight === 'function' && !!CSS.highlights;
function openFind() {
  find.open = true; $('findbar').hidden = false;
  const box = $('findq'); box.focus(); box.select();
  if (box.value) findRun(true);
}
function closeFind() {
  find.open = false; find.hits = []; $('findbar').hidden = true;
  if (canHighlight) { CSS.highlights.delete('find'); CSS.highlights.delete('find-now'); }
  $('input').focus();
}
function findRun(jump) {
  const q = $('findq').value.trim().toLowerCase();
  const changed = q !== find.q; find.q = q; find.hits = [];
  if (q) {
    const walk = document.createTreeWalker($('rows'), NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.msg,.shown') && !n.parentElement.closest('button,.msgacts,.follow') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    for (let n; (n = walk.nextNode());) {
      const low = n.data.toLowerCase();
      for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, i + q.length)) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length); find.hits.push(r); }
    }
  }
  if (changed || find.at >= find.hits.length) find.at = Math.max(0, find.hits.length - 1);
  paintFind(jump);
}
function paintFind(jump) {
  const n = find.hits.length, cur = find.hits[find.at];
  $('findn').textContent = !find.q ? '' : n ? `${find.at + 1} of ${n}` : more ? 'Not in loaded messages' : 'No matches';
  $('findmore').hidden = !(find.q && !n && more);
  if (canHighlight) {
    CSS.highlights.set('find', new Highlight(...find.hits.filter(r => r !== cur)));
    if (cur) CSS.highlights.set('find-now', new Highlight(cur)); else CSS.highlights.delete('find-now');
  }
  if (jump && cur) {
    const box = $('chat'), r = cur.getBoundingClientRect(), v = box.getBoundingClientRect();
    if (r.top < v.top + 70 || r.bottom > v.bottom - 20) box.scrollTop += r.top - v.top - v.height / 2;
  }
}
function findStep(d) { const n = find.hits.length; if (!n) return; find.at = (find.at + d + n) % n; paintFind(true); }
$('findq').addEventListener('input', () => findRun(true));
$('findq').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? 1 : -1); } });

// Most of a frame's work is drawing rows that have not changed, so a message, a closed group of finished steps or a time
// stamp is drawn again only when its rows, or what else it shows (the Bot's name, whether it works, read aloud,
// follow-ups, the day), change.
const drawn = new WeakMap();
function kept(first, deps, draw) {
  const d = drawn.get(first);
  if (d?.deps.length === deps.length && d.deps.every((x, i) => x === deps[i])) return d.html;
  const html = draw();
  drawn.set(first, { deps, html });
  return html;
}
const stamps = { day: '', html: new Map() };
function stampHtml(t) {
  const day = new Date().toDateString();
  if (stamps.day !== day) { stamps.day = day; stamps.html.clear(); }
  if (!stamps.html.has(t)) stamps.html.set(t, `<div class="stamp">${when(t)}</div>`);
  return stamps.html.get(t);
}
function rowHtml(r, key) { return r.b.kind === 'message' && !r.b.isStreaming && !r.b.fromAgent ? kept(r, [r.b, key], () => renderRow(r)) : renderRow(r); }
function stepsHtml(list, live) { return live || openTools.has(list[0].id) ? toolHtml(list, live) : kept(list[0], [...list], () => toolHtml(list, false)); }

let raf = 0;
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderChat(); }); };
function renderChat() {
  if (view !== 'chat' || loading) return;
  const chat = $('chat'), stick = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 140;
  const a = byId(cur);
  if (!order.length) {
    const sugs = a?.id === S.main ? [INTERVIEW_SUG, 'What can you do?', 'Hire a Bot that finds AI news every morning', 'Remind me to stretch at 4pm', 'What did I miss today?'] : a?.room ? ['Everyone, introduce yourselves', 'Plan my week together'] : ['What are you working on?', 'What do you remember about me?', 'Show me your routines'];
    $('rows').innerHTML = `<div class="empty"><div>${face(a, 's64').replace('class="face s64"', 'class="face s64" style="margin:0 auto"')}<h2>${esc(a?.name || 'Brok')}</h2><div>${esc(a?.purpose || 'Ask anything, or give me a job.')}</div>
      <div class="sugs">${sugs.map(t => `<button data-sug="${esc(t)}">${esc(t)}</button>`).join('')}</div></div></div>`;
    return;
  }
  wantFollow(lastReplyId());
  const key = [cur, a?.name, !!a?.room, liveHere(), reading?.id, followFor, JSON.stringify(follow.get(followFor))].join('\n');
  const parts = []; let group = [], files = [], lastT = 0;
  const flush = live => { if (group.length) { parts.push(['t:' + group[0].id, stepsHtml(group, !!live)]); group = []; } };
  const flushFiles = () => { if (files.length) { parts.push(['f:' + files[0].id, sentFiles(files)]); files = []; } };
  if (more) parts.push(['older', `<div class="notice"><button class="btn" data-act="older">Show earlier messages</button></div>`]);
  for (const k of order) {
    const r = rows.get(k), t = r.b.timestampMs || 0;
    if (t && t - lastT > 45 * 60000 && r.b.kind !== 'tool-call') { flush(); parts.push(['s:' + k, stampHtml(t)]); }
    if (t) lastT = t;
    if (r.b.kind === 'user-attachment') { flush(); files.push(r); continue; }
    flushFiles();
    if (r.b.kind === 'tool-call') { group.push(r); continue; }
    flush(); parts.push(['r:' + k, rowHtml(r, key), streams(r.b) ? String(r.b.content || '') : null]);
  }
  flushFiles();
  flush(liveHere());
  if (liveHere() && !rows.get(order[order.length - 1])?.b.isStreaming && !group.length && !order.some(k => rows.get(k)?.b.status === 'pending' && rows.get(k)?.b.kind === 'tool-call')) parts.push(['thinking', `<div class="row"><div class="chipcard" style="width:auto;min-height:40px"><span class="spin"></span><span class="d">Thinking</span></div></div>`]);
  const focusEl = document.activeElement, focusForm = focusEl?.closest?.('form'), focusKey = focusForm && (focusForm.dataset.form || focusForm.dataset.secret), focusName = focusEl?.name;
  const formVals = {};
  document.querySelectorAll('#rows form').forEach(f => { formVals[f.dataset.form || f.dataset.secret] = Object.fromEntries([...f.elements].filter(e => e.name).map(e => [e.name, e.type === 'checkbox' ? e.checked : e.value])); });
  const drafts = {}; document.querySelectorAll('#rows [data-draft]').forEach(t => drafts[t.closest('[data-row]').dataset.row] = t.value);
  patchRows(parts);
  document.querySelectorAll('#rows form').forEach(f => { const v = formVals[f.dataset.form || f.dataset.secret]; if (v) for (const e of f.elements) if (e.name in v) e.type === 'checkbox' ? e.checked = v[e.name] : e.value = v[e.name]; });
  document.querySelectorAll('#rows [data-draft]').forEach(t => { const k = t.closest('[data-row]').dataset.row; if (k in drafts) t.value = drafts[k]; });
  if (focusKey && focusName) document.querySelector(`#rows form[data-form="${focusKey}"], #rows form[data-secret="${focusKey}"]`)?.elements[focusName]?.focus();
  if (stick) chat.scrollTop = chat.scrollHeight;
  if (find.open) findRun(false);
  if (!livePoll || liveFor !== cur) pollLive();
}

function renderTop() {
  const a = byId(cur), tb = $('topbar'), tr = $('topright');
  tb.classList.toggle('slim', view !== 'chat'); tb.classList.toggle('edge', ['inbox', 'day', 'brain'].includes(view));
  if (view !== 'chat' || !a) { tb.innerHTML = ''; tr.innerHTML = ''; return; }
  const live = liveHere(), away = !live && isLive(cur);
  Kit.paint(tb, `<button class="ident" id="identBtn">${face(a)}<span>${esc(a.name)}</span>${curThread ? `<span class="thr">${esc(threadName(threadOf(a, curThread)))}</span>` : ''}${live ? '<span class="working"><i></i>Working</span>' : away ? '<span class="working away">Busy in another chat</span>' : ''}<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m6 9 6 6 6-6"/></svg></button>`
    + (a.id === S.main ? `<button class="pill" data-page="brain">${ICON.brain.replace('<svg', '<svg width="15" height="15"')}Brain</button>` : ''));
  const r = (k, icon, t) => `<button class="round${sideMode === k ? ' on' : ''}" data-side="${k}" title="${t}">${icon}</button>`;
  Kit.paint(tr, (a.room ? '' : r('computer', ICON.screen, a.name + "'s computer")) + r('info', ICON.info, 'About ' + a.name));
}

const dictating = () => !!window.Dictate?.active();
function renderComposer() {
  const a = byId(cur), live = liveHere(), has = $('input').value.trim() || pending.length, send = $('send');
  $('input').placeholder = 'Message ' + (a?.name || 'Brok');
  const stops = live && !has && !dictating();
  send.innerHTML = stops ? ICON.stop : ICON.up;
  send.title = stops ? 'Stop' : 'Send';
  send.disabled = !stops && !has;
  const mb = $('modelBtn');
  if (model?.brain && !a?.room) { const b = model.brain; mb.hidden = false; mb.innerHTML = `${ModelPicker.icon(ModelPicker.mark(b), b.harness, 14)}<span class="em">${esc(ModelPicker.title(b))}</span>${ICON.chev}`; mb.setAttribute('aria-label', `Model: ${b.name} ${b.where}${b.who ? `, ${b.who}` : ''}. Change it`); }
  else mb.hidden = true;
}

function paintList(html) {
  const box = $('listIn'), rowsOf = () => [...box.querySelectorAll('[data-agent][data-k]')], was = new Map(rowsOf().map(el => [el, el.offsetTop]));
  Kit.paint(box, html);
  for (const el of rowsOf()) {
    const moved = was.has(el) ? was.get(el) - el.offsetTop : 0;
    if (moved && !Kit.calm()) el.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 300, easing: GLIDE });
  }
  const on = box.querySelector('.item.on'), pill = $('listPill'), first = !pill.classList.contains('show');
  pill.classList.toggle('show', !!on); if (!on) return;
  if (first) pill.style.transition = 'none';
  pill.style.transform = `translateY(${on.offsetTop}px)`; pill.style.height = on.offsetHeight + 'px';
  if (first) { pill.offsetWidth; pill.style.transition = ''; }
}
// A Bot's threads, folded under its row. The ones left out of the short list come with Show all.
function threadRows(a) {
  const all = showAll.has(a.id), { rows: shown, more, total } = ChatList.shown(a, { open: a.id === cur ? curThread : null, all });
  const row = t => {
    const dot = liveIn(a, t.id) ? 'work' : unseen.has(t.id) ? 'new' : '';
    return `<div class="item thread${a.id === cur && t.id === curThread && view === 'chat' ? ' on' : ''}${t.archivedAt ? ' arch' : ''}" data-k="${t.id}" data-agent="${a.id}" data-thread="${t.id}">${t.pinned ? `<span class="pin">${ICON.pin}</span>` : ''}${t.kind === 'routine' ? `<span class="pin" title="A routine or a watch">${ICON.clock}</span>` : ''}<div class="nm">${esc(threadName(t))}</div>${dot ? `<span class="tdot" data-dot="${dot}"></span>` : ''}</div>`;
  };
  return shown.map(row).join('') + (more ? `<div class="item thread more" data-k="more:${a.id}" data-act="all-chats" data-bot="${a.id}">${all ? 'Show fewer' : `Show all ${total}`}</div>` : '');
}
function renderList() {
  const q = query.toLowerCase();
  const item = a => {
    const mine = threadsOf(a), busy = isLive(a.id), open = mine.length > 0 && folds[a.id] !== false;
    const dot = busy ? 'work' : S.handoffs[a.id] ? 'need' : unseen.has(a.id) || (!open && mine.some(t => unseen.has(t.id))) ? 'new' : '';
    const sub = busy ? 'Working…' : drafts[a.id] ? 'Draft: ' + drafts[a.id].slice(0, 30) : '';
    const tools = a.room ? '' : `<span class="tools"><button class="mini add" data-act="new-chat" data-bot="${a.id}" title="New chat with ${esc(a.name)}" aria-label="New chat with ${esc(a.name)}">${ICON.plus}</button>${mine.length ? `<button class="mini fold${open ? ' open' : ''}" data-act="fold" data-bot="${a.id}" title="${open ? 'Hide' : 'Show'} chats" aria-expanded="${open}">${ICON.chev}</button>` : ''}</span>`;
    return `<div class="item${a.id === cur && !curThread && view === 'chat' ? ' on' : ''}" data-k="${a.id}" data-agent="${a.id}">${face(a, '', dot)}<div class="nm"><b>${esc(a.name)}</b>${sub ? `<small${busy ? ' class="busy"' : ''}>${esc(sub)}</small>` : ''}</div>${tools}</div>` + (open ? threadRows(a) : '');
  };
  const nav = (k, icon, label, extra = '') => `<div class="item nav${view === k ? ' on' : ''}" data-k="${k}" data-page="${k}"><span class="ic">${icon}</span><div class="nm">${label}</div>${extra}</div>`;
  if (searchHits) {
    paintList(`<div class="results">${searchHits.length ? searchHits.map(h => { const a = byId(h.agentId), th = threadOf(a, h.threadId); return `<div class="item" data-agent="${h.agentId}" data-thread="${th?.id || ''}" style="align-items:flex-start">${face(a)}<div class="nm"><b>${esc(a?.name || 'Bot')}${th ? ` <span class="thr">${esc(threadName(th))}</span>` : ''}</b><small style="white-space:normal">${esc(h.snippet).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), m => `<mark>${m}</mark>`)}</small></div></div>`; }).join('') : '<div class="notice">No matches</div>'}</div>`);
    return;
  }
  const n = S.needs + S.unread;
  const bots = S.agents.slice().sort((x, y) => (y.last || 0) - (x.last || 0));
  paintList(nav('tasks', ICON.tasks, 'Tasks', BrokTasks.badge()) + nav('routines', ICON.clock, 'Routines') + nav('inbox', ICON.inbox, 'Inbox', n ? `<span class="count">${n}</span>` : '')
    + nav('meeting', ICON.meet, 'Meeting notes', BrokMeet.badge())
    + nav('day', ICON.day, 'Your day')
    + '<div class="gap" data-k="gap"></div>' + bots.map(item).join(''));
  $('meBtn').textContent = (S.name || 'Me').charAt(0).toUpperCase();
}

const drafts = JSON.parse(localStorage.getItem('brokDrafts') || '{}');
const saveDraft = () => { if (!cur) return; const v = $('input').value, chat = chatId(); if (v.trim()) drafts[chat] = v; else delete drafts[chat]; localStorage.setItem('brokDrafts', JSON.stringify(drafts)); };

function showChat() { $('page').className = ''; $('page').innerHTML = ''; $('chatWrap').style.display = 'flex'; }
function showPage(cls = '') { if (dictating()) Dictate.leave(); saveDraft(); closeSide(); $('chatWrap').style.display = 'none'; $('page').className = 'show ' + cls; renderList(); renderTop(); }

let loading = null;
// Open a Bot's chat: its main chat, or the thread named.
async function openAgent(id, thread = null) {
  stopReading();
  if (!byId(id)) id = S.main;
  if (!threadOf(byId(id), thread)) thread = null;
  if (dictating()) Dictate.leave();
  const chat = thread || id, moved = view !== 'chat' || chatId() !== chat;
  if (view !== 'chat') $('rows').innerHTML = '';
  saveDraft(); view = 'chat'; cur = id; curThread = thread; loading = chat; unseen.delete(chat); rows = new Map(); order = []; openTools = new Set(); picked = {}; model = null;
  showChat(); localStorage.setItem('brokCur', id); localStorage.setItem('brokThread', thread || '');
  $('input').value = drafts[chat] || ''; grow();
  renderList(); renderTop(); renderComposer();
  if (moved) enter($('topbar').querySelector('.ident'), 0);
  const slow = setTimeout(() => { if (chatId() === chat) $('rows').innerHTML = ''; }, 150);
  const [j, m] = await Promise.all([get(`/brok/app/rows?agent=${encodeURIComponent(chat)}&limit=150`), byId(id)?.room ? null : api('model', { agentId: id }).catch(() => null)]).finally(() => { clearTimeout(slow); if (loading === chat) loading = null; });
  if (chatId() !== chat) return;
  model = m; more = j.more; for (const r of j.rows) { rows.set(r.id, r); order.push(r.id); }
  renderChat(); renderComposer(); $('chat').scrollTop = $('chat').scrollHeight;
  if (moved) enter($('rows'));
  if (sideMode === 'computer') closeSide(); else if (sideMode) openSide(sideMode);
  $('input').focus();
}

async function older() {
  const first = rows.get(order[0]); if (!first) return;
  const j = await get(`/brok/app/rows?agent=${encodeURIComponent(chatId())}&before=${first.seq}&limit=150`);
  const chat = $('chat'), h = chat.scrollHeight;
  more = j.more; for (const r of j.rows.reverse()) if (!rows.has(r.id)) { rows.set(r.id, r); order.unshift(r.id); }
  renderChat(); chat.scrollTop = chat.scrollHeight - h;
}

let listRaf = 0;
// Rows arrive under their chat's id: a Bot's id for its main chat, or a thread's id. A row that is still being written
// may come as only the text it gained (a) since the version we should hold (p); without that version, fetch the chat.
function onRows({ agentId: chat, rows: list }) {
  const a = ChatList.bot(S.agents, chat); if (a) a.last = Date.now();
  if (chat !== chatId() || view !== 'chat') {
    if (a && list.some(r => r.b && ((r.b.kind === 'message' && r.b.role === 'assistant' && !r.b.isStreaming) || r.b.kind === 'send-message'))) unseen.add(chat);
    if (!listRaf) listRaf = requestAnimationFrame(() => { listRaf = 0; renderList(); });
    return;
  }
  let lost = false;
  for (const r of list) {
    const had = rows.get(r.id);
    if (had && had.u >= r.u) continue;
    if (r.a && had?.u !== r.p) { lost = true; continue; }
    if (r.a) { r.b = { ...had.b }; for (const k in r.a) r.b[k] += r.a[k]; delete r.a; delete r.p; }
    if (!had) order.push(r.id);
    rows.set(r.id, r);
  }
  if (lost) catchUp(chat);
  schedule();
}
let catching = null;
async function catchUp(chat) {
  if (catching) return void (catching.again = true);
  catching = { again: false };
  try {
    const j = await get(`/brok/app/rows?agent=${encodeURIComponent(chat)}&limit=150`);
    if (chat !== chatId() || view !== 'chat') return;
    for (const r of j.rows) { const had = rows.get(r.id); if (!had) order.push(r.id); if (!had || had.u < r.u) rows.set(r.id, r); }
    order.sort((x, y) => rows.get(x).seq - rows.get(y).seq);
    schedule();
  } catch {} finally { const again = catching.again; catching = null; if (again && chat === chatId()) catchUp(chat); }
}
async function refresh() {
  Object.assign(S, await get('/brok/app/state'));
  if (curThread && view === 'chat' && !threadOf(byId(cur), curThread)) return openAgent(cur);
  renderList(); renderTop(); renderComposer();
}
// A new chat with a Bot. One that was started and never used is taken again, so empty chats do not pile up.
async function newChat(bot = cur) {
  const a = byId(bot); if (!a || a.room) return;
  closeMenu();
  const spare = ChatList.spare(a);
  const t = spare || (await api('thread-new', { agentId: bot })).thread;
  if (!spare) await refresh();
  folds[bot] = true; localStorage.setItem('brokFolds', JSON.stringify(folds));
  return openAgent(bot, t.id);
}
function renameChat(t) {
  const m = modal(`<form class="card"><h4>Rename chat</h4><label>Name</label><input type="text" name="title" value="${esc(t.title)}" maxlength="60" required>
    <div class="acts" style="margin-top:16px"><button class="btn pri" type="submit">Save</button><button class="btn" type="button" data-act="close">Cancel</button></div></form>`);
  const box = m.querySelector('input'); box.focus(); box.select();
  m.querySelector('form').onsubmit = async e => { e.preventDefault(); try { await api('thread-rename', { thread: t.id, title: box.value }); closeModal(); await refresh(); } catch (er) { toast(er.message); } };
}
// Give a chat to another Bot, which carries it on.
function moveChat(a, t) {
  const others = S.agents.filter(o => o.id !== a.id && !o.room);
  const m = modal(`<div class="card"><h4>Move “${esc(threadName(t))}”</h4><p>Its messages go along, and the Bot you pick is told what was said. ${esc(a.name)} no longer has this chat.</p>
    ${others.map(o => `<button class="item" type="button" data-to="${o.id}" style="width:100%;text-align:start">${face(o, 's24')}<div class="nm"><b>${esc(o.name)}</b></div></button>`).join('')}
    <div class="acts" style="margin-top:16px"><button class="btn" type="button" data-act="close">Cancel</button></div></div>`);
  for (const el of m.querySelectorAll('[data-to]')) el.onclick = async () => {
    try { const r = await api('thread-move', { thread: t.id, to: el.dataset.to }); if (r.error) return toast(r.error); closeModal(); await refresh(); toast(`Moved to ${byId(el.dataset.to).name}`); if (curThread === t.id || !curThread && cur === a.id) openAgent(el.dataset.to, t.id); }
    catch (er) { toast(er.message); }
  };
}
// Start the model afresh in a chat (the open one unless another is named). The messages stay. sure: already confirmed.
async function freshStart(bot = cur, thread = curThread, sure = false) {
  const a = byId(bot); if (!a) return;
  if (!sure && !confirm(`Start afresh in this chat? The messages stay here for you to read, but ${a.name} no longer has them in mind. It keeps its personality, habits, memories and skills.`)) return;
  await api('fresh', { agentId: bot, thread: thread || undefined });
  toast('Fresh start');
}

function connect() {
  const es = new EventSource('/brok/app/events');
  es.addEventListener('rows', e => onRows(JSON.parse(e.data)));
  es.addEventListener('live', e => {
    const { agentId, running, at, handoff } = JSON.parse(e.data), bot = byId(agentId);
    S.live = S.live.filter(x => x !== agentId); if (running) S.live.push(agentId);
    if (bot) bot.at = at || agentId;
    if (handoff) S.handoffs[agentId] = handoff; else delete S.handoffs[agentId];
    renderList(); if (agentId === cur) { renderTop(); renderComposer(); schedule(); } if (agentId === TO.id) drawTakeover();
  });
  es.addEventListener('roster', () => refresh());
  es.addEventListener('meeting', e => BrokMeet.news(JSON.parse(e.data)));
  es.addEventListener('state', e => { const { families } = JSON.parse(e.data); if (families.includes('apps')) BrokApps.news(); if (families.includes('watches')) BrokWatch.news(); if (families.includes('threads')) refresh(); if (families.some(f => /task|automation/i.test(f))) { BrokTasks.news(); if (view === 'routines') openPage(view); } });
  es.addEventListener('ping', e => { const d = JSON.parse(e.data); if (S.needs !== d.needs) BrokTasks.news(); S.needs = d.needs; S.unread = d.unread; renderList(); });
  es.addEventListener('hello', () => { if (connect.seen) { refresh(); if (view === 'chat' && cur) openAgent(cur, curThread); } connect.seen = true; });
}

let sending = false;
async function send() {
  if (sending) return;
  if (!dictating()) return sendNow();
  sending = true;
  const chat = cur;
  try { if (await Dictate.stop() && cur === chat && view === 'chat') return await sendNow(); } finally { sending = false; }
}
// Put words in the message box for the person to send, after anything they have already written there.
let suggested = '';
function suggest(text) {
  const box = $('input'), had = box.value.trim();
  box.value = suggested = had && box.value !== suggested ? `${had}\n${text}` : text;
  box.dispatchEvent(new Event('input')); box.focus();
}
// Send words as they are, leaving alone whatever is in the message box.
async function say(text) {
  await api('send', { agentId: cur, thread: curThread || undefined, text });
  $('chat').scrollTop = $('chat').scrollHeight;
}
async function sendNow() {
  const box = $('input'), text = box.value.trim();
  if (!text && !pending.length) { if (liveHere()) await api('interrupt', { agentId: cur }).catch(e => toast(e.message)); return; }
  if (pending.some(uploading)) return toast('Your files are still being added. Send again in a moment.');
  const attachments = pending.filter(p => p.path).map(p => ({ path: p.path, name: p.name }));
  const spots = pending.filter(p => p.spot).map(p => spotName(p.spot));
  Dictate.sent(text);
  const sentPending = pending, quote = pending.find(p => p.quote)?.quote;
  box.value = ''; pending = []; delete drafts[chatId()]; saveDraft(); drawChips(); grow(); renderComposer();
  const said = spots.length ? `${text}${text ? '\n\n' : ''}(Pointing at ${spots.join('; ')})` : text;
  const full = quote ? `> ${quote.who}: ${quote.text}\n\n${said}` : said;
  try { await api('send', { agentId: cur, thread: curThread || undefined, text: full, attachments }); forget(sentPending); return true; } catch (e) { toast(e.message); box.value = text; pending = sentPending; drawChips(); renderComposer(); }
  return false;
}
const spotName = s => `${s.label ? `${s.role ? s.role.toLowerCase() + ' ' : ''}“${s.label}”` : s.role ? s.role.toLowerCase() : 'this'} in ${s.app}`;
async function pointAt() {
  closeMenu();
  try {
    const s = await api('point', {});
    if (s.cancelled) return;
    pending.push({ spot: { app: s.app, role: s.role, label: s.label, icon: s.icon } }); drawChips(); renderComposer(); $('input').focus();
  } catch (e) { toast(e.message); }
}
const grow = () => { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(220, t.scrollHeight) + 'px'; };

function popMenu(anchor, html, align = 'left') {
  const m = $('menu'); m.innerHTML = html; m.classList.add('show');
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  let x = align === 'right' ? r.right - w : align === 'center' ? r.left + r.width / 2 - w / 2 : r.left;
  let y = r.bottom + 6; if (y + h > innerHeight - 8) y = r.top - h - 6;
  m.style.transformOrigin = `${{ left: '14px', center: '50%', right: 'calc(100% - 14px)' }[align]} ${y < r.top ? '100%' : '0'}`;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; m.style.top = Math.max(8, y) + 'px';
}
const closeMenu = () => $('menu').classList.remove('show');
function identMenu(anchor) {
  const a = byId(cur);
  popMenu(anchor, `${a.room ? '' : `<button data-side="computer">${ICON.screen}Open computer</button>`}<button data-page="tasks">${ICON.tasks}Tasks</button>${a.room ? '' : `<button data-page="routines" data-for="${a.id}">${ICON.clock}Routines</button>`}<button data-side="info">${ICON.info}About ${esc(a.name)}</button><hr>${a.room ? '' : `<button data-act="new-chat" data-bot="${a.id}">${ICON.plus}New chat</button>`}<button data-act="fresh">${ICON.fresh}Fresh start</button>`, 'center');
}
function modelMenu(anchor) {
  if (!model?.brain) return;
  const bot = byId(cur), S = BrokSettings, mine = () => S.D.models?.bots.find(b => b.id === bot.id);
  ModelPicker.show(anchor, {
    label: `Model for ${bot.name}`, data: () => S.D.models, week: () => S.D.week, load: () => S.load('models'), current: () => mine()?.brain ?? model.brain, main: () => !!mine()?.main,
    choose: async brain => { const r = await api('model-choose', { agentId: bot.id, brain }); if (mine()) mine().brain = r.brain; if (cur === bot.id) { model = { brain: r.brain }; renderComposer(); } toast(`${bot.name} now thinks with ${ModelPicker.title(r.brain)}`); },
    addKey: () => openSettings('keys'), more: () => openSettings('models'),
  });
}
async function modelChanged() { model = await api('model', { agentId: cur }).catch(() => model); renderComposer(); }

const viewUrl = u => u + '&view_only=1';
const TO = { id: null };
function drawTakeover() {
  const a = byId(TO.id); if (!a) return;
  const ho = S.handoffs[a.id], live = isLive(a.id) && !ho;
  $('toFace').innerHTML = face(a); $('toName').textContent = `You're using ${a.name}'s computer`;
  $('toNote').textContent = ho ? ho.instruction : live ? `${a.name} is still working and may move things too.` : '';
  $('toActs').innerHTML = (live ? `<button class="btn" data-act="takeover-stop">Stop ${esc(a.name)}</button>` : '') + `<button class="btn pri" data-act="takeover-end">${ho ? "I'm done" : 'Hand back'}</button>`;
}
async function openTakeover(id = cur) {
  const a = byId(id); if (!a || a.room) return;
  TO.id = id; $('takeover').className = 'open'; drawTakeover();
  const keepAwake = () => api('box-hold', { agentId: id }).catch(() => {});
  clearInterval(TO.awake); TO.awake = setInterval(keepAwake, 45_000); keepAwake();
  const body = $('toBody'); body.innerHTML = `<div class="wake"><span>Waking up…</span></div>`;
  try {
    const st = await api('box', { agentId: id, wake: true }); if (TO.id !== id) return;
    if (!st?.vncUrl) { body.innerHTML = `<div class="wake"><span>${esc(a.name)} works directly on your computer. Start ${esc(st?.needs || 'Docker')} to give each Bot its own computer.</span></div>`; return; }
    body.innerHTML = `<iframe src="${esc(st.vncUrl)}" allow="clipboard-read; clipboard-write"></iframe>`;
    const f = body.querySelector('iframe'); f.addEventListener('load', () => f.focus()); f.focus();
  } catch (e) { body.innerHTML = `<div class="wake"><span>${esc(e.message)}</span></div>`; }
}
async function endTakeover() {
  const id = TO.id, ho = S.handoffs[id];
  clearInterval(TO.awake); TO.id = null; $('takeover').className = ''; setTimeout(() => { if (!TO.id) $('toBody').innerHTML = ''; }, 200);
  if (ho) await api('handoff-end', { agentId: id, requestId: ho.requestId });
  if (sideMode === 'computer' && cur === id) { delete $('sideBody').dataset.for; openSide('computer'); }
}

function closeSide() { sideMode = null; $('side').classList.remove('open'); delete $('sideBody').dataset.for; clearTimeout(closeSide.t); closeSide.t = setTimeout(() => { if (!sideMode) { $('side').className = ''; $('sideBody').innerHTML = ''; } }, 260); renderTop(); }
const SIDE_TABS = [['info', 'Details'], ['background', 'Background'], ['library', 'Library'], ['computer', 'Computer']];
function movePill(snap) {
  const bar = $('sideBody').querySelector('.t-tabs'); if (!bar) return;
  const on = bar.querySelector('[aria-selected="true"]'), pill = bar.querySelector('.t-tabs-pill'); if (!on) return;
  if (snap) { pill.style.transition = 'none'; }
  pill.style.transform = `translateX(${on.offsetLeft}px)`; pill.style.width = on.offsetWidth + 'px';
  if (snap) { pill.offsetWidth; pill.style.transition = ''; }
}
const fmtSize = n => n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const fmtWhen = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
async function openSide(mode) {
  if (view !== 'chat') return;
  const a = byId(cur); if (a.room) mode = 'info';
  sideMode = mode; const sd = $('side'), body = $('sideBody');
  sd.className = 'open' + (mode === 'computer' && sd.classList.contains('wide') ? ' wide' : ''); renderTop();
  $('sideTitle').textContent = '';
  const fresh = body.dataset.for !== cur;
  if (fresh) {
    body.dataset.for = cur;
    body.innerHTML = `<div class="bothead">${face(a, 's64')}<b>${esc(a.name)}</b>${a.room ? '' : `<div class="t-tabs" role="tablist"><span class="t-tabs-pill" aria-hidden="true"></span>${SIDE_TABS.map(([k, l]) => `<button class="t-tab" role="tab" data-tab="${k}" aria-selected="false">${l}</button>`).join('')}</div>`}</div><div id="tabBody"></div>`;
  }
  body.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === mode)));
  movePill(fresh);
  const tb = $('tabBody');
  if (mode === 'computer') {
    tb.innerHTML = `<div class="screen"><div class="wake">${face(a, 's32')}<span>Waking up…</span></div></div><div class="cap">${esc(a.name)}'s screen</div>`;
    try {
      const st = await api('box', { agentId: cur, wake: true }); if (sideMode !== 'computer' || body.dataset.for !== a.id) return;
      tb.querySelector('.screen').innerHTML = st?.vncUrl ? `<iframe src="${esc(viewUrl(st.vncUrl))}" tabindex="-1"></iframe>` : `<div class="wake"><span>${esc(a.name)} works directly on your computer. Start ${esc(st?.needs || 'Docker')} to give each Bot its own computer.</span></div>`;
      if (st?.vncUrl) tb.querySelector('.cap').insertAdjacentHTML('afterend', `<div class="toacts"><button class="btn pri" data-act="takeover">Take over</button></div>`);
    } catch (e) { tb.querySelector('.screen').innerHTML = `<div class="wake"><span>${esc(e.message)}</span></div>`; }
    return;
  }
  if (mode === 'library') {
    tb.innerHTML = '<div class="notice">Loading…</div>';
    const { files } = await api('bot-files', { agentId: cur }).catch(() => ({ files: [] })); if (sideMode !== 'library' || body.dataset.for !== a.id) return;
    tb.innerHTML = files.length ? `<div class="libl">${files.map(f => `<button class="lib path" data-path="${esc(f.path)}" title="Click to open, Command click to show in Finder">${f.image ? `<img src="${esc(fileUrl(f.path))}" alt="" loading="lazy">` : `<span class="ic">${ICON.file}</span>`}<span class="nm"><b>${esc(f.name)}</b><small>${fmtWhen(f.at)} · ${fmtSize(f.size)}</small></span></button>`).join('')}</div>`
      : `<div class="notice" style="margin-top:24px">Nothing here yet. Files ${esc(a.name)} makes will show up here.</div>`;
    return;
  }
  if (mode === 'background') return drawBackground(a);
  const skills = a.room ? { skills: [] } : await api('skill-files', { agentId: cur }).catch(() => ({ skills: [] }));
  if (sideMode !== 'info' || body.dataset.for !== a.id) return;
  tb.innerHTML = `<div class="field"><label>Name</label><input id="eName" value="${esc(a.name)}"></div>
    <div class="field"><label>What it does</label><input id="ePurpose" value="${esc(a.purpose)}"></div>
    ${a.room ? '' : `<div class="field"><label>Instructions</label><textarea id="eDesc">${esc(a.description)}</textarea></div>
    <div class="field"><label>Face</label><div id="aboutPick"></div></div>`}
    <div style="display:flex;gap:8px;margin:4px 0 22px"><button class="btn pri" data-act="save-bot">Save</button>${a.id === S.main ? '' : `<button class="btn red" data-act="delete-bot">Delete</button>`}</div>
    ${skills.skills?.length ? `<div class="group"><div class="lbl">Skills</div>${skills.skills.map(s => `<div class="line skill"><div class="nm"><b>${esc(s.name)}</b><small>${esc(s.description)}</small><span class="sk-acts"><button class="mini path" data-path="${esc(s.path)}" title="Click to open, Command click to show in Finder">Open</button>${s.earlier ? `<button class="mini" data-act="skill-back" data-skill="${esc(s.id)}" data-when="${s.earlier}">Roll back</button>` : ''}</span></div></div>`).join('')}</div>` : ''}`;
  aboutSel = BrokFaces.lookOf(a, S.main);
  const ap = $('aboutPick'); if (ap) { ap.innerHTML = facePicker(aboutSel); ap.onclick = e => { const b = e.target.closest('[data-shape],[data-pick-color]'); if (!b) return; if (b.dataset.shape) aboutSel.shape = b.dataset.shape; else aboutSel.color = b.dataset.pickColor; ap.innerHTML = facePicker(aboutSel); }; }
}

const BG_ICON = { text: ICON.file, link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'), file: ICON.file };
async function drawBackground(a) {
  const tb = $('tabBody');
  const { items = [] } = await api('background', { agentId: a.id }).catch(() => ({}));
  if (sideMode !== 'background' || $('sideBody').dataset.for !== a.id) return;
  const keep = tb.querySelector('#bgText')?.value || '';
  tb.innerHTML = `<p class="bg-intro">Things ${esc(a.name)} keeps in mind for all its work: notes about you, a project, a link it should know, a file to read.</p>
    <div class="bg-add">
      <textarea id="bgText" rows="3" placeholder="Paste a note or a link" aria-label="Note or link for ${esc(a.name)}">${esc(keep)}</textarea>
      <div class="bg-row"><button class="btn" data-act="bg-file">Add a file</button><button class="btn pri" data-act="bg-add">Add</button></div>
    </div>
    ${items.length ? `<div class="bg-list">${items.map(i => `<div class="bg-item${i.missing ? ' gone' : ''}">
      <span class="ic">${BG_ICON[i.kind]}</span>
      <div class="nm">${i.kind === 'link' ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a>` : i.kind === 'file' ? `<button class="path" data-path="${esc(i.path)}">${esc(i.title)}</button>` : `<b>${esc(i.title)}</b>`}
        <small>${i.kind === 'text' ? esc(i.text.length > 140 ? i.text.slice(0, 137) + '…' : i.text) : i.missing ? 'This file has moved or been deleted' : fmtWhen(i.at)}</small></div>
      <button class="x" data-act="bg-remove" data-bg="${esc(i.id)}" aria-label="Remove ${esc(i.title)}">×</button></div>`).join('')}</div>`
      : `<div class="notice" style="text-align:left;margin-top:6px">Nothing yet.</div>`}`;
}
async function bgAdd(body) {
  const a = byId(cur);
  try { await api('background-add', { agentId: a.id, ...body }); if (!body.path) $('bgText').value = ''; drawBackground(a); }
  catch (e) { toast(e.message); }
}
function bgFile() {
  const pick = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
  pick.onchange = async () => {
    for (const f of [...pick.files]) {
      try {
        const b = await api('upload-begin', { agentId: cur, name: f.name, size: f.size });
        const r = await fetch(b.url, { method: 'PUT', body: f }); if (!r.ok) throw new Error('Upload failed');
        const done = await api('upload-done', { token: b.token });
        await bgAdd({ path: done.path, name: f.name });
      } catch (e) { toast(e.message); }
    }
  };
  pick.click();
}
async function skillBack(btn) {
  const when = new Date(+btn.dataset.when).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (!confirm(`Put back the version of this skill from ${when}? The current one is kept, so rolling back again undoes this.`)) return;
  try { await api('skill-rollback', { agentId: cur, id: btn.dataset.skill }); toast('Skill rolled back'); delete $('sideBody').dataset.for; openSide('info'); }
  catch (e) { toast(e.message); }
}

const IDEAS = [
  [8, '8:00', 'every morning', 'Tell me what my day looks like', 'Every morning at 8, send me a short brief: what is in my calendar, anything important in my inbox, and what needs me today.'],
  [9.5, '9:30', 'on weekdays', 'Bring me the news in my field', 'Every weekday at 9:30, look for news in my field and tell me the three things that matter, with links. Ask me first what my field is.'],
  [13, 'Any time', 'when an email arrives', 'Draft a reply for me', 'When an email arrives that needs an answer, draft a reply for me to check. Never send it yourself.'],
  [16, '16:00', 'every Friday', 'Look back at my week', 'Every Friday at 16:00, sum up my week: what got done, what is still open, and what to start with on Monday.'],
  [18, 'Any time', 'when it changes', 'Watch a page for changes', 'Watch a web page for me and tell me when it changes. Ask me first which page.'],
];
const dayAt = h => ((h - 6) / 15 * 100).toFixed(2) + '%';
function dayIdeas() {
  const main = byId(S.main) || { name: 'Brok' };
  return `<div class="rday" aria-hidden="true"><div class="rtrack"><i></i>${IDEAS.map(([h], i) => `<b data-n="${i}" style="left:${dayAt(h)}"></b>`).join('')}<div class="rmove"><div class="rface">${face(main, 's36')}</div></div></div><div class="rhours"><span>6:00</span><span style="left:${dayAt(12)}">Midday</span><span>21:00</span></div></div>
    <div class="rideas">${IDEAS.map(([, t, often, title, say], i) => `<button type="button" data-n="${i}" style="--n:${i}"><span class="rt">${t}<small>${often}</small></span><span class="rx"><b>${title}</b><small>${esc(say)}</small></span><span class="rgo">Set up</span></button>`).join('')}</div>
    <button type="button" class="btn rown">Something else</button>`;
}
function wireIdeas(p, agentId) {
  const box = p.querySelector('.rmove'), rows = [...p.querySelectorAll('.rideas button')], dots = [...p.querySelectorAll('.rtrack b')];
  if (!box) return;
  const at = n => { box.style.transform = `translateX(${dayAt(IDEAS[n][0])})`; dots.forEach((d, i) => d.classList.toggle('on', i === n)); };
  const use = async text => { await openAgent(agentId); const i = $('input'); i.value = text; grow(); i.focus(); i.setSelectionRange(text.length, text.length); };
  rows.forEach((b, n) => { b.onmouseenter = b.onfocus = () => at(n); b.onclick = () => use(IDEAS[n][4]); });
  p.querySelector('.rown').onclick = () => use('Set up a routine for me: ');
  const h = new Date().getHours(), next = IDEAS.findIndex(x => x[0] > h);
  requestAnimationFrame(() => requestAnimationFrame(() => at(next < 0 ? 0 : next)));
}

async function openPage(k, opts = {}) {
  const p = $('page'), moved = view !== k || !p.classList.contains('show');
  view = k; if (moved) p.innerHTML = '';
  if (k === 'day') { showPage('frame-page'); view = 'day'; p.innerHTML = `<iframe src="/brok/day-page${opts.view ? '?view=' + encodeURIComponent(opts.view) : ''}"></iframe>`; return enterFrame(); }
  if (k === 'brain' || k === 'inbox') { showPage('frame-page'); p.innerHTML = `<iframe src="${k === 'brain' ? '/brok/brain-page' : '/brok/inbox-page' + (opts.item ? '?open=' + encodeURIComponent(opts.item) : '')}"></iframe>`; if (k === 'brain') view = 'brain'; return enterFrame(); }
  if (k === 'settings') return openSettings(opts.path || opts.view);
  if (k === 'tasks') return BrokTasks.open(opts);
  if (k === 'meeting') { BrokMeet.open(opts); return moved && enter(p); }
  showPage();
  
  const j = await api('overview').catch(() => ({ tasks: [], routines: [] }));
  if (view !== k) return;
  const bot = id => byId(id) || { name: 'Bot' };
  const groups = (list, fn) => { const by = {}; for (const x of list) (by[x.agentId] ||= []).push(x); return Object.entries(by).map(([id, xs]) => `<div class="group"><div class="lbl" style="display:flex;align-items:center;gap:6px">${face(bot(id), 's24')}${esc(bot(id).name)}</div>${xs.map(fn).join('')}</div>`).join(''); };
  if (k === 'routines') {
    const list = opts.agentId ? j.routines.filter(r => r.agentId === opts.agentId) : j.routines;
    p.innerHTML = `<div class="col"><div class="ph">Routines</div><div class="psub">Jobs your Bots run by themselves: on a schedule, every morning, when an email arrives, or when a web link is called. ${list.length ? 'Ask a Bot to set one up.' : 'Pick one to start with, and change it as you like.'}</div>
      ${BrokWatch.box(opts.agentId)}${list.length ? groups(list, r => `<div class="line"><div class="nm"><b>${esc(r.name)}</b><small>${esc(r.triggerDescription || '')}${r.lastRun ? ` · last run ${when(r.lastRun.finishedAt || r.lastRun.startedAt)}${r.lastRun.status === 'failed' ? ', failed' : ''}` : ''}</small></div><button class="btn" data-routine-run="${esc(r.automationId)}">Run now</button><button class="toggle${r.enabled ? ' on' : ''}" data-routine="${esc(r.automationId)}" data-on="${r.enabled ? 1 : 0}" title="${r.enabled ? 'On' : 'Off'}"></button></div>`) : dayIdeas()}</div>`;
    BrokWatch.news();
    if (!list.length) wireIdeas(p, opts.agentId || S.main);
  }
  if (moved) enter(p);
}

const sicon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const SICON = {
  gear: sicon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  brain: sicon('<path d="M12 5a3 3 0 0 0-5.6-1.5A3 3 0 0 0 4 8a3 3 0 0 0 0 5 3 3 0 0 0 2.4 4.5A3 3 0 0 0 12 19z"/><path d="M12 5a3 3 0 0 1 5.6-1.5A3 3 0 0 1 20 8a3 3 0 0 1 0 5 3 3 0 0 1-2.4 4.5A3 3 0 0 1 12 19z"/>'),
  key: sicon('<circle cx="7.5" cy="15.5" r="3.5"/><path d="M10 13l9-9M16 7l2 2M14 9l2 2"/>'),
  smile: sicon('<circle cx="12" cy="12" r="9"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>'),
  check: sicon('<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  shield: sicon('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
  plug: sicon('<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5"/>'),
  image: sicon('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 9"/>'),
  phone: sicon('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>'),
  user: sicon('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  lock: sicon('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  gauge: sicon('<path d="M4 18a9 9 0 1 1 16 0"/><path d="m12 13 4-4"/>'),
};
const PREF = { get: k => localStorage.getItem('brok.' + k), set: (k, v) => localStorage.setItem('brok.' + k, v) };
const prefOn = (k, dflt) => PREF.get(k) === null ? dflt : PREF.get(k) === '1';
function applyPrefs() { $('input').spellcheck = prefOn('spell', true); }
function openSettings(page) { closeMenu(); BrokSettings.open(page || 'general'); }
function openSetup() { modal(`<div class="setup"><iframe src="/brok/setup" title="Set up Brok"></iframe><button class="round sclose" data-act="close" aria-label="Close setup"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`).classList.add('dim'); }
let acctCache = null, upd = null, setupLeft = [];
const leftText = () => `${setupLeft.length} left`;
const loadLeft = () => api('welcome-left').then(x => { setupLeft = x.left || []; const r = $('leftRow'); if (r) { r.hidden = !setupLeft.length; r.querySelector('.pc').textContent = leftText(); } }).catch(() => {});
const UPICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>';
async function loadUpdate() {
  upd = await get('/brok/update').catch(() => upd);
  const b = $('updBtn'); if (!b || !upd) return;
  b.hidden = !upd.available;
  b.innerHTML = upd.installing
    ? '<span class="ic"><i></i></span><span class="nm">Updating Brok…</span>'
    : `<span class="ic">${UPICON}</span><span class="nm">Brok ${esc(upd.latest || '')}</span><span class="go">Update</span>`;
}
function updateDialog() {
  if (!upd) return;
  const notes = (upd.notes || '').replace(/^\s*\*\*New in Brok [^*]*\*\*\s*/, '');
  const fine = upd.canInstall
    ? 'Brok closes for a moment while it updates, then opens again. Your Bots, chats and settings stay as they are.'
    : `This copy of Brok was not set up with the installer. Run the install command again to update, or download it from <a href="${esc(upd.url)}" target="_blank">the release page</a>.`;
  const m = modal(`<div class="card upd"><h2>Brok ${esc(upd.latest)} is ready</h2><p class="sub">You have ${esc(upd.current)}</p>
    ${notes ? `<div class="relnotes" tabindex="0" role="region" aria-label="What is new">${md(notes)}</div>` : ''}
    <p class="fine">${fine}</p>
    <div class="acts"><button class="btn" data-act="close">Later</button>${upd.canInstall ? '<button class="btn pri" id="updGo">Update now</button>' : ''}</div></div>`);
  const go = m.querySelector('#updGo');
  if (go) go.onclick = async () => { go.disabled = true; go.textContent = 'Updating…'; try { await post('/brok/update/install', {}); toast('Updating Brok. It will open again in a moment.'); closeModal(); loadUpdate(); } catch (e) { toast(e.message); go.disabled = false; go.textContent = 'Update now'; } };
}
const acctRow = a => `${SICON.gauge}<span class="em">${esc(a?.name || 'Claude account')}</span>${a?.percent ? `<span class="pc">${a.percent}% used</span>` : ''}`;
function meMenu(anchor) {
  popMenu(anchor, `<div class="acctrow" id="acctRow">${acctRow(acctCache)}</div>
    <button id="leftRow" data-act="finish-setup"${setupLeft.length ? '' : ' hidden'}>${SICON.check}Finish setting up<span class="pc">${leftText()}</span></button>
    <button data-act="mobile">${SICON.phone}Get Brok for mobile</button><button data-set="general">${SICON.gear}Settings</button><hr>
    <button data-set="keys">${SICON.user}Add account</button>`, 'left');
  loadLeft();
  api('account').then(a => { acctCache = a; const r = $('acctRow'); if (r) r.innerHTML = acctRow(a); }).catch(() => {});
}

function modal(html) { const m = $('modal'); m.classList.remove('dim'); m.innerHTML = html; m.classList.add('show'); return m; }
const closeModal = () => { BrokSettings.leave(); $('modal').classList.remove('show'); leaveLook(); };
async function interview() {
  closeModal(); if (view !== 'chat' || cur !== S.main) await openAgent(S.main);
  $('input').value = INTERVIEW; grow();
  if (await send()) api('welcome-met').catch(() => {});
}
function facePicker(sel) {
  return `<div class="shapes">${SHAPES.map(k => `<button type="button" class="sh-opt${sel.shape === k ? ' on' : ''}" data-shape="${k}" aria-label="${k}" aria-pressed="${sel.shape === k}">${blob({ id: 'pick', shape: k, color: sel.color }, 'p' + faceN++)}</button>`).join('')}</div>
    <div class="colors">${Object.entries(COLORS).map(([k, v]) => `<button type="button" class="co-opt${sel.color === k ? ' on' : ''}" data-pick-color="${k}" aria-pressed="${sel.color === k}" style="background:${v}" title="${k}"></button>`).join('')}</div>`;
}
function newBot() {
  const colors = Object.keys(COLORS).filter(c => !['white', 'gray'].includes(c));
  const sel = { shape: SHAPES[Math.floor(Math.random() * SHAPES.length)], color: colors[Math.floor(Math.random() * colors.length)], name: '' };
  const m = modal(`<form class="card newbot"><div class="nb-head"><b>Create New Bot</b><button type="button" class="round" data-act="close" title="Close"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <div class="nb-body"><div class="nb-preview" id="nbPreview"></div><input class="nb-name" name="name" placeholder="Name your Bot" autocomplete="off" maxlength="40"><div id="nbPick"></div></div>
    <div class="nb-foot"><button type="button" class="nb-link" data-act="new-room">New group room</button><span style="flex:1"></span><button class="btn" type="button" data-act="close">Cancel</button><button class="btn pri" type="submit" id="nbCreate" disabled>Create</button></div></form>`);
  const draw = () => { $('nbPreview').innerHTML = `<div class="face" data-fk="newbot" style="width:110px;height:110px">${blob({ id: 'newbot', shape: sel.shape, color: sel.color }, 'nb' + faceN++)}</div>`; $('nbPick').innerHTML = facePicker(sel); };
  draw();
  const name = m.querySelector('.nb-name'); name.focus();
  name.oninput = () => { $('nbCreate').disabled = !name.value.trim(); };
  m.querySelector('#nbPick').onclick = e => { const b = e.target.closest('[data-shape],[data-pick-color]'); if (!b) return; if (b.dataset.shape) sel.shape = b.dataset.shape; else sel.color = b.dataset.pickColor; draw(); };
  m.querySelector('form').onsubmit = async e => {
    e.preventDefault(); if (!name.value.trim()) return;
    $('nbCreate').disabled = true;
    try { const r = await api('bot-create', { name: name.value.trim(), color: sel.color, shape: sel.shape }); closeModal(); await refresh(); openAgent(r.agent.id); } catch (er) { toast(er.message); $('nbCreate').disabled = false; }
  };
}
function editLook(a) {
  const others = S.agents.filter(b => !b.room && !b.avatarUrl && b.id !== a.id).map(b => ({ name: b.name, ...BrokFaces.lookOf(b, S.main) }));
  const sel = BrokFaces.lookOf(a, S.main);
  const names = list => list.length < 3 ? list.join(' and ') : `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;
  const note = () => {
    const same = others.filter(o => o.color === sel.color && o.shape === sel.shape).map(o => o.name), tint = others.filter(o => o.color === sel.color).map(o => o.name);
    return same.length ? `${names(same)} ${same.length > 1 ? 'look' : 'looks'} exactly like this` : tint.length ? `${names(tint)} ${tint.length > 1 ? 'have' : 'has'} this colour too` : 'Nobody else has this colour';
  };
  const m = modal(`<form class="card newbot"><div class="nb-head"><b>Change how ${esc(a.name)} looks</b><button type="button" class="round" data-act="close" aria-label="Close"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <div class="nb-body"><div class="nb-preview"><div class="face" data-fk="look" style="width:110px;height:110px"></div></div><input class="nb-name" aria-label="Name" autocomplete="off" maxlength="40" value="${esc(a.name)}"><div class="nb-pick"></div><p class="nb-note" aria-live="polite"></p></div>
    <div class="nb-foot"><button type="button" class="nb-link nb-dice">Surprise me</button><span style="flex:1"></span><button class="btn" type="button" data-act="close">Cancel</button><button class="btn pri" type="submit">Save</button></div></form>`);
  const q = s => m.querySelector(s), name = q('.nb-name'), save = q('[type=submit]'), prev = q('.nb-preview .face');
  const draw = pop => {
    prev.innerHTML = blob({ id: 'look', ...sel }); Kit.paint(q('.nb-pick'), facePicker(sel)); q('.nb-note').textContent = note();
    if (pop && !Kit.calm()) prev.animate([{ transform: 'scale(.86) rotate(-8deg)' }, { transform: 'scale(1.08) rotate(4deg)', offset: .45 }, { transform: 'none' }], { duration: 380, easing: EASE });
  };
  draw(); name.oninput = () => { save.disabled = !name.value.trim(); };
  q('.nb-pick').onclick = e => { const b = e.target.closest('[data-shape],[data-pick-color]'); if (!b) return; if (b.dataset.shape) sel.shape = b.dataset.shape; else sel.color = b.dataset.pickColor; draw(true); };
  q('.nb-dice').onclick = () => {
    const free = (all, key) => { const left = all.filter(v => v !== sel[key] && !others.some(o => o[key] === v)); return left.length ? left : all.filter(v => v !== sel[key]); };
    const any = list => list[Math.floor(Math.random() * list.length)];
    Object.assign(sel, { shape: any(free(SHAPES, 'shape')), color: any(free(Object.keys(COLORS), 'color')) }); draw(true);
  };
  q('form').onsubmit = async e => {
    e.preventDefault(); if (!name.value.trim() || save.disabled) return; save.disabled = true;
    try { await api('bot-update', { id: a.id, name: name.value.trim(), ...sel }); closeModal(); await refresh(); if (sideMode === 'info' && cur === a.id) openSide('info'); toast(`${name.value.trim()} has a new look`); }
    catch (er) { toast(er.message); save.disabled = false; }
  };
}
function newRoom() {
  const bots = S.agents.filter(a => !a.room);
  const m = modal(`<form class="card"><h4>New group room</h4><p>A group chat where several Bots work on something together. Only the Bots a message fits will answer.</p>
    <label>Name</label><input type="text" name="name" placeholder="Launch team" required>
    <label>Members</label>${bots.map(b => `<label style="display:flex;gap:10px;align-items:center;color:var(--text);font-size:14px;margin:6px 0"><input type="checkbox" name="m" value="${b.id}">${face(b, 's24')}${esc(b.name)}</label>`).join('')}
    <div class="acts" style="margin-top:16px"><button class="btn pri" type="submit">Create</button><button class="btn" type="button" data-act="close">Cancel</button></div></form>`);
  m.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    try { const r = await api('room-create', { name: fd.get('name'), members: fd.getAll('m') }); closeModal(); await refresh(); openAgent(r.agent.id); } catch (er) { toast(er.message); }
  };
}

addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data?.brok) return;
  if (e.data.brok === 'open-agent' && byId(e.data.id)) openAgent(e.data.id);
});

addEventListener('message', e => {
  const ask = BrokBridge.asked(e, [...document.querySelectorAll('#rows iframe[data-page]')], !!navigator.userActivation?.isActive);
  if (ask?.open) window.open(ask.open, '_blank', 'noopener');
  if (ask?.send) suggest(ask.send);
});

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-trouble],[data-tab],[data-agent],[data-act],[data-side],[data-page],[data-set],[data-sug],[data-quote],[data-find],[data-unchip],[data-tools] .sum,[data-tool] .n,[data-routine],[data-routine-run],[data-color],[data-open-agent],#identBtn,.copy,.path,img.img');
  if (!e.target.closest('#menu, #identBtn, #modelBtn, #attach')) closeMenu();
  if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  if (t.closest('#menu')) closeMenu();
  const row = t.closest('[data-row]')?.dataset.row;
  try {
    if (t.id === 'identBtn') return $('menu').classList.contains('show') ? closeMenu() : identMenu(t);
    if (t.matches('img.img')) { return look(t.src, 'image', t.alt); }
    if (t.matches('.copy')) { navigator.clipboard.writeText(t.parentElement.querySelector('code').innerText); t.textContent = 'Copied'; return; }
    if (t.matches('.path')) { try { await api('reveal', { path: t.dataset.path, agentId: cur, open: !(e.metaKey || e.ctrlKey) }); } catch (er) { toast(er.message); } return; }
    if (t.dataset.agent) { if (searchHits) endSearch(); return openAgent(t.dataset.agent, t.dataset.thread || null); }
    if (t.dataset.openAgent) return openAgent(t.dataset.openAgent);
    if (t.dataset.sug === INTERVIEW_SUG) return interview();
    if (t.dataset.sug) { $('input').value = t.dataset.sug; grow(); return send(); }
    if (t.dataset.unchip) { return removeChip(+t.dataset.unchip); }
    if (t.dataset.tab) return openSide(t.dataset.tab);
    if (t.dataset.side) { if (view !== 'chat') await openAgent(cur || S.main); return sideMode === t.dataset.side ? closeSide() : openSide(t.dataset.side); }
    if (t.dataset.page) return openPage(t.dataset.page, { agentId: t.dataset.for });
    if (t.dataset.read) return readAloud(t.dataset.read);
    if (t.dataset.quote) return quoteMsg(t.dataset.quote);
    if (t.dataset.find) return t.dataset.find === 'close' ? closeFind() : findStep(t.dataset.find === 'prev' ? -1 : 1);
    if (t.dataset.set) return openSettings(t.dataset.set);
    if (t.dataset.trouble) return troubleAct(t);
    if (t.matches('[data-tools] .sum, [data-tools] .sum *')) { const box = t.closest('[data-tools]'), id = box.dataset.tools; openTools.has(id) ? openTools.delete(id) : openTools.add(id); box.classList.toggle('open'); if (box.classList.contains('work')) renderChat(); return; }
    if (t.matches('[data-tool] .n')) { const id = t.parentElement.dataset.tool; shownTool.has(id) ? shownTool.delete(id) : shownTool.add(id); t.parentElement.classList.toggle('show'); if (t.closest('.work')) renderChat(); return; }
    if (t.dataset.routine) { await api('routine-toggle', { id: t.dataset.routine, on: t.dataset.on !== '1' }); return openPage('routines'); }
    if (t.dataset.routineRun) { await api('routine-run', { id: t.dataset.routineRun }); toast('Started'); return; }
        const act = t.dataset.act;
    if (act === 'close') return closeModal();
    if (act === 'add-files') { closeMenu(); return $('file').click(); }
    if (act === 'add-folder') return pickFolders();
    if (act === 'bg-add') return bgAdd({ text: $('bgText').value });
    if (act === 'bg-file') return bgFile();
    if (act === 'bg-remove') { await api('background-remove', { agentId: cur, id: t.dataset.bg }).catch(e => toast(e.message)); return drawBackground(byId(cur)); }
    if (act === 'skill-back') return skillBack(t);
    if (act === 'point-at') return pointAt();
    if (act === 'finish-setup') { closeMenu(); return BrokWelcome.open({ item: setupLeft[0] }); }
    if (act === 'interview') return interview();
    if (act === 'grab-area') { closeMenu(); try { const g = await api('grab', {}); if (g.error) return toast(g.error); if (g.path) { pending.push({ path: g.path, name: 'Part of the screen' }); drawChips(); renderComposer(); $('input').focus(); } } catch (er) { toast(er.message); } return; }
    if (act === 'update') { return updateDialog(); }
    if (act === 'mobile') { closeMenu(); return toast('Brok for your phone is coming soon'); }
    if (act === 'older') return older();
    if (act === 'stop-step') { t.disabled = true; const r = await api('stop-step', { agentId: cur }).catch(e => ({ error: e.message })); if (r.error) { t.disabled = false; toast(r.error); } return; }
    if (act === 'stop-job') { await api('interrupt', { agentId: cur }).catch(e => toast(e.message)); return; }
    if (act === 'stall-ask') { $('input').value = "What's happening right now?"; grow(); return send(); }
    if (act === 'new-room') return newRoom();
    if (act === 'computer' || act === 'takeover') return openTakeover(cur);
    if (act === 'takeover-end') return endTakeover();
    if (act === 'takeover-stop') { await api('interrupt', { agentId: TO.id }); return; }
    if (act === 'fresh') { closeMenu(); return freshStart(); }
    if (act === 'new-chat') return newChat(t.dataset.bot || cur);
    if (act === 'fold') { const b = t.dataset.bot; folds[b] = folds[b] === false; localStorage.setItem('brokFolds', JSON.stringify(folds)); return renderList(); }
    if (act === 'all-chats') { const b = t.dataset.bot; showAll.has(b) ? showAll.delete(b) : showAll.add(b); return renderList(); }
    if (act === 'approve') { t.disabled = true; try { await api('approve', { requestId: t.dataset.req, resolution: +t.dataset.res }); } catch (e) { t.disabled = false; throw e; } return; }
    if (act === 'card-send') { t.disabled = true; try { await say(t.dataset.say); } finally { t.disabled = false; } return; }
    if (act === 'answer') { await api('widget', { agentId: cur, entryId: row, value: t.dataset.val }); return; }
    if (act === 'pick') { const s = picked[row] ||= []; const v = t.dataset.val; s.includes(v) ? s.splice(s.indexOf(v), 1) : s.push(v); t.classList.toggle('picked'); return; }
    if (act === 'answer-multi') { const v = (picked[row] || []).join(', '); if (!v) return toast('Pick at least one'); await api('widget', { agentId: cur, entryId: row, value: v }); return; }
    if (act === 'widget-dismiss') { await api('widget-dismiss', { agentId: cur, entryId: row }); return; }
    if (act === 'form-dismiss') { await api('form-dismiss', { agentId: cur, entryId: t.closest('form').dataset.form }); return; }
    if (act === 'draft-send') { const body = t.closest('.card').querySelector('[data-draft]').value; await api('draft-send', { agentId: cur, entryId: row, imessage: { body } }); return; }
    if (act === 'draft-discard') { await api('draft-discard', { agentId: cur, entryId: row }); return; }
    if (act === 'handoff') { await api('handoff-end', { agentId: cur, requestId: t.dataset.req, dismiss: !!t.dataset.dismiss }); if (sideMode === 'computer') closeSide(); return; }
    if (act === 'save-bot') {
      await api('bot-update', { id: cur, name: $('eName').value.trim(), purpose: $('ePurpose').value.trim(), description: $('eDesc')?.value, color: aboutSel?.color, shape: aboutSel?.shape });
      toast('Saved'); await refresh(); return;
    }
    if (act === 'delete-bot') { const a = byId(cur); if (!confirm(`Delete ${a.name}? Its chat and settings go too.`)) return; await api('bot-delete', { id: cur }); closeSide(); await refresh(); return openAgent(S.main); }
  } catch (er) { toast(er.message); }
});

document.addEventListener('submit', async e => {
  const f = e.target; if (!f.dataset.form && !f.dataset.secret) return; e.preventDefault();
  try {
    if (f.dataset.form) {
      const values = {}; for (const el of f.elements) if (el.name) values[el.name] = el.type === 'checkbox' ? (el.checked ? 'true' : '') : el.value;
      const miss = [...f.elements].find(el => el.name && el.previousElementSibling?.textContent.endsWith('*') && !values[el.name]);
      if (miss) { miss.focus(); return toast('Fill in the required fields'); }
      await api('form', { agentId: cur, entryId: f.dataset.form, values });
    }
    if (f.dataset.secret) { const v = f.elements.v.value; if (!v) return; await api('secret', { entryId: f.dataset.secret, value: v }); }
  } catch (er) { toast(er.message); }
});

function startSearch() { $('sh').classList.add('searching'); $('q').focus(); }
function endSearch() { $('sh').classList.remove('searching'); $('q').value = ''; query = ''; searchHits = null; renderList(); }
$('searchBtn').onclick = startSearch;
$('newBtn').onclick = newBot;
$('meBtn').onclick = e => { e.stopPropagation(); $('menu').classList.contains('show') ? closeMenu() : meMenu($('meBtn')); };
$('connectBtn').onclick = () => openSettings('plugins');
$('send').onclick = send;
$('attach').onclick = e => dictating() ? Dictate.cancel() : $('menu').classList.contains('show') ? closeMenu() : popMenu(e.currentTarget, `<button data-act="add-files">${ICON.file}Add files</button>${window.brokWindow ? `<button data-act="add-folder">${ICON.folder}Add a folder</button>` : ''}<button data-act="point-at">${ICON.point}Point at something</button><button data-act="grab-area">${ICON.area}Show part of the screen</button>`);
$('modelBtn').onclick = e => { e.stopPropagation(); closeMenu(); modelMenu($('modelBtn')); };
$('modelBtn').onpointerenter = () => BrokSettings.load('models');
$('file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
$('sideClose').onclick = closeSide;
$('sideWide').onclick = () => $('side').classList.toggle('wide');
$('input').addEventListener('input', () => { grow(); renderComposer(); clearTimeout(saveDraft.t); saveDraft.t = setTimeout(() => { saveDraft(); renderList(); }, 600); });
$('input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (!prefOn('cmdEnter', false) || e.metaKey || e.ctrlKey)) { e.preventDefault(); if ($('input').value.trim() || pending.length) send(); } });
$('input').addEventListener('paste', e => { if (e.clipboardData?.files.length && takeTransfer(e.clipboardData)) e.preventDefault(); });
addEventListener('keydown', e => {
  if (e.key === 'Escape' && TO.id) return;
  if (e.key === 'Escape' && find.open && e.target.closest?.('#findbar')) return closeFind();
  if (e.key === 'Escape') { if ($('modal').classList.contains('show')) closeModal(); else if ($('menu').classList.contains('show')) closeMenu(); else if (searchHits || query) endSearch(); else if (sideMode) closeSide(); }
  if (e.metaKey && e.key === 'k') { e.preventDefault(); startSearch(); }
  if (e.metaKey && e.key === 'f' && view === 'chat') { e.preventDefault(); openFind(); }
  if (e.metaKey && e.key === 'n') { e.preventDefault(); newBot(); }
  if (e.metaKey && e.shiftKey && e.key === 'N' && view === 'chat') { e.preventDefault(); newChat(); }
  if (e.metaKey && e.key === ',') { e.preventDefault(); openPage('settings'); }
});
$('q').addEventListener('blur', () => { if (!$('q').value.trim()) setTimeout(endSearch, 150); });
let qt = 0;
$('q').addEventListener('input', e => {
  query = e.target.value.trim(); clearTimeout(qt);
  if (!query) { searchHits = null; return renderList(); }
  qt = setTimeout(async () => { const j = await api('search', { q: query }).catch(() => ({})); searchHits = j.messageMatches || []; renderList(); }, 220);
});

(async () => {
  if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  applyPrefs();
  api('account').then(x => { acctCache = x; }).catch(() => {}); setTimeout(loadLeft, 1500);
  loadUpdate(); setInterval(loadUpdate, 30 * 60_000);
  $('updBtn').onclick = () => updateDialog();
  await refresh();
  const status = await get('/brok/status?box=0').catch(() => ({}));
  connect(); BrokMeet.boot(); BrokTasks.news();
  if (!status.setupDone) { await openAgent(S.main); window.brokReady = true; return BrokWelcome.open(); }
  if (status.needsSetup) { window.brokReady = true; return openSetup(); }
  await openAgent(localStorage.getItem('brokCur') || S.main, localStorage.getItem('brokThread') || null);
  window.brokReady = true;
})();
