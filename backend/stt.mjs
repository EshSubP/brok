// Speech to text for dictation (StreamStt, bidi) and one-shot TranscribeAudio, by whichever engine hears: hearing.mjs.
import * as H from './hearing.mjs';
import { wav } from './pcm.mjs';

export const available = H.available;

export async function transcribePcm(pcm, language, rate) {
  if (!available() || pcm.length < 3200) return '';
  return H.transcribe(wav(pcm, rate), 'audio/wav', language).catch(() => '');
}
export const transcribeFile = (buf, mimeType, language) => H.transcribe(buf, mimeType, language);

// Bidi dictation session: feed(message) for each client message; emits partial/final texts via send().
function peak16(buf) {
  let max = 0;
  for (let i = 0; i + 1 < buf.length; i += 2) { const v = Math.abs(buf.readInt16LE(i)); if (v > max) max = v; }
  return max;
}

export function session(send) {
  let pcm = Buffer.alloc(0), lang = '', rate = 16000, lastLen = 0, busy = false, done = false, lastText = '', logged = 0;
  const partial = async () => {
    if (busy || done || pcm.length - lastLen < 16000) return; // >= 0.5 s of new audio
    busy = true; lastLen = pcm.length;
    const t = await transcribePcm(pcm, lang, rate); busy = false;
    if (!done && t && t !== lastText) { lastText = t; send({ text: t, isFinal: false, kind: 1 }); }
  };
  const timer = setInterval(partial, H.onThisComputer() ? 1500 : 2000);
  return {
    feed(m) {
      const p = m.payload;
      if (p.case === 'config') { lang = p.value.language; rate = p.value.sampleRateHz || 16000; send({ sessionStarted: true }); }
      else if (p.case === 'audio') {
        pcm = Buffer.concat([pcm, Buffer.from(p.value.pcm16)]);
        if (pcm.length - logged >= 32000) { logged = pcm.length; console.error(`[stt] bytes=${pcm.length} rate=${rate} peak=${peak16(pcm.subarray(-32000))}`); }
      }
      else if (p.case === 'control') return p.value.type === 2 ? 'cancel' : 'stop';
    },
    async finish(cancelled) {
      clearInterval(timer); if (cancelled) { done = true; return; }
      while (busy) await new Promise(r => setTimeout(r, 50));
      done = true; const t = await transcribePcm(pcm, lang, rate);
      send({ text: t || lastText, isFinal: true, kind: 3 });
    },
  };
}
