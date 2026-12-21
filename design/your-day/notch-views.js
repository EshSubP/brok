const NV = (() => {
  const { m, hhmm, dur, esc, CAT, CATS, APPS, FACE, ring, strip, axis, brackets, chip, bucket, today, WEEK, DAY } = YD;
  const CAM = 256;
  const STILL = /still/.test(location.search);
  const NOW = m('15:05');
  const OPEN_ICON = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2H10v5.5M10 2 3 9" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CLOSE_ICON = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  const dot = (c) => `<span class="dot" style="--c:${c}"><i></i><i></i></span>`;
  const check = (s = 16) => `<span class="check" style="width:${s}px;height:${s}px"><svg width="${s * .56}" height="${s * .56}" viewBox="0 0 13 13" aria-hidden="true"><path d="M2 7l3 3 6-7" stroke="#000" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
  const earW = (px) => Math.round(CAM + 2 * Math.max(44, px + 12));
  const textW = (s, per = 6.4) => s.length * per;

  function closed(kind = 'ring', o = {}) {
    const N = today(o.now ?? NOW);
    const focus = dur(N.focus);
    const goal = o.goal ?? 240;
    let right = '', ew = 0;
    if (kind === 'ring') {
      right = `<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0" aria-label="${focus} focused today">${ring(14, (N.focus / goal) * 100, { stroke: 2.6, label: `${focus} focused of a ${dur(goal)} goal` })}${focus}</span>`;
      ew = 20 + textW(focus);
    } else if (kind === 'bar') {
      const runs = bucket(N.segs, DAY.start, o.now ?? NOW, 15);
      right = `<span class="ear num" style="gap:7px;font-size:11px;color:#c9c9d0"><span style="width:52px">${strip(runs, DAY.start, m('20:00'), { h: 6, gapPx: 0, width: 52, future: o.now ?? NOW, draw: false, hit: false })}</span>${focus}</span>`;
      ew = 59 + textW(focus);
    } else if (kind === 'ready') {
      right = `<span class="ear" style="gap:6px;font-size:11px;color:#e9e9ee">${dot('#ff7fbf')}Your day</span>`;
      ew = 13 + textW('Your day');
    } else if (kind === 'paused') {
      right = `<span class="ear" style="gap:6px;font-size:11px;color:#8d8d96"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1" width="2.4" height="8" rx="1" fill="currentColor"/><rect x="6.1" y="1" width="2.4" height="8" rx="1" fill="currentColor"/></svg>Paused</span>`;
      ew = 16 + textW('Paused');
    }
    return { w: earW(ew), h: 34, r: 14, html: `<div class="ears wide">${FACE(21)}${right}</div>` };
  }

  function glance(o = {}) {
    const now = o.now ?? NOW, N = today(now), from = DAY.start, to = m('20:00');
    const runs = bucket(N.segs, from, now, 5);
    const top = Object.entries(N.byCat).filter(([c]) => c !== 'away').sort((a, b) => b[1] - a[1]).slice(0, 4);
    const ytStretches = N.ytRuns.length;
    const advice = o.advice ?? (ytStretches >= 2
      ? `Most of today's YouTube came in ${ytStretches === 3 ? 'three' : 'two'} stretches after lunch. If you want an hour back, <b>that is the easiest place to find it.</b>`
      : `Slack and VS Code swapped places ${N.codeSlack} times so far. Checking Slack on the hour would give you <b>longer stretches</b>.`);
    const longest = N.longest ? `Longest stretch ${dur(N.longest.end - N.longest.start)}, from ${hhmm(N.longest.start)}.` : 'No long stretch yet today.';
    return { w: 540, r: 32, sh: .55, html: `
      <div class="ears" style="padding:0 12px 0 16px"><span class="ear">${FACE(20)}Your day</span>
        <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3"><span class="num">so far, ${hhmm(now)}</span><button class="icon" title="Open the full report" aria-label="Open the full report">${OPEN_ICON}</button></span></div>
      <div class="nb">
        <div><div class="ntitle in" style="--d:0"><span class="num">${dur(N.focus)}</span> <span class="sf">focused</span></div>
          <div class="nsub in" style="--d:1"><span class="num">${dur(N.active)}</span> on your Mac since ${hhmm(N.segs[0].start)}. ${longest}</div></div>
        <div class="in" style="--d:2" data-lane>
          ${brackets(N.blocks, from, to)}
          ${strip(runs.map((r) => ({ ...r })), from, to, { h: 14, width: 504, now, future: now, dd: '.26s' })}
          <div style="margin-top:5px">${axis(from, to, [m('07:00'), m('10:00'), m('13:00'), m('16:00'), m('19:00')])}</div>
        </div>
        <div class="chips in" style="--d:3">${top.map(([c, v]) => chip(c, dur(v), { button: true })).join('')}</div>
        <div class="say in" style="--d:4">${FACE(18)}<span>${advice}</span></div>
      </div>` };
  }

  function summary(o = {}) {
    const N = today(), from = DAY.start, to = m('20:00');
    const runs = bucket(N.segs, from, DAY.last, 5);
    const L = N.longest;
    return { w: 580, r: 32, sh: .55, html: `
      <div class="ears" style="padding:0 12px 0 16px"><span class="ear">${FACE(20)}Your day</span>
        <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3">Thursday 18 December<button class="icon" title="Close" aria-label="Close">${CLOSE_ICON}</button></span></div>
      <div class="nb" style="gap:16px">
        <div class="ntitle in" style="--d:0">Here is how today <span class="sf" style="color:#ff9fcf">went</span></div>
        <div class="in" style="--d:1;display:flex;gap:14px;align-items:center">
          <div class="ringbox">${ring(78, (N.focus / 240) * 100, { stroke: 7, label: `${dur(N.focus)} focused, goal 4 hours` })}<div><b class="num">${dur(N.focus)}</b><span>focused</span></div></div>
          <div class="minis"><div class="mini"><b class="num">${dur(N.active)}</b><span>on your Mac</span></div><div class="mini"><b class="num">${dur(L.end - L.start)}</b><span>longest stretch</span></div><div class="mini"><b class="num">${N.switches}</b><span>app switches</span></div></div>
        </div>
        <div class="in" style="--d:2">${brackets(N.blocks, from, to)}${strip(runs, from, to, { h: 10, width: 544, dd: '.3s' })}<div style="margin-top:5px">${axis(from, to, [m('07:00'), m('10:00'), m('13:00'), m('16:00'), m('20:00')])}</div></div>
        <div class="in" style="--d:3;display:flex;gap:10px;align-items:center;font-size:13px;color:#e9e9ee">${check(18)}<span>Your best stretch was <b class="num">${hhmm(L.start)} to ${hhmm(L.end)}</b> in VS Code, the longest this week.</span></div>
        <div class="in" style="--d:4;display:flex;flex-direction:column;gap:10px">
          <div class="ncap">Two ideas for tomorrow</div>
          <div class="nidea"><span class="n">1</span><p>Keep YouTube to one stretch after lunch. <span>Today it came back three times, about 40 minutes each.</span></p><em class="num">about 1h</em></div>
          <div class="nidea"><span class="n">2</span><p>Check Slack at set times after 16:00. <span>It swapped with VS Code ${N.codeSlack} times, so the afternoon never settled.</span></p><em class="num">about 40m</em></div>
        </div>
        <div class="in acts" style="--d:5;margin-top:2px"><button class="btn pri">Open full report</button><button class="btn">Talk it through</button><span class="hint" style="margin-left:auto">Written at 20:02 from today's totals</span></div>
      </div>` };
  }

  function nudge(kind = 'watch', o = {}) {
    const N = {
      watch: { right: `<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0"><span class="swatch" style="--c:${CAT.watch.color}"></span>YouTube, 50m</span>`, title: 'You have been on YouTube for 50 minutes.', sub: 'All good. Want me to check in again in 20 minutes, or leave you to it?', acts: '<button class="btn pri">Check in at 15:25</button><button class="btn">Leave me to it</button>' },
      focus: { right: `<span class="ear" style="gap:6px;font-size:11px;color:#c9c9d0">${check(14)}<span class="num">1h 52m</span></span>`, title: 'That was 1h 52m of focus.', sub: 'Your longest stretch this week. A good moment to stand up for a minute?', acts: '<button class="btn pri">Take 5 minutes</button><button class="btn">Keep going</button>' },
      switch: { right: `<span class="ear num" style="gap:6px;font-size:11px;color:#c9c9d0"><span class="swatch" style="--c:${CAT.talk.color}"></span>Slack, 31 times</span>`, title: 'Slack keeps pulling you out of VS Code.', sub: 'You swapped 31 times in the last hour. I can hold Slack notifications until 17:00 if you like.', acts: '<button class="btn pri">Hold until 17:00</button><button class="btn">Not now</button>' },
    }[kind];
    return { w: 500, r: 30, sh: .55, html: `
      <div class="ears" style="padding:0 14px">${FACE(22)}${N.right}</div>
      <div class="nb" style="padding:4px 18px 18px;gap:12px">
        <div class="in" style="--d:0"><div style="font-size:15px;font-weight:600;letter-spacing:-.015em">${N.title}</div><div class="nsub" style="margin-top:3px;font-size:12.5px">${N.sub}</div></div>
        <div class="in acts" style="--d:1">${N.acts}<span class="hint" style="margin-left:auto">${kind === 'watch' ? 'Brok never blocks anything' : ''}</span></div>
      </div>${o.timer === false ? '' : '<span class="timer" aria-hidden="true"></span>'}` };
  }

  function week(o = {}) {
    const days = [...WEEK.slice(3).map((d) => ({ ...d })), { d: 'Fri', n: 19, future: true }, { d: 'Sat', n: 20, future: true }, { d: 'Sun', n: 21, future: true }];
    const KEEP = ['build', 'watch', 'talk'];
    const order = [...CATS.filter((c) => KEEP.includes(c.id)), { id: 'rest', name: 'Everything else', color: '#6b6b6b' }];
    days.forEach((d) => { if (!d.future) d.rest = CATS.filter((c) => !KEEP.includes(c.id) && c.id !== 'away').reduce((a, c) => a + (d[c.id] || 0), 0); });
    const totalOf = (d) => order.reduce((a, c) => a + (d[c.id] || 0), 0);
    const max = 660;
    const H = 100;
    const focus = days.filter((d) => !d.future).reduce((a, d) => a + d.focus, 0);
    const best = days.filter((d) => !d.future).sort((a, b) => b.focus - a.focus)[0];
    const sums = Object.fromEntries(order.map((c) => [c.id, days.reduce((a, d) => a + (d[c.id] || 0), 0)]));
    const legend = order.filter((c) => sums[c.id] > 0);
    const cols = days.map((d, i) => {
      if (d.future) return `<div class="col"><div class="empty" style="height:${H}px"></div><span class="lbl">${d.d}</span></div>`;
      const tot = totalOf(d);
      const segs = order.filter((c) => d[c.id] > 0).map((c) => `<i style="--c:${c.color};height:${Math.max(1, (d[c.id] / max) * H - 2)}px" title="${c.name} ${dur(d[c.id])}"></i>`).join('');
      return `<div class="col${d.today ? ' today' : ''}" data-tip-day="${i}"><span class="tot num">${Math.round(tot / 60)}h</span><div class="stack grow" style="--i:${i}">${segs}</div><span class="lbl">${d.today ? 'Today' : d.d}</span></div>`;
    }).join('');
    return { w: 600, r: 32, sh: .55, html: `
      <div class="ears" style="padding:0 12px 0 16px"><span class="ear">${FACE(20)}Your week</span>
        <span class="ear" style="gap:10px;font-weight:500;color:#9a9aa3">15 to 21 December<button class="icon" title="Open the full report" aria-label="Open the full report">${OPEN_ICON}</button></span></div>
      <div class="nb">
        <div><div class="ntitle in" style="--d:0"><span class="num">${dur(focus)}</span> <span class="sf">focused</span> so far</div>
          <div class="nsub in" style="--d:1">Monday to Thursday. That is 1h 10m more than this point last week.</div></div>
        <div class="in" style="--d:2"><div class="cols">${cols}</div></div>
        <div class="chips in" style="--d:3">${legend.map((c) => c.id === 'rest' ? `<span class="chip"><span class="swatch" style="--c:${c.color}"></span>Everything else <b>${dur(sums.rest)}</b></span>` : chip(c.id, dur(sums[c.id]))).join('')}</div>
        <div class="say in" style="--d:4">${FACE(18)}<span>${best.d === 'Tue' ? 'Tuesday' : best.d} was your best day, <b class="num">${dur(best.focus)}</b> focused and nearly all of it before lunch. Mornings suit you.</span></div>
      </div>` };
  }

  function mount(el, view, { from = null, delay = 450 } = {}) {
    const notch = el.querySelector('.notch'), shell = notch.querySelector('.shell'), content = notch.querySelector('.content');
    let t = null;
    let first = true;
    function show(o) {
      if (first) { notch.style.transition = 'none'; shell.style.transition = 'none'; }
      content.classList.remove('fresh'); void content.offsetWidth; content.classList.add('fresh');
      content.style.width = o.w + 'px';
      content.innerHTML = o.html;
      const h = o.h || Math.ceil(content.scrollHeight);
      notch.style.width = o.w + 'px'; notch.style.height = h + 'px';
      shell.style.setProperty('--r', (o.r || 14) + 'px'); shell.style.setProperty('--sh', o.sh || 0);
      if (first) { void notch.offsetWidth; notch.style.transition = ''; shell.style.transition = ''; first = false; }
    }
    function play() { clearTimeout(t); if (from && !STILL) { show(from()); t = setTimeout(() => show(view()), delay); } else show(view()); }
    play();
    return { play, show };
  }

  const shell = () => '<div class="notch"><div class="shell"><div class="content"></div></div></div>';

  return { closed, glance, summary, nudge, week, mount, shell, NOW };
})();
