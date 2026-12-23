(() => {
const COLORS = { white: '#F2F2F2', brown: '#A0703F', red: '#FF2D3F', orange: '#FF6A10', yellow: '#FFA51A', green: '#14C36B', cyan: '#12B3A0', blue: '#2A8CFF', violet: '#8B4DFF', magenta: '#FF2D96', gray: '#8A8A8A' };
const ALIAS = { pink: 'magenta', teal: 'cyan', purple: 'violet', black: 'white' };
const SHAPES = ['circle', 'pebble', 'square', 'teardrop', 'cloud', 'clover', 'heart', 'flower', 'capsule', 'wedge', 'star', 'sparkle', 'hex'];
const colorOf = a => COLORS[ALIAS[a?.color] || a?.color] ? (ALIAS[a.color] || a.color) : null;
const hashOf = s => [...String(s || '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
function starPath(n, r1, r2, rot = -90) { let d = ''; for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r2 : r1, t = (rot + i * 180 / n) * Math.PI / 180; d += (i ? 'L' : 'M') + (20 + r * Math.cos(t)).toFixed(2) + ' ' + (20 + r * Math.sin(t)).toFixed(2); } return d + 'z'; }
function shapeSvg(shape, c) {
  const P = d => `<path d="${d}" fill="${c}"/>`, C = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`, R = (d, w) => `<path d="${d}" fill="${c}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>`;
  switch (shape) {
    case 'cloud': return C(13, 23, 8) + C(20, 15.5, 9.5) + C(28, 21, 8.5) + C(21, 26, 8.5);
    case 'square': return `<rect x="6.5" y="7" width="27" height="26" rx="8.5" fill="${c}" transform="rotate(-20 20 20)"/>`;
    case 'circle': return C(20, 20.5, 15.6);
    case 'teardrop': return P('M7.8 11.5C7.6 7 11 4.6 15.4 4.9 26.6 5.6 35.2 12.4 35.2 22.2 35.2 30.2 28.6 35.6 20.6 35.6 11.6 35.6 5.4 29 6.4 20.2 6.8 16.8 7.9 14.8 7.8 11.5z');
    case 'sparkle': return R('M20 5Q22.5 17.5 35 20Q22.5 22.5 20 35Q17.5 22.5 5 20Q17.5 17.5 20 5z', 4) + C(20, 20, 8.5);
    case 'clover': return C(20, 12.6, 7.6) + C(27.4, 20, 7.6) + C(20, 27.4, 7.6) + C(12.6, 20, 7.6) + C(20, 20, 7);
    case 'heart': return R('M20 32C9.5 25 5.5 18.5 7.5 13.2 9.4 8.3 15.5 7.6 20 12.6 24.5 7.6 30.6 8.3 32.5 13.2 34.5 18.5 30.5 25 20 32z', 2);
    case 'flower': return [0, 60, 120, 180, 240, 300].map(t => C(20 + 8.6 * Math.cos(t * Math.PI / 180), 20 + 8.6 * Math.sin(t * Math.PI / 180), 6.4)).join('') + C(20, 20, 9);
    case 'egg': return P('M20 4.8C27.6 4.8 32.6 14 32.6 22 32.6 30 27 35.4 20 35.4 13 35.4 7.4 30 7.4 22 7.4 14 12.4 4.8 20 4.8z');
    case 'capsule': return `<rect x="4.5" y="11" width="31" height="18" rx="9" fill="${c}" transform="rotate(-10 20 20)"/>`;
    case 'wedge': return R('M21 8.5 32.5 30.5 7.5 30.5z', 7);
    case 'star': return R(starPath(5, 14, 7.6), 4.5);
    case 'hex': return R(starPath(3, 13, 13, 0), 6);
    case 'leaf': return P('M8 32C6.5 18.5 14.5 7.5 32.5 7.5 33.5 24 24.5 32.8 8 32z');
    default: return P('M21 5c8.6 0 14.6 6.4 14.1 15.6-.5 8.7-7.3 14.6-15.6 14.1S4.9 28 5.4 19.7C5.9 11 12.3 5 21 5z');
  }
}
function lookOf(a, main) {
  const keys = ['green', 'cyan', 'blue', 'violet', 'red', 'orange', 'yellow'], h = hashOf(a?.id);
  return { color: colorOf(a) || (a?.id && a.id === main ? 'magenta' : keys[h % keys.length]), shape: SHAPES.includes(a?.shape) ? a.shape : a?.shape === 'egg' ? 'teardrop' : ['circle', 'square', 'pebble'][h % 3] };
}
function svgFor(a, main) {
  const look = lookOf(a, main), c = COLORS[look.color], shape = look.shape;
  const nudge = { star: '-4.5 5', sparkle: '-4.5 6', wedge: '-4 8.5', capsule: '-1.5 4.5', hex: '-3 3', heart: '-1.5 3', clover: '-3 3.5', flower: '-2.5 3', cloud: '-2.5 4.5' }[shape];
  const eye = colorOf(a) === 'white' ? '#1a1a1a' : '#121212';
  return `<svg viewBox="0 0 40 40"><g class="fb">${shapeSvg(shape, c)}<g class="fe"><g${nudge ? ` transform="translate(${nudge})"` : ''}><rect x="19.5" y="11.7" width="3.8" height="7.4" rx="1.9" fill="${eye}" transform="rotate(-35 21.4 15.4)"/><rect x="27.1" y="8.6" width="3.2" height="6.9" rx="1.6" fill="${eye}" transform="rotate(-35 28.7 12.05)"/></g></g></g></svg>`;
}
const FACE = new Map(), mouse = { x: -1e4, y: -1e4, t: 0 };
addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = performance.now(); if (resting) { clearTimeout(resting); nextFrame(); } });
const spring = (st, k, target, dt, stiff = 90, damp = 0.72) => { const v = st[k + 'v'] || 0, x = st[k] || 0; const nv = v + (-2 * damp * Math.sqrt(stiff) * v - stiff * (x - target)) * dt; st[k + 'v'] = nv; st[k] = x + nv * dt; };
const FRAME_MS = 32, GLANCE_MS = 1600;
let lastFrame = performance.now(), opts = null, resting = 0;
const nextFrame = () => { resting = 0; requestAnimationFrame(animateFaces); };
const rest = ms => { clearTimeout(resting); resting = setTimeout(nextFrame, ms); };
function animate(o) { if (!opts) requestAnimationFrame(animateFaces); opts = o || {}; }
function animateFaces(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  const els = document.hidden || opts.asleep?.() ? [] : document.querySelectorAll('.face[data-fk] svg, .kf[data-fk] svg');
  const seenNow = [];
  for (const svg of els) { const r = svg.getBoundingClientRect(); if (r.width && r.bottom >= 0 && r.top <= innerHeight) seenNow.push([svg, r]); }
  const seen = seenNow.length; let moving = now - mouse.t < 2600, wake = now + 1000;
  for (const [svg, r] of seenNow) {
    const box = svg.parentElement, key = opts.key ? opts.key(box) : box.dataset.fk;
    let st = FACE.get(key); if (!st) { st = { seed: hashOf(key), next: 0, tx: 0, ty: 0, blinkAt: now + 1500 + Math.random() * 4000, blink: 1 }; FACE.set(key, st); }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, near = now - mouse.t < 2500, lid = Number(box.dataset.lid) || 1;
    if (box.gaze) { const dx = box.gaze[0] - cx, dy = box.gaze[1] - cy, d = Math.hypot(dx, dy) || 1, f = Math.min(1, d / 60); st.tx = dx / d * 3.2 * f; st.ty = dy / d * 2.6 * f; }
    else if (near) { const dx = mouse.x - cx, dy = mouse.y - cy, d = Math.hypot(dx, dy) || 1, f = Math.min(1, d / 240); st.tx = dx / d * 3.2 * f; st.ty = dy / d * 2.4 * f; }
    else if (now > st.next) { const k = Math.random(); st.tx = k < 0.35 ? 0 : (Math.random() * 2 - 1) * 3; st.ty = k < 0.35 ? 0 : (Math.random() * 2 - 1) * 2; st.next = (Math.floor(now / GLANCE_MS) + 1 + Math.floor(Math.random() * 3)) * GLANCE_MS; }
    spring(st, 'x', st.tx, dt); spring(st, 'y', st.ty, dt); spring(st, 'r', st.tx * 2.2, dt, 60, 0.6);
    if (now > st.blinkAt) { st.blinkStart = now; st.blinkAt = now + 2500 + Math.random() * 5000 + (Math.random() < 0.2 ? -2000 : 0); }
    const bt = st.blinkStart ? (now - st.blinkStart) / 150 : 2, blink = lid * (bt < 1 ? 1 - Math.sin(bt * Math.PI) * 0.9 : 1);
    const working = opts.working?.(box) ? Math.sin(now / 260 + st.seed) * 1.1 : 0;
    if (working || bt < 1 || Math.abs(st.x - st.tx) + Math.abs(st.y - st.ty) > .04 || Math.abs(st.xv) + Math.abs(st.yv) + Math.abs(st.rv) > .2) moving = true;
    wake = Math.min(wake, st.next, st.blinkAt);
    const fb = svg.querySelector('.fb'), fe = svg.querySelector('.fe');
    const bodyT = `translate(${(st.x * 0.35).toFixed(1)} ${(working + st.y * 0.25).toFixed(1)}) rotate(${st.r.toFixed(1)} 20 20)`;
    const sx = 1 - Math.min(0.3, Math.abs(st.x) * 0.07), eyesT = `translate(${(st.x * 1.25).toFixed(1)} ${st.y.toFixed(1)}) translate(${(25 * (1 - sx)).toFixed(1)} ${(13.8 * (1 - blink)).toFixed(1)}) scale(${sx.toFixed(2)} ${blink.toFixed(2)})`;
    if (fb && fb.getAttribute('transform') !== bodyT) fb.setAttribute('transform', bodyT);
    if (fe && fe.getAttribute('transform') !== eyesT) fe.setAttribute('transform', eyesT);
  }
  if (seen && moving) setTimeout(() => requestAnimationFrame(animateFaces), FRAME_MS - 12);
  else rest(seen ? Math.max(16, wake - now) : 1000);
}
window.BrokFaces = { COLORS, ALIAS, SHAPES, colorOf, hashOf, shapeSvg, svgFor, lookOf, animate };
})();
