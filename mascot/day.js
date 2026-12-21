(() => {
  const COLORS = { build: '#338ced', watch: '#e76624', learn: '#00a888', admin: '#d28e05', talk: '#9887ef', social: '#0aac23', other: '#6b6b6b', away: '#2c2c30' };
  const NAMES = { build: 'Building', watch: 'Watching', learn: 'Learning', admin: 'Admin', talk: 'Talking', social: 'Social', other: 'Other', away: 'Away' };
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (x) => { x = Math.round(x); return pad(Math.floor(x / 60) % 24) + ':' + pad(x % 60); };
  const dur = (min) => { min = Math.round(min); if (min < 60) return min + 'm'; const h = Math.floor(min / 60), r = min % 60; return r ? `${h}h ${r}m` : `${h}h`; };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (t, from, to) => ((t - from) / (to - from)) * 100;
  const OPEN = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2H10v5.5M10 2 3 9" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CLOSE = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  const BACK = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5L4 6l3.5 3.5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CHECK = (s = 16) => `<span class="dk-check" style="width:${s}px;height:${s}px"><svg width="${s * .56}" height="${s * .56}" viewBox="0 0 13 13" aria-hidden="true"><path d="M2 7l3 3 6-7" stroke="#000" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;

  function ring(size, p, { stroke, label = '' } = {}) {
    const sw = stroke || Math.max(2.4, size * 0.12), r = (size - sw) / 2; p = Math.max(0, Math.min(100, p));
    return `<svg class="dk-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}"><circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${sw}"/>${p > 0 ? `<circle class="arc" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${sw}" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${100 - p}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}</svg>`;
  }
  function strip(runs, from, to, { h = 12, width = 500, now = null } = {}) {
    const ppm = width / (to - from);
    const items = runs.filter((r) => r.end > from && r.start < to).map((r) => {
      const a = Math.max(r.start, from), b = Math.min(r.end, to), g = (b - a) * ppm >= 6 ? 2 : 0;
      return `<i class="${r.paused ? 'paused' : r.cat === 'away' ? 'away' : ''}" style="--c:${r.paused ? 'transparent' : COLORS[r.cat] || '#555'};left:calc(${pct(a, from, to)}% + ${g / 2}px);width:calc(${((b - a) / (to - from)) * 100}% - ${g}px)"></i>`;
    }).join('');
    const fut = now != null && now < to ? `<i class="future" style="left:${pct(now, from, to)}%;width:${100 - pct(now, from, to)}%"></i><span class="nowtick" style="left:calc(${pct(now, from, to)}% - 1px)"></span>` : '';
    return `<div class="dk-strip" style="--h:${h}px">${fut}<div class="dk-draw">${items}</div></div>`;
  }
  const brackets = (blocks, from, to) => `<div class="dk-brackets" aria-hidden="true">${blocks.filter((b) => b.end > from).map((b) => `<i style="left:${pct(Math.max(b.start, from), from, to)}%;width:${((Math.min(b.end, to) - Math.max(b.start, from)) / (to - from)) * 100}%"></i>`).join('')}</div>`;
  const axis = (from, to) => { const t = []; const step = to - from > 720 ? 180 : 120; for (let x = Math.ceil(from / step) * step; x <= to; x += step) t.push(x); return `<div class="dk-axis" aria-hidden="true">${t.map((x, i) => `<span class="${x === from ? 'first' : ''}${x === to || i === t.length - 1 && to - x < 30 ? ' last' : ''}" style="left:${pct(x, from, to)}%">${hhmm(x)}</span>`).join('')}</div>`; };
  const chip = (cat, v) => `<span class="dk-chip"><span class="dk-sw" style="--c:${COLORS[cat]}"></span>${NAMES[cat] || cat} <b>${dur(v)}</b></span>`;
  const span = (d) => { const first = d.first ?? 420, from = first >= 20 * 60 ? Math.floor(first / 60) * 60 - 60 : Math.min(7 * 60, Math.floor(first / 60) * 60); const end = d.now ?? first; return [from, Math.min(from + 24 * 60, Math.max(from + 13 * 60, Math.ceil((end + 30) / 60) * 60))]; };
  const has = (d) => d && d.on && d.active >= 15;

  function ear(d) {
    if (!d || !d.on) return null;
    if (d.paused) return { w: 58, html: `<span class="ear" style="gap:6px;font-size:11px;color:#8d8d96"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1" width="2.4" height="8" rx="1" fill="currentColor"/><rect x="6.1" y="1" width="2.4" height="8" rx="1" fill="currentColor"/></svg>Paused</span>` };
    if (d.summaryReady) return { w: 66, html: `<span class="ear" style="gap:6px;font-size:11px;color:#e9e9ee"><span class="dk-ping"><i></i><i></i></span>Your day</span>` };
    if (!d.focus && d.active < 15) return null;
    const f = dur(d.focus);
    return { w: 20 + f.length * 6.4, html: `<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0" aria-label="${f} focused today">${ring(14, (d.focus / d.goal) * 100, { stroke: 2.6, label: `${f} focused of a ${dur(d.goal)} goal` })}${f}</span>` };
  }

  function glance(d, startD = 0) {
    if (!has(d)) return '';
    const [from, to] = span(d);
    const L = d.longest;
    const line = d.line || (L ? `Your longest stretch so far was <b>${dur(L.end - L.start)}</b>, from ${hhmm(L.start)}.` : 'Brok is still learning your day. Ideas arrive this evening.');
    return `<div><div class="in dk-title" style="--d:${startD}"><span class="num">${dur(d.focus)}</span> <span class="sf">focused</span></div>
        <div class="in dk-sub" style="--d:${startD + 1}"><span class="num">${dur(d.active)}</span> on your Mac since ${hhmm(d.first)}. ${L ? `Longest stretch ${dur(L.end - L.start)}, from ${hhmm(L.start)}.` : 'No long stretch yet.'}</div></div>
      <div class="in" style="--d:${startD + 2}">${brackets(d.blocks, from, to)}${strip(d.runs5, from, to, { h: 14, width: 504, now: d.now })}<div style="margin-top:5px">${axis(from, to)}</div></div>
      <div class="in dk-chips" style="--d:${startD + 3}">${d.top.map(([c, v]) => chip(c, v)).join('')}</div>
      <div class="in dk-say" style="--d:${startD + 4}">${window.dayKit.face(18)}<span>${d.line ? esc(d.line) : line}</span></div>
      <div class="in" style="--d:${startD + 4};display:flex;gap:8px"><button class="btn" data-act="day-report">Full report</button><button class="btn clear" data-act="day-week">This week</button>${d.paused ? '<button class="btn clear" data-act="day-resume">Resume tracking</button>' : '<button class="btn clear" data-act="day-pause">Pause for an hour</button>'}</div>`;
  }

  function summary(d, s, date) {
    const [from, to] = span(d), L = d.longest;
    const ideas = (s?.ideas || []).filter((i) => i.kind !== 'protect' && i.state !== 'dismissed').slice(0, 2);
    const win = (s?.wins || [])[0] || (L ? `Your best stretch was ${hhmm(L.start)} to ${hhmm(L.end)} in ${L.main}.` : '');
    const winRow = win ? `<div class="in" style="--d:3;display:flex;gap:10px;align-items:center;font-size:13px;color:#e9e9ee">${CHECK(18)}<span>${esc(win)}</span></div>` : '';
    const ideaRows = ideas.length ? `<div class="in" style="--d:4;display:flex;flex-direction:column;gap:10px"><div class="dk-cap">${ideas.length === 1 ? 'One idea' : 'Two ideas'} for tomorrow</div>
          ${ideas.map((i, n) => `<div class="dk-idea"><span class="n">${n + 1}</span><p>${esc(i.title)}. <span>${esc(i.body)}</span></p>${i.gainText ? `<em class="num">${esc(i.gainText.replace(/ back$/, ''))}</em>` : ''}</div>`).join('')}</div>` : '';
    return { w: 880, r: 32, sh: .55, html: `
      <div class="ears" style="padding:0 12px 0 16px"><span class="ear">${window.dayKit.face(20)}Your day</span>
        <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3">${esc(date)}<button class="icon" data-act="day-close" title="Close" aria-label="Close">${CLOSE}</button></span></div>
      <div class="body dk-nb" style="gap:16px">
        <div class="in dk-title" style="--d:0">Here is how today <span class="sf" style="color:#ff9fcf">went</span></div>
        <div class="dk-cols2"><div class="dk-colL">
        <div class="in" style="--d:1;display:flex;gap:14px;align-items:center">
          <div class="dk-ringbox">${ring(78, (d.focus / d.goal) * 100, { stroke: 7, label: `${dur(d.focus)} focused, goal ${dur(d.goal)}` })}<div><b class="num">${dur(d.focus)}</b><span>focused</span></div></div>
          <div class="dk-minis"><div class="dk-mini"><b class="num">${dur(d.active)}</b><span>on your Mac</span></div><div class="dk-mini"><b class="num">${L ? dur(L.end - L.start) : 'None'}</b><span>longest stretch</span></div><div class="dk-mini"><b class="num">${d.switches}</b><span>app switches</span></div></div>
        </div>
        <div class="in" style="--d:2">${brackets(d.blocks, from, to)}${strip(d.runs5, from, to, { h: 10, width: 440 })}<div style="margin-top:5px">${axis(from, to)}</div></div>
        ${ideaRows ? winRow : ''}</div>
        <div class="dk-colR">${ideaRows || winRow}</div></div>
        <div class="in" style="--d:5;display:flex;align-items:center;gap:8px;margin-top:2px"><button class="btn pri" data-act="day-report">Open full report</button><button class="btn" data-act="day-talk">Talk it through</button>${s?.at ? `<span class="hint" style="margin-left:auto">Written at ${new Date(s.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} from today's totals</span>` : ''}</div>
      </div>` };
  }

  function nudge(n) {
    const right = n.kind === 'focus' ? `<span class="ear" style="gap:6px;font-size:11px;color:#c9c9d0">${CHECK(14)}Nice stretch</span>` : `<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0"><span class="dk-sw" style="--c:${COLORS.watch}"></span>${esc(n.app)}, ${dur(n.after || 0)}</span>`;
    return { w: 500, r: 30, sh: .55, html: `
      <div class="ears" style="padding:0 14px">${window.dayKit.face(22)}${right}</div>
      <div class="body dk-nb" style="padding:4px 18px 18px;gap:12px">
        <div class="in" style="--d:0"><div style="font-size:15px;font-weight:600;letter-spacing:-.015em">${esc(n.title)}</div><div class="dk-sub" style="margin-top:3px;font-size:12.5px">${esc(n.sub)}</div></div>
        <div class="in" style="--d:1;display:flex;align-items:center;gap:8px">${(n.actions || []).map((a, i) => `<button class="btn${i ? '' : ' pri'}" data-act="day-nudge" data-do="${esc(a.do)}">${esc(a.label)}</button>`).join('')}<span class="hint" style="margin-left:auto">${n.kind === 'watch' ? 'Brok never blocks anything' : ''}</span></div>
      </div><span class="dk-timer" aria-hidden="true"></span>` };
  }

  function week(wk) {
    const keep = ['build', 'watch', 'talk'];
    const days = wk.days.map((d) => ({ ...d, rest: Object.entries(d.byCat).filter(([k]) => !keep.includes(k) && k !== 'away').reduce((a, [, v]) => a + v, 0) }));
    const order = [...keep, 'rest'];
    const color = (k) => (k === 'rest' ? '#6b6b6b' : COLORS[k]);
    const tot = (d) => order.reduce((a, k) => a + (k === 'rest' ? d.rest : d.byCat[k] || 0), 0);
    const max = Math.max(600, ...days.map(tot)), H = 100;
    const today = days[days.length - 1].date;
    const short = (ymd) => { const [y, m, dd] = ymd.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'short' }); };
    const focus = days.reduce((a, d) => a + d.focus, 0);
    const best = wk.best;
    const sums = Object.fromEntries(order.map((k) => [k, days.reduce((a, d) => a + (k === 'rest' ? d.rest : d.byCat[k] || 0), 0)]));
    const cols = days.map((d, i) => {
      const t = tot(d);
      if (!t) return `<div class="dk-col"><div class="empty" style="height:${H}px"></div><span class="lbl">${short(d.date)}</span></div>`;
      return `<div class="dk-col${d.date === today ? ' today' : ''}"><span class="tot num">${t >= 60 ? Math.round(t / 60) + 'h' : t + 'm'}</span><div class="stack" style="--i:${i}">${order.filter((k) => (k === 'rest' ? d.rest : d.byCat[k]) > 0).map((k) => `<i style="--c:${color(k)};height:${Math.max(1, ((k === 'rest' ? d.rest : d.byCat[k]) / max) * H - 2)}px"></i>`).join('')}</div><span class="lbl">${d.date === today ? 'Today' : short(d.date)}</span></div>`;
    }).join('');
    const bestLine = best && best.focus ? `${best.date === today ? 'Today' : new Date(best.date).toLocaleDateString('en-GB', { weekday: 'long' })} was your best day, <b class="num">${dur(best.focus)}</b> focused.` : 'Your first full week is still filling in.';
    return { w: 800, r: 32, sh: .55, html: `
      <div class="ears" style="padding:0 12px 0 16px"><span class="ear" style="gap:8px"><button class="icon" data-act="day-back" title="Back" aria-label="Back">${BACK}</button>${window.dayKit.face(20)}Your week</span>
        <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3">Last 7 days<button class="icon" data-act="day-report-week" title="Open the full report" aria-label="Open the full report">${OPEN}</button></span></div>
      <div class="body dk-nb"><div class="dk-cols2">
        <div class="in dk-colL" style="--d:2"><div class="dk-cols">${cols}</div></div>
        <div class="dk-colR">
        <div><div class="in dk-title" style="--d:0"><span class="num">${dur(focus)}</span> <span class="sf">focused</span></div>
          <div class="in dk-sub" style="--d:1">In stretches of 25 minutes or more, over the last 7 days.</div></div>
        <div class="in dk-chips" style="--d:3">${order.filter((k) => sums[k] > 0).map((k) => `<span class="dk-chip"><span class="dk-sw" style="--c:${color(k)}"></span>${k === 'rest' ? 'Everything else' : NAMES[k]} <b>${dur(sums[k])}</b></span>`).join('')}</div>
        <div class="in dk-say" style="--d:4">${window.dayKit.face(18)}<span>${bestLine}</span></div>
      </div></div></div>` };
  }

  window.dayKit = { ear, glance, summary, nudge, week, has, dur, face: (s) => s };
})();
