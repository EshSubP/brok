window.VoiceThreads = (() => {
  const FACE_Y = 27, ROW = 54, STRANDS = 5, STEPS = 40, BEAD_S = .7;
  const INK = { live: '#ff8fc7', faint: '#a5597f', dull: '#77777b' };
  const PARTS = ['halo', 'glow0', 'glow1', 'near0', 'far0', 'near1', 'far1', 'beads', 'sparks', 'face', 'eyes'];
  const glow = i => `<path data-part="glow${i}" fill="none" stroke="#ff2d96" stroke-linecap="round" opacity=".22" style="filter:blur(6px)"/>`;
  const rope = name => `<path data-part="${name}" fill="none" stroke="${INK.dull}" stroke-width="1.5" stroke-linecap="round" opacity=".92"/>`;
  const svg = (shape, color) => `<svg class="threads" data-own="${shape}${color}" aria-hidden="true"><circle data-part="halo" fill="${color}" opacity=".12" style="filter:blur(26px)"/>${glow(0)}${glow(1)}${rope('near0')}${rope('far0')}${rope('near1')}${rope('far1')}
    <path data-part="beads" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" style="filter:drop-shadow(0 0 6px #ff7fbf)"/><path data-part="sparks" fill="none" stroke="#ffd3e8" stroke-width="3" stroke-linecap="round"/>
    <g data-part="face">${BrokFaces.shapeSvg(shape, color)}<g data-part="eyes"><rect x="14" y="13" width="4" height="8" rx="2" fill="#121212"/><rect x="22" y="13" width="4" height="8" rx="2" fill="#121212"/></g></g></svg>`;

  function create(host, mood, reading) {
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const ends = [0, 1].map(() => ({ amp: 0, beads: [], count: 0 }));
    const me = { rot: 0, size: .4, lid: 1, look: 0, t: 0, born: 0, party: 0, gulp: -9, spark: { t: -9, x: 0, y: 0, r: 6 } };
    let frame = 0, parts = null, owner = null;

    const pull = (o, x, y, stiff, damp, dt) => { o.vx += ((x - o.x) * stiff - o.vx * damp) * dt; o.vy += ((y - o.y) * stiff - o.vy * damp) * dt; o.x += o.vx * dt; o.y += o.vy * dt; };
    const ease = (o, key, to, rate, dt) => { o[key] += (to - o[key]) * (still.matches ? 1 : 1 - Math.exp(-dt * rate)); };

    function point(a, b, sag, amp, u, strand, fray, i, t) {
      const h = 24, T = still.matches ? 0 : i ? t : -t, bow = Math.sin(Math.PI * u);
      const wave = (Math.sin(u * 20 + T * 19) + Math.sin(u * 37 + T * 31) * .4) * amp * h + Math.sin(u * 5 + (still.matches ? 0 : t * 1.6) + i * 2) * 2;
      const twist = Math.sin(u * 11 + strand * 1.26 + T * 2.2) * (h * .17 + amp * h * .5) * bow ** .7;
      const split = fray ? (strand - 2) * (fray > 0 ? u : 1 - u) ** 5 * h * .3 : 0;
      return [a.x + (b.x - a.x) * u + split * .7, a.y + (b.y - a.y) * (u * u * (3 - 2 * u)) + sag * 4 * u * (1 - u) + bow * wave + twist + split * .4];
    }
    function braid(a, b, sag, amp, fray, i, t) {
      let d = '';
      for (let strand = 0; strand < STRANDS; strand++) for (let n = 0; n <= STEPS; n++) { const [x, y] = point(a, b, sag, amp, n / STEPS, strand, fray, i, t); d += (n ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }
      return d;
    }

    function thread(i, look, place, t, dt) {
      const s = ends[i], set = (name, key, value) => parts[name + i].setAttribute(key, value);
      const { W, cx, cy, r, inset, rowY } = place;
      const home = { x: i ? W - inset : inset, y: rowY(i) }, face = { x: cx + (i ? r : -r) * .9, y: cy }, to = s.drag || home;
      if (rowY(i) === null) { for (const name of ['near', 'far', 'glow']) set(name, 'd', ''); s.x = undefined; return ''; }
      ease(s, 'amp', look.level || 0, 14, dt);
      if (s.x === undefined || still.matches) Object.assign(s, { x: to.x, y: to.y, vx: 0, vy: 0 }); else pull(s, to.x, to.y, s.drag ? 700 : 170, s.drag ? 40 : 13, dt);
      const grown = still.matches ? 1 : 1 - (1 - Math.min(1, (t - me.born) / .8)) ** 3;
      const tip = { x: face.x + (s.x - face.x) * grown, y: cy + (s.y - cy) * grown }, mid = { x: (home.x + face.x) / 2, y: (s.y + cy) / 2 }, away = i ? 1 : -1;
      if (look.cut && !s.cut) { Object.assign(s, { cut: true, heal: 0, a: { ...mid, vx: 200 * away, vy: -140 }, b: { ...mid, vx: -200 * away, vy: -140 } }); me.spark = { t, ...mid, r: 6 }; }
      if (!look.cut && s.cut && !s.heal) s.heal = t;
      if (look.cut) s.heal = 0;
      if (s.cut) for (const [e, dir] of [[s.a, away], [s.b, -away]]) { if (s.heal) pull(e, mid.x, mid.y, 210, 17, dt); else pull(e, mid.x + dir * 30, mid.y + 74, 46, 3.2, dt); }
      if (s.cut && s.heal && (still.matches || t - s.heal > .45)) { Object.assign(s, { cut: false, heal: 0, amp: 1.3 }); me.spark = { t, ...mid, r: 6 }; }
      const sag = look.slack || 0;
      if (s.cut) { set('near', 'd', braid(tip, s.a, 14, 0, 1, i, t)); set('far', 'd', braid(s.b, face, 14, 0, -1, i, t)); set('glow', 'd', ''); }
      else { const d = braid(tip, face, sag, s.amp, 0, i, t); set('near', 'd', d); set('far', 'd', ''); set('glow', 'd', look.dull || look.faint ? '' : d); set('glow', 'stroke-width', 5 + s.amp * 9); }
      set('near', 'stroke', look.dull || look.cut ? INK.dull : look.faint ? INK.faint : INK.live);
      if (reading(i) > s.count && !still.matches) s.beads.push(t);
      s.count = reading(i); s.beads = s.beads.filter(b => t - b < BEAD_S);
      return s.cut ? '' : s.beads.map(b => {
        const v = (t - b) / BEAD_S, [x, y] = point(tip, face, sag, s.amp, i ? 1 - v * v : v * v, 2, 0, i, t);
        if (!i && v > .92 && t - me.gulp > .2) me.gulp = t;
        return `M${x} ${y}h.01`;
      }).join('');
    }

    function sparks(t) {
      const q = (t - me.spark.t) / .55; let d = '';
      if (q > 0 && q < 1 && !still.matches) for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2, from = me.spark.r + 44 * (1 - (1 - q) ** 3), to = from + 12 * (1 - q);
        d += `M${me.spark.x + Math.cos(a) * from} ${me.spark.y + Math.sin(a) * from}L${me.spark.x + Math.cos(a) * to} ${me.spark.y + Math.sin(a) * to}`;
      }
      parts.sparks.setAttribute('d', d); parts.sparks.setAttribute('opacity', 1 - Math.min(1, Math.max(0, q)));
    }

    function draw(now) {
      frame = requestAnimationFrame(draw);
      const el = host()?.querySelector('.threads');
      if (!el || document.hidden) return;
      if (el !== owner) { owner = el; parts = Object.fromEntries(PARTS.map(p => [p, el.querySelector(`[data-part="${p}"]`)])); }
      const t = now / 1000, dt = Math.min(.03, Math.max(.001, t - me.t)); me.t = t; me.born ||= t;
      const place = mood.place(el), m = mood.now(t); if (!place.W) return;
      const { cx, cy, r } = place;
      parts.beads.setAttribute('d', thread(0, m.mic, place, t, dt) + thread(1, m.speaker, place, t, dt));
      sparks(t);
      if (m.party && !me.party) { me.party = t; me.spark = { t, x: cx, y: cy, r }; } if (!m.party) me.party = 0;
      const loud = Math.max(ends[0].amp, ends[1].amp), since = t - me.party, swing = still.matches ? 0 : (m.sway ? Math.sin(t * 2.4) * 7 : Math.sin(t * 1.3) * 2) + (ends[1].amp - ends[0].amp) * 6;
      const hop = me.party && since < 1.6 && !still.matches ? Math.abs(Math.sin(since * 6)) * (1 - since / 1.6) * r * .5 : 0;
      ease(me, 'rot', (m.rot || 0) + swing, 9, dt); ease(me, 'size', (m.size || 1) + loud * .05 + (t - me.gulp < .1 ? .16 : 0), 14, dt); ease(me, 'lid', m.lid ?? 1, 10, dt); ease(me, 'look', m.look || 0, 10, dt);
      const blink = !still.matches && t % 3.7 < .13 ? .1 : 1;
      parts.face.setAttribute('transform', `translate(${cx + (m.lean || 0)} ${cy - hop}) rotate(${me.rot}) scale(${r / 14 * me.size}) translate(-20 -20)`);
      parts.eyes.setAttribute('transform', `translate(${me.look} 0) translate(20 17) scale(1 ${me.lid * blink}) translate(-20 -17)`);
      parts.halo.setAttribute('cx', cx); parts.halo.setAttribute('cy', cy); parts.halo.setAttribute('r', r * (1.15 + loud * .7));
    }
    return { start() { if (!frame) { me.born = 0; me.size = .4; frame = requestAnimationFrame(draw); } }, stop() { cancelAnimationFrame(frame); frame = 0; }, ends };
  }
  return { create, svg, ROW, FACE_Y };
})();
