window.BrokVoice = (() => {
  const RATE = 16000, FRAME = 1024, VOICE_PEAK = .02, SETTLE_MS = 2500, MIN_CLIP_BYTES = 2000;
  const URL_BASE = 'wss://api.elevenlabs.io/v1/speech-to-text/realtime';

  const tidy = t => String(t || '').replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trim();
  const relax = text => String(text || '').replace(/\p{Lu}[\p{L}\p{N}'’]*/gu, w => /^\p{Lu}{2,}|\p{Ll}\p{Lu}/u.test(w) ? w : w.toLowerCase()).replace(/(^|[^.])\.$/, '$1');
  function base64(buffer) {
    const bytes = new Uint8Array(buffer); let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  function pcm16(samples) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) { const v = Math.max(-1, Math.min(1, samples[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
    return out.buffer;
  }
  const peakOf = samples => { let peak = 0; for (const x of samples) peak = Math.max(peak, Math.abs(x)); return peak; };

  function socketUrl({ token, keyterms = [] }) {
    const q = new URLSearchParams({ model_id: 'scribe_v3_live', audio_format: 'pcm_16000', commit_strategy: 'manual', language_code: 'en', token });
    for (const term of keyterms) q.append('keyterms', term);
    return `${URL_BASE}?${q}`;
  }

  async function transcribeClip(blob) {
    if (blob.size < MIN_CLIP_BYTES) return '';
    const r = await fetch('/brok/app/transcribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audio: base64(await blob.arrayBuffer()), mime: blob.type }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || 'Could not write that down');
    return tidy(j.text);
  }

  async function listen({ agentId = '', onText = () => {}, onLevel = () => {}, silenceMs = 1800, emptyMs = 10_000, maxMs = 90_000 } = {}) {
    const session = fetch(`/brok/stt-token?agent=${encodeURIComponent(agentId)}`).then(r => r.json()).catch(() => ({}));
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ctx = new AudioContext({ sampleRate: RATE }), source = ctx.createMediaStreamSource(stream), tap = ctx.createScriptProcessor(FRAME, 1, 1);
    const clip = [], backup = new MediaRecorder(stream);
    const committed = [], queued = [], startedAt = Date.now();
    let partial = '', socket = null, failed = false, over = false, closed = false, heard = false, lastSoundAt = startedAt, settle = null, resolve, reject;
    const done = new Promise((res, rej) => { resolve = res; reject = rej; });
    done.catch(() => {});

    let relaxed = false;
    const look = text => relaxed ? relax(text) : text;
    const report = () => { const text = tidy(committed.concat(partial).join(' ')); onText({ text, shown: look(text), partial: tidy(partial) }); };
    const fail = () => { failed = true; settle?.(); };
    const push = (samples, commit = false) => {
      const message = JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: base64(pcm16(samples)), sample_rate: RATE, commit });
      if (socket?.readyState === 1) socket.send(message); else if (!failed) queued.push(message);
    };
    const closeAll = () => {
      closed = true;
      tap.onaudioprocess = null;
      try { tap.disconnect(); source.disconnect(); } catch {}
      ctx.close().catch(() => {});
      stream.getTracks().forEach(t => t.stop());
      if (socket && socket.readyState < 2) socket.close();
    };
    const stopBackup = () => new Promise(r => { if (backup.state === 'inactive') return r(); backup.onstop = r; backup.stop(); });

    async function stop() {
      if (over) return; over = true;
      tap.onaudioprocess = null;
      const clipReady = stopBackup();
      if (!failed) { push(new Float32Array(RATE / 10), true); await new Promise(r => { settle = r; setTimeout(r, SETTLE_MS); }); }
      await clipReady; closeAll();
      const live = tidy(committed.concat(partial).join(' '));
      if (live && !failed) return resolve(live);
      if (!heard) return resolve(live);
      transcribeClip(new Blob(clip, { type: backup.mimeType })).then(t => resolve(t || live), e => live ? resolve(live) : reject(e));
    }
    function cancel() { if (over) return; over = true; stopBackup(); closeAll(); resolve(null); }

    session.then(s => {
      if (closed || (over && !settle)) return;
      relaxed = !!s.relaxed;
      if (!s.token) return fail();
      socket = new WebSocket(socketUrl(s));
      socket.onopen = () => queued.splice(0).forEach(m => socket.send(m));
      socket.onerror = fail;
      socket.onclose = () => { if (!over) fail(); };
      socket.onmessage = e => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.error || /error$/.test(m.message_type || '')) return fail();
        if (m.message_type === 'partial_transcript' && m.text && m.text !== partial) { partial = m.text; heard = true; lastSoundAt = Date.now(); report(); }
        if (m.message_type === 'committed_transcript') { if (m.text) committed.push(m.text); partial = ''; report(); settle?.(); }
      };
    });

    backup.ondataavailable = e => e.data.size && clip.push(e.data);
    backup.start();
    tap.onaudioprocess = e => {
      const samples = new Float32Array(e.inputBuffer.getChannelData(0)), peak = peakOf(samples), at = Date.now();
      push(samples); onLevel(peak);
      if (peak > VOICE_PEAK) { heard = true; lastSoundAt = at; }
      if (heard && at - lastSoundAt > silenceMs) stop();
      else if (!heard && at - startedAt > emptyMs) cancel();
      else if (at - startedAt > maxMs) stop();
    };
    source.connect(tap); tap.connect(ctx.destination);
    return { done, stop, cancel, look };
  }
  return { listen };
})();
