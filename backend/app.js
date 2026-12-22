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
};

let S = { agents: [], main: null, live: [], handoffs: {}, needs: 0, unread: 0, name: '' };
let cur = null, view = 'chat', rows = new Map(), order = [], more = false, unseen = new Set(), openTools = new Set(), shownTool = new Set();
let aboutSel = null, pending = [], picked = {}, sideMode = null, query = '', searchHits = null, model = null;
const byId = id => S.agents.find(a => a.id === id);
const isLive = id => S.live.includes(id);


const blob = a => svgFor(a, S.main);
let faceN = 0;
function face(a, cls = '', dot = '') {
  const d = dot ? `<span class="dot ${dot}"></span>` : '';
  if (a?.avatarUrl) return `<div class="face ${cls}"><img src="${esc(a.avatarUrl)}" alt="">${d}</div>`;
  if (a?.room) {
    const m = (a.members || []).map(byId).filter(Boolean).slice(0, 2);
    return `<div class="face ${cls}"><svg viewBox="0 0 40 40">${m.length ? m.map((b, i) => `<g transform="translate(${i ? 15 : 0} ${i ? 14 : 4}) scale(.62)">${blob(b, 'r' + faceN++ + i).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>`).join('') : `<circle cx="20" cy="20" r="15" fill="#2a2a2a"/>`}</svg>${d}</div>`;
  }
  return `<div class="face ${cls}" data-fk="${esc(a?.id || '')}">${blob(a, faceN++)}${d}</div>`;
}

BrokFaces.animate({ key: box => box.dataset.fk + (box.closest('aside') ? ':s' : box.closest('.topbar') ? ':t' : ':m'), working: box => !!(box.querySelector('.dot.work') || (box.closest('.ident') && isLive(cur))) });
const toast = t => { const el = $('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => el.style.display = 'none', 2800); };
const when = t => { const d = new Date(t), now = new Date(), y = new Date(now - 864e5); const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'Today ' + time; if (d.toDateString() === y.toDateString()) return 'Yesterday ' + time;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + time; };

function md(src) {
  const blocks = [], keep = h => '\u0000' + (blocks.push(h) - 1) + '\u0000';
  let s = String(src || '').replace(/\r/g, '');
  s = s.replace(/```([\w+-]*)\n?([\s\S]*?)(```|$)/g, (_, l, code) => keep(`<pre><button class="copy">Copy</button><code>${esc(code.replace(/\n$/, ''))}</code></pre>`));
  const inline = t => {
    const codes = []; t = t.replace(/`([^`\n]+)`/g, (_, c) => '\u0001' + (codes.push(c) - 1) + '\u0001');
    t = esc(t)
      .replace(/!\[([^\]]*)\]\((\S+?)\)/g, (_, alt, u) => `<img class="img" src="${u}" alt="${alt}">`)
      .replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?'"])/g, '$1<a href="$2" target="_blank">$2</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>');
    return t.replace(/\u0001(\d+)\u0001/g, (_, i) => { const c = codes[i]; return /^(~|\/Users\/|\/tmp\/|\/private\/)\S+$/.test(c) || (/^[\w.@~-][\w./@~+-]*$/.test(c) && /\.[a-z0-9]{1,5}$/i.test(c) && (c.includes('/') || /\.(mp4|mov|webm|gif|png|jpe?g|webp|svg|pdf|md|txt|csv|json|html?|docx?|xlsx?|pptx?|mp3|wav|m4a|zip|mjs|js|ts|py)$/i.test(c))) ? `<code class="path" data-path="${esc(c)}">${esc(c)}</code>` : `<code>${esc(c)}</code>`; });
  };
  const lines = s.split('\n'), out = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\u0000\d+\u0000$/.test(l.trim())) { out.push(l.trim()); i++; continue; }
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); i++; continue; }
    if (/^(-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\|.*\|\s*$/.test(l) && /^\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const h = cells(l); i += 2; const body = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) body.push(cells(lines[i++]));
      out.push(`<table><tr>${h.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`); continue;
    }
    if (/^>\s?/.test(l)) { const q = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`); continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l), items = [];
      while (i < lines.length && (/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '').replace(/^\[ \]\s/, '☐ ').replace(/^\[x\]\s/i, '☑ '));
        else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(t => `<li>${inline(t)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>|\s*([-*+]|\d+[.)])\s+|\u0000\d+\u0000$)/.test(lines[i]) && !/^\|.*\|\s*$/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) { out.push(`<p>${inline(lines[i++])}</p>`); continue; }
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('').replace(/\u0000(\d+)\u0000/g, (_, n) => blocks[n]);
}

function answeredWidget(id) { for (const k of order) { const b = rows.get(k)?.b; if (b?.replyTo === id) return b.content; } return null; }

function card(r) {
  const b = r.b, m = b.message || {}, id = r.id, live = isLive(cur);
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
  const agentId = cur;
  api('followups', { agentId, rowId: id }).then(j => { follow.set(id, j.replies || []); if (cur === agentId) schedule(); }).catch(() => follow.delete(id));
}
function lastReplyId() {
  if (isLive(cur) || byId(cur)?.room) return '';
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
  h.ended.then(() => { if (reading?.h === h) { reading = null; setReadButton(id, false); if (s.failed) toast('Read aloud needs a Deepgram key in Settings, Brain'); } });
}

function renderRow(r) {
  const b = r.b, a = byId(cur);
  if (b.kind === 'message' && b.role === 'user') {
    if (b.replyTo) return '';
    if (b.fromAgent) { const f = byId(b.fromAgent.id); return `<div class="row"><div class="who">${f ? face(f, 's24') : ''}From ${esc(b.fromAgent.name)}</div><div class="msg text">${md(b.content)}</div></div>`; }
    const q = splitQuote(b.content);
    const bubble = b.content ? `<div class="msg">${q ? `<div class="q">${esc(q.quote)}</div>${esc(q.rest)}` : esc(b.content)}</div>` : '';
    return `<div class="row me">${bubble}${b.waiting && isLive(cur) ? `<div class="waitnote">${esc(a?.name || 'The Bot')} reads this when its current step ends</div>` : ''}</div>`;
  }
  if (b.kind === 'message') return `<div class="row">${a?.room && b.author ? `<div class="who">${esc(b.author.name)}</div>` : ''}${b.aside ? `<div class="who">Quick answer while ${esc(a?.name || 'it')} works</div>` : ''}<div class="msg text${b.isStreaming ? ' caret' : ''}">${md(b.content) || (b.isStreaming ? '' : '')}</div>${b.isStreaming ? '' : readActs(r.id, b.content, a?.room && b.author ? b.author.name : '')}</div>`;
  if (b.kind === 'send-message') {
    const m = b.message || {};
    if (m.type === 'auto-review-approval' && m.approval?.status && m.approval.status !== 'pending') {
      const ap = m.approval, st = { approved: 'Allowed once', always: 'Always allowed', denied: 'Denied', expired: 'Expired' }[ap.status] || ap.status;
      return `<div class="row"><div class="chipcard" title="${esc(ap.command || ap.summary || '')}"><span class="ic">${ICON.shield}</span><b>Auto-review</b><span class="d">${esc(st)} · ${esc(ap.cardDescription || ap.summary || '')}</span></div></div>`;
    }
    const c = card(r); if (c) return `<div class="row" data-row="${esc(r.id)}">${c}</div>`;
    const who = b.author ? `<div class="who">${byId(b.author.id) ? face(byId(b.author.id), 's24') : ''}${esc(b.author.name)}</div>` : '';
    if (m.type === 'text') return `<div class="row">${who}<div class="msg text">${md(m.content)}</div>${readActs(r.id, m.content, b.author?.name)}</div>`;
    if (m.type === 'attachment') return `<div class="row">${who}${attachment(m.url, m.name)}${m.alt && m.alt !== m.name ? `<div class="notice" style="text-align:left;padding-left:4px">${esc(m.alt)}</div>` : ''}</div>`;
    return '';
  }
  if (b.kind === 'notice' && b.stall && isLive(cur) && r.id === lastStall()) return `<div class="notice">${esc(b.text || '')}<div class="acts stallacts"><button class="btn" data-act="stall-ask">What's happening?</button><button class="btn" data-act="stop-step">Stop this step</button><button class="btn red" data-act="stop-job">Stop the job</button></div></div>`;
  if (b.kind === 'notice' || b.text) return `<div class="notice">${esc(b.text || '')}</div>`;
  return '';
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
  web: ['web', 'browsing', 'On', 'Visited'], talk: ['talk', 'checking with a Bot', 'Asking', 'Asked'], plan: ['plan', 'planning', 'Updating the plan', 'Updated the plan'], other: ['spark', 'working', '', ''],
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
  const pendingNow = isLive(cur) && view === 'chat' && order.some(k => rows.get(k)?.b.kind === 'tool-call' && rows.get(k)?.b.status === 'pending');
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

function patchRows(parts, box = $('rows')) {
  const have = new Map();
  for (const el of [...box.children]) if (el._k) have.set(el._k, el); else el.remove();
  let at = box.firstChild;
  for (const [k, html] of parts) {
    if (!html) continue;
    let el = have.get(k);
    if (!el || el._h !== html) {
      const t = document.createElement('template'); t.innerHTML = html;
      const fresh = t.content.childElementCount === 1 ? t.content.firstElementChild : Object.assign(document.createElement('div'), { innerHTML: html });
      fresh._k = k; fresh._h = html;
      if (el) { if (el === at) at = fresh; el.replaceWith(fresh); have.delete(k); }
      el = fresh;
    }
    have.delete(k);
    if (el === at) at = at.nextSibling; else box.insertBefore(el, at);
  }
  for (const el of have.values()) el.remove();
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
    const walk = document.createTreeWalker($('rows'), NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.msg') && !n.parentElement.closest('button,.msgacts,.follow') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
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

let raf = 0;
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderChat(); }); };
function renderChat() {
  if (view !== 'chat') return;
  const chat = $('chat'), stick = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 140;
  const a = byId(cur);
  if (!order.length) {
    const sugs = a?.id === S.main ? [INTERVIEW_SUG, 'What can you do?', 'Hire a Bot that finds AI news every morning', 'Remind me to stretch at 4pm', 'What did I miss today?'] : a?.room ? ['Everyone, introduce yourselves', 'Plan my week together'] : ['What are you working on?', 'What do you remember about me?', 'Show me your routines'];
    $('rows').innerHTML = `<div class="empty"><div>${face(a, 's64').replace('class="face s64"', 'class="face s64" style="margin:0 auto"')}<h2>${esc(a?.name || 'Brok')}</h2><div>${esc(a?.purpose || 'Ask anything, or give me a job.')}</div>
      <div class="sugs">${sugs.map(t => `<button data-sug="${esc(t)}">${esc(t)}</button>`).join('')}</div></div></div>`;
    return;
  }
  wantFollow(lastReplyId());
  const parts = []; let group = [], files = [], lastT = 0;
  const flush = live => { if (group.length) { parts.push(['t:' + group[0].id, toolHtml(group, !!live)]); group = []; } };
  const flushFiles = () => { if (files.length) { parts.push(['f:' + files[0].id, sentFiles(files)]); files = []; } };
  if (more) parts.push(['older', `<div class="notice"><button class="btn" data-act="older">Show earlier messages</button></div>`]);
  for (const k of order) {
    const r = rows.get(k), t = r.b.timestampMs || 0;
    if (t && t - lastT > 45 * 60000 && r.b.kind !== 'tool-call') { flush(); parts.push(['s:' + k, `<div class="stamp">${when(t)}</div>`]); }
    if (t) lastT = t;
    if (r.b.kind === 'user-attachment') { flush(); files.push(r); continue; }
    flushFiles();
    if (r.b.kind === 'tool-call') { group.push(r); continue; }
    flush(); parts.push(['r:' + k, renderRow(r)]);
  }
  flushFiles();
  flush(isLive(cur));
  if (isLive(cur) && !rows.get(order[order.length - 1])?.b.isStreaming && !group.length && !order.some(k => rows.get(k)?.b.status === 'pending' && rows.get(k)?.b.kind === 'tool-call')) parts.push(['thinking', `<div class="row"><div class="chipcard" style="width:auto;min-height:40px"><span class="spin"></span><span class="d">Thinking</span></div></div>`]);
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
  tb.classList.toggle('drag', view === 'chat');
  if (view !== 'chat' || !a) { tb.innerHTML = ''; tr.innerHTML = ''; return; }
  const live = isLive(cur);
  tb.innerHTML = `<button class="ident" id="identBtn">${face(a)}<span>${esc(a.name)}</span>${live ? '<span class="working"><i></i>Working</span>' : ''}<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m6 9 6 6 6-6"/></svg></button>`
    + (a.id === S.main ? `<button class="pill" data-page="brain">${ICON.brain.replace('<svg', '<svg width="15" height="15"')}Brain</button>` : '');
  const r = (k, icon, t) => `<button class="round${sideMode === k ? ' on' : ''}" data-side="${k}" title="${t}">${icon}</button>`;
  tr.innerHTML = (a.room ? '' : r('computer', ICON.screen, a.name + "'s computer")) + r('info', ICON.info, 'About ' + a.name);
}

const dictating = () => !!window.Dictate?.active();
function renderComposer() {
  const a = byId(cur), live = isLive(cur), has = $('input').value.trim() || pending.length, send = $('send');
  $('input').placeholder = 'Message ' + (a?.name || 'Brok');
  const stops = live && !has && !dictating();
  send.innerHTML = stops ? ICON.stop : ICON.up;
  send.title = stops ? 'Stop' : 'Send';
  send.disabled = !stops && !has;
  const mb = $('modelBtn');
  if (model && !a?.room) { mb.hidden = false; const label = model.main ? (model.apiModel ? model.apiModel.replace(/^claude-/, '').replace(/-\d.*$/, '').replace(/^\w/, c => c.toUpperCase()) : 'Fast') : (model.model || model.fallback); mb.innerHTML = `${esc(label.charAt(0).toUpperCase() + label.slice(1))}${model.main ? '' : ICON.chev}`; }
  else mb.hidden = true;
}

function renderList() {
  const q = query.toLowerCase();
  const item = a => {
    const dot = isLive(a.id) ? 'work' : S.handoffs[a.id] ? 'need' : unseen.has(a.id) ? 'new' : '';
    const sub = isLive(a.id) ? 'Working…' : drafts[a.id] ? 'Draft: ' + drafts[a.id].slice(0, 30) : '';
    return `<div class="item${a.id === cur && view === 'chat' ? ' on' : ''}" data-agent="${a.id}">${face(a, '', dot)}<div class="nm"><b>${esc(a.name)}</b>${sub ? `<small${isLive(a.id) ? ' class="busy"' : ''}>${esc(sub)}</small>` : ''}</div></div>`;
  };
  const nav = (k, icon, label, extra = '') => `<div class="item nav${view === k ? ' on' : ''}" data-page="${k}"><span class="ic">${icon}</span><div class="nm">${label}</div>${extra}</div>`;
  if (searchHits) {
    $('list').innerHTML = `<div class="results">${searchHits.length ? searchHits.map(h => { const a = byId(h.agentId); return `<div class="item" data-agent="${h.agentId}" style="align-items:flex-start">${face(a)}<div class="nm"><b>${esc(a?.name || 'Bot')}</b><small style="white-space:normal">${esc(h.snippet).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), m => `<mark>${m}</mark>`)}</small></div></div>`; }).join('') : '<div class="notice">No matches</div>'}</div>`;
    return;
  }
  const n = S.needs + S.unread;
  const bots = S.agents.slice().sort((x, y) => (y.last || 0) - (x.last || 0));
  $('list').innerHTML = nav('tasks', ICON.tasks, 'Tasks') + nav('routines', ICON.clock, 'Routines') + nav('inbox', ICON.inbox, 'Inbox', n ? `<span class="count">${n}</span>` : '')
    + nav('meeting', ICON.meet, 'Meeting notes', MEET.on ? '<span class="face" style="width:auto;height:auto"><span class="dot work" style="position:static;display:block"></span></span>' : '')
    + nav('day', ICON.day, 'Your day')
    + '<div class="gap"></div>' + bots.map(item).join('');
  $('meBtn').textContent = (S.name || 'Me').charAt(0).toUpperCase();
}

const drafts = JSON.parse(localStorage.getItem('brokDrafts') || '{}');
const saveDraft = () => { if (!cur) return; const v = $('input').value; if (v.trim()) drafts[cur] = v; else delete drafts[cur]; localStorage.setItem('brokDrafts', JSON.stringify(drafts)); };

function showChat() { $('page').className = ''; $('page').innerHTML = ''; $('chatWrap').style.display = 'flex'; }
function showPage(cls = '') { if (dictating()) Dictate.leave(); saveDraft(); closeSide(); $('chatWrap').style.display = 'none'; $('page').className = 'show ' + cls; renderList(); renderTop(); }

async function openAgent(id) {
  stopReading();
  if (!byId(id)) id = S.main;
  if (dictating()) Dictate.leave();
  saveDraft(); view = 'chat'; cur = id; unseen.delete(id); rows = new Map(); order = []; openTools = new Set(); picked = {}; model = null;
  showChat(); localStorage.setItem('brokCur', id);
  $('input').value = drafts[id] || ''; grow();
  renderList(); renderTop(); renderComposer(); $('rows').innerHTML = '';
  const [j, m] = await Promise.all([get(`/brok/app/rows?agent=${encodeURIComponent(id)}&limit=150`), byId(id)?.room ? null : api('model', { agentId: id }).catch(() => null)]);
  if (cur !== id) return;
  model = m; more = j.more; for (const r of j.rows) { rows.set(r.id, r); order.push(r.id); }
  renderChat(); renderComposer(); $('chat').scrollTop = $('chat').scrollHeight;
  if (sideMode === 'computer') closeSide(); else if (sideMode) openSide(sideMode);
  $('input').focus();
}

async function older() {
  const first = rows.get(order[0]); if (!first) return;
  const j = await get(`/brok/app/rows?agent=${encodeURIComponent(cur)}&before=${first.seq}&limit=150`);
  const chat = $('chat'), h = chat.scrollHeight;
  more = j.more; for (const r of j.rows.reverse()) if (!rows.has(r.id)) { rows.set(r.id, r); order.unshift(r.id); }
  renderChat(); chat.scrollTop = chat.scrollHeight - h;
}

function onRows({ agentId, rows: list }) {
  const a = byId(agentId); if (a) a.last = Date.now();
  if (agentId !== cur || view !== 'chat') {
    if (list.some(r => (r.b.kind === 'message' && r.b.role === 'assistant' && !r.b.isStreaming) || r.b.kind === 'send-message')) unseen.add(agentId);
    renderList(); return;
  }
  for (const r of list) { if (!rows.has(r.id)) order.push(r.id); rows.set(r.id, r); }
  schedule();
}
async function refresh() { Object.assign(S, await get('/brok/app/state')); renderList(); renderTop(); renderComposer(); }

function connect() {
  const es = new EventSource('/brok/app/events');
  es.addEventListener('rows', e => onRows(JSON.parse(e.data)));
  es.addEventListener('live', e => {
    const { agentId, running, handoff } = JSON.parse(e.data);
    S.live = S.live.filter(x => x !== agentId); if (running) S.live.push(agentId);
    if (handoff) S.handoffs[agentId] = handoff; else delete S.handoffs[agentId];
    renderList(); if (agentId === cur) { renderTop(); renderComposer(); schedule(); } if (agentId === TO.id) drawTakeover();
  });
  es.addEventListener('roster', () => refresh());
  es.addEventListener('state', e => { const { families } = JSON.parse(e.data); if ((view === 'tasks' || view === 'routines') && families.some(f => /task|automation/i.test(f))) openPage(view); });
  es.addEventListener('ping', e => { const d = JSON.parse(e.data); S.needs = d.needs; S.unread = d.unread; renderList(); });
  es.addEventListener('hello', () => { if (connect.seen) { refresh(); if (view === 'chat' && cur) openAgent(cur); } connect.seen = true; });
}

let sending = false;
async function send() {
  if (sending) return;
  if (!dictating()) return sendNow();
  sending = true;
  const chat = cur;
  try { if (await Dictate.stop() && cur === chat && view === 'chat') await sendNow(); } finally { sending = false; }
}
async function sendNow() {
  const box = $('input'), text = box.value.trim();
  if (!text && !pending.length) { if (isLive(cur)) await api('interrupt', { agentId: cur }).catch(e => toast(e.message)); return; }
  if (pending.some(uploading)) return toast('Your files are still being added. Send again in a moment.');
  const attachments = pending.filter(p => p.path).map(p => ({ path: p.path, name: p.name }));
  const spots = pending.filter(p => p.spot).map(p => spotName(p.spot));
  Dictate.sent(text);
  const sentPending = pending, quote = pending.find(p => p.quote)?.quote;
  box.value = ''; pending = []; delete drafts[cur]; saveDraft(); drawChips(); grow(); renderComposer();
  const said = spots.length ? `${text}${text ? '\n\n' : ''}(Pointing at ${spots.join('; ')})` : text;
  const full = quote ? `> ${quote.who}: ${quote.text}\n\n${said}` : said;
  try { await api('send', { agentId: cur, text: full, attachments }); forget(sentPending); } catch (e) { toast(e.message); box.value = text; pending = sentPending; drawChips(); renderComposer(); }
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
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; m.style.top = Math.max(8, y) + 'px';
}
const closeMenu = () => $('menu').classList.remove('show');
function identMenu(anchor) {
  const a = byId(cur);
  popMenu(anchor, `${a.room ? '' : `<button data-side="computer">${ICON.screen}Open computer</button>`}<button data-page="tasks">${ICON.tasks}Tasks</button>${a.room ? '' : `<button data-page="routines" data-for="${a.id}">${ICON.clock}Routines</button>`}<button data-side="info">${ICON.info}About ${esc(a.name)}</button><hr><button data-act="fresh">${ICON.fresh}New conversation</button>`, 'center');
}
function modelMenu(anchor) {
  if (!model || model.main) return;
  const opt = (v, label, sub) => `<button data-model="${v}" class="${(model.model || '') === v ? 'on' : ''}">${label}${sub ? `<span style="color:var(--t54);font-size:12px;margin-left:6px">${sub}</span>` : ''}</button>`;
  popMenu(anchor, `<div class="lbl">Brain for ${esc(byId(cur).name)}</div>${opt('', 'Default', model.fallback)}${opt('opus', 'Opus', 'smartest')}${opt('sonnet', 'Sonnet', 'balanced')}${opt('haiku', 'Haiku', 'fastest, lightest')}`, 'right');
}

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
    if (!st?.vncUrl) { body.innerHTML = `<div class="wake"><span>${esc(a.name)} works directly on your computer. Start Docker Desktop to give each Bot its own computer.</span></div>`; return; }
    body.innerHTML = `<iframe src="${esc(st.vncUrl)}" allow="clipboard-read; clipboard-write"></iframe>`;
    const f = body.querySelector('iframe'); f.addEventListener('load', () => f.focus()); f.focus();
  } catch (e) { body.innerHTML = `<div class="wake"><span>${esc(e.message)}</span></div>`; }
}
async function endTakeover() {
  const id = TO.id, ho = S.handoffs[id];
  clearInterval(TO.awake); TO.id = null; $('takeover').className = ''; $('toBody').innerHTML = '';
  if (ho) await api('handoff-end', { agentId: id, requestId: ho.requestId });
  if (sideMode === 'computer' && cur === id) { delete $('sideBody').dataset.for; openSide('computer'); }
}

function closeSide() { sideMode = null; $('side').className = ''; $('sideBody').innerHTML = ''; delete $('sideBody').dataset.for; renderTop(); }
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
      tb.querySelector('.screen').innerHTML = st?.vncUrl ? `<iframe src="${esc(viewUrl(st.vncUrl))}" tabindex="-1"></iframe>` : `<div class="wake"><span>${esc(a.name)} works directly on your computer. Start Docker Desktop to give each Bot its own computer.</span></div>`;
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
  aboutSel = { shape: SHAPES.includes(a.shape) ? a.shape : 'pebble', color: colorOf(a) || (a.id === S.main ? 'magenta' : 'blue') };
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

async function openPage(k, opts = {}) {
  view = k; const p = $('page');
  if (k === 'day') { showPage('frame-page'); view = 'day'; p.innerHTML = `<iframe src="/brok/day-page${opts.view ? '?view=' + encodeURIComponent(opts.view) : ''}"></iframe>`; return; }
  if (k === 'brain' || k === 'inbox') { showPage('frame-page'); p.innerHTML = `<iframe src="${k === 'brain' ? '/brok/brain-page' : '/brok/inbox-page' + (opts.item ? '?open=' + encodeURIComponent(opts.item) : '')}"></iframe>`; if (k === 'brain') view = 'brain'; return; }
  if (k === 'settings') return openSettings(opts.path);
  showPage();
  if (k === 'meeting') return meetPage();
  const j = await api('overview').catch(() => ({ tasks: [], routines: [] }));
  if (view !== k) return;
  const bot = id => byId(id) || { name: 'Bot' };
  const groups = (list, fn) => { const by = {}; for (const x of list) (by[x.agentId] ||= []).push(x); return Object.entries(by).map(([id, xs]) => `<div class="group"><div class="lbl" style="display:flex;align-items:center;gap:6px">${face(bot(id), 's24')}${esc(bot(id).name)}</div>${xs.map(fn).join('')}</div>`).join(''); };
  if (k === 'tasks') {
    const open = j.tasks.filter(t => t.status !== 'done'), done = j.tasks.filter(t => t.status === 'done');
    p.innerHTML = `<div class="col"><div class="ph">Tasks</div><div class="psub">What your Bots are keeping track of. Ask any Bot to track something and it shows up here.</div>
      ${open.length ? groups(open, t => `<div class="line"><div class="nm"><b>${esc(t.name)}</b>${t.unreadPreview || t.description ? `<small>${esc(t.unreadPreview || t.description)}</small>` : ''}</div><button class="btn" data-open-agent="${t.agentId}">Open chat</button><button class="btn" data-task-done="${esc(t.id)}" data-agent-id="${t.agentId}">Done</button></div>`) : '<div class="notice" style="text-align:left">No open tasks.</div>'}
      ${done.length ? `<div class="group" style="margin-top:26px"><div class="lbl">Recently done</div>${done.map(t => `<div class="line" style="opacity:.6"><div class="nm"><b>${esc(t.name)}</b><small>${esc(bot(t.agentId).name)}</small></div></div>`).join('')}</div>` : ''}</div>`;
  }
  if (k === 'routines') {
    const list = opts.agentId ? j.routines.filter(r => r.agentId === opts.agentId) : j.routines;
    p.innerHTML = `<div class="col"><div class="ph">Routines</div><div class="psub">Jobs your Bots run by themselves: on a schedule, every morning, when an email arrives, or when a web link is called. Ask a Bot to set one up.</div>
      ${list.length ? groups(list, r => `<div class="line"><div class="nm"><b>${esc(r.name)}</b><small>${esc(r.triggerDescription || '')}${r.lastRun ? ` · last run ${when(r.lastRun.finishedAt || r.lastRun.startedAt)}${r.lastRun.status === 'failed' ? ', failed' : ''}` : ''}</small></div><button class="btn" data-routine-run="${esc(r.automationId)}">Run now</button><button class="toggle${r.enabled ? ' on' : ''}" data-routine="${esc(r.automationId)}" data-on="${r.enabled ? 1 : 0}" title="${r.enabled ? 'On' : 'Off'}"></button></div>`) : '<div class="notice" style="text-align:left">No routines yet.</div>'}</div>`;
  }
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
const SETTINGS = [
  ['General', 'general', 'gear'],
  ['Brain', '/brok/setup', 'brain'],
  ['Accounts', '/brok/setup?view=accounts', 'key'],
  ['Bots', '/brok/bots-page', 'smile'],
  ['Usage', '/brok/usage-page', 'gauge'],
  ['Inbox', '/brok/inbox-page', 'check'],
  ['Backup', '/brok/backup-page', 'shield'],
  ['Plugins', '/brok/plugins-page', 'plug'],
  ['Image and video', '/brok/media-page', 'image'],
  ['Permissions', '/brok/permissions-page', 'lock'],
];
const PREF = { get: k => localStorage.getItem('brok.' + k), set: (k, v) => localStorage.setItem('brok.' + k, v) };
const prefOn = (k, dflt) => PREF.get(k) === null ? dflt : PREF.get(k) === '1';
function applyPrefs() { $('input').spellcheck = prefOn('spell', true); }
async function generalPane() {
  const acct = await api('account').catch(() => ({}));
  const tog = (k, dflt, label, sub) => `<div class="srow"><div class="nm"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</div><button class="toggle${prefOn(k, dflt) ? ' on' : ''}" data-pref="${k}" data-dflt="${dflt ? 1 : 0}"></button></div>`;
  return `<div class="spane"><h2>General</h2>
    <div class="slbl">Account</div>
    <div class="sbox"><div class="srow"><div class="ava">${esc((S.name || 'B').charAt(0).toUpperCase())}</div><div class="nm"><b>${esc(acct.name || 'Claude account')}</b><small>${acct.percent ? `${acct.percent}% of this period's usage used` : 'Your Bots think with this account'}${acct.out ? ', out of usage for now' : ''}</small></div><button class="btn" data-set="/brok/setup?view=accounts">Add account</button><button class="btn" data-set="/brok/setup?view=accounts">Switch</button></div></div>
    <div class="slbl">Version</div>
    <div class="sbox"><div class="srow"><div class="nm"><b>Brok ${esc(upd?.current || '')}</b><small id="verLine">${upd?.available ? `Version ${esc(upd.latest)} is ready to install` : upd?.checkedAt ? 'You have the latest version' : 'Checks for updates every few hours'}</small></div>${upd?.available ? '<button class="btn pri" data-act="update">Update</button>' : '<button class="btn" data-act="check-update">Check for updates</button>'}</div></div>
    <div class="slbl">You</div>
    <div class="sbox"><div class="srow"><div class="nm"><b>Your name</b><small>What your Bots call you</small></div><input class="sinput" id="gName" value="${esc(S.name)}" placeholder="Your first name" maxlength="40"></div><div class="srow"><div class="nm"><b>Let Brok get to know you</b><small>A short chat, one question at a time. Brok keeps what it learns as memories you can see and remove.</small></div><button class="btn" data-act="interview">Start</button></div></div>
    <div class="slbl">Typing</div>
    <div class="sbox">${tog('spell', true, 'Check Spelling While Typing')}${tog('cmdEnter', false, 'Send with ⌘↵', 'Press ⌘↵ to send your message. Enter starts a new line.')}</div>
  </div>`;
}
async function openSettings(path) {
  closeMenu();
  path = path || 'general';
  let m = $('modal');
  if (!m.classList.contains('show') || !m.querySelector('.setdlg')) m = modal(`<div class="setdlg"><nav>${SETTINGS.map(([n, p, ic]) => `<button class="sitem" data-set="${p}">${SICON[ic]}<span>${n}</span></button>`).join('')}</nav><div class="sbody" id="sbody"></div><button class="round sclose" data-act="close" title="Close"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`);
  m.classList.add('dim');
  m.querySelectorAll('.sitem').forEach(b => b.classList.toggle('on', b.dataset.set === path));
  const body = $('sbody');
  if (path === 'general') {
    body.innerHTML = await generalPane();
    const n = $('gName'); if (n) n.onchange = async () => { await api('profile', { firstName: n.value.trim() }).catch(e => toast(e.message)); await refresh(); };
  } else body.innerHTML = `<iframe src="${path}"></iframe>`;
}
let acctCache = null, upd = null;
const UPICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>';
async function loadUpdate() {
  upd = await get('/brok/update').catch(() => upd);
  const b = $('updBtn'); if (!b || !upd) return;
  b.hidden = !upd.available;
  b.innerHTML = upd.installing ? `${UPICON}<span>Updating Brok…</span>` : `${UPICON}<span>Update to Brok ${esc(upd.latest || '')}</span>`;
}
function updateDialog() {
  if (!upd) return;
  const m = modal(`<div class="card"><div style="font-size:16px;font-weight:600">Brok ${esc(upd.latest)} is ready</div><div style="color:var(--t54);font-size:13px;margin-top:4px">You have ${esc(upd.current)}.</div>
    ${upd.notes ? `<div class="relnotes">${esc(upd.notes)}</div>` : '<div style="height:14px"></div>'}
    ${upd.canInstall ? '<div style="color:var(--t54);font-size:12px;margin-bottom:14px">Brok closes for a moment while it updates, then opens again. Your Bots, chats and settings stay as they are.</div>' : `<div style="color:var(--t54);font-size:12px;margin-bottom:14px">This copy of Brok was not set up with the installer. Run the install command again to update, or download it from <a href="${esc(upd.url)}" target="_blank" style="color:var(--blue)">the release page</a>.</div>`}
    <div class="acts" style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-act="close">Later</button>${upd.canInstall ? '<button class="btn pri" id="updGo">Update now</button>' : ''}</div></div>`);
  const go = m.querySelector('#updGo');
  if (go) go.onclick = async () => { go.disabled = true; go.textContent = 'Updating…'; try { await post('/brok/update/install', {}); toast('Updating Brok. It will open again in a moment.'); closeModal(); loadUpdate(); } catch (e) { toast(e.message); go.disabled = false; go.textContent = 'Update now'; } };
}
const acctRow = a => `${SICON.gauge}<span class="em">${esc(a?.name || 'Claude account')}</span>${a?.percent ? `<span class="pc">${a.percent}% used</span>` : ''}`;
function meMenu(anchor) {
  popMenu(anchor, `<div class="acctrow" id="acctRow">${acctRow(acctCache)}</div>
    <button data-act="mobile">${SICON.phone}Get Brok for mobile</button><button data-set="general">${SICON.gear}Settings</button><hr>
    <button data-set="/brok/setup?view=accounts">${SICON.user}Add account</button>`, 'left');
  api('account').then(a => { acctCache = a; const r = $('acctRow'); if (r) r.innerHTML = acctRow(a); }).catch(() => {});
}

function modal(html) { const m = $('modal'); m.innerHTML = html; m.classList.add('show'); return m; }
const closeModal = () => { $('modal').classList.remove('show', 'dim'); leaveLook(); };
function facePicker(sel) {
  return `<div class="shapes">${SHAPES.map(k => `<button type="button" class="sh-opt${sel.shape === k ? ' on' : ''}" data-shape="${k}">${blob({ id: 'pick', shape: k, color: sel.color }, 'p' + faceN++)}</button>`).join('')}</div>
    <div class="colors">${Object.entries(COLORS).map(([k, v]) => `<button type="button" class="co-opt${sel.color === k ? ' on' : ''}" data-pick-color="${k}" style="background:${v}" title="${k}"></button>`).join('')}</div>`;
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

const MEET = { on: false, text: [], started: 0, rec: null, stream: null, timer: 0, busy: 0 };
function meetPage() {
  if (view !== 'meeting') return;
  const mins = MEET.started ? Math.floor((Date.now() - MEET.started) / 60000) : 0;
  $('page').innerHTML = `<div class="col"><div class="ph">Meeting notes</div><div class="psub">Brok listens through your microphone, writes everything down as it goes, and turns it into notes with a summary, decisions and action items when you stop. On a call, use your speakers rather than headphones so it hears everyone.</div>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:16px">${MEET.on ? `<button class="btn red" data-act="meet-stop">Stop and write notes</button><span style="color:var(--t54);font-size:13px">Listening · ${mins} min${MEET.busy ? ' · writing out' : ''}</span>` : `<button class="btn pri" data-act="meet-start">Start listening</button>${MEET.text.length ? '<button class="btn" data-act="meet-clear">Clear</button>' : ''}`}</div>
    <div class="msg" style="max-width:none;white-space:pre-wrap;min-height:80px">${esc(MEET.text.join(' ')) || '<span style="color:var(--t54)">The transcript appears here.</span>'}</div></div>`;
}
function meetChunk() {
  const mr = new MediaRecorder(MEET.stream), parts = [];
  mr.ondataavailable = e => parts.push(e.data);
  mr.onstop = async () => {
    const b = new Blob(parts, { type: mr.mimeType }); if (b.size < 4000) { if (!MEET.on && !MEET.busy) meetFinish(); return; }
    MEET.busy++; meetPage();
    const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); });
    try { const j = await api('transcribe', { audio: b64, mime: mr.mimeType }); if (j.text?.trim()) MEET.text.push(j.text.trim()); } catch (e) { toast('Could not write out part of the meeting: ' + e.message); }
    MEET.busy--; meetPage();
    if (!MEET.on && !MEET.busy) meetFinish();
  };
  mr.start(); MEET.rec = mr;
}
async function meetStart() {
  try { MEET.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }); } catch { return toast('Brok needs microphone access for meeting notes'); }
  Object.assign(MEET, { on: true, text: [], started: Date.now() }); meetChunk();
  MEET.timer = setInterval(() => { MEET.rec?.stop(); meetChunk(); meetPage(); }, 45000);
  meetPage(); renderList();
}
function meetStop() {
  MEET.on = false; clearInterval(MEET.timer); MEET.rec?.stop(); MEET.stream?.getTracks().forEach(t => t.stop());
  setTimeout(() => { if (!MEET.busy) meetFinish(); }, 1200);
  meetPage(); renderList();
}
let meetSent = 0;
async function meetFinish() {
  if (!MEET.started || meetSent === MEET.started) return; meetSent = MEET.started;
  const t = MEET.text.join(' ').trim(); if (!t) return toast('Nothing was heard, so there are no notes');
  const at = new Date(MEET.started).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  await api('send', { agentId: S.main, text: `Meeting notes please. Here is the transcript of a meeting from ${at} (about ${Math.max(1, Math.round((Date.now() - MEET.started) / 60000))} minutes, recorded through my microphone, so names may be missing). Write tidy notes: a short summary, decisions, action items with owners where you can tell, and open questions. Save them to my library with save_to_library titled "Meeting ${at}", then show me the notes here.\n\nTranscript:\n${t}` });
  toast('Brok is writing your meeting notes'); openAgent(S.main);
}

addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data?.brok) return;
  if (e.data.brok === 'open-agent' && byId(e.data.id)) openAgent(e.data.id);
});

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-tab],[data-agent],[data-act],[data-side],[data-page],[data-set],[data-sug],[data-quote],[data-find],[data-unchip],[data-tools] .sum,[data-tool] .n,[data-task-done],[data-routine],[data-routine-run],[data-pref],[data-color],[data-model],[data-open-agent],#identBtn,.copy,.path,img.img');
  if (!e.target.closest('#menu, #identBtn, #modelBtn, #attach')) closeMenu();
  if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  if (t.closest('#menu')) closeMenu();
  const row = t.closest('[data-row]')?.dataset.row;
  try {
    if (t.id === 'identBtn') return $('menu').classList.contains('show') ? closeMenu() : identMenu(t);
    if (t.matches('img.img')) { return look(t.src, 'image', t.alt); }
    if (t.matches('.copy')) { navigator.clipboard.writeText(t.parentElement.querySelector('code').innerText); t.textContent = 'Copied'; return; }
    if (t.matches('.path')) { try { await api('reveal', { path: t.dataset.path, agentId: cur, open: !(e.metaKey || e.ctrlKey) }); } catch (er) { toast(er.message); } return; }
    if (t.dataset.agent) { if (searchHits) endSearch(); return openAgent(t.dataset.agent); }
    if (t.dataset.openAgent) return openAgent(t.dataset.openAgent);
    if (t.dataset.sug) { $('input').value = t.dataset.sug === INTERVIEW_SUG ? INTERVIEW : t.dataset.sug; grow(); return send(); }
    if (t.dataset.unchip) { return removeChip(+t.dataset.unchip); }
    if (t.dataset.tab) return openSide(t.dataset.tab);
    if (t.dataset.side) { if (view !== 'chat') await openAgent(cur || S.main); return sideMode === t.dataset.side ? closeSide() : openSide(t.dataset.side); }
    if (t.dataset.page) return openPage(t.dataset.page, { agentId: t.dataset.for });
    if (t.dataset.read) return readAloud(t.dataset.read);
    if (t.dataset.quote) return quoteMsg(t.dataset.quote);
    if (t.dataset.find) return t.dataset.find === 'close' ? closeFind() : findStep(t.dataset.find === 'prev' ? -1 : 1);
    if (t.dataset.set) return openSettings(t.dataset.set);
    if (t.dataset.pref) { const on = !t.classList.contains('on'); PREF.set(t.dataset.pref, on ? '1' : '0'); t.classList.toggle('on', on); applyPrefs(); return; }
    if (t.dataset.model !== undefined) { model = await api('model', { agentId: cur, model: t.dataset.model }); renderComposer(); toast('Brain set for ' + byId(cur).name); return; }
    if (t.matches('[data-tools] .sum, [data-tools] .sum *')) { const box = t.closest('[data-tools]'), id = box.dataset.tools; openTools.has(id) ? openTools.delete(id) : openTools.add(id); box.classList.toggle('open'); if (box.classList.contains('work')) renderChat(); return; }
    if (t.matches('[data-tool] .n')) { const id = t.parentElement.dataset.tool; shownTool.has(id) ? shownTool.delete(id) : shownTool.add(id); t.parentElement.classList.toggle('show'); if (t.closest('.work')) renderChat(); return; }
    if (t.dataset.taskDone) { await api('task-done', { agentId: t.dataset.agentId, taskId: t.dataset.taskDone }); return openPage('tasks'); }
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
    if (act === 'interview') { closeModal(); await openAgent(S.main); $('input').value = INTERVIEW; grow(); return send(); }
    if (act === 'grab-area') { closeMenu(); try { const g = await api('grab', {}); if (g.error) return toast(g.error); if (g.path) { pending.push({ path: g.path, name: 'Part of the screen' }); drawChips(); renderComposer(); $('input').focus(); } } catch (er) { toast(er.message); } return; }
    if (act === 'update') { return updateDialog(); }
    if (act === 'check-update') { t.disabled = true; t.textContent = 'Checking…'; upd = await post('/brok/update/check', {}).catch(() => upd); await loadUpdate(); return openSettings('general'); }
    if (act === 'mobile') { closeMenu(); return toast('Brok for your phone is coming soon'); }
    if (act === 'older') return older();
    if (act === 'stop-step') { t.disabled = true; const r = await api('stop-step', { agentId: cur }).catch(e => ({ error: e.message })); if (r.error) { t.disabled = false; toast(r.error); } return; }
    if (act === 'stop-job') { await api('interrupt', { agentId: cur }).catch(e => toast(e.message)); return; }
    if (act === 'stall-ask') { $('input').value = "What's happening right now?"; grow(); return send(); }
    if (act === 'new-room') return newRoom();
    if (act === 'computer' || act === 'takeover') return openTakeover(cur);
    if (act === 'takeover-end') return endTakeover();
    if (act === 'takeover-stop') { await api('interrupt', { agentId: TO.id }); return; }
    if (act === 'meet-start') return meetStart();
    if (act === 'meet-stop') return meetStop();
    if (act === 'meet-clear') { MEET.text = []; MEET.started = 0; return meetPage(); }
    if (act === 'fresh') { if (confirm('Start a new conversation? The Bot keeps its personality, habits, memories and skills, but this chat is cleared.')) { await api('fresh', { agentId: cur }); openAgent(cur); } return; }
    if (act === 'approve') { t.disabled = true; try { await api('approve', { requestId: t.dataset.req, resolution: +t.dataset.res }); } catch (e) { t.disabled = false; throw e; } return; }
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
$('connectBtn').onclick = () => openSettings('/brok/plugins-page');
$('send').onclick = send;
$('attach').onclick = e => dictating() ? Dictate.cancel() : $('menu').classList.contains('show') ? closeMenu() : popMenu(e.currentTarget, `<button data-act="add-files">${ICON.file}Add files</button>${window.brokWindow ? `<button data-act="add-folder">${ICON.folder}Add a folder</button>` : ''}<button data-act="point-at">${ICON.point}Point at something</button><button data-act="grab-area">${ICON.area}Show part of the screen</button>`);
$('modelBtn').onclick = e => { e.stopPropagation(); $('menu').classList.contains('show') ? closeMenu() : modelMenu($('modelBtn')); };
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
  applyPrefs();
  api('account').then(x => { acctCache = x; }).catch(() => {});
  loadUpdate(); setInterval(loadUpdate, 30 * 60_000);
  $('updBtn').onclick = () => updateDialog();
  await refresh();
  const status = await get('/brok/status').catch(() => ({}));
  connect();
  if (status.needsSetup) { window.brokReady = true; return openSettings('/brok/setup'); }
  await openAgent(localStorage.getItem('brokCur') || S.main);
  window.brokReady = true;
})();
