// What a microphone hears, kept as plain samples and given as a WAV: the one kind of recording every engine that
// listens can read (pcm.mjs). The Brok window and the notch both record with it.
window.BrokTape = (() => {
  const RATE = 16000, FRAME = 1024, HEADER = 44, BYTES_A_SECOND = RATE * 2;

  function pcm16(samples) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) { const v = Math.max(-1, Math.min(1, samples[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
    return out.buffer;
  }
  function wav(frames) {
    const bytes = frames.reduce((n, f) => n + f.byteLength, 0), out = new Uint8Array(HEADER + bytes), h = new DataView(out.buffer);
    const tag = (at, word) => [...word].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
    tag(0, 'RIFF'); h.setUint32(4, 36 + bytes, true); tag(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
    h.setUint32(24, RATE, true); h.setUint32(28, BYTES_A_SECOND, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); tag(36, 'data'); h.setUint32(40, bytes, true);
    let at = HEADER;
    for (const f of frames) { out.set(new Uint8Array(f), at); at += f.byteLength; }
    return out.buffer;
  }
  const seconds = clip => (clip.byteLength - HEADER) / BYTES_A_SECOND;

  // Records until it is ended, which gives the WAV. `each` is handed every frame as it comes, as samples and as the
  // 16-bit sound made of them, for whoever also sends it on or watches its level.
  function record(stream, each = () => {}) {
    const ctx = new AudioContext({ sampleRate: RATE }), source = ctx.createMediaStreamSource(stream), tap = ctx.createScriptProcessor(FRAME, 1, 1), frames = [];
    let clip = null;
    tap.onaudioprocess = e => { const samples = e.inputBuffer.getChannelData(0), sound = pcm16(samples); frames.push(sound); each(samples, sound); };
    source.connect(tap); tap.connect(ctx.destination);
    function end() {
      if (clip) return clip;
      tap.onaudioprocess = null;
      try { tap.disconnect(); source.disconnect(); } catch {}
      ctx.close().catch(() => {});
      return clip = wav(frames);
    }
    return { end };
  }
  return { RATE, pcm16, wav, seconds, record };
})();
