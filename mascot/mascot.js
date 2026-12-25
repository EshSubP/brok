const BASE = 'http://127.0.0.1:8799';
let BROK = '';
const RPC = (m) => `${BASE}/rpc/${m}`;

const body = document.body;
const notch = document.getElementById('notch');
const shell = document.getElementById('shell');
const content = document.getElementById('content');

let state = 'idle';
let hovering = false, tourUntil = 0, tourTimer = 0;
let lastSeq = 0;
const SPEECH_PEAK = 0.012, END_SILENCE_MS = 2000, QUICK_END_MS = 750, MAX_TURN_MS = 120_000, NOTHING_HEARD_MS = 8000, HELD_LONG_MS = 2500, FAULT_MS = 9000;
const TRAILING = /\b(and|or|but|so|then|because|um|uh|er|like|to|the|a|an|of|with|for|my|your|is|it's)[.?!]?$/i;
const finishedSentence = (words) => { const t = words.join(' ').trim(); return t.split(/\s+/).length >= 3 && /[.?!]$/.test(t) && !TRAILING.test(t); };
let convo = false, followUp = false, discardNext = false, awaitingReply = false, gotReply = false, replyStreaming = false;
let curAudio = null, barge = null, bargedIn = false, replyTimer = null, muted = false;
const spokenUpTo = new Map();
const EXIT_PHRASE = /^(that'?s all|that is all|that'?s it|bye|goodbye|bye bye|stop|i'?m done|we'?re done|nothing else|no thanks|thanks,? that'?s (all|it))[.!? ]*$/i;
let busyRecording = false;
let mediaRecorder = null;
let audioCtx = null;

let soundsOn = true, cueCtx = null, lastCue = {};
window.mascot.onSounds((on) => { soundsOn = on; });
const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);
const CUES = {
  listen: [[79, 0, .07], [86, .075, .11]],
  needs: [[88, 0, .06], [88, .13, .09]],
  done: [[84, 0, .09], [88, .09, .09], [91, .18, .22]],
  start: [[67, 0, .1], [74, .1, .16]],
  card: [[93, 0, .08]],
};
function cue(name) {
  const notes = CUES[name];
  if (!soundsOn || !notes || (window.meetKit.isLive() && name !== 'listen') || state === 'listening' || dictateMode || Date.now() - (lastCue[name] || 0) < 1500) return;
  lastCue[name] = Date.now();
  try {
    cueCtx = cueCtx || new AudioContext();
    window.BrokEars?.aim(cueCtx);
    const t0 = cueCtx.currentTime + 0.02, out = cueCtx.createGain();
    out.gain.value = 0.05;
    out.connect(cueCtx.destination);
    for (const [midi, at, len] of notes) {
      for (const [type, mult, level] of [['sine', 1, 1], ['triangle', 2, 0.18]]) {
        const o = cueCtx.createOscillator(), g = cueCtx.createGain(), t = t0 + at;
        o.type = type; o.frequency.value = NOTE(midi) * mult;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(level, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.12);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.15);
      }
    }
  } catch {}
}
window.mascot.onCue(cue);
window.mascot.onTour?.((on) => {
  clearTimeout(tourTimer);
  tourUntil = on ? Date.now() + 12000 : 0;
  document.body.dataset.tour = on ? '1' : '0';
  if (on) tourTimer = setTimeout(() => { tourUntil = 0; document.body.dataset.tour = '0'; render(); }, 12050);
  render();
});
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
let nudgeShow = null, weekOpen = false, WK = null, daySum = null, daySumFor = '', dayEndClosed = '';
const nudgeSeen = new Set();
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
const CARD_ICON = '<svg class="cardicon" width="16" height="14" viewBox="0 0 16 14" aria-label="A card from Brok"><rect x="1" y="1" width="14" height="12" rx="3.2" fill="#ff7fbf"/><path d="M4.2 5.2h7.6M4.2 8.6h4.6" stroke="#1a0610" stroke-width="1.5" stroke-linecap="round"/></svg>';
const cardEar = () => `<span class="ear" style="gap:6px">${CARD_ICON}</span>`;
const dot = (c) => `<span class="dot" style="--c:${c}"><i></i><i></i></span>`;
const check = (bg, fg, s = 18) => `<span style="width:${s}px;height:${s}px;border-radius:50%;background:${bg};display:flex;align-items:center;justify-content:center;flex:none"><svg width="10" height="10" viewBox="0 0 13 13"><path d="M2 7l3 3 6-7" stroke="${fg}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
const elapsed = (from) => { const s = Math.max(0, Math.round((Date.now() - from) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`; };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? 'yesterday' : `${Math.round(m / 1440)} days ago`; };
const clock = (t) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };

let thinkingSince = 0;
function setState(s) { if (s === 'thinking' && state !== 'thinking') thinkingSince = Date.now(); if ((s === 'thinking' || s === 'listening') && s !== state && !dictateMode) warmSpeech(); if ((s === 'listening') !== (state === 'listening')) window.mascot.setPointing(s === 'listening' && !dictateMode); state = s; body.dataset.state = s; if (s !== 'listening' && s !== 'speaking') setAmp(0); render(); }
const wordsOf = (t) => String(t || '').trim().split(/\s+/).filter(Boolean);
function setStatus(t) { statusText = t || ''; if (state !== 'thinking') liveWords = null; if (state === 'speaking') { speakWords = statusText.split(/\s+/).filter(Boolean); speakAt = -1; } render(); }
function setLiveStatus(text, partial = '') { liveWords = wordsOf(text); softFrom = liveWords.length - wordsOf(partial).length; changedFrom = null; render(); }
function showPolished(text, raw) { liveWords = wordsOf(text); softFrom = liveWords.length; changedFrom = new Set(wordsOf(normWords(raw))); render(); changedFrom = null; }
function refreshExpand() { render(); }
function renderPeek() { render(); }

let askedLater = false;
const macWaiting = () => !!(D.mac && D.mac.waiting && pendingItems.length && !askedLater);
let glowWas = false;
const macWorking = () => !!D.mac && (state === 'idle' || (state === 'thinking' && !finishing && !busyRecording));
const brokBusy = () => D.working.some((w) => w.id === (D.main || BROK));

function viewName() {
  if (pickHint) return 'closed';
  if (alertNow) return 'done';
  if (macWorking()) return macWaiting() ? 'ask' : hovering ? 'mac' : 'closed';
  if (state === 'listening' || state === 'speaking' || state === 'thinking') return 'talk';
  if (Date.now() < attnUntil && pendingItems.length) return 'ask';
  const meeting = !dictateMode && !(hovering && pendingItems.length) && window.meetKit.view(hovering, lastView);
  if (meeting) return meeting;
  if (nudgeShow && !dictateMode && !window.meetKit.isLive() && (Date.now() < nudgeShow.until || (hovering && lastView === 'nudge'))) return 'nudge';
  if (!hovering && Date.now() < tourUntil) return 'open';
  if (hovering && weekOpen && WK) return 'week';
  if (hovering && pendingItems.length) return 'open';
  if (hovering && D.day && D.day.summaryReady && dayEndClosed !== D.day.date && daySum) return 'dayEnd';
  if (hovering && window.stage.showing()) return 'card';
  if (TR.on && (hovering || Date.now() < trUntil)) return 'tr';
  if (hovering) return botView && D.working.some((w) => w.id === botView) ? 'bot' : 'open';
  return 'closed';
}

const TITLE = { approval: ['wants your', 'OK'], memory: ['wants to', 'remember this'], question: ['has a', 'question'], form: ['needs some', 'details'], secret: ['needs a', 'secret'], app: ['would like', 'an app'] };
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

const spinner = (s = 13) => `<svg width="${s}" height="${s}" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" stroke="#2a2a2e" stroke-width="2.5" fill="none"/><circle class="spin" cx="9" cy="9" r="7" stroke="#ff7fbf" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-dasharray="14 30"/></svg>`;
const MAC_EAR = 186;
function vMacLine() {
  const m = D.mac, p = pendingItems.length;
  const right = p ? `<span class="ear" style="gap:6px;font-size:11px;color:#FFB224">${dot('#FFB224')}Needs you</span>` : `<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0">${elapsed(m.startedAt)}${spinner()}</span>`;
  return { w: CAM + 2 * MAC_EAR, h: 34, r: 14, html: `<div class="ears wide"><span class="ear" style="font-size:11px">${faceHtml(brokBot(), 21, 'bob')}<span class="doing">${esc(m.doing)}</span></span>${right}</div>` };
}
function vMac() {
  const m = D.mac, steps = m.steps.length ? m.steps : [m.doing];
  return { w: 560, r: 32, sh: .55, html: `
    <div class="ears" style="padding:0 12px 0 16px"><span class="ear">${faceHtml(brokBot(), 20, 'bob')}Brok</span><span class="ear num" style="font-weight:500;color:#9a9aa3">${elapsed(m.startedAt)}</span></div>
    <div class="body" style="padding:10px 20px 18px;display:flex;flex-direction:column;gap:12px">
      <div class="in" style="--d:0;font-size:22px;line-height:1.1;font-weight:600;letter-spacing:-.02em">Using your <span class="sf" style="font-size:26px;color:#ff7fbf">Mac</span></div>
      <div class="in goal" style="--d:1">${esc(m.goal)}</div>
      <div class="in" style="--d:2;display:flex;flex-direction:column;gap:7px">${steps.map((s, i) => stepRow(s, i === steps.length - 1, '#ff7fbf')).join('')}</div>
      <div class="in" style="--d:3;display:flex;align-items:center;gap:10px;margin-top:2px"><button class="btn pri" data-act="mac-stop">Stop</button><span class="hint">Press Esc twice to stop, or click here to tell Brok something</span></div>
    </div>` };
}
const stepRow = (s, now, c) => `<div class="step ${now ? 'now' : 'done'}"><span class="sd" style="${now ? `background:${c}` : ''}">${now ? '' : '<svg width="9" height="9" viewBox="0 0 9 9"><path d="M1.5 4.8l2 2 4-5" stroke="#000" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>'}</span><span>${esc(s)}</span></div>`;

let pickHint = false;
window.mascot.onPickHint?.((on) => { pickHint = !!on; render(); });
function vClosed() {
  if (pickHint) return { w: CAM + 2 * 150, h: 34, r: 14, html: `<div class="ears wide">${faceHtml(brokBot(), 21, 'ear hop')}<span class="ear" style="gap:6px;font-size:11px;color:#c9c9d0">${dot('#FF4FA3')}Point, then tap Control</span></div>` };
  if (D.mac) return vMacLine();
  if (window.meetKit.line() && !(flash && Date.now() < flash.until)) return window.meetKit.closed(CAM, pendingItems.length ? `<span class="ear" style="gap:6px;font-size:11px;color:#FFB224">${dot('#FFB224')}Needs you</span>` : '');
  const w = D.working, p = pendingItems.length, fl = flash && Date.now() < flash.until;
  if (!w.length && !p && !fl) {
    const n = D.next;
    const de = window.dayKit.ear(D.day);
    const soon = D.day?.soon, mins = soon ? Math.max(1, Math.round((soon.start - Date.now()) / 60000)) : 0;
    if (soon && soon.start > Date.now()) {
      const t = `${soon.title.length > 22 ? soon.title.slice(0, 21).trimEnd() + '…' : soon.title} in ${mins} min`;
      return { w: Math.round(CAM + 2 * Math.max(44, 30 + t.length * 6.4)), h: 34, r: 14, html: `<div class="ears wide">${faceHtml(brokBot(), 21, 'ear hop')}<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0" title="${esc(soon.title)}">${dot(mins <= 2 ? '#FFB224' : '#B26BFF')}${esc(t)}</span></div>` };
    }
    const right = window.stage.hasCard() ? cardEar() : unreadCount ? `<span class="ear" style="gap:6px;font-size:11px;color:#c9c9d0">${dot('#2A8CFF')}${unreadCount} new</span>`
      : de ? de.html : n ? `<span class="ear num" style="gap:5px;font-size:11px;color:#c9c9d0">${faceHtml(botOf(n.botId), 14, 'sleep')}${esc(clock(n.at))}</span>` : '';
    if (TR.on) return { w: CAM + 2 * 100, h: 34, r: 14, html: `<div class="ears wide">${faceHtml(brokBot(), 21, 'ear hop')}<span class="ear" style="gap:6px;font-size:11px;color:#c9c9d0">${dot('#2FD27A')}Translating</span></div>` };
    const earR = window.stage.hasCard() ? 22 : unreadCount ? 19 + (String(unreadCount).length + 4) * 6.6 : de ? de.w : n ? 56 : 0;
    return { w: Math.round(CAM + 2 * Math.max(44, earR + 12)), h: 34, r: 14, html: `<div class="ears wide">${faceHtml(brokBot(), 21, 'ear hop')}${right}</div>` };
  }
  const shown = w.length ? w.slice(0, 4) : p ? [botOf(pendingItems[0].botId)] : [brokBot()];
  const left = `<div class="ear stack">${shown.map((b) => faceHtml(b, 21, w.length ? 'bob' : 'sway')).join('')}</div>`;
  const right = p ? `<span class="ear" style="gap:6px;font-size:11px;color:#FFB224">${dot('#FFB224')}${p}</span>`
    : fl ? `<span class="ear" style="gap:6px;font-size:11px">${check('#2FD27A', '#000', 14)}<span style="color:#e9e9ee">${esc(flash.text)}</span></span>`
    : window.stage.hasCard() ? cardEar()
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
    <div class="ears" style="padding:0 14px">${faceHtml(b, 22, 'ear')}<span class="ear">${a.fault ? dot('#FFB224') : check('#2FD27A', '#000')}</span></div>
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
    : state === 'speaking' && barge?.stop ? `Just talk to cut in · click to ${convo ? 'end' : 'stop'}` : state === 'speaking' ? 'Click to stop' : '';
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

function workRows(d, list = D.working) {
  if (!list.length) return '';
  return `<div class="in" style="--d:${d};display:flex;flex-direction:column;gap:2px"><div class="cap">${list === D.working ? 'Working' : 'Also working'}</div>${list.map((w) => `
    <button class="row" style="height:48px" data-act="bot" data-id="${esc(w.id)}">
      ${faceHtml(w, 26, 'bob')}
      <span class="rt"><b>${esc(w.name)}</b><span class="shim">${esc(w.step)}</span></span>
      <span class="num" style="flex:none;font-size:11px;color:#8d8d96">${elapsed(w.startedAt)}</span>
    </button>`).join('')}</div>`;
}
const workFace = (w) => (size, cls) => faceHtml(w, size, cls);
const matesOf = (w) => { const named = (b) => (new RegExp(`\\b${b.name.replace(/[^\w ]/g, '.')}\\b`, 'i').test(w.step) ? 0 : 1); return D.bots.filter((b) => b.id !== w.id).sort((a, b) => named(a) - named(b)).slice(0, 3).map(workFace); };
function workHero(d) {
  const [first, ...rest] = D.working;
  return window.workKit.hero(first, { d, colour: colorOf(first), face: workFace(first), mates: matesOf(first), elapsed: elapsed(first.startedAt), done: rest.length ? 0 : 2 }) + workRows(d + 1, rest);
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
let cardW = 520;
function vCard() {
  return { w: cardW, r: 32, sh: .55, html: `
    <div class="ears" style="padding:0 12px 0 16px"><span class="ear">${faceHtml(brokBot(), 20, 'hop')}Brok</span>
      <button class="icon" data-card="close" title="Close" aria-label="Close card"><svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></div>
    <div class="body in" style="--d:0;padding:6px 20px 16px">${window.stage.cardHtml()}</div>` };
}

const cardButton = () => { const t = window.stage.parked(); return t ? `<button class="icon cardbtn" data-act="card-open" title="${esc(t)}" aria-label="Open card: ${esc(t)}"><svg width="13" height="11" viewBox="0 0 13 11"><rect x=".8" y=".8" width="11.4" height="9.4" rx="2.6" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M3.6 4.1h5.8M3.6 6.9h3.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg><i></i></button>` : ''; };

const quietNote = (d) => `<div class="in" style="--d:${d};font-size:13px;color:#8d8d96;padding-top:4px">Nothing new to read yet.</div>`;
const twoCols = (left, right, foot) => `<div class="body" style="padding:8px 18px 18px;display:flex;flex-direction:column;gap:16px">
    <div style="display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:24px">
      <div style="display:flex;flex-direction:column;gap:14px;min-width:0">${left}</div>
      <div style="display:flex;flex-direction:column;gap:14px;min-width:0">${right}${planRow(3)}</div>
    </div>${foot}</div>`;

function vOpen() {
  const busy = D.working.length || pendingItems.length;
  const head = `<div class="ears" style="padding:0 12px 0 16px"><span class="ear">${faceHtml(brokBot(), 20, 'hop')}Brok</span>
    <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3">${D.working.length ? `<span style="display:flex;align-items:center;gap:6px">${dot('#2FD27A')}${D.working.length} working</span>` : ''}
    ${cardButton()}<button class="icon" data-act="app" title="Open Brok"><svg width="12" height="12" viewBox="0 0 12 12"><path d="M4.5 2H10v5.5M10 2 3 9" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button></span></div>`;
  if (!busy && window.dayKit.has(D.day)) {
    return { w: 860, r: 32, sh: .55, html: `${head}${twoCols(window.dayKit.glance(D.day, 0), readyRows(2) || quietNote(2), talkbar(6))}` };
  }
  if (!busy) {
    const n = D.next;
    const sub = n ? `Nothing needs you. ${esc(botOf(n.botId).name)} runs next, ${esc(clock(n.at))}.` : 'Nothing needs you right now.';
    const title = `<div><div class="in" style="--d:0;font-size:22px;font-weight:600;letter-spacing:-.02em">All <span class="sf" style="font-size:26px">quiet</span></div>
      <div class="in" style="--d:1;font-size:13px;color:#9a9aa3;margin-top:4px">${sub}</div></div>`;
    if (D.ready.length) return { w: 760, r: 32, sh: .55, html: `${head}${twoCols(title, readyRows(2), talkbar(4))}` };
    return { w: 540, r: 32, sh: .55, html: `${head}<div class="body" style="padding:12px 18px 18px;display:flex;flex-direction:column;gap:14px">
      ${title}${planRow(3)}${talkbar(4)}</div>` };
  }
  return { w: 800, r: 32, sh: .55, html: `${head}<div class="body" style="padding:10px 16px 16px;display:flex;flex-direction:column;gap:16px"><div style="display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:24px">
    <div style="display:flex;flex-direction:column;gap:16px;min-width:0">${pendingItems.length ? pendCard(0) + workRows(1) : workHero(0)}</div>
    <div style="display:flex;flex-direction:column;gap:14px;min-width:0">${readyRows(2) || `<div class="in" style="--d:2;font-size:13px;color:#8d8d96;padding-top:4px">Nothing new to read yet.</div>`}${planRow(3)}</div></div>
    ${talkbar(4)}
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
      <div class="in" style="--d:1">${window.workKit.scene(w.kind, workFace(w), c, matesOf(w))}</div>
      <div class="in" style="--d:1;display:flex;flex-direction:column;gap:7px">${steps.map((s, i) => stepRow(s, i === steps.length - 1, c)).join('')}</div>
      <div class="in" style="--d:2;display:flex;gap:8px;margin-top:4px"><button class="btn pri" data-act="chat" data-id="${esc(w.id)}">Open chat</button><button class="btn" data-act="watch" data-id="${esc(w.id)}">Watch its screen</button></div>
    </div>` };
}

let panelKey = '';
function sharePanel(w, h) {
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-offset')) || 0;
  const r = { x: Math.round((innerWidth - w) / 2), y: top, width: w, height: h }, key = JSON.stringify(r);
  if (key !== panelKey) { panelKey = key; window.mascot.setPanel(r); }
}

function render() {
  const v = viewName();
  if (v !== 'ask' && v !== 'open') curItem = null;
  const o = { closed: vClosed, ask: vAsk, done: vDone, talk: vTalk, open: vOpen, bot: vBot, tr: vTr, mac: vMac, card: vCard, meet: () => window.meetKit.live(), meetAsk: () => window.meetKit.ask(faceHtml(brokBot(), 34, 'hop')), meetDone: () => window.meetKit.done(faceHtml(brokBot(), 34, 'hop')), nudge: () => window.dayKit.nudge(nudgeShow.n), week: () => window.dayKit.week(WK), dayEnd: () => window.dayKit.summary(D.day, daySum, new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })) }[v]();
  body.dataset.view = v;
  body.dataset.pending = pendingItems.length ? '1' : '0';
  if (v !== lastView) {
    lastView = v; content.classList.add('fresh'); clearTimeout(freshTimer);
    freshTimer = setTimeout(() => content.classList.remove('fresh'), 800);
  }
  content.style.width = o.w + 'px';
  const before = lastHtml;
  if (o.html !== lastHtml) {
    const spoken = v === 'talk' && content.querySelector('.words');
    lastHtml = o.html; content.innerHTML = o.html;
    if (spoken) { for (const w of spoken.children) w.classList.remove('new'); spoken.classList.remove('in'); content.querySelector('.words').replaceWith(spoken); }
  }
  if (o.html !== before) window.workKit.settle(content, content.classList.contains('fresh'));
  if (v === 'talk') paintWords();
  window.meetKit.fill(content);
  const h = o.h || Math.ceil(content.scrollHeight);
  notch.style.width = o.w + 'px';
  notch.style.height = h + 'px';
  sharePanel(o.w, h);
  shell.style.setProperty('--r', (o.r || 12) + 'px');
  shell.style.setProperty('--sh', o.sh || 0);
  liven(v);
}
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let mood = '';
function perk(cls, ms) {
  if (calm.matches || body.classList.contains(cls)) return;
  body.classList.add(cls);
  setTimeout(() => body.classList.remove(cls), ms);
}
function liven(v) {
  const now = [v, D.working.map((w) => w.id), pendingItems.length, unreadCount, window.stage.hasCard()].join('|');
  if (now === mood) return;
  mood = now; perk('lively', 1700); perk('blink', 260);
}
window.stage.onChange = () => render();
window.dayKit.face = (s) => faceHtml(brokBot(), s, '');
window.stage.onTalk = () => { hovering = false; window.stage.fold(); render(); startTalk(); };
setInterval(() => { if (lastView !== 'talk') render(); }, 1000);
(function blinkLater() { setTimeout(() => { perk('blink', 260); blinkLater(); }, 24000 + Math.random() * 16000); })();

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
function cleanForSpeech(t, most = 800) {
  return String(t || '')
    .replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_#>]/g, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{2300}-\u{23FF}]/gu, '')
    .replace(/^\s*[-•]\s*/gm, '').replace(/\s+/g, ' ').trim().slice(0, most);
}


let overPanel = false, gaze = '';
const REACH = 120, unit = (d, span) => Math.max(-1, Math.min(1, d / span));
function lookAt(x, y, r) {
  const near = !calm.matches && x >= r.left - REACH && x <= r.right + REACH && y <= r.bottom + REACH;
  const g = near ? [unit(x - r.left - r.width / 2, 260) * 2.2, unit(y - r.top - 16, 200) * 1.8].map((n) => n.toFixed(1) + 'px') : ['0px', '0px'];
  if (g.join() === gaze) return;
  gaze = g.join();
  notch.style.setProperty('--ex', g[0]);
  notch.style.setProperty('--ey', g[1]);
}
document.addEventListener('mousemove', (e) => {
  const r = notch.getBoundingClientRect();
  const M = 4;
  const menu = window.CtxMenu?.rect(), near = !!menu && e.clientX >= menu.left - 28 && e.clientX <= menu.right + 28 && e.clientY >= menu.top - 40 && e.clientY <= menu.bottom + 28;
  const over = near || (e.clientX >= r.left - M && e.clientX <= r.right + M && e.clientY <= r.bottom + M);
  if (menu && !over) window.CtxMenu.close();
  lookAt(e.clientX, e.clientY, r);
  if (over && lastView === 'ask') attnUntil = Math.max(attnUntil, Date.now() + 4000);
  if (over && !hovering && !hoverTimer) hoverTimer = setTimeout(() => { hoverTimer = null; hovering = true; render(); }, 110);
  if (!over) { clearTimeout(hoverTimer); hoverTimer = null; if (hovering) { hovering = false; botView = null; weekOpen = false; cardW = 520; window.stage.fold(); render(); } }
  const live = over;
  if (live !== overPanel) { overPanel = live; window.mascot.setInteractive(live); }
});
function stopMac() { macStopped = true; fetch(`${BASE}/brok/mac/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {}); D.mac = null; flash = { text: 'Stopped', until: Date.now() + 3000 }; render(); }
function startTalk() {
  if (readingOut) return stopReadingOut();
  holdMode = false;
  if (convo) return endConvo(true);
  if (speaking || state === 'speaking') return void hush();
  if (state === 'listening') stopListening();
  else if (!busyRecording && !finishing) { convo = true; followUp = false; cue('listen'); setTimeout(() => { if (convo) startListening(); }, 120); }
}
let pressStopped = false;
notch.addEventListener('pointerdown', (e) => {
  pressStopped = false;
  if (e.button || e.ctrlKey || !(state === 'speaking' || (lastView === 'done' && curAudio)) || e.target.closest('[data-act]')) return;
  pressStopped = true;
  if (lastView === 'done') stopAudio(); else startTalk();
});
notch.addEventListener('click', (e) => {
  if (pressStopped) { pressStopped = false; return; }
  const el = e.target.closest('[data-act]');
  if (el) return act(el.dataset.act, el.dataset, e);
  if (['bot', 'done', 'card', 'meetAsk', 'meetDone'].includes(lastView)) return;
  if (window.meetKit.isLive() && !D.mac && ['closed', 'meet'].includes(lastView)) return openApp({ page: 'meeting' });
  startTalk();
});
const inboxSend = (route, body) => fetch(`${BASE}/brok/inbox/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
const say3 = (text) => { flash = { text, until: Date.now() + 3000 }; render(); };
function notchMenu(t) {
  const el = t.closest('[data-act]'), id = el?.dataset.id, job = D.working.find((w) => w.id === id) || (lastView === 'bot' && D.working.find((w) => w.id === botView)), item = el?.dataset.act === 'ready' && D.ready.find((r) => r.id === id);
  if (job) return { title: `${job.name} is ${job.word}`, items: [
    lastView === 'bot' ? null : { label: 'See every step', icon: 'search', run: () => { botView = job.id; render(); } },
    { label: 'Watch its screen', icon: 'screen', run: () => openApp({ takeover: job.id }) },
    { label: job.id === D.main ? 'Tell it something' : 'Open the chat', icon: job.id === D.main ? 'mic' : 'chat', run: () => (job.id === D.main ? startTalk() : openApp({ bot: job.id })) },
    { label: 'Stop the job', icon: 'stop', risky: true, run: () => act('stop', { id: job.id }) },
  ] };
  if (item) return { title: item.title, items: [
    { label: 'Open', icon: 'open', run: () => act('ready', { id }) },
    { label: `Open ${item.botName}’s chat`, icon: 'chat', run: () => openApp({ bot: item.botId }) },
    { label: 'More like this', icon: 'thumb', run: async () => { await inboxSend('feedback', { id, verdict: 'more' }); say3('More like this'); } },
    { label: 'Mark as read', icon: 'tick', run: async () => { await inboxSend('read', { id }); say3('Marked as read'); } },
  ] };
  if (lastView === 'talk' || lastView === 'ask') return null;
  return { title: 'Brok', items: [
    { label: 'Talk to Brok', icon: 'mic', hint: '⌃ space', run: startTalk },
    { label: 'Type to Brok', icon: 'edit', run: () => window.mascot.typeTo() },
    { label: 'Open Brok', icon: 'open', hint: '⌃⌘O', run: () => openApp() },
    { label: 'Your day', icon: 'clock', run: () => openApp({ page: 'day' }) },
    { label: TR.on ? 'Stop translating' : 'Translate the chat', icon: 'lang', run: () => act(TR.on ? 'tr-off' : 'tr-on', {}) },
  ] };
}
notch.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const menu = window.CtxMenu && notchMenu(e.target); if (!menu) return;
  window.CtxMenu.open({ x: e.clientX, y: e.clientY, ...menu });
});
const openApp = (t) => { window.mascot.openApp(t || null); hovering = false; botView = null; render(); };
async function act(a, d, e) {
  e?.stopPropagation();
  const it = pendingItems[Number(d.i) || 0];
  if (a === 'talk') return startTalk();
  if (a.startsWith('day-')) return dayAct(a, d);
  if (a.startsWith('meet-')) return window.meetKit.act(a, { base: BASE, open: openApp, render, soon: refreshPending, tell: say3 });
  if (a === 'card-open') { cardW = Math.max(520, Math.round(parseFloat(notch.style.width) || 520)); window.stage.reopen(); return render(); }
  if (a === 'mac-stop') return stopMac();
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
  if (a === 'later') { attnUntil = 0; askedLater = true; hushPop(); return render(); }
  if (a === 'ready') { fetch(`${BASE}/brok/inbox/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: d.id }) }).catch(() => {}); return openApp({ page: 'inbox', item: d.id }); }
  if (a === 'alert-open' && alertNow && alertNow.fault) { const page = alertNow.fault; dismissAlert(); return openApp({ page: 'settings', view: page }); }
  if (a === 'alert-open') { const b = alertNow && alertNow.botId; dismissAlert(); return openApp(b ? { bot: b } : null); }
  if (a === 'alert-later') return dismissAlert();
}

function endConvo(cut) {
  convo = false; followUp = false; awaitingReply = false; gotReply = false;
  clearTimeout(replyTimer);
  if (!cut) return;
  muted = true;
  dropSpeech();
  stopAudio();
  if (state === 'listening') { discardNext = true; stopListening(); }
  else if (!speaking) { setState('idle'); setStatus('Click to talk'); }
}

function maybeListenAgain() {
  if (D.mac || brokBusy()) return;
  if (!convo || !awaitingReply || !gotReply || speaking || busyRecording || replyStreaming || speakQueue.length || state === 'listening') return;
  awaitingReply = false; gotReply = false; clearTimeout(replyTimer);
  followUp = true;
  startListening();
}

let silence = 0, releases = 0;
async function hush() {
  muted = true;
  dropSpeech();
  stopAudio();
  for (let i = 0; i < 30 && (speaking || state === 'speaking'); i++) await wait(10);
}
async function cutInThen(start) {
  const held = releases;
  if (convo && speaking) { convo = false; followUp = false; awaitingReply = false; gotReply = false; clearTimeout(replyTimer); }
  if (speaking || state === 'speaking') await hush();
  if (held === releases) start();
}
function stopAudio() { silence++; if (curAudio) { try { curAudio.stop(); } catch {} } }

async function startBargeWatch() {
  const token = {}; barge = token;
  try {
    const stream = await openMic({ noiseSuppression: false, autoGainControl: false });
    if (barge !== token) { stream.getTracks().forEach((t) => t.stop()); return; }
    const ctx = new AudioContext(), an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const data = new Float32Array(an.fftSize);
    let loudSince = 0, base = 0.02;
    const floor = window.BrokEars?.elsewhere() ? 0.06 : 0.03;
    const warmUntil = Date.now() + 500;
    const timer = setInterval(() => {
      an.getFloatTimeDomainData(data);
      let peak = 0; for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; }
      const now = Date.now(), limit = Math.max(floor, base * 3);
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

function f32ToPcm(samples) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
  return pcm.buffer;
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

const openMic = (extra) => (window.BrokEars ? window.BrokEars.mic(extra) : navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, ...extra } }));
const FAULTS = {
  blocked: ['Your Mac is not letting Brok listen', 'Open Settings to switch the microphone on.', 'voice'],
  none: ['No microphone is connected', 'Plug one in, or choose one in Settings.', 'voice'],
  busy: ['The microphone could not be opened', 'Another app may be using it. You can choose another one in Settings.', 'voice'],
  key: ['Brok cannot write down what you say', 'It needs a Deepgram key. Add one in Settings.', 'keys'],
  service: ['Brok heard you, but could not write it down', 'Check your internet, or run the voice test in Settings.', 'voice'],
};
async function voiceFault([title, message, fault]) {
  if (convo) endConvo(false);
  setState('idle'); setStatus('');
  if (alertNow) return;
  cue('needs');
  const mine = alertNow = { title, message, fault };
  render();
  await new Promise((r) => { alertDone = r; setTimeout(r, FAULT_MS); });
  if (alertNow === mine) { alertNow = null; alertDone = null; render(); }
}
const nothingHeard = (name) => ['Brok heard nothing', `Is ${name} the right microphone? Check it in Settings.`, 'voice'];
function stopForFault(fault) {
  busyRecording = false; stopWanted = false; dictateMode = false; commandMode = false; discardNext = false; pendingAnswer = null; followUp = false;
  voiceFault(fault);
}

function voiceStatus() { return fetch(`${BASE}/brok/stt-token`).then((r) => r.json()).catch(() => ({})); }

async function startListening() {
  if (busyRecording || finishing) return;
  if (alertNow && alertNow.fault) { alertNow = null; if (alertDone) alertDone(); }
  if (!dictateMode) hushPop();
  busyRecording = true; stopWanted = false;
  if (holdMode) { clearTimeout(holdSafety); holdSafety = setTimeout(endHold, 180_000); }
  if (dictateMode) { liveReset(); spec = null; }
  const cand = decisive(curItem) ? curItem : pendingItems.find((p) => p.kind === 'approval');
  pendingAnswer = !dictateMode && cand ? cand : null;
  if (!dictateMode) fetch(`${BASE}/brok/mac/warm`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  setState('listening');
  setStatus(commandMode ? 'Say what to do…' : dictateMode ? 'Dictating…' : 'Listening…');
  const statusP = voiceStatus();
  let stream;
  try { stream = await openMic(); }
  catch (e) { return stopForFault(FAULTS[e.code] || FAULTS.busy); }

  const { live, able } = await statusP;
  if (able === false) { stream.getTracks().forEach((t) => t.stop()); return stopForFault(FAULTS.key); }
  if (live) streamer = startStream(stream);
  else startBatch(stream);
  if (stopWanted) { stopWanted = false; stopListening(); }
}

function endHold() {
  releases++;
  clearTimeout(holdSafety);
  if (!busyRecording || !holdMode) return;
  if (streamer || (mediaRecorder && mediaRecorder.state === 'recording')) stopListening();
  else stopWanted = true;
}

function keepClip(stream) {
  const parts = [], tape = new MediaRecorder(stream, { mimeType: 'audio/webm' });
  tape.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  tape.start();
  return () => new Promise((res) => { tape.onstop = () => res(new Blob(parts, { type: 'audio/webm' })); if (tape.state === 'inactive') tape.onstop(); else tape.stop(); });
}
async function writeDown(blob) {
  const { text } = await post('AiService/TranscribeAudio', { audio: bufToB64(await blob.arrayBuffer()), mimeType: 'audio/webm', language: 'en' });
  if (typeof text !== 'string') throw new Error('Could not write that down');
  return (text || '').trim();
}

function startStream(stream) {
  const endClip = keepClip(stream);
  const ctx = new AudioContext({ sampleRate: 16000 });
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(1024, 1, 1);
  const committed = [], queued = [];
  let socket = null, failed = false, settle = null, heard = false, lastVoiceAt = 0, lastWordsAt = 0, lastPartial = "", partialOpen = false;
  const startedAt = Date.now();
  const url = `${BASE.replace(/^http/, 'ws')}/brok/stt-live`;
  const sendRaw = (msg) => { if (socket && socket.readyState === 1) socket.send(msg); else queued.push(msg); };
  const send = (samples) => sendRaw(f32ToPcm(samples));
  proc.onaudioprocess = (e) => {
    const buf = e.inputBuffer.getChannelData(0);
    if (!failed) send(new Float32Array(buf));
    let peak = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > peak) peak = a; }
    setAmp(Math.min(1, peak * 3.2));
    if (holdMode) { if (peak > SPEECH_PEAK) heard = true; }
    else {
      const now = Date.now();
      if (peak > SPEECH_PEAK) { heard = true; lastVoiceAt = now; }
      else if (heard && now - Math.max(lastVoiceAt, lastWordsAt) > END_SILENCE_MS) stopListening();
      else if (heard && !dictateMode && !partialOpen && now - Math.max(lastVoiceAt, lastWordsAt) > QUICK_END_MS && finishedSentence(committed)) stopListening();
      if (!heard && followUp && now - startedAt > 7000) { discardNext = true; endConvo(false); stopListening(); }
      if (!heard && !followUp && now - startedAt > NOTHING_HEARD_MS) stopListening();
      if (now - startedAt > MAX_TURN_MS) stopListening();
    }
  };
  src.connect(proc); proc.connect(ctx.destination);
  socket = new WebSocket(url);
  socket.onopen = () => queued.splice(0).forEach((m) => socket.send(m));
  socket.onerror = () => { failed = true; settle && settle(); };
  socket.onclose = () => { failed = true; settle && settle(); };
  socket.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { failed = true; return settle && settle(); }
    if (m.type === 'Error') { failed = true; return settle && settle(); }
    if (m.type !== 'Results') return;
    const text = (m.channel && m.channel.alternatives && m.channel.alternatives[0] && m.channel.alternatives[0].transcript) || '';
    if (!m.is_final && text) { partialOpen = true; if (text !== lastPartial) { lastPartial = text; lastWordsAt = Date.now(); heard = true; } body.dataset.live = '1'; setLiveStatus(look(committed.concat(text).join(' ')), text); if (dictateMode && !commandMode) { const all = committed.join(' ') + (committed.length ? ' ' : '') + text; liveInsert(all); speculate(all); } return; }
    if (m.is_final) { partialOpen = false; if (text) { committed.push(text); lastWordsAt = Date.now(); heard = true; } if (committed.length) setLiveStatus(look(committed.join(' '))); if (dictateMode && !commandMode) liveInsert(committed.join(' ')); if (m.from_finalize) settle && settle(); }
  };
  return {
    async finish() {
      proc.onaudioprocess = null;
      const clip = endClip(), lasted = Date.now() - startedAt;
      if (!failed) {
        send(new Float32Array(8000));
        sendRaw(JSON.stringify({ type: 'Finalize' }));
        await new Promise((res) => { settle = res; setTimeout(res, 2500); });
      }
      const broke = failed, tape = await clip;
      try { proc.disconnect(); src.disconnect(); ctx.close(); stream.getTracks().forEach((t) => t.stop()); socket.close(); } catch {}
      const live = committed.join(' ').replace(/\s+/g, ' ').trim();
      if (!heard) return { text: live, fault: lasted > HELD_LONG_MS && !followUp ? nothingHeard(stream.brokName || 'your microphone') : null };
      if (!broke) return { text: live };
      try { return { text: await writeDown(tape) || live }; } catch { return { text: live, fault: live ? null : FAULTS.service }; }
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
    try { said = await writeDown(blob); } catch { if (!discardNext) return stopForFault(FAULTS.service); }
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
    const { text, fault } = await s.finish();
    if (fault && !text && !discardNext) { clearTimeout(specTimer); liveReset(); return stopForFault(fault); }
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
    liveWords = null; setStatus('You moved to another spot, so Brok copied it. Press ⌘V to paste');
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

function waitForReply() { clearTimeout(replyTimer); replyTimer = setTimeout(() => { if (awaitingReply) endConvo(false); }, 45000); }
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
  if (convo) { awaitingReply = true; gotReply = false; waitForReply(); }
  setState('thinking'); setStatus('Thinking…');
}

const lane = [];
let laneOn = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function laneReady(it) {
  if (busyRecording || state === 'listening') return false;
  if (window.meetKit.isLive() && it.polite && it.kind !== 'pop') return false;
  return !it.polite || !!D.mac || (!convo && !awaitingReply && state === 'idle' && !speakQueue.length);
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
  const audio = prepSpeech(line);
  await onLane(async () => {
    alerting = true; setState('speaking'); setStatus(line);
    await playSpeech(audio);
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
    if (state === 'thinking' && !dictateMode && !body.dataset.polish && !busyRecording && !speaking && (rows.some((r) => (r.seq || 0) > lastSeq && (r.kind === 'tool-call' || r.kind === 'notice')) || Date.now() - thinkingSince > 90_000)) { setState('idle'); setStatus(''); }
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
  speakQueue.push({ spoken, audio: prepSpeech(spoken) });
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
  startBargeWatch();
  while (speakQueue.length && !bargedIn) {
    const item = speakQueue.shift();
    setState('speaking');
    setStatus(item.spoken.length > 150 ? item.spoken.slice(0, 150) + '…' : item.spoken);
    if (!bargedIn) await playSpeech(item.audio);
  }
  speaking = false;
  stopBargeWatch();
  if (bargedIn) {
    bargedIn = false; convo = true; holdMode = false; muted = true; dropSpeech(); awaitingReply = false; gotReply = false;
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
let speakerP = null;
function speaker() {
  if (window.BrokSpeaker) return Promise.resolve(window.BrokSpeaker);
  if (!speakerP) speakerP = new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = `${BASE}/brok/speaker.js`;
    el.onload = () => res(window.BrokSpeaker);
    el.onerror = () => { speakerP = null; el.remove(); rej(new Error('speaker')); };
    document.head.appendChild(el);
  });
  return speakerP;
}
speaker().catch(() => {});
function warmSpeech() { speaker().then((S) => S.warm()).catch(() => {}); }
function prepSpeech(text) { return speaker().then((S) => S.prepare(text)).catch(() => null); }
function dropSpeech() { for (const it of speakQueue.splice(0)) it.audio.then((s) => s && s.abort()); }
async function playSpeech(prepared) {
  const turn = silence, s = await prepared;
  if (!s) return;
  if (turn !== silence) return s.abort();
  const v = ensureViz();
  if (v.ctx.state !== 'running') v.ctx.resume().catch(() => {});
  v.analyser.connect(v.ctx.destination);
  const h = window.BrokSpeaker.play(s, { ctx: v.ctx, node: v.analyser, onProgress: (f) => {
    if (!speakWords.length) return;
    const k = Math.min(speakWords.length - 1, Math.floor(f * speakWords.length));
    if (k !== speakAt) { speakAt = k; if (lastView === 'talk') render(); }
  } });
  curAudio = h;
  let raf = 0;
  const tick = () => { v.analyser.getByteFrequencyData(v.data); let sum = 0; for (let i = 0; i < v.data.length; i++) sum += v.data[i]; setAmp(Math.min(1, (sum / v.data.length) / 85)); raf = requestAnimationFrame(tick); };
  tick();
  await h.ended;
  cancelAnimationFrame(raf); setAmp(0);
  if (curAudio === h) curAudio = null;
}

window.mascot.onPttToggle(() => {
  if (speaking) return;
  if (state === 'listening') stopListening();
  else if (!busyRecording) startListening();
});
window.mascot.onTalk(() => (D.mac && !D.mac.stopped && !convo && state !== 'listening' ? stopMac() : startTalk()));
function sendTyped(text, shown) {
  if (!text) return;
  if (convo) endConvo(true);
  setStatus('“' + (shown || text) + '”');
  post('BotService/SendUserMessage', { agentId: BROK, text, messageId: 'm_' + Date.now(), sentAtMs: Date.now() }).catch(() => {});
  setState('thinking'); setStatus('Thinking…');
}
window.mascot.onTyped(sendTyped);
let readingOut = false;
window.mascot.onReadOut((text) => {
  if (!text.trim()) return;
  if (readingOut) stopReadingOut();
  const audio = prepSpeech(cleanForSpeech(text, 8000));
  onLane(async () => {
    readingOut = true; alerting = true; setState('speaking'); setStatus('Reading aloud. Click to stop.');
    await playSpeech(audio);
    readingOut = false; alerting = false; setState('idle'); setStatus('');
  }, { first: true });
});
function stopReadingOut() { readingOut = false; stopAudio(); }
window.mascot.onPttStart(() => cutInThen(() => { if (!busyRecording && !finishing) { holdMode = true; startListening(); } }));
window.mascot.onPttStop(endHold);
function startDictation(o) {
  if (busyRecording) return;
  if (finishing) { queuedStart = o; return; }
  dictateMode = true; commandMode = false; lead = o.lead || ''; relaxed = !!o.relaxed; target = o.target || 0; holdMode = true;
  startListening();
}
window.mascot.onDictateStart((o) => cutInThen(() => startDictation(o)));
window.mascot.onCommandStart(() => cutInThen(() => { if (!busyRecording && !finishing) { dictateMode = true; commandMode = true; lead = ''; holdMode = true; startListening(); } }));
window.mascot.onDictateStop(() => { queuedStart = null; endHold(); });
window.mascot.onDictateToggle(() => {
  if (speaking) return;
  if (state === 'listening') stopListening();
  else if (!busyRecording && !finishing) { dictateMode = true; commandMode = false; lead = ''; target = 0; holdMode = false; startListening(); }
});

let alertDone = null;
function dismissAlert() { stopAudio(); if (alertDone) alertDone(); }
async function showAlert(a) {
  cue(a.kind === 'error' ? 'needs' : 'done');
  alerting = true;
  alertNow = a;
  render();
  let cut = false;
  const over = new Promise((r) => { alertDone = () => { cut = true; r(); }; });
  const spoken = cleanForSpeech(`${a.botName} here. ${a.message}`).slice(0, 240);
  const run = (async () => {
    const audio = prepSpeech(spoken);
    if (!cut) await playSpeech(audio); else audio.then((s) => s && s.abort());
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

let macJob = 0, macStopped = false;
const macHeard = new Set();
function macSay(list) {
  for (const said of [].concat(list || [])) {
    if (!said || !said.id || macHeard.has(said.id)) continue;
    macHeard.add(said.id);
    if (macHeard.size > 60) macHeard.delete(macHeard.values().next().value);
    const late = macJob !== D.mac.id && Date.now() - D.mac.startedAt > 15000;
    let drawn = false;
    const draw = () => { if (!drawn && said.marks) { drawn = true; window.mascot.drawMarks(said.marks); } };
    if (late) { draw(); continue; }
    const fallback = said.marks ? setTimeout(draw, 4000) : null;
    const audio = prepSpeech(said.text);
    onLane(async () => {
      clearTimeout(fallback);
      if (!D.mac) return audio.then((s) => s && s.abort());
      draw();
      setState('speaking'); setStatus(said.text);
      await playSpeech(audio);
      setState('idle'); setStatus('');
    }, { polite: true, kind: 'macsay' });
  }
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
const firstPerson = (t) => /^\s*(i|i'm|i've|i'd|i'll|let me|can i|could i|may i)\b/i.test(t || '');
function assistantLine(it) {
  const who = it.botName || 'One of your Bots', about = it.summary && !firstPerson(it.summary) ? ` ${it.summary}` : '';
  if (it.botId && it.botId === D.main) return it.kind === 'approval' ? 'I need your okay before I carry on, it is in the notch.' : `I need something from you.${about}`;
  if (it.kind === 'approval') return `Hey, ${who} needs your okay before it carries on. Have a look in the notch.`;
  if (it.kind === 'secret') return `Hey, ${who} needs a password or key from you.${about}`;
  if (it.kind === 'app') return `Hey, ${who} would like to use one of your apps.${about}`;
  if (it.kind === 'form') return `Hey, ${who} needs a few details from you.${about}`;
  return `Hey, ${who} has a question for you.${about}`;
}
async function popNow(item) {
  if (!pendingItems.some((p) => p.id === item.id)) return;
  attnUntil = Date.now() + 9000;
  render();
  setTimeout(render, 9100);
  if (item.kind === 'memory' || window.meetKit.isLive()) return;
  const spoken = cleanForSpeech(item.said || assistantLine(item)).slice(0, 260);
  popping = item.id;
  cue('needs');
  const audio = prepSpeech(spoken);
  if (popping === item.id) await playSpeech(audio); else audio.then((s) => s && s.abort());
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
    if (!!D.mac !== glowWas) { glowWas = !!D.mac; window.mascot.glow?.(glowWas); }
    if (!D.mac || !D.mac.waiting) askedLater = false;
    if (D.mac && awaitingReply) { gotReply = false; waitForReply(); }
    if (D.mac && D.mac.said) macSay(D.mac.said);
    if (D.mac && D.mac.id !== macJob) { cue('start'); macStopped = false; }
    if (D.mac && D.mac.stopped) macStopped = true;
    if (!D.mac && macJob && !macStopped) cue('done');
    macJob = D.mac ? D.mac.id : 0;
    if (D.mac && D.mac.waiting) j.pending.sort((a, b) => (b.botId === D.mac.botId) - (a.botId === D.mac.botId));
    if (window.meetKit.take(j.meet)) cue(j.meet.mode === 'ask' ? 'needs' : 'done');
    window.MeetRec?.sync(window.meetKit.now(), 'notch', () => window.mascot.openCall());
    if (j.main) BROK = j.main;
    unreadCount = Number(j.unread) || 0;
    takePending(j.pending || []);
    dayTick();
  } catch {}
  render();
}
async function dayAct(a, d) {
  const send = (u, b) => fetch(`${BASE}${u}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then((r) => r.json()).catch(() => ({}));
  if (a === 'day-report' || a === 'day-report-week') { if (D.day && D.day.summaryReady) { dayEndClosed = D.day.date; send('/brok/day/seen', {}); } weekOpen = false; return openApp({ page: 'day', view: a === 'day-report-week' ? 'week' : undefined }); }
  if (a === 'day-week') { WK = await send('/brok/day/week', {}); weekOpen = true; return render(); }
  if (a === 'day-back') { weekOpen = false; return render(); }
  if (a === 'day-close') { dayEndClosed = D.day.date; send('/brok/day/seen', {}); return render(); }
  if (a === 'day-talk') { dayEndClosed = D.day.date; send('/brok/day/seen', {}); hovering = false; render(); return sendTyped("Let's talk about my day. Use my_day."); }
  if (a === 'day-pause' || a === 'day-resume') { await send('/brok/day/pause', { paused: a === 'day-pause' ? 'hour' : null }); flash = { text: a === 'day-pause' ? 'Paused for an hour' : 'Tracking again', until: Date.now() + 2500 }; return refreshPending(); }
  if (a === 'day-nudge' && nudgeShow) { send('/brok/day/nudge', { id: nudgeShow.n.id, action: d.do }); if (d.do === 'focus') { nudgeShow = null; sendTyped('I keep switching between things. Help me pick one thing to focus on for the next 25 minutes.'); return render(); } flash = { text: d.do === 'quiet_today' ? 'Leaving you to it' : d.do === 'snooze' ? 'Checking in later' : 'Nice', until: Date.now() + 2500 }; nudgeShow = null; return render(); }
}
function dayTick() {
  const day = D.day;
  if (!day) return;
  const n = day.nudge;
  if (n && !nudgeSeen.has(n.id)) { nudgeSeen.add(n.id); nudgeShow = { n, until: Date.now() + 9000 }; cue('needs'); }
  if (day.summaryReady && daySumFor !== day.date) { daySumFor = day.date; fetch(`${BASE}/brok/day/summary`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) }).then((r) => r.json()).then((s) => { daySum = s; render(); }).catch(() => { daySumFor = ''; }); }
}
function pendingLoop() { refreshPending().finally(() => setTimeout(pendingLoop, D.mac || convo ? 450 : window.meetKit.line() ? 900 : 1500)); }

function loadShared(name, tries = 0) {
  const s = document.createElement('script');
  s.src = `${BASE}/brok/${name}`;
  s.onerror = () => { s.remove(); if (tries < 60) setTimeout(() => loadShared(name, tries + 1), 3000); };
  document.head.appendChild(s);
}
loadShared('ctxmenu.js');
loadShared('ears.js');
loadShared('meetrec.js');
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
