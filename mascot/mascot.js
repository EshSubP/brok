const BASE = 'http://127.0.0.1:8799';
let BROK = '';
const RPC = (m) => `${BASE}/rpc/${m}`;

const body = document.body;
const notch = document.getElementById('notch');
const shell = document.getElementById('shell');
const content = document.getElementById('content');

let state = 'idle';
let hovering = false;
let lastSeq = 0;
const SPEECH_PEAK = 0.012, END_SILENCE_MS = 2000, MAX_TURN_MS = 120_000;
let convo = false, followUp = false, discardNext = false, awaitingReply = false, gotReply = false, replyStreaming = false;
let curAudio = null, barge = null, bargedIn = false, replyTimer = null, muted = false;
const spokenUpTo = new Map();
const EXIT_PHRASE = /^(that'?s all|that is all|that'?s it|bye|goodbye|bye bye|stop|i'?m done|we'?re done|nothing else|no thanks|thanks,? that'?s (all|it))[.!? ]*$/i;
let busyRecording = false;
let mediaRecorder = null;
let audioCtx = null;
let speaking = false;
let unreadCount = 0;
let holdMode = false;
let holdSafety = null, stopWanted = false;
let dictateMode = false;
let streamer = null;
let alerting = false;
let lastAlertTs = Date.now();
let pendingItems = [];
let curItem = null;
let attnUntil = 0;
let pendingAnswer = null;
const seenPending = new Set();
const speakQueue = [];
const decisive = (item) => item && (item.kind === 'approval' || item.kind === 'memory');

let D = { main: '', bots: [], working: [], ready: [], pending: [], plan: {}, next: null, unread: 0, now: Date.now() };
let statusText = '', liveWords = null, softFrom = 0, changedFrom = null, speakWords = [], speakAt = -1;
let botView = null, flash = null, alertNow = null, hoverTimer = null;
let lastView = '', lastHtml = '', freshTimer = null;

const CAM = 256;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const botOf = (id) => D.bots.find((b) => b.id === id) || { id, name: 'Brok' };
const brokBot = () => botOf(D.main || BROK);
const colorOf = (b) => { const F = window.BrokFaces; const k = F && F.colorOf(b); return (F && k && F.COLORS[k]) || (b.id === (D.main || BROK) ? '#FF2D96' : '#b591ff'); };

function faceHtml(bot, size, cls = '') {
  const F = window.BrokFaces;
  let svg = F ? F.svgFor(bot, D.main || BROK) : '<svg viewBox="0 0 40 40"><g class="fb"><circle cx="20" cy="20.5" r="15.6" fill="#FF2D96"/><g class="fe"><rect x="19.5" y="11.7" width="3.8" height="7.4" rx="1.9" fill="#121212" transform="rotate(-35 21.4 15.4)"/><rect x="27.1" y="8.6" width="3.2" height="6.9" rx="1.6" fill="#121212" transform="rotate(-35 28.7 12.05)"/></g></g></svg>';
  svg = svg.replace('<g class="fe">', '<g class="fe"><g class="bl">').replace(/<\/g><\/g><\/svg>$/, '</g></g></g></svg>');
  return `<span class="face ${cls}" style="width:${size}px;height:${size}px">${svg}</span>`;
}
const dot = (c) => `<span class="dot" style="--c:${c}"><i></i><i></i></span>`;
const check = (bg, fg, s = 18) => `<span style="width:${s}px;height:${s}px;border-radius:50%;background:${bg};display:flex;align-items:center;justify-content:center;flex:none"><svg width="10" height="10" viewBox="0 0 13 13"><path d="M2 7l3 3 6-7" stroke="${fg}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
const elapsed = (from) => { const s = Math.max(0, Math.round((Date.now() - from) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`; };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? 'yesterday' : `${Math.round(m / 1440)} days ago`; };
const clock = (t) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };

function setState(s) { state = s; body.dataset.state = s; if (s !== 'listening' && s !== 'speaking') setAmp(0); render(); }
const wordsOf = (t) => String(t || '').trim().split(/\s+/).filter(Boolean);
function setStatus(t) { statusText = t || ''; if (state !== 'thinking') liveWords = null; if (state === 'speaking') { speakWords = statusText.split(/\s+/).filter(Boolean); speakAt = -1; } render(); }
function setLiveStatus(text, partial = '') { liveWords = wordsOf(text); softFrom = liveWords.length - wordsOf(partial).length; changedFrom = null; render(); }
function showPolished(text, raw) { liveWords = wordsOf(text); softFrom = liveWords.length; changedFrom = new Set(wordsOf(normWords(raw))); render(); changedFrom = null; }
function refreshExpand() { render(); }
function renderPeek() { render(); }

function viewName() {
  if (alertNow) return 'done';
  if (state === 'listening' || state === 'speaking' || state === 'thinking') return 'talk';
  if (Date.now() < attnUntil && pendingItems.length) return 'ask';
  if (TR.on && (hovering || Date.now() < trUntil)) return 'tr';
  if (hovering) return botView && D.working.some((w) => w.id === botView) ? 'bot' : 'open';
  return 'closed';
}

const TITLE = { approval: ['wants your', 'OK'], memory: ['wants to', 'remember this'], question: ['has a', 'question'], form: ['needs some', 'details'], secret: ['needs a', 'secret'] };
const askTitle = (it) => { const [a, b] = TITLE[it.kind] || TITLE.question; return `${esc(it.botName)} ${a} <span class="sf" style="font-size:1.18em">${b}</span>`; };
function askButtons(it, i) {
  if (!decisive(it)) return `<button class="btn pri" data-act="pend-open" data-i="${i}">Open</button><button class="btn" data-act="later">Later</button>`;
  const mem = it.kind === 'memory';
  return `<button class="btn pri" data-act="allow" data-i="${i}">${mem ? 'Keep' : 'Allow'}</button><button class="btn" data-act="deny" data-i="${i}">${mem ? 'Discard' : 'Deny'}</button>`;
}
const talkbar = (d) => `<div class="in" style="--d:${d};display:flex;gap:8px"><button class="talkbar" data-act="talk"><svg width="14" height="14" viewBox="0 0 14 14"><path d="M7 1.5v6M4.5 3.5v2M9.5 3.5v2M7 10v2.5" stroke="#ff7fbf" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg><span style="flex:1">Click to talk to Brok</span><span class="kbd">hold ⌥ to dictate</span></button><button class="talkbar" style="width:auto;flex:none;padding:0 14px" data-act="tr-on">Translate chat</button></div>`;
let TR = { on: false, lang: '', items: [] }, trUntil = 0;
function vTr() {
  const lang = TR.lang || 'Chinese', typed = D.language || lang, items = TR.items.slice(-3);
  const rows = items.length ? items.map((m, i) => m.side === 'note' ? `<div class="in hint" style="--d:${i}">${esc(m.en)}</div>`
    : m.side === 'you' ? `<div class="in" style="--d:${i};align-self:flex-end;max-width:80%;text-align:right"><div style="font-size:13px;color:#9a9aa3;line-height:1.4">${esc(m.en)}</div><div style="font-size:11px;color:#5c5c63;margin-top:2px">You</div></div>`
    : `<div class="in" style="--d:${i};max-width:88%"><div style="font-size:16px;color:#f4f4f6;line-height:1.4;letter-spacing:-.01em">${esc(m.en)}</div><div style="font-size:11.5px;color:#6e6e76;margin-top:3px;line-height:1.4">${esc(m.text)}</div></div>`).join('')
    : `<div class="in hint" style="--d:0">Open the chat. New messages show up here in English.</div>`;
  return { w: 560, r: 30, sh: .55, html: `
    <div class="ears" style="padding:0 14px"><span class="ear">${faceHtml(brokBot(), 22, 'sway')}Translating</span><span class="ear" style="font-size:11px;color:#c9c9d0">${dot('#2FD27A')}${esc(lang)} to English</span></div>
    <div class="body" style="padding:8px 18px 14px;display:flex;flex-direction:column;gap:12px">
      ${rows}
      <div class="in" style="--d:3;display:flex;align-items:center;gap:8px;margin-top:2px"><span class="hint" style="flex:1">Hold ⌥ and speak English, Brok types it in ${esc(typed)}</span><button class="btn" data-act="tr-off">Stop</button></div>
    </div>` };
}
window.mascot.onTranslate((t) => {
  const before = TR.items.length ? TR.items[TR.items.length - 1].id : '';
  TR = t || TR;
  const last = TR.items[TR.items.length - 1];
  if (TR.on && last && last.id !== before && last.side !== 'you') trUntil = Date.now() + 15000;
  if (!TR.on) trUntil = 0;
  render(); setTimeout(render, 15100);
});
const readyRows = (d) => D.ready.length ? `<div class="in" style="--d:${d};display:flex;flex-direction:column;gap:2px"><div class="cap">Ready for you</div>${D.ready.map((r) => `
  <button class="row" style="height:44px" data-act="ready" data-id="${esc(r.id)}">
    <span style="width:28px;height:28px;flex:none;border-radius:8px;background:#161618;display:flex;align-items:center;justify-content:center;position:relative">${faceHtml(botOf(r.botId), 18)}${r.read ? '' : '<span style="position:absolute;top:-2px;right:-2px;width:7px;height:7px;border-radius:50%;background:#2A8CFF;box-shadow:0 0 0 2px #000"></span>'}</span>
    <span class="rt"><b>${esc(r.title)}</b><span>${esc(r.botName)} · ${ago(r.at)}</span></span>
    <span style="flex:none;font-size:12px;font-weight:600;color:#c9c9d0">Open</span>
  </button>`).join('')}</div>` : '';
function planRow(d) {
  const p = D.plan || {};
  if (p.out) return `<div class="in" style="--d:${d};font-size:12px;color:#FFB224">Out of Claude usage for now. Bots wait until it resets.</div>`;
  if (!(p.percent >= 80)) return '';
  return `<div class="in" style="--d:${d};display:flex;align-items:center;gap:10px;font-size:12px;color:#FFB224"><span style="flex:1">Plan at ${p.percent}% used</span><span class="bar" style="width:72px;height:4px;background:#2a2418"><i style="width:${p.percent}%;background:#FFB224"></i></span></div>`;
}

function vClosed() {
  const w = D.working, p = pendingItems.length, fl = flash && Date.now() < flash.until;
  if (!w.length && !p && !fl) {
    const n = D.next;
    const right = unreadCount ? `<span class="ear" style="gap:6px;font-size:11px;color:#c9c9d0">${dot('#2A8CFF')}${unreadCount} new</span>`
      : n ? `<span class="ear num" style="gap:5px;font-size:11px;color:#c9c9d0">${faceHtml(botOf(n.botId), 14, 'sleep')}${esc(clock(n.at))}</span>` : '';
    if (TR.on) return { w: CAM + 2 * 100, h: 34, r: 14, html: `<div class="ears wide">${faceHtml(brokBot(), 21, 'ear hop')}<span class="ear" style="gap:6px;font-size:11px;color:#c9c9d0">${dot('#2FD27A')}Translating</span></div>` };
    const earR = unreadCount ? 19 + (String(unreadCount).length + 4) * 6.6 : n ? 56 : 0;
    return { w: Math.round(CAM + 2 * Math.max(44, earR + 12)), h: 34, r: 14, html: `<div class="ears wide">${faceHtml(brokBot(), 21, 'ear hop')}${right}</div>` };
  }
  const shown = w.length ? w.slice(0, 4) : p ? [botOf(pendingItems[0].botId)] : [brokBot()];
  const left = `<div class="ear stack">${shown.map((b) => faceHtml(b, 21, w.length ? 'bob' : 'sway')).join('')}</div>`;
  const right = p ? `<span class="ear" style="gap:6px;font-size:11px;color:#FFB224">${dot('#FFB224')}${p}</span>`
    : fl ? `<span class="ear" style="gap:6px;font-size:11px">${check('#2FD27A', '#000', 14)}<span style="color:#e9e9ee">${esc(flash.text)}</span></span>`
    : `<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0">${w.length}<svg width="13" height="13" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" stroke="#2a2a2e" stroke-width="2.5" fill="none"/><circle class="spin" cx="9" cy="9" r="7" stroke="#f4f4f6" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-dasharray="14 30"/></svg></span>`;
  const earL = 21 + (shown.length - 1) * 16, earR = fl ? 20 + flash.text.length * 7 : 40;
  return { w: CAM + 2 * (Math.max(earL, earR) + 16), h: 34, r: 14, html: `<div class="ears wide">${left}${right}</div>` };
}

function vAsk() {
  const i = 0, it = pendingItems[i]; curItem = it;
  const b = botOf(it.botId), more = pendingItems.length > 1 ? ` · 1 of ${pendingItems.length}` : '';
  return { w: 580, r: 32, sh: .55, html: `
    <div class="ears" style="padding:0 14px"><span class="ear">${faceHtml(b, 22, 'sway ringed')}${esc(it.botName)}</span><span class="ear" style="font-size:11px;color:#FFB224">${dot('#FFB224')}Needs you${more}</span></div>
    <div class="body" style="padding:10px 18px 16px">
      <div class="in" style="--d:0;font-size:16px;font-weight:600;letter-spacing:-.015em">${askTitle(it)}</div>
      ${it.summary ? `<div class="quote in" style="--d:1;margin-top:8px">${esc(it.summary)}</div>` : ''}
      <div class="in" style="--d:2;margin-top:10px;display:flex;align-items:center;gap:8px">${askButtons(it, i)}<span class="hint" style="margin-left:auto">${decisive(it) ? 'or click here and say yes or no' : ''}</span></div>
    </div>` };
}

function vDone() {
  const a = alertNow, b = a.botId ? botOf(a.botId) : brokBot();
  return { w: 470, r: 30, sh: .55, html: `
    <div class="ears" style="padding:0 14px">${faceHtml(b, 22, 'ear')}<span class="ear">${check('#2FD27A', '#000')}</span></div>
    <div class="body" style="padding:6px 16px 16px 18px;display:flex;align-items:center;gap:12px">
      <div class="in" style="--d:0;flex:1;min-width:0">
        <div style="font-size:15px;font-weight:600;letter-spacing:-.015em">${esc(a.title || a.botName)}</div>
        <div style="font-size:12px;color:#9a9aa3;margin-top:2px;line-height:1.4;max-height:34px;overflow:hidden">${esc(a.message)}</div>
      </div>
      <button class="btn pri in" style="--d:1" data-act="alert-open">Open</button>
      <button class="btn in" style="--d:2" data-act="alert-later">Later</button>
    </div>` };
}

function vTalk() {
  const polish = body.dataset.polish === '1', dictation = dictateMode;
  const finished = body.dataset.done === '1';
  const label = finished ? 'Done' : state === 'listening' ? (dictation ? (commandMode ? 'Command' : 'Dictating') : 'Listening') : state === 'thinking' ? (polish ? 'Polishing' : dictation ? 'Typing' : 'Thinking') : alerting ? 'Brok' : 'Brok';
  const hint = state === 'listening' ? (holdMode ? (dictation ? (D.language && !commandMode ? `Let go to type it in ${esc(D.language)}` : 'Let go to type it') : 'Let go when you are done') : 'Click to stop · Brok answers out loud')
    : state === 'speaking' && convo ? 'Just talk to cut in · click to end' : state === 'speaking' ? 'Click to stop' : '';
  const right = finished ? `<span class="ear">${check('#2FD27A', '#000', 16)}</span>` : state === 'thinking' ? `<svg class="ear" width="16" height="16" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" stroke="#2a2a2e" stroke-width="2.5" fill="none"/><circle class="spin" cx="9" cy="9" r="7" stroke="#ff7fbf" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-dasharray="14 30"/></svg>`
    : `<span class="eq ear"><span></span><span></span><span></span><span></span><span></span></span>`;
  return { w: dictation ? 560 : 680, r: 34, sh: .55, html: `
    <div class="ears" style="padding:0 16px"><span class="ear" style="color:#ff7fbf">${faceHtml(brokBot(), 22, 'talking')}${label}</span>${right}</div>
    <div class="body" style="padding:10px 22px 16px">
      <div class="words in" style="--d:0"></div>
      ${hint ? `<div class="hint in" style="--d:1;margin-top:10px">${hint}</div>` : ''}
    </div>` };
}

let sayKey = null;
function paintWords() {
  const box = content.querySelector('.words'); if (!box) return;
  const saying = state === 'speaking' && speakWords.length, heard = !saying && liveWords && liveWords.length;
  box.dataset.mode = saying ? 'say' : heard ? (state === 'listening' ? 'hear' : body.dataset.done === '1' ? 'done' : 'tidy') : state === 'thinking' && body.dataset.done !== '1' ? 'wait' : 'note';
  if (!saying && !heard) { sayKey = null; if (box.textContent !== statusText) box.textContent = statusText; return; }
  if (!box.firstElementChild || (saying && sayKey !== speakWords)) box.textContent = '';
  sayKey = saying ? speakWords : null;
  const list = saying ? speakWords : liveWords;
  list.forEach((word, i) => {
    let el = box.children[i];
    if (!el || (changedFrom && !changedFrom.has(normWords(word)))) {
      const made = document.createElement('span'); made.className = 'w new'; made.textContent = word;
      if (saying) made.style.animationDelay = Math.min(i * 22, 400) + 'ms';
      if (el) el.replaceWith(made); else box.append(made, ' ');
      el = made;
    } else if (el.textContent !== word) el.textContent = word;
    el.classList.toggle('soft', !saying && i >= softFrom);
    el.classList.toggle('ahead', !!saying && i > speakAt);
    el.classList.toggle('at', !!saying && i === speakAt);
  });
  while (box.children.length > list.length) box.lastElementChild.remove();
  const at = saying ? box.children[Math.max(0, speakAt)] : box.lastElementChild;
  const top = at.offsetTop - box.clientHeight + at.offsetHeight + (saying ? 28 : 0);
  box.scrollTop = top;
  box.classList.toggle('over', top > 2 && box.scrollHeight > box.clientHeight + 2);
}

function workRows(d) {
  if (!D.working.length) return '';
  return `<div class="in" style="--d:${d};display:flex;flex-direction:column;gap:2px"><div class="cap">Working</div>${D.working.map((w) => `
    <button class="row" style="height:48px" data-act="bot" data-id="${esc(w.id)}">
      ${faceHtml(w, 26, 'bob')}
      <span class="rt"><b>${esc(w.name)}</b><span class="shim">${esc(w.step)}</span></span>
      <span class="num" style="flex:none;font-size:11px;color:#8d8d96">${elapsed(w.startedAt)}</span>
    </button>`).join('')}</div>`;
}
function pendCard(d) {
  if (!pendingItems.length) return '';
  const it = pendingItems[0]; curItem = it;
  const more = pendingItems.length > 1 ? `<span style="color:#8d8d96;font-weight:500;letter-spacing:0;text-transform:none"> and ${pendingItems.length - 1} more</span>` : '';
  return `<div class="in" style="--d:${d}"><div class="cap" style="color:#FFB224">Needs you${more}</div>
    <div class="card">
      <div style="display:flex;align-items:center;gap:9px">${faceHtml(botOf(it.botId), 22, 'sway')}<span style="font-size:13px;font-weight:600">${askTitle(it)}</span></div>
      ${it.summary ? `<div style="font-size:12px;color:#b4b4bc;padding-left:31px;line-height:1.4;max-height:34px;overflow:hidden">${esc(it.summary)}</div>` : ''}
      <div style="display:flex;gap:6px;padding-left:31px;margin-top:4px">${askButtons(it, 0)}</div>
    </div></div>`;
}
function vOpen() {
  const busy = D.working.length || pendingItems.length;
  const head = `<div class="ears" style="padding:0 12px 0 16px"><span class="ear">${faceHtml(brokBot(), 20, 'hop')}Brok</span>
    <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3">${D.working.length ? `<span style="display:flex;align-items:center;gap:6px">${dot('#2FD27A')}${D.working.length} working</span>` : ''}
    <button class="icon" data-act="app" title="Open Brok"><svg width="12" height="12" viewBox="0 0 12 12"><path d="M4.5 2H10v5.5M10 2 3 9" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button></span></div>`;
  if (!busy) {
    const n = D.next;
    const sub = n ? `Nothing needs you. ${esc(botOf(n.botId).name)} runs next, ${esc(clock(n.at))}.` : 'Nothing needs you right now.';
    return { w: 540, r: 32, sh: .55, html: `${head}<div class="body" style="padding:12px 18px 18px;display:flex;flex-direction:column;gap:14px">
      <div><div class="in" style="--d:0;font-size:22px;font-weight:600;letter-spacing:-.02em">All <span class="sf" style="font-size:26px">quiet</span></div>
      <div class="in" style="--d:1;font-size:13px;color:#9a9aa3;margin-top:4px">${sub}</div></div>
      ${readyRows(2)}${planRow(3)}${talkbar(4)}</div>` };
  }
  return { w: 800, r: 32, sh: .55, html: `${head}<div class="body" style="padding:10px 16px 16px;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:18px">
    <div style="display:flex;flex-direction:column;gap:16px;min-width:0">${pendCard(0)}${workRows(1)}</div>
    <div style="display:flex;flex-direction:column;gap:14px;min-width:0">${readyRows(2) || `<div class="in" style="--d:2;font-size:13px;color:#8d8d96;padding-top:4px">Nothing new to read yet.</div>`}
      <div style="margin-top:auto;display:flex;flex-direction:column;gap:10px">${planRow(3)}${talkbar(4)}</div></div>
  </div>` };
}

function vBot() {
  const w = D.working.find((x) => x.id === botView), c = colorOf(w);
  const steps = w.steps.length ? w.steps : [w.step];
  return { w: 640, r: 32, sh: .55, html: `
    <div class="ears"><span class="ear" style="gap:8px"><button class="icon" data-act="back" title="Back"><svg width="12" height="12" viewBox="0 0 12 12"><path d="M7.5 2.5L4 6l3.5 3.5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button>${faceHtml(w, 20, 'bob')}${esc(w.name)}</span>
      <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3"><span class="num">${elapsed(w.startedAt)}</span><button class="btn stop" data-act="stop" data-id="${esc(w.id)}">Stop</button></span></div>
    <div class="body" style="padding:10px 20px 18px;display:flex;flex-direction:column;gap:12px">
      <div class="in" style="--d:0;font-size:24px;line-height:1.1;font-weight:600;letter-spacing:-.022em">${esc(w.name)} is <span class="sf" style="font-size:28px;color:${c}">${esc(w.word)}</span></div>
      <div class="in" style="--d:1;display:flex;flex-direction:column;gap:7px">${steps.map((s, i) => { const now = i === steps.length - 1; return `<div class="step ${now ? 'now' : 'done'}"><span class="sd" style="${now ? `background:${c}` : ''}">${now ? '' : '<svg width="9" height="9" viewBox="0 0 9 9"><path d="M1.5 4.8l2 2 4-5" stroke="#000" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>'}</span><span>${esc(s)}</span></div>`; }).join('')}</div>
      <div class="in" style="--d:2;display:flex;gap:8px;margin-top:4px"><button class="btn pri" data-act="chat" data-id="${esc(w.id)}">Open chat</button><button class="btn" data-act="watch" data-id="${esc(w.id)}">Watch its screen</button></div>
    </div>` };
}

function render() {
  const v = viewName();
  if (v !== 'ask' && v !== 'open') curItem = null;
  const o = { closed: vClosed, ask: vAsk, done: vDone, talk: vTalk, open: vOpen, bot: vBot, tr: vTr }[v]();
  body.dataset.view = v;
  body.dataset.pending = pendingItems.length ? '1' : '0';
  if (v !== lastView) {
    lastView = v; content.classList.add('fresh'); clearTimeout(freshTimer);
    freshTimer = setTimeout(() => content.classList.remove('fresh'), 800);
  }
  content.style.width = o.w + 'px';
  if (o.html !== lastHtml) {
    const spoken = v === 'talk' && content.querySelector('.words');
    lastHtml = o.html; content.innerHTML = o.html;
    if (spoken) { for (const w of spoken.children) w.classList.remove('new'); spoken.classList.remove('in'); content.querySelector('.words').replaceWith(spoken); }
  }
  if (v === 'talk') paintWords();
  const h = o.h || Math.ceil(content.scrollHeight);
  notch.style.width = o.w + 'px';
  notch.style.height = h + 'px';
  shell.style.setProperty('--r', (o.r || 12) + 'px');
  shell.style.setProperty('--sh', o.sh || 0);
}
setInterval(() => { if (lastView !== 'talk') render(); }, 1000);

async function post(method, payloadObj) {
  const r = await fetch(RPC(method), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payloadObj) });
  return r.json();
}

function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function cleanForSpeech(t) {
  return String(t || '')
    .replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_#>]/g, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{2300}-\u{23FF}]/gu, '')
    .replace(/^\s*[-•]\s*/gm, '').replace(/\s+/g, ' ').trim().slice(0, 800);
}

let overPanel = false;
document.addEventListener('mousemove', (e) => {
  const r = notch.getBoundingClientRect();
  const M = 4;
  const over = e.clientX >= r.left - M && e.clientX <= r.right + M && e.clientY <= r.bottom + M;
  const cx = r.left + r.width / 2, cy = r.top + 16;
  document.documentElement.style.setProperty('--ex', (Math.max(-1, Math.min(1, (e.clientX - cx) / 260)) * 2.2).toFixed(2) + 'px');
  document.documentElement.style.setProperty('--ey', (Math.max(-1, Math.min(1, (e.clientY - cy) / 200)) * 1.8).toFixed(2) + 'px');
  if (over && lastView === 'ask') attnUntil = Math.max(attnUntil, Date.now() + 4000);
  if (over && !hovering && !hoverTimer) hoverTimer = setTimeout(() => { hoverTimer = null; hovering = true; render(); }, 110);
  if (!over) { clearTimeout(hoverTimer); hoverTimer = null; if (hovering) { hovering = false; botView = null; render(); } }
  if (over !== overPanel) { overPanel = over; window.mascot.setInteractive(over); }
});
function startTalk() {
  holdMode = false;
  if (convo) return endConvo(true);
  if (speaking) return;
  if (state === 'listening') stopListening();
  else if (!busyRecording && !finishing) { convo = true; followUp = false; startListening(); }
}
notch.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) return act(el.dataset.act, el.dataset, e);
  if (lastView === 'bot' || lastView === 'done') return;
  startTalk();
});
const openApp = (t) => { window.mascot.openApp(t || null); hovering = false; botView = null; render(); };
async function act(a, d, e) {
  e.stopPropagation();
  const it = pendingItems[Number(d.i) || 0];
  if (a === 'talk') return startTalk();
  if (a === 'tr-on') { trUntil = Date.now() + 15000; return window.mascot.setTranslate(true); }
  if (a === 'tr-off') { trUntil = 0; return window.mascot.setTranslate(false); }
  if (a === 'bot') { botView = d.id; return render(); }
  if (a === 'back') { botView = null; return render(); }
  if (a === 'app') return openApp();
  if (a === 'chat') return openApp({ bot: d.id });
  if (a === 'watch') return openApp({ takeover: d.id });
  if (a === 'stop') { post('BotService/InterruptAgentRun', { agentId: d.id }).catch(() => {}); flash = { text: 'Stopped', until: Date.now() + 3000 }; botView = null; return render(); }
  if (a === 'allow' || a === 'deny') { const mem = it && it.kind === 'memory'; await resolveApproval(a === 'allow' ? 1 : 2, it); flash = { text: a === 'allow' ? (mem ? 'Kept' : 'Allowed') : (mem ? 'Discarded' : 'Denied'), until: Date.now() + 3500 }; return render(); }
  if (a === 'pend-open') { attnUntil = 0; return openApp(it ? { bot: it.botId } : null); }
  if (a === 'later') { attnUntil = 0; hushPop(); return render(); }
  if (a === 'ready') { fetch(`${BASE}/brok/inbox/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: d.id }) }).catch(() => {}); return openApp({ page: 'inbox', item: d.id }); }
  if (a === 'alert-open') { const b = alertNow && alertNow.botId; dismissAlert(); return openApp(b ? { bot: b } : null); }
  if (a === 'alert-later') return dismissAlert();
}

function endConvo(cut) {
  convo = false; followUp = false; awaitingReply = false; gotReply = false;
  clearTimeout(replyTimer);
  if (!cut) return;
  muted = true;
  speakQueue.length = 0;
  stopAudio();
  if (state === 'listening') { discardNext = true; stopListening(); }
  else if (!speaking) { setState('idle'); setStatus('Click to talk'); }
}

function maybeListenAgain() {
  if (!convo || !awaitingReply || !gotReply || speaking || busyRecording || replyStreaming || speakQueue.length || state === 'listening') return;
  awaitingReply = false; gotReply = false; clearTimeout(replyTimer);
  followUp = true;
  startListening();
}

function stopAudio() { if (curAudio) { try { curAudio.pause(); } catch {} curAudio.onended && curAudio.onended(); } }

async function startBargeWatch() {
  const token = {}; barge = token;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
    if (barge !== token) { stream.getTracks().forEach((t) => t.stop()); return; }
    const ctx = new AudioContext(), an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const data = new Float32Array(an.fftSize);
    let loudSince = 0, base = 0.02;
    const warmUntil = Date.now() + 500;
    const timer = setInterval(() => {
      an.getFloatTimeDomainData(data);
      let peak = 0; for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; }
      const now = Date.now(), limit = Math.max(0.03, base * 3);
      if (now < warmUntil) { base = Math.max(base, base * 0.7 + peak * 0.3); return; }
      if (peak > limit) { loudSince = loudSince || now; if (now - loudSince > 250) { window.mascot.log('barge in'); bargedIn = true; stopAudio(); } }
      else { loudSince = 0; base = base * 0.9 + peak * 0.1; }
    }, 40);
    token.stop = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
  } catch {}
}
function stopBargeWatch() { const b = barge; barge = null; if (b && b.stop) b.stop(); }

async function resolveApproval(resolution, item = curItem) {
  if (!decisive(item)) return;
  hushPop(item.id);
  const [route, payload] = item.kind === 'memory' ? ['memory', { id: item.id, keep: resolution === 1 }] : ['approve', { requestId: item.requestId, resolution }];
  try { await fetch(`${BASE}/brok/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }); } catch {}
  pendingItems = pendingItems.filter((p) => p.id !== item.id);
  seenPending.delete(item.id);
  attnUntil = 0;
  render();
  refreshPending();
}

function f32ToB64(samples) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
  return bufToB64(pcm.buffer);
}

// Live dictation: stream the transcript into the focused app and let it self-correct in place. We keep
// what we have already typed and, on each update, backspace only the changed tail and type the new one.
let liveTyped = '', liveTarget = null, liveTimer = null, usedLive = false, commandMode = false, lead = '', relaxed = false, target = 0, finishing = false, queuedStart = null;
const relax = (text) => String(text || '').replace(/\p{Lu}[\p{L}\p{N}'’]*/gu, w => /^\p{Lu}{2,}|\p{Ll}\p{Lu}/u.test(w) ? w : w.toLowerCase()).replace(/(^|[^.])\.$/, '$1');
const look = (t) => (dictateMode && !commandMode && relaxed ? relax(t) : t);
const normWords = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();
let spec = null, specTimer = null;
function speculate(text) {
  clearTimeout(specTimer);
  specTimer = setTimeout(() => {
    const t = cleanDictation(text).trim();
    if (!t || t.split(/\s+/).length <= 3 || (spec && spec.key === normWords(t))) return;
    spec = { key: normWords(t), p: window.mascot.polish(t).catch(() => null) };
  }, 350);
}
function polishFor(raw) {
  clearTimeout(specTimer);
  const s = spec; spec = null;
  if (s && s.key === normWords(raw)) return s.p;
  return window.mascot.polish(raw).catch(() => null);
}
function liveReset() { liveTyped = ''; liveTarget = null; usedLive = false; if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; } }
function cleanDictation(t) { return String(t || '').replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trimStart(); }
function liveInsert(target) { usedLive = true; liveTarget = lead + look(cleanDictation(target)); if (!liveTimer) liveTimer = setTimeout(liveFlush, 30); }
function liveFlush() {
  liveTimer = null;
  if (liveTarget === null) return;
  const target = liveTarget; liveTarget = null;
  if (target === liveTyped) return;
  let p = 0; const max = Math.min(liveTyped.length, target.length);
  while (p < max && liveTyped[p] === target[p]) p++;
  window.mascot.liveType(liveTyped.length - p, target.slice(p));
  liveTyped = target;
}

let spareToken = null;
function fetchToken() { return fetch(`${BASE}/brok/stt-token`).then((r) => r.json()).catch(() => ({})); }
function primeToken() { spareToken = { at: Date.now(), p: fetchToken() }; }
function takeToken() {
  const t = spareToken && Date.now() - spareToken.at < 8 * 60000 ? spareToken.p : fetchToken();
  primeToken();
  return t;
}
primeToken();
setInterval(primeToken, 8 * 60000);

async function startListening() {
  if (busyRecording || finishing) return;
  if (!dictateMode) hushPop();
  busyRecording = true; stopWanted = false;
  if (holdMode) { clearTimeout(holdSafety); holdSafety = setTimeout(endHold, 180_000); }
  if (dictateMode) { liveReset(); spec = null; }
  const cand = decisive(curItem) ? curItem : pendingItems.find((p) => p.kind === 'approval');
  pendingAnswer = !dictateMode && cand ? cand : null;
  setState('listening');
  setStatus(commandMode ? 'Say what to do…' : dictateMode ? 'Dictating…' : 'Listening…');
  const tokenP = takeToken();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { busyRecording = false; stopWanted = false; dictateMode = false; commandMode = false; setState('idle'); setStatus('Mic blocked in System Settings'); return; }

  const { token, keyterms } = await tokenP;
  if (token) streamer = startStream(stream, token, keyterms);
  else startBatch(stream);
  if (stopWanted) { stopWanted = false; stopListening(); }
}

function endHold() {
  clearTimeout(holdSafety);
  if (!busyRecording || !holdMode) return;
  if (streamer || (mediaRecorder && mediaRecorder.state === 'recording')) stopListening();
  else stopWanted = true;
}

function startStream(stream, token, keyterms = []) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(1024, 1, 1);
  const committed = [], queued = [];
  let socket = null, failed = false, settle = null, heard = false, lastVoiceAt = 0, lastWordsAt = 0, lastPartial = "";
  const startedAt = Date.now();
  const url = `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v3_live&audio_format=pcm_16000&commit_strategy=manual&language_code=en&token=${encodeURIComponent(token)}${keyterms.map((k) => `&keyterms=${encodeURIComponent(k)}`).join('')}`;
  const send = (samples, commit) => {
    const msg = JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: f32ToB64(samples), sample_rate: 16000, commit: !!commit });
    if (socket && socket.readyState === 1) socket.send(msg); else queued.push(msg);
  };
  proc.onaudioprocess = (e) => {
    if (failed) return;
    const buf = e.inputBuffer.getChannelData(0);
    send(new Float32Array(buf));
    let peak = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > peak) peak = a; }
    setAmp(Math.min(1, peak * 3.2));
    if (!holdMode) {
      const now = Date.now();
      if (peak > SPEECH_PEAK) { heard = true; lastVoiceAt = now; }
      else if (heard && now - Math.max(lastVoiceAt, lastWordsAt) > END_SILENCE_MS) stopListening();
      if (!heard && followUp && now - startedAt > 7000) { discardNext = true; endConvo(false); stopListening(); }
      if (now - startedAt > MAX_TURN_MS) stopListening();
    }
  };
  src.connect(proc); proc.connect(ctx.destination);
  socket = new WebSocket(url);
  socket.onopen = () => queued.splice(0).forEach((m) => socket.send(m));
  socket.onerror = () => { failed = true; settle && settle(); };
  socket.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { failed = true; return settle && settle(); }
    if (m.error || (m.message_type || '').endsWith('error')) { failed = true; return settle && settle(); }
    if (m.message_type === 'partial_transcript' && m.text) { if (m.text !== lastPartial) { lastPartial = m.text; lastWordsAt = Date.now(); heard = true; } body.dataset.live = '1'; setLiveStatus(look(committed.concat(m.text).join(' ')), m.text); if (dictateMode && !commandMode) { const all = committed.join(' ') + (committed.length ? ' ' : '') + m.text; liveInsert(all); speculate(all); } return; }
    if (m.message_type === 'committed_transcript') { if (m.text) committed.push(m.text); if (committed.length) setLiveStatus(look(committed.join(' '))); if (dictateMode && !commandMode) liveInsert(committed.join(' ')); settle && settle(); }
  };
  return {
    async finish() {
      proc.onaudioprocess = null;
      send(new Float32Array(1600), true);
      await new Promise((res) => { settle = res; setTimeout(res, 2500); });
      try { proc.disconnect(); src.disconnect(); ctx.close(); stream.getTracks().forEach((t) => t.stop()); socket.close(); } catch {}
      return failed ? null : committed.join(' ').replace(/\s+/g, ' ').trim();
    },
  };
}

function startBatch(stream) {
  const chunks = [];
  mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
  mediaRecorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  mediaRecorder.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: 'audio/webm' });
    busyRecording = false;
    if (blob.size < 1200) { setState('idle'); setStatus('Click to talk'); return; }
    setState('thinking'); setStatus(dictateMode ? 'Typing…' : 'Got it…');
    let said = '';
    try { const b64 = bufToB64(await blob.arrayBuffer()); const { text } = await post('AiService/TranscribeAudio', { audio: b64, mimeType: 'audio/webm', language: 'en' }); said = (text || '').trim(); } catch {}
    routeText(said);
  };
  mediaRecorder.start();
  if (!holdMode) watchSilence(stream);
}

function watchSilence(stream) {
  audioCtx = audioCtx || new AudioContext();
  const src = audioCtx.createMediaStreamSource(stream);
  const an = audioCtx.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  const data = new Uint8Array(an.fftSize);
  const startedAt = Date.now();
  let quietSince = 0, heard = false;
  const tick = () => {
    if (!busyRecording || !mediaRecorder || mediaRecorder.state !== 'recording') return;
    an.getByteTimeDomainData(data);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128));
    const now = Date.now();
    if (peak > 8) { heard = true; quietSince = 0; }
    else if (heard) { if (!quietSince) quietSince = now; if (now - quietSince > END_SILENCE_MS) return stopListening(); }
    if (!heard && followUp && now - startedAt > 7000) { discardNext = true; endConvo(false); return stopListening(); }
    if (now - startedAt > MAX_TURN_MS) return stopListening();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function stopListening() {
  if (streamer) {
    const s = streamer; streamer = null;
    setState('thinking'); setStatus(dictateMode ? 'Typing…' : 'Got it…');
    const text = await s.finish();
    busyRecording = false;
    routeText((text || '').trim());
  } else if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
  }
}

const NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f][^\p{L}\p{N}]*$/u;
function setLanguage(name) {
  if ((D.language || '') === (name || '')) return;
  D.language = name || '';
  window.mascot.setLanguage(D.language);
}
async function askedForLanguage(said) {
  const r = await fetch(`${BASE}/brok/dictation-language`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ said, translating: TR.on }), signal: AbortSignal.timeout(1500) }).then((x) => x.json()).catch(() => ({}));
  return r.switched ? r : null;
}
async function showLanguage(asked) {
  setLanguage(asked.language);
  if (asked.done && !asked.language && TR.on) window.mascot.setTranslate(false);
  liveWords = null;
  if (asked.done) body.dataset.done = '1';
  setState('thinking'); setStatus(asked.message);
  await new Promise((r) => setTimeout(r, asked.done ? 1600 : 2600));
  body.removeAttribute('data-done');
  setState('idle'); setStatus('');
}

async function finishDictation(said) {
  const into = target;
  const live = usedLive;
  if (live) liveFlush();
  const typed = liveTyped, pre = lead;
  const raw = live ? typed.slice(pre.length) : cleanDictation(said).trim();
  liveReset();
  if (!raw.trim()) { setState('idle'); setStatus(''); return; }
  const words = cleanDictation(said).trim() || raw;
  const asked = await askedForLanguage(words);
  if (asked) { clearTimeout(specTimer); spec = null; if (live) await window.mascot.replaceTyped(typed, '', into); return showLanguage(asked); }
  setState('thinking'); body.dataset.polish = '1'; setStatus('Polishing');
  const polished = await polishFor(words);
  body.removeAttribute('data-polish');
  const final = (polished ? polished.trim() : raw) + (NO_SPACES.test(polished || '') ? '' : ' ');
  const landed = live ? await window.mascot.replaceTyped(typed, pre + final, into) : window.mascot.insertText(pre + final) !== false;
  if (!landed) {
    liveWords = null; setStatus('You changed apps, so Brok copied it. Press ⌘V to paste');
    await new Promise((r) => setTimeout(r, 2600));
    setState('idle'); return setStatus('');
  }
  if (polished && polished.trim() !== raw.trim()) { body.dataset.done = '1'; showPolished(polished, raw); await new Promise((r) => setTimeout(r, 700)); body.removeAttribute('data-done'); }
  setState('idle'); setStatus('');
}

async function finishCommand(said) {
  if (!said) { setState('idle'); setStatus(''); return; }
  setState('thinking'); body.dataset.polish = '1'; setStatus('Working on it');
  const out = await window.mascot.command(said).catch(() => null);
  body.removeAttribute('data-polish');
  if (out) body.dataset.done = '1';
  liveWords = null;
  setStatus(out ? 'Done' : 'Could not do that');
  await new Promise((r) => setTimeout(r, out ? 700 : 1600));
  body.removeAttribute('data-done');
  setState('idle'); setStatus('');
}

const REFUSES = /\b(no|nope|nah|not|don'?t|deny|denied|stop|cancel|never|reject|hold on)\b/i;
const AGREES = /\b(yes|yeah|yep|yup|go ahead|allow|approve|approved|do it|confirm|please do|sounds good|affirmative)\b/i;
const MAYBE_AGREES = /\b(sure|okay|ok|fine)\b/i;
function answerIn(said) {
  const words = wordsOf(said).length, text = said.replace(/’/g, "'");
  if (words > 10) return 0;
  if (REFUSES.test(text)) return 2;
  return AGREES.test(text) || (words <= 3 && MAYBE_AGREES.test(text)) ? 1 : 0;
}
function routeText(said) {
  const wasDictation = dictateMode, wasCommand = commandMode;
  commandMode = false;
  const answerFor = pendingAnswer; pendingAnswer = null;
  dictateMode = false;
  if (wasDictation) {
    finishing = true;
    return (wasCommand ? finishCommand(said) : finishDictation(said)).finally(() => {
      finishing = false;
      const next = queuedStart; queuedStart = null;
      if (next) startDictation({ ...next, lead: '' });
    });
  }
  followUp = false;
  if (discardNext || !said || (convo && EXIT_PHRASE.test(said))) {
    discardNext = false;
    endConvo(false);
    setState('idle'); setStatus('Click to talk');
    return;
  }
  const answer = answerFor && answerIn(said);
  if (answer) return answerApproval(answerFor, answer, said);
  setStatus('“' + said + '”');
  post('BotService/SendUserMessage', { agentId: BROK, text: '[voice] ' + said, messageId: 'm_' + Date.now(), sentAtMs: Date.now() }).catch(() => {});
  if (convo) { awaitingReply = true; gotReply = false; clearTimeout(replyTimer); replyTimer = setTimeout(() => { if (awaitingReply) endConvo(false); }, 45000); }
  setState('thinking'); setStatus('Thinking…');
}

const lane = [];
let laneOn = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function laneReady(it) {
  if (busyRecording || state === 'listening') return false;
  return !it.polite || (!convo && !awaitingReply && state === 'idle' && !speakQueue.length);
}
function onLane(job, o = {}) {
  return new Promise((res) => {
    const it = { job, res, polite: !!o.polite, kind: o.kind || '' };
    if (o.first) lane.splice(lane.findIndex((x) => x.polite) < 0 ? lane.length : lane.findIndex((x) => x.polite), 0, it);
    else lane.push(it);
    runLane();
  });
}
async function runLane() {
  if (laneOn) return;
  laneOn = true;
  while (lane.length) {
    const it = lane.find(laneReady);
    if (!it) { await wait(250); continue; }
    lane.splice(lane.indexOf(it), 1);
    try { await it.job(); } catch {}
    it.res();
  }
  laneOn = false;
}

async function answerApproval(item, resolution, said) {
  setStatus('“' + said + '”');
  await resolveApproval(resolution, item);
  const mem = item.kind === 'memory';
  const line = resolution === 1 ? (mem ? 'Got it, I will remember that.' : 'Done, allowed.') : (mem ? 'Okay, I will not keep that.' : 'Okay, denied.');
  const audio = post('AiService/TextToSpeech', { text: line }).catch(() => ({}));
  await onLane(async () => {
    alerting = true; setState('speaking'); setStatus(line);
    try { const r = await audio; if (r.audio) await playAudio(r.audio, r.mimeType || 'audio/mpeg'); } catch {}
    alerting = false; setState('idle'); setStatus('');
  }, { first: true });
}

function sentenceEnd(text, from) {
  let end = from;
  const re = /[.!?…]["')\]]?\s/g;
  re.lastIndex = from;
  for (let m = re.exec(text); m; m = re.exec(text)) end = m.index + m[0].length;
  return end - from >= 20 ? end : from;
}

async function pollTranscript() {
  try {
    const j = await post('BotService/ListTranscriptEntries', { agentId: BROK, limit: 12 });
    const rows = (j.entries || []).map((e) => { try { return JSON.parse(atob(e.body)); } catch { return null; } }).filter(Boolean);
    rows.sort((a, b) => (a.seq || 0) - (b.seq || 0));
    if (!lastSeq && rows.length) lastSeq = rows[rows.length - 1].seq || 0;
    let streaming = false;
    for (const r of rows) {
      if ((r.seq || 0) <= lastSeq || r.kind !== 'message' || r.role !== 'assistant') continue;
      const text = r.content || '', done = spokenUpTo.get(r.id) || 0;
      if (r.isStreaming) streaming = true;
      if (muted) { spokenUpTo.set(r.id, text.length); continue; }
      const end = r.isStreaming ? sentenceEnd(text, done) : text.length;
      if (end > done && text.slice(done, end).trim()) { enqueueSpeak(text.slice(done, end)); if (awaitingReply) gotReply = true; }
      spokenUpTo.set(r.id, Math.max(done, end));
    }
    replyStreaming = streaming;
    if (!streaming) muted = false;
    if (!speaking && !busyRecording && speakQueue.length) drainSpeak();
    const open = rows.find((r) => r.isStreaming && (r.seq || 0) > lastSeq);
    lastSeq = open ? Math.max(lastSeq, (open.seq || 1) - 1) : Math.max(lastSeq, rows.length ? rows[rows.length - 1].seq || 0 : 0);
    if (spokenUpTo.size > 60) for (const k of [...spokenUpTo.keys()].slice(0, 30)) spokenUpTo.delete(k);
    maybeListenAgain();
  } catch {}
  setTimeout(pollTranscript, convo || speaking || state === 'thinking' ? 300 : 1200);
}

function enqueueSpeak(text) {
  const spoken = cleanForSpeech(text);
  if (!spoken) return;
  speakQueue.push({ spoken, audio: post('AiService/TextToSpeech', { text: spoken }).catch(() => ({})) });
  if (!speaking && !busyRecording) drainSpeak();
}

let drainQueued = false;
function drainSpeak() {
  if (speaking || drainQueued) return;
  drainQueued = true;
  onLane(() => { drainQueued = false; return drainBody(); }, { first: true });
}
async function drainBody() {
  if (speaking || !speakQueue.length) return;
  speaking = true;
  bargedIn = false;
  if (convo) startBargeWatch();
  while (speakQueue.length && !bargedIn) {
    const item = speakQueue.shift();
    setState('speaking');
    setStatus(item.spoken.length > 150 ? item.spoken.slice(0, 150) + '…' : item.spoken);
    const { audio, mimeType } = await item.audio;
    if (audio && !bargedIn) await playAudio(audio, mimeType || 'audio/mpeg');
  }
  speaking = false;
  stopBargeWatch();
  if (bargedIn && convo) {
    bargedIn = false; muted = true; speakQueue.length = 0; awaitingReply = false; gotReply = false;
    followUp = false;
    return startListening();
  }
  setState('idle');
  setStatus('Click to talk');
  maybeListenAgain();
}

let viz = null;
function ensureViz() {
  if (!viz) { const ctx = new AudioContext(); const analyser = ctx.createAnalyser(); analyser.fftSize = 256; viz = { ctx, analyser, data: new Uint8Array(analyser.frequencyBinCount) }; }
  return viz;
}
function setAmp(v) { document.documentElement.style.setProperty('--amp', (v || 0).toFixed(3)); }
function playAudio(b64, mime) {
  return new Promise((resolve) => {
    const a = new Audio(`data:${mime};base64,${b64}`);
    curAudio = a;
    let raf = 0, node = null, finished = false;
    const done = () => { if (finished) return; finished = true; if (curAudio === a) curAudio = null; cancelAnimationFrame(raf); setAmp(0); try { node && node.disconnect(); } catch {} resolve(); };
    a.onended = done; a.onerror = done;
    a.ontimeupdate = () => { if (!a.duration || !speakWords.length) return; const k = Math.min(speakWords.length - 1, Math.floor(a.currentTime / a.duration * speakWords.length)); if (k !== speakAt) { speakAt = k; if (lastView === 'talk') render(); } };
    try {
      const v = ensureViz();
      if (v.ctx.state !== 'running') v.ctx.resume().catch(() => {});
      if (v.ctx.state === 'running') {
        node = v.ctx.createMediaElementSource(a);
        node.connect(v.analyser); v.analyser.connect(v.ctx.destination);
        const tick = () => { v.analyser.getByteFrequencyData(v.data); let s = 0; for (let i = 0; i < v.data.length; i++) s += v.data[i]; setAmp(Math.min(1, (s / v.data.length) / 85)); raf = requestAnimationFrame(tick); };
        tick();
      }
    } catch {}
    a.play().catch(done);
  });
}

window.mascot.onPttToggle(() => {
  if (speaking) return;
  if (state === 'listening') stopListening();
  else if (!busyRecording) startListening();
});
window.mascot.onPttStart(() => { if (!speaking && !busyRecording && !finishing) { holdMode = true; startListening(); } });
window.mascot.onPttStop(endHold);
function startDictation(o) {
  if (speaking || busyRecording) return;
  if (finishing) { queuedStart = o; return; }
  dictateMode = true; commandMode = false; lead = o.lead || ''; relaxed = !!o.relaxed; target = o.target || 0; holdMode = true;
  startListening();
}
window.mascot.onDictateStart(startDictation);
window.mascot.onCommandStart(() => { if (!speaking && !busyRecording && !finishing) { dictateMode = true; commandMode = true; lead = ''; holdMode = true; startListening(); } });
window.mascot.onDictateStop(() => { queuedStart = null; endHold(); });
window.mascot.onDictateToggle(() => {
  if (speaking) return;
  if (state === 'listening') stopListening();
  else if (!busyRecording && !finishing) { dictateMode = true; commandMode = false; lead = ''; target = 0; holdMode = false; startListening(); }
});

let alertDone = null;
function dismissAlert() { stopAudio(); if (alertDone) alertDone(); }
async function showAlert(a) {
  alerting = true;
  alertNow = a;
  render();
  let cut = false;
  const over = new Promise((r) => { alertDone = () => { cut = true; r(); }; });
  const spoken = cleanForSpeech(`${a.botName} here. ${a.message}`).slice(0, 240);
  const run = (async () => {
    try { const { audio, mimeType } = await post('AiService/TextToSpeech', { text: spoken }); if (audio && !cut) await playAudio(audio, mimeType || 'audio/mpeg'); } catch {}
    if (!cut) await new Promise((r) => setTimeout(r, 4000));
  })();
  await Promise.race([run, over]);
  alertDone = null;
  alerting = false;
  alertNow = null;
  setState('idle');
  setStatus('');
}

async function pollAlerts() {
  try {
    const j = await fetch(`${BASE}/brok/alerts?after=${lastAlertTs}`).then((r) => r.json());
    const list = j.alerts || [];
    unreadCount = Number(j.unread) || 0;
    if (list.length) {
      lastAlertTs = Math.max(lastAlertTs, ...list.map((a) => a.ts));
      for (const a of list.slice(-3)) onLane(() => showAlert(a), { polite: true, kind: 'alert' });
      const extra = lane.filter((x) => x.kind === 'alert');
      for (const x of extra.slice(0, Math.max(0, extra.length - 3))) { lane.splice(lane.indexOf(x), 1); x.res(); }
    }
  } catch {}
  setTimeout(pollAlerts, 3000);
}

let popping = null;
function hushPop(id) {
  if (!popping || (id && popping !== id)) return;
  popping = null;
  stopAudio();
  attnUntil = 0; render();
}

function maybePop(item) {
  onLane(() => popNow(item), { polite: true, kind: 'pop' });
}
async function popNow(item) {
  if (!pendingItems.some((p) => p.id === item.id)) return;
  attnUntil = Date.now() + 9000;
  render();
  setTimeout(render, 9100);
  if (item.kind === 'memory') return;
  const line = item.kind === 'approval' ? `wants your OK to ${item.summary}`
    : item.kind === 'secret' ? `needs a secret. ${item.summary}`
    : item.kind === 'form' ? `needs some details. ${item.summary}`
    : `has a question. ${item.summary}`;
  const spoken = cleanForSpeech(`${item.botName} ${line}`).slice(0, 220);
  popping = item.id;
  try { const { audio, mimeType } = await post('AiService/TextToSpeech', { text: spoken }); if (audio && popping === item.id) await playAudio(audio, mimeType || 'audio/mpeg'); } catch {}
  if (popping === item.id) popping = null;
}

function takePending(list) {
  pendingItems = list;
  if (popping && !list.some((p) => p.id === popping)) hushPop();
  for (const it of list) if (!seenPending.has(it.id)) { seenPending.add(it.id); maybePop(it); }
  for (const id of [...seenPending]) if (!list.find((p) => p.id === id)) seenPending.delete(id);
}
async function refreshPending() {
  try {
    const j = await fetch(`${BASE}/brok/notch`).then((r) => r.json());
    setLanguage(j.language);
    D = j;
    if (j.main) BROK = j.main;
    unreadCount = Number(j.unread) || 0;
    takePending(j.pending || []);
  } catch {}
  render();
}
function pendingLoop() { refreshPending().finally(() => setTimeout(pendingLoop, 1500)); }

function loadFaces(tries = 0) {
  const s = document.createElement('script');
  s.src = `${BASE}/brok/faces.js`;
  s.onload = () => { lastHtml = ''; render(); };
  s.onerror = () => { s.remove(); if (tries < 60) setTimeout(() => loadFaces(tries + 1), 3000); };
  document.head.appendChild(s);
}

loadFaces();
setState('idle');
setStatus('');
pollTranscript();
pollAlerts();
pendingLoop();
window.mascot.onTopOffset((px) => document.documentElement.style.setProperty('--top-offset', `${px}px`));
