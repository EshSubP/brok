window.BrokSpeaker = (() => {
  const RATE = 24000, BPS = RATE * 2, CHARS_PER_SEC = 15, MIN_LEAD = 0.15, MAX_LEAD = 3, FADE = 0.006, AIM_MS = 700;
  let lead = MIN_LEAD;
  const HOME = new URL(document.currentScript.src).origin, base = () => HOME;
  let shared = null;
  const output = () => {
    if (!shared) { const ctx = new AudioContext(); shared = { ctx, node: ctx.destination }; }
    return shared;
  };

  function warm() { fetch(`${base()}/brok/speak-warm`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {}); }

  function prepare(text, { voice } = {}) {
    const ac = new AbortController();
    const s = { text: String(text || ''), parts: [], bytes: 0, done: false, failed: false, wake: null, abort: () => ac.abort() };
    const nudge = () => { const w = s.wake; s.wake = null; if (w) w(); };
    (async () => {
      try {
        const r = await fetch(`${base()}/brok/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: s.text, voice }), signal: ac.signal });
        if (!r.ok || !r.body) throw new Error('speak ' + r.status);
        const reader = r.body.getReader();
        let odd = null;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          let chunk = value;
          if (odd) { chunk = new Uint8Array(odd.length + value.length); chunk.set(odd); chunk.set(value, odd.length); odd = null; }
          if (chunk.length % 2) { odd = chunk.slice(-1); chunk = chunk.slice(0, -1); }
          if (chunk.length) { s.parts.push(chunk); s.bytes += chunk.length; nudge(); }
        }
      } catch { s.failed = true; }
      s.done = true; nudge();
    })();
    return s;
  }

  function toBuffer(ctx, parts, fadeIn) {
    const n = parts.reduce((a, p) => a + p.length, 0) / 2;
    const buf = ctx.createBuffer(1, n, RATE), out = buf.getChannelData(0);
    let i = 0;
    for (const p of parts) { const v = new DataView(p.buffer, p.byteOffset, p.length); for (let k = 0; k < p.length; k += 2) out[i++] = v.getInt16(k, true) / 0x8000; }
    if (fadeIn) { const f = Math.min(n, Math.round(RATE * FADE)); for (let k = 0; k < f; k++) out[k] *= k / f; }
    return buf;
  }

  function play(s, { ctx, node, onProgress } = {}) {
    if (!ctx) ({ ctx, node } = output());
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    const sources = [];
    let ready = !window.BrokEars, taken = 0, takenBytes = 0, next = 0, startAt = 0, stopped = false, raf = 0, finish, dry = false, stalls = 0;
    const ended = new Promise(r => { finish = r; });
    const close = () => {
      if (stopped) return; stopped = true; cancelAnimationFrame(raf); s.wake = null;
      if (!stalls && s.done && !s.failed) lead = Math.max(MIN_LEAD, lead * 0.7);
      finish();
    };
    const estimate = () => Math.max(1, s.text.length / CHARS_PER_SEC);
    const tick = () => {
      if (stopped) return;
      if (startAt && onProgress) {
        const total = s.done ? next - startAt : Math.max(next - startAt, estimate());
        onProgress(Math.min(1, Math.max(0, (ctx.currentTime - startAt) / total)));
      }
      raf = requestAnimationFrame(tick);
    };
    const pump = () => {
      if (stopped || !ready) return;
      const ahead = startAt ? next - ctx.currentTime : 0;
      if (startAt && !s.done && ahead <= 0.02 && !dry) { dry = true; stalls++; lead = Math.min(MAX_LEAD, lead * 2 + 0.4); }
      if (!s.done && ahead <= 0.02 && (s.bytes - takenBytes) / BPS < lead) { s.wake = pump; return; }
      if (taken < s.parts.length) {
        const now = ctx.currentTime, resumed = next < now + 0.02;
        const buf = toBuffer(ctx, s.parts.slice(taken), resumed && startAt); taken = s.parts.length; takenBytes = s.bytes;
        const src = ctx.createBufferSource(); src.buffer = buf; src.connect(node);
        if (resumed) next = now + 0.05;
        dry = false;
        src.start(next);
        if (!startAt) startAt = next;
        next += buf.duration;
        sources.push(src);
      }
      if (!s.done) { s.wake = pump; return; }
      if (!startAt) return close();
      const last = sources[sources.length - 1];
      last.onended = close;
      setTimeout(close, Math.max(0, (next - ctx.currentTime) * 1000) + 400);
    };
    raf = requestAnimationFrame(tick);
    const start = () => { if (!ready) { ready = true; pump(); } };
    if (ready) pump(); else { BrokEars.aim(ctx).then(start, start); setTimeout(start, AIM_MS); }
    return {
      ended,
      stop() { if (stopped) return; s.abort(); for (const src of sources) { try { src.stop(); } catch {} } close(); },
    };
  }

  async function say(text, opts) { const h = play(prepare(text, opts), opts); await h.ended; }

  return { prepare, play, say, warm };
})();
