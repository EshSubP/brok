const YD = (() => {
  const CATS = [
    { id: 'build', name: 'Building', color: '#338ced', focus: true },
    { id: 'watch', name: 'Watching', color: '#e76624' },
    { id: 'learn', name: 'Learning', color: '#00a888', focus: true },
    { id: 'admin', name: 'Admin', color: '#d28e05' },
    { id: 'talk', name: 'Talking', color: '#9887ef' },
    { id: 'social', name: 'Social', color: '#0aac23' },
    { id: 'other', name: 'Other', color: '#6b6b6b' },
    { id: 'away', name: 'Away', color: '#2c2c30' },
  ];
  const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));

  const DISPLAYS = [
    { id: 'd1', name: 'Studio Display', note: 'Main, 27 inch' },
    { id: 'd2', name: 'Dell 27', note: 'Left' },
    { id: 'd3', name: 'MacBook screen', note: 'Laptop' },
  ];

  const APPS = {
    code: { name: 'VS Code', cat: 'build', display: 'd1', titles: ['routes.ts, studio api', 'timeline.css, notch kit', 'README.md, studio api'] },
    term: { name: 'Terminal', cat: 'build', display: 'd1', titles: ['npm run dev', 'git rebase main'] },
    slack: { name: 'Slack', cat: 'talk', display: 'd2', titles: ['#team-studio', '#design-review-and-weekly-planning-for-the-whole-product-group-north-and-south', 'Message with Sam'] },
    meet: { name: 'Google Meet', host: 'meet.google.com', cat: 'talk', display: 'd1', titles: ['Standup', 'Design review'] },
    mail: { name: 'Mail', cat: 'admin', display: 'd3', titles: ['Inbox, 14 unread'] },
    cal: { name: 'Calendar', cat: 'admin', display: 'd3', titles: ['Week of 15 December'] },
    notion: { name: 'Notion', cat: 'admin', display: 'd3', titles: ['Plan for Friday'] },
    yt: { name: 'YouTube', host: 'youtube.com', cat: 'watch', display: 'd1', titles: ['How jet engines actually work, a 45 minute deep dive', 'The best goals of the season, ranked', 'Lofi beats to study to'] },
    x: { name: 'X', host: 'x.com', cat: 'social', display: 'd1', titles: ['Home'] },
    reddit: { name: 'Reddit', host: 'reddit.com', cat: 'social', display: 'd1', titles: ['r/mechanicalkeyboards'] },
    mdn: { name: 'MDN Web Docs', host: 'developer.mozilla.org', cat: 'learn', display: 'd1', titles: ['CSS clip-path'] },
    rust: { name: 'The Rust Book', host: 'doc.rust-lang.org', cat: 'learn', display: 'd1', titles: ['Chapter 10, generic types'] },
    spotify: { name: 'Spotify', cat: 'other', display: 'd3', titles: ['Deep focus playlist'] },
  };

  const m = (s) => { const [h, mm] = s.split(':').map(Number); return h * 60 + mm; };
  const hhmm = (x) => { x = Math.round(x); return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
  const dur = (min) => { min = Math.round(min); if (min < 60) return min + 'm'; const h = Math.floor(min / 60), r = min % 60; return r ? `${h}h ${r}m` : `${h}h`; };
  const words = (min) => { min = Math.round(min); if (min < 60) return `${min} minutes`; const h = Math.floor(min / 60), r = min % 60; return (h === 1 ? 'an hour' : `${h} hours`) + (r ? ` ${r} minutes` : ''); };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function seeded(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

  const PLAN = [
    ['07:52', '08:06', 'x'],
    ['08:06', '08:24', 'mail'],
    ['08:24', '08:40', null],
    ['08:40', '09:10', [['code', 1, 4], ['slack', 2, 3]]],
    ['09:10', '09:40', 'meet', 0],
    ['09:40', '11:32', [['code', 14, 26], ['term', 2, 5]]],
    ['11:32', '12:12', [['slack', 2, 4], ['code', 1, 3]]],
    ['12:12', '13:00', null],
    ['13:00', '13:41', 'yt', 0],
    ['13:41', '13:52', 'x'],
    ['13:52', '14:31', 'yt', 1],
    ['14:31', '14:40', 'reddit'],
    ['14:40', '15:19', 'yt', 1],
    ['15:19', '15:30', 'mail'],
    ['15:30', '16:00', 'meet', 1],
    ['16:00', '17:44', [['code', 1, 5], ['slack', 2, 3], ['code', 1, 4], ['slack', 2, 3], ['code', 2, 5], ['mdn', 2, 3]]],
    ['17:44', '18:20', 'rust'],
    ['18:20', '18:52', null],
    ['18:52', '19:40', [['code', 9, 16], ['term', 2, 4]]],
    ['19:40', '19:58', 'notion'],
  ];

  const BACKDROP = {
    d1: [['07:52', '08:40', 'x'], ['08:40', '13:00', 'code'], ['13:00', '15:19', 'yt', 1], ['15:19', '19:58', 'code']],
    d2: [['08:40', '10:15', 'slack'], ['10:15', '11:00', 'yt', 2], ['11:00', '17:44', 'slack'], ['18:52', '19:58', 'slack']],
    d3: [['08:06', '13:00', 'mail'], ['13:00', '15:30', 'spotify'], ['15:30', '19:58', 'cal']],
  };

  function buildDay() {
    const rnd = seeded(11);
    const front = [];
    const push = (a, b, app, ti) => {
      if (!app) { front.push({ start: a, end: b, app: null, cat: 'away' }); return; }
      const A = APPS[app];
      front.push({ start: a, end: b, app, cat: A.cat, title: A.titles[ti ?? 0], display: A.display });
    };
    for (const [s, e, spec, ti] of PLAN) {
      const a = m(s), b = m(e);
      if (!Array.isArray(spec)) { push(a, b, spec, ti); continue; }
      let t = a, k = 0;
      while (t < b) {
        const [app, lo, hi] = spec[k % spec.length];
        const len = Math.round(lo + rnd() * (hi - lo));
        const end = Math.min(b, t + len);
        push(t, end, app, Math.floor(rnd() * APPS[app].titles.length));
        t = end; k++;
      }
    }
    return front;
  }

  const FRONT = buildDay();
  const DAY = { start: m('07:00'), end: m('20:00'), first: FRONT[0].start, last: FRONT[FRONT.length - 1].end };

  function clip(segs, upTo) { return segs.filter((s) => s.start < upTo).map((s) => ({ ...s, end: Math.min(s.end, upTo) })); }

  function totals(segs) {
    const byCat = {}, byApp = {};
    let switches = 0, prev = null;
    for (const s of segs) {
      const d = s.end - s.start;
      byCat[s.cat] = (byCat[s.cat] || 0) + d;
      if (s.app) byApp[s.app] = (byApp[s.app] || 0) + d;
      if (s.app && prev && s.app !== prev) switches++;
      if (s.app) prev = s.app;
    }
    const pairs = {};
    let last = null;
    for (const s of segs) { if (!s.app) continue; if (last && last !== s.app) { const k = [last, s.app].sort().join('+'); pairs[k] = (pairs[k] || 0) + 1; } last = s.app; }
    const active = Object.entries(byCat).filter(([c]) => c !== 'away').reduce((a, [, v]) => a + v, 0);
    return { byCat, byApp, switches, pairs, active, away: byCat.away || 0 };
  }

  function focusBlocks(segs, minLen = 25, maxBreak = 1.5) {
    const out = [];
    let cur = null;
    for (const s of segs) {
      const isFocus = CAT[s.cat] && CAT[s.cat].focus;
      const d = s.end - s.start;
      if (isFocus) {
        if (cur && s.start - cur.end <= maxBreak + 0.01) { cur.end = s.end; cur.apps[s.app] = (cur.apps[s.app] || 0) + d; }
        else { if (cur) out.push(cur); cur = { start: s.start, end: s.end, apps: { [s.app]: d } }; }
      } else if (cur && d > maxBreak) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
    return out.filter((b) => b.end - b.start >= minLen).map((b) => ({ ...b, main: Object.entries(b.apps).sort((x, y) => y[1] - x[1])[0][0] }));
  }

  function bucket(segs, from, to, size) {
    const out = [];
    for (let t = from; t < to; t += size) {
      const w = {};
      for (const s of segs) { const o = Math.min(s.end, t + size) - Math.max(s.start, t); if (o > 0) w[s.cat] = (w[s.cat] || 0) + o; }
      const top = Object.entries(w).sort((a, b) => b[1] - a[1])[0];
      const filled = Object.values(w).reduce((a, b) => a + b, 0);
      out.push(top && filled >= size * 0.5 ? top[0] : null);
    }
    const runs = [];
    out.forEach((c, i) => {
      const s = from + i * size;
      const last = runs[runs.length - 1];
      if (last && last.cat === c) last.end = s + size; else runs.push({ cat: c, start: s, end: s + size });
    });
    return runs.filter((r) => r.cat);
  }

  function backdrop(display, upTo = DAY.last) {
    const fronts = FRONT.filter((s) => s.display === display);
    const vis = BACKDROP[display].map(([a, b, app, ti]) => ({ start: m(a), end: m(b), app, cat: APPS[app].cat, title: APPS[app].titles[ti ?? 0], display, onscreen: true }));
    const out = [];
    for (const v of vis) {
      let t = v.start;
      for (const f of fronts) {
        if (f.end <= t || f.start >= v.end) continue;
        if (f.start > t) out.push({ ...v, start: t, end: f.start });
        t = Math.max(t, f.end);
      }
      if (t < v.end) out.push({ ...v, start: t, end: v.end });
    }
    return clip([...fronts.map((f) => ({ ...f, onscreen: false })), ...out].sort((a, b) => a.start - b.start), upTo);
  }

  const FACE = (size = 20, cls = '') => `<span class="face ${cls}" style="width:${size}px;height:${size}px" aria-hidden="true"><svg viewBox="0 0 40 40"><g class="fb"><circle cx="20" cy="20.5" r="15.6" fill="#FF2D96"/><g class="fe"><rect x="19.5" y="11.7" width="3.8" height="7.4" rx="1.9" fill="#121212" transform="rotate(-35 21.4 15.4)"/><rect x="27.1" y="8.6" width="3.2" height="6.9" rx="1.6" fill="#121212" transform="rotate(-35 28.7 12.05)"/></g></g></svg></span>`;

  function ring(size, pct, { stroke, drawn = true, label = '' } = {}) {
    const sw = stroke || Math.max(2.4, size * 0.12), r = (size - sw) / 2, p = Math.max(0, Math.min(100, pct));
    return `<svg class="ring${drawn ? ' drawn' : ''}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label || Math.round(p) + ' percent')}"><circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${sw}"/>${p > 0 ? `<circle class="arc" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${sw}" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${100 - p}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}</svg>`;
  }

  const pct = (t, from, to) => ((t - from) / (to - from)) * 100;

  function strip(runs, from, to, { h = 12, gapPx = 2, width = 500, now = null, future = null, draw = true, dd = '.18s', extra = '', cls = '', hit = true } = {}) {
    const pxPerMin = width / (to - from);
    const items = runs.map((r, i) => {
      const w = (r.end - r.start) * pxPerMin;
      const g = w >= gapPx * 3 ? gapPx : 0;
      const left = pct(r.start, from, to), wp = Math.max(0, ((r.end - r.start) / (to - from)) * 100);
      const kind = (r.cat === 'away' ? ' away' : r.paused ? ' paused' : r.onscreen ? ' onscreen' : '') + (r.hit ? ' hit' : '');
      return `<i class="${kind.trim()}" data-i="${i}" style="--c:${r.paused ? 'transparent' : CAT[r.cat] ? CAT[r.cat].color : '#555'};left:calc(${left}% + ${g / 2}px);width:calc(${wp}% - ${g}px)"></i>`;
    }).join('');
    const fut = future != null ? `<i class="future" style="left:${pct(future, from, to)}%;width:${100 - pct(future, from, to)}%"></i>` : '';
    const nowTick = now != null ? `<span class="nowtick" style="left:calc(${pct(now, from, to)}% - 1px)"></span>` : '';
    return `<div class="strip ${cls}" style="--h:${h}px" ${hit ? 'data-strip' : ''}>${fut}<div class="${draw ? 'draw' : ''}" style="position:absolute;inset:0;--dd:${dd}">${items}</div>${nowTick}${extra}</div>`;
  }

  function axis(from, to, ticks) {
    return `<div class="axis" aria-hidden="true">${ticks.map((t, i) => `<span class="${i === 0 && t === from ? 'first' : ''}${t === to ? 'last' : ''}" style="left:${pct(t, from, to)}%">${typeof t === 'number' ? hhmm(t) : t}</span>`).join('')}</div>`;
  }

  function brackets(blocks, from, to) {
    return `<div class="brackets" aria-hidden="true">${blocks.map((b) => `<i style="left:${pct(b.start, from, to)}%;width:${((b.end - b.start) / (to - from)) * 100}%"></i>`).join('')}</div>`;
  }

  function chip(catId, value, { button = false, pressed = null, cls = '' } = {}) {
    const c = CAT[catId];
    const sw = catId === 'away' ? '<span class="swatch away"></span>' : `<span class="swatch" style="--c:${c.color}"></span>`;
    const tag = button ? 'button' : 'span';
    return `<${tag} class="chip ${cls}" ${button ? `data-cat="${catId}"` : ''} ${pressed != null ? `aria-pressed="${pressed}"` : ''}>${sw}${esc(c.name)}${value != null ? ` <b>${value}</b>` : ''}</${tag}>`;
  }

  function bindTips(root, resolve) {
    let tip = document.querySelector('.tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); document.body.append(tip); }
    root.addEventListener('mousemove', (e) => {
      const el = e.target.closest('[data-tip]');
      if (!el) { tip.classList.remove('on'); return; }
      const html = resolve(el);
      if (!html) { tip.classList.remove('on'); return; }
      tip.innerHTML = html;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      let x = e.clientX + 14, y = e.clientY + 16;
      if (x + w > innerWidth - 8) x = e.clientX - w - 14;
      if (y + h > innerHeight - 8) y = e.clientY - h - 12;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
      tip.classList.add('on');
    });
    root.addEventListener('mouseleave', () => tip.classList.remove('on'));
  }

  function segTip(s) {
    const A = s.app ? APPS[s.app] : null, c = CAT[s.cat];
    const where = s.display ? DISPLAYS.find((d) => d.id === s.display).name : '';
    return `<div class="tt">${s.cat === 'away' ? '<span class="swatch away"></span>' : `<span class="swatch" style="--c:${c.color}"></span>`}${A ? esc(A.name) : 'Away from the Mac'}</div>${A && s.title ? `<div class="tw">${esc(s.title)}</div>` : ''}<div class="tm">${hhmm(s.start)} to ${hhmm(s.end)}, ${dur(s.end - s.start)}${s.onscreen ? ', on screen, not in front' : ''}${where ? `<br>${c.name}${A && A.host ? `, ${esc(A.host)}` : ''}, ${esc(where)}` : ''}</div>`;
  }

  const WEEK = [
    { d: 'Fri', n: 12, build: 234, talk: 96, admin: 54, learn: 18, watch: 66, social: 36, other: 12, focus: 186, switches: 180, away: 70 },
    { d: 'Sat', n: 13, build: 36, talk: 12, admin: 18, learn: 48, watch: 156, social: 66, other: 24, focus: 54, switches: 60, away: 0 },
    { d: 'Sun', n: 14, build: 0, talk: 6, admin: 12, learn: 24, watch: 108, social: 54, other: 12, focus: 12, switches: 40, away: 0 },
    { d: 'Mon', n: 15, build: 276, talk: 114, admin: 66, learn: 12, watch: 54, social: 30, other: 12, focus: 216, switches: 236, away: 80 },
    { d: 'Tue', n: 16, build: 324, talk: 72, admin: 42, learn: 36, watch: 36, social: 24, other: 6, focus: 294, switches: 150, away: 65 },
    { d: 'Wed', n: 17, build: 228, talk: 144, admin: 54, learn: 18, watch: 90, social: 36, other: 12, focus: 162, switches: 251, away: 75 },
  ];

  function today(upTo = DAY.last) {
    const segs = clip(FRONT, upTo);
    const t = totals(segs), blocks = focusBlocks(segs);
    const focus = blocks.reduce((a, b) => a + b.end - b.start, 0);
    const longest = blocks.slice().sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
    const ytRuns = segs.filter((s) => s.app === 'yt');
    const pairKey = ['code', 'slack'].sort().join('+');
    return { segs, ...t, blocks, focus, longest, yt: ytRuns.reduce((a, s) => a + s.end - s.start, 0), ytRuns, codeSlack: t.pairs[pairKey] || 0 };
  }

  const T = today();
  const WEEKFULL = [...WEEK, { d: 'Thu', n: 18, ...Object.fromEntries(CATS.map((c) => [c.id, Math.round(T.byCat[c.id] || 0)])), focus: Math.round(T.focus), switches: T.switches, today: true }];

  return { CATS, CAT, APPS, DISPLAYS, FRONT, DAY, WEEK: WEEKFULL, m, hhmm, dur, words, esc, clip, totals, focusBlocks, bucket, backdrop, today, FACE, ring, strip, axis, brackets, chip, bindTips, segTip, pct };
})();
