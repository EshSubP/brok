window.MeetRec = (() => {
  const RATE = 16000, FRAME = 4096, WAITING_MAX = 240, RETRY_MS = 1000, OVER = 4000;
  const http = new URL(document.currentScript.src).origin, socketBase = http.replace(/^http/, 'ws');
  let now = null, callStream = null, taken = '';
  const tell = hears => fetch(`${http}/brok/app/meet-set`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hears }) }).catch(() => {});

  async function openCall() {
    callStream = null;
    const s = await navigator.mediaDevices.getDisplayMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: { width: 16, height: 16, frameRate: 1 } });
    const track = s.getAudioTracks()[0];
    if (!track || track.readyState !== 'live') { s.getTracks().forEach(t => t.stop()); return false; }
    callStream = s;
    return true;
  }
  const micStream = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });

  function interleave(input) {
    const parts = Array.from({ length: input.numberOfChannels }, (_, i) => input.getChannelData(i)), out = new Int16Array(input.length * parts.length);
    for (let i = 0, k = 0; i < input.length; i++) for (const p of parts) { const v = Math.max(-1, Math.min(1, p[i])); out[k++] = v < 0 ? v * 0x8000 : v * 0x7fff; }
    return out.buffer;
  }
  function connect(job) {
    if (job.over) return;
    const ws = job.ws = new WebSocket(`${socketBase}/brok/meet-live?id=${encodeURIComponent(job.id)}&channels=${job.channels}`);
    ws.onopen = () => job.waiting.splice(0).forEach(b => ws.send(b));
    ws.onclose = e => { if (job.ws !== ws || job.over) return; if (e.code === OVER) { taken = job.id; return stop(); } setTimeout(() => connect(job), RETRY_MS); };
  }
  async function start(m, withCall) {
    const job = now = { id: m.id, waiting: [], over: false, streams: [] };
    let mic = null, call = null;
    try { mic = await micStream(); } catch {}
    if (withCall) { try { if (await withCall()) call = callStream; } catch {} }
    job.streams = [mic, call].filter(Boolean);
    if (job.over) return job.streams.forEach(s => s.getTracks().forEach(t => t.stop()));
    tell({ mic: !!mic, call: withCall ? !!call : null });
    if (!mic && !call) return;
    const ctx = job.ctx = new AudioContext({ sampleRate: RATE });
    job.channels = call ? 2 : 1;
    const merger = ctx.createChannelMerger(job.channels), tap = job.tap = ctx.createScriptProcessor(FRAME, job.channels, 1);
    const plug = (stream, at) => { const g = ctx.createGain(); g.channelCount = 1; g.channelCountMode = 'explicit'; ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(g); g.connect(merger, 0, at); return g; };
    if (mic) { job.mic = plug(mic, 0); mic.getAudioTracks()[0].onended = () => { if (!job.over) { stop(); start(m, withCall); } }; }
    if (call) { job.call = plug(call, 1); call.getAudioTracks()[0].onended = () => { if (!job.over) tell({ call: false }); }; }
    tap.onaudioprocess = e => {
      if (job.paused) return;
      const b = interleave(e.inputBuffer);
      if (job.ws?.readyState === 1) job.ws.send(b); else { job.waiting.push(b); if (job.waiting.length > WAITING_MAX) job.waiting.shift(); }
    };
    merger.connect(tap); tap.connect(ctx.destination);
    ctx.resume().catch(() => {});
    connect(job); shape(job, m);
  }
  function shape(job, m) {
    job.paused = !!m.paused;
    if (job.mic) job.mic.gain.value = m.mic ? 1 : 0;
    if (job.call) job.call.gain.value = m.call ? 1 : 0;
  }
  function stop() {
    const job = now; now = null; if (!job) return;
    job.over = true;
    if (job.tap) { job.tap.onaudioprocess = null; job.tap.disconnect(); }
    job.streams.forEach(s => s.getTracks().forEach(t => t.stop()));
    job.ctx?.close().catch(() => {}); job.ws?.close(); callStream = null;
  }
  function sync(m, host, withCall) {
    if (m && m.id === taken && m.recorder === false) taken = '';
    if (!m || m.host !== host || m.id === taken) return stop();
    if (now?.id === m.id) return shape(now, m);
    stop(); start(m, withCall);
  }
  return { sync, openCall };
})();
