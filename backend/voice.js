window.BrokVoice = (() => {
  const { RATE } = BrokTape, VOICE_PEAK = .02, SETTLE_MS = 2500, MIN_CLIP_SECONDS = .25;
  const NOTHING_HEARS = 'Brok hears you, but has nothing to write your words down with. Add a Deepgram key or install a model in Settings, Voice.';
  const LIVE = `ws://${location.host || '127.0.0.1:8799'}/brok/stt-live`;

  const tidy = t => String(t || '').replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trim();
  const relax = text => String(text || '').replace(/\p{Lu}[\p{L}\p{N}'’]*/gu, w => /^\p{Lu}{2,}|\p{Ll}\p{Lu}/u.test(w) ? w : w.toLowerCase()).replace(/(^|[^.])\.$/, '$1');
  function base64(buffer) {
    const bytes = new Uint8Array(buffer); let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  const peakOf = samples => { let peak = 0; for (const x of samples) peak = Math.max(peak, Math.abs(x)); return peak; };

  // Everything said, as one recording: what an engine with no live words is given, and what a live one falls back on.
  async function transcribeClip(clip) {
    if (BrokTape.seconds(clip) < MIN_CLIP_SECONDS) return '';
    const r = await fetch('/brok/app/transcribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audio: base64(clip), mime: 'audio/wav' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || 'Could not write that down');
    return tidy(j.text);
  }

  async function listen({ agentId = '', onText = () => {}, onLevel = () => {}, silenceMs = 1800, emptyMs = 10_000, maxMs = 90_000 } = {}) {
    const session = fetch(`/brok/stt-token?agent=${encodeURIComponent(agentId)}`).then(r => r.json()).catch(() => ({}));
    const stream = await BrokEars.mic();
    const committed = [], queued = [], startedAt = Date.now();
    let partial = '', socket = null, failed = false, over = false, closed = false, heard = false, lastSoundAt = startedAt, loudest = 0, wroteMs = 0, settle = null, resolve, reject;
    const done = new Promise((res, rej) => { resolve = res; reject = rej; });
    done.catch(() => {});

    let relaxed = false;
    const look = text => relaxed ? relax(text) : text;
    const report = () => { const text = tidy(committed.concat(partial).join(' ')); onText({ text, shown: look(text), partial: tidy(partial) }); };
    const fail = () => { failed = true; settle?.(); };
    const send = message => { if (socket?.readyState === 1) socket.send(message); else if (!failed) queued.push(message); };
    const tape = BrokTape.record(stream, (samples, sound) => {
      const peak = peakOf(samples), at = Date.now();
      send(sound); onLevel(peak);
      loudest = Math.max(loudest, peak);
      if (peak > VOICE_PEAK) { heard = true; lastSoundAt = at; }
      if (heard && at - lastSoundAt > silenceMs) stop();
      else if (!heard && at - startedAt > emptyMs) cancel();
      else if (at - startedAt > maxMs) stop();
    });
    const closeAll = () => {
      closed = true;
      tape.end();
      stream.getTracks().forEach(t => t.stop());
      if (socket && socket.readyState < 2) socket.close();
    };

    async function stop() {
      if (over) return; over = true;
      const said = tape.end();
      if (!failed) { send(BrokTape.pcm16(new Float32Array(RATE / 2))); send(JSON.stringify({ type: 'Finalize' })); await new Promise(r => { settle = r; setTimeout(r, SETTLE_MS); }); }
      closeAll();
      const live = tidy(committed.concat(partial).join(' '));
      if (live && !failed) return resolve(live);
      if (!heard) return resolve(live);
      const asked = Date.now();
      transcribeClip(said).then(t => { wroteMs = Date.now() - asked; resolve(t || live); }, e => live ? resolve(live) : reject(e));
    }
    function cancel() { if (over) return; over = true; closeAll(); resolve(null); }

    session.then(s => {
      if (closed || (over && !settle)) return;
      relaxed = !!s.relaxed;
      if (s.able === false) { over = true; closeAll(); return reject(new Error(NOTHING_HEARS)); }
      if (!s.live) return fail();
      socket = new WebSocket(`${LIVE}?agent=${encodeURIComponent(agentId)}`);
      socket.onopen = () => queued.splice(0).forEach(m => socket.send(m));
      socket.onerror = fail;
      socket.onclose = () => { if (!over) fail(); };
      socket.onmessage = e => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'Error') return fail();
        if (m.type !== 'Results') return;
        const text = m.channel?.alternatives?.[0]?.transcript || '';
        if (m.is_final) { if (text) committed.push(text); partial = ''; report(); if (m.from_finalize) settle?.(); }
        else if (text && text !== partial) { partial = text; heard = true; lastSoundAt = Date.now(); report(); }
      };
    });

    return { done, stop, cancel, look, name: stream.brokName, loudest: () => loudest, seconds: () => (Date.now() - startedAt) / 1000, wroteMs: () => wroteMs };
  }
  return { listen };
})();
