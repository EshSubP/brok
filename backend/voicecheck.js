window.VoiceCheck = (() => {
  const { esc, button, row, toggle } = Kit, { draw, go } = BrokSettings;
  const FIRST_ROW = 30, MIN_ROWS = 3, LOW = 25, TURNED_UP = 75;
  const QUIET_END_MS = 1500, NOTHING_MS = 7000, LINE_MS = 16_000, LINE_DONE_MS = 450, NO_KEY_MS = 6000, REPLY_MS = 15_000, WATCH_MS = 2500, METER_MS = 50, HELLO_MS = 1300;
  const DEAD_PEAK = .0015, FAINT_PEAK = .01, LOUD_PEAK = .1, NEARLY_AS_CLEAR = .6, ENOUGH_WORDS = 5, CLEARLY_BETTER = 1.5;
  const hour = new Date().getHours(), PART = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  const LINE = `Good ${PART} Brok, what is on for today?`.split(' ');
  const REPLY = `${PART[0].toUpperCase()}${PART.slice(1)}! I hear you loud and clear.`;
  const REPLY_WORDS = REPLY.split(' ');

  const icon = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    usb: icon('<path d="M8 3h8v6H8zM6.5 9h11v8a4 4 0 0 1-4 4h-3a4 4 0 0 1-4-4zM10.500 5.800h.01M13.500 5.800h.01"/>'),
    mic: icon('<path d="M12 3a3.500 3.500 0 0 1 3.500 3.500v5a3.500 3.500 0 0 1-7 0v-5A3.500 3.500 0 0 1 12 3zM5 11.500a7 7 0 0 0 14 0M12 18.500V21M8.500 21h7"/>'),
    laptop: icon('<path d="M5 5.500h14v10H5zM2.500 18.500h19"/>'),
    monitor: icon('<path d="M3.500 4.500h17v11h-17zM12 15.500v4M8.500 19.500h7"/>'),
    head: icon('<path d="M4.500 14v-2a7.500 7.500 0 0 1 15 0v2M4.500 14h3v6h-1.500a1.500 1.500 0 0 1-1.500-1.500zM19.500 14h-3v6h1.500a1.500 1.500 0 0 0 1.500-1.500z"/>'),
    phone: icon('<path d="M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2"/>'),
    app: icon('<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4"/>'),
  };
  const isMic = name => /\bmic|microphone|podcast/i.test(name);
  const LOOK = {
    builtin: () => ['laptop', 'Built in'],
    usb: (d, side) => side === 'mic' ? (isMic(d.name) ? ['mic', 'USB microphone'] : ['usb', 'USB adapter']) : isMic(d.name) ? ['head', 'Headphone socket on the mic'] : ['usb', 'USB adapter'],
    monitor: () => ['monitor', 'Monitor'], bluetooth: () => ['head', 'Bluetooth'], airplay: () => ['monitor', 'AirPlay'], phone: () => ['phone', 'iPhone or iPad'], virtual: () => ['app', 'Made by an app'],
    other: (d, side) => side === 'mic' ? ['mic', 'Microphone'] : ['head', 'Speaker'],
  };
  const HINT_KIND = { 'built-in': 'builtin', bluetooth: 'bluetooth', virtual: 'virtual', aggregate: 'virtual', airplay: 'airplay' };
  const OPENS_BY_ITSELF = ['bluetooth', 'phone', 'virtual', 'airplay'];

  const v = { at: 'idle', run: 0, words: 0, said: 0, result: null, over: '', helloUntil: 0, copied: false, sliding: '' };
  let sound = null, host = null, watch = 0, waiting = 0, dropped = 0, recorder = null, player = null, meters = null, level = 0, voiceOut = null, threads = null, last = null;

  const using = side => sound?.[side].find(d => d.on);
  const known = (all, d, side) => all.find(x => x[side] && x.name === d.base);
  async function look() {
    const [now, system] = await Promise.all([BrokEars.current(), api('audio-devices').catch(() => ({ devices: [] }))]);
    const build = side => now.now[side].real.map(d => {
      const real = known(system.devices, d, side);
      return { name: d.name, base: d.base, id: d.id, kind: real?.kind || HINT_KIND[d.hint] || 'other', level: real?.[side].muted ? 0 : real?.[side].level ?? null, usual: d === now.now[side].usual, on: d === now[side] };
    });
    return { mic: build('mic'), speaker: build('speaker'), saved: now.saved };
  }
  async function refresh() {
    const next = await look().catch(() => null);
    if (!next || !host || v.sliding) return;
    const before = JSON.stringify(sound), was = using('mic')?.name;
    sound = next;
    if (v.at === 'live' && was && !sound.mic.some(d => d.name === was)) return finish('gone', { name: was });
    if (JSON.stringify(sound) !== before) draw();
  }

  const plain = w => w.toLowerCase().replace(/[^a-z']/g, '');
  const near = (said, want) => said === want || want === 'brok' && /^(br?o+[ck]+e?|b?rock|brogue?|bro)$/.test(said) || want === 'what' && said === "what's" || want === 'today' && said === 'day';
  function matched(text) {
    const words = text.split(/\s+/).map(plain).filter(Boolean); let at = 0, hits = 0, upTo = 0;
    LINE.map(plain).forEach((want, i) => { const found = words.findIndex((w, n) => n >= at && n < at + 4 && near(w, want)); if (found >= 0) { at = found + (words[found] === "what's" ? 0 : 1); hits++; upTo = i + 1; } });
    return { hits, upTo };
  }

  async function openMeters(run) {
    const ctx = new AudioContext(), mine = { ctx, streams: [], heard: new Map(), timer: 0 };
    meters = mine;
    await Promise.all(sound.mic.filter(d => d.on || !OPENS_BY_ITSELF.includes(d.kind)).map(async d => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: d.id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).catch(() => null);
      if (!stream) return;
      if (meters !== mine || run !== v.run) return stream.getTracks().forEach(t => t.stop());
      const listener = ctx.createAnalyser(); listener.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(listener);
      mine.streams.push(stream); mine.heard.set(d.name, { listener, data: new Float32Array(listener.fftSize), levels: [], peak: 0, now: 0 });
    }));
    if (meters !== mine) return;
    mine.timer = setInterval(() => {
      for (const m of mine.heard.values()) {
        m.listener.getFloatTimeDomainData(m.data);
        let sum = 0, peak = 0; for (const x of m.data) { sum += x * x; peak = Math.max(peak, Math.abs(x)); }
        m.now = Math.sqrt(sum / m.data.length); m.levels.push(m.now); m.peak = Math.max(m.peak, peak);
      }
    }, METER_MS);
  }
  function closeMeters() {
    const m = meters; meters = null; if (!m) return null;
    clearInterval(m.timer); m.streams.forEach(s => s.getTracks().forEach(t => t.stop())); m.ctx.close().catch(() => {});
    return new Map([...m.heard].map(([name, h]) => { const s = h.levels.sort((a, b) => a - b), at = f => s[Math.floor((s.length - 1) * f)] || 0; return [name, { peak: h.peak, clear: h.peak < FAINT_PEAK ? 0 : Math.min(40, at(.9) / Math.max(at(.1), 2e-4)) }]; }));
  }
  function better(heard, name) {
    const rivals = [...heard].filter(([n]) => n !== name && sound.mic.some(d => d.name === n && d.kind !== 'virtual')), top = Math.max(0, ...rivals.map(([, h]) => h.clear)), others = rivals.filter(([, h]) => h.clear >= top * NEARLY_AS_CLEAR).sort((a, b) => b[1].peak - a[1].peak)[0];
    return others && others[1].clear > 2 && others[1].clear > (heard.get(name)?.clear || 0) * CLEARLY_BETTER ? others[0] : '';
  }

  function halt() {
    v.run++; clearInterval(waiting); recorder?.cancel(); recorder = null; player?.stop(); player = null; closeMeters(); level = 0;
    voiceOut?.ctx.close().catch(() => {}); voiceOut = null;
  }
  function finish(code, facts = {}) {
    const heard = closeMeters() || last?.heard || new Map(); halt();
    last = { code, heard, at: new Date(), ...facts };
    Object.assign(v, { at: 'end', result: { code, best: better(heard, using('mic')?.name), ...facts }, copied: false }); draw();
  }

  async function hearLine(run) {
    recorder = await BrokVoice.listen({ silenceMs: QUIET_END_MS, emptyMs: NOTHING_MS, maxMs: LINE_MS, onLevel: p => { level = p; }, onText: ({ text }) => {
      if (run !== v.run) return;
      const { hits, upTo } = matched(text), rec = recorder;
      if (upTo > v.words) { v.words = upTo; draw(); }
      if (upTo === LINE.length && hits >= ENOUGH_WORDS) setTimeout(() => rec?.stop(), LINE_DONE_MS);
    } });
    const rec = recorder;
    if (run !== v.run) return rec.cancel();
    openMeters(run);
    return { text: await rec.done || '', loudest: rec.loudest(), wroteMs: rec.wroteMs() };
  }
  async function hearSound(run) {
    const stream = await BrokEars.mic();
    try { if (run === v.run) { await openMeters(run); await new Promise(r => setTimeout(r, NO_KEY_MS)); } } finally { stream.getTracks().forEach(t => t.stop()); }
    return { text: '', loudest: meters?.heard.get(using('mic')?.name)?.peak || 0 };
  }

  async function test() {
    halt(); last = null; const run = v.run;
    Object.assign(v, { at: 'live', words: 0, said: 0, result: null }); draw();
    host.querySelector('.talk')?.scrollIntoView({ block: 'nearest' });
    const fresh = await look().catch(() => null); if (run !== v.run) return; if (fresh) sound = fresh;
    if (!sound?.mic.length) return finish('none');
    let heard;
    try { heard = await (sound.saved.writes ? hearLine(run) : hearSound(run)); }
    catch (e) { if (run === v.run) finish(...(RESULTS[e.code] ? [e.code] : await serviceFault('unclear'))); return; }
    if (run !== v.run) return;
    const { hits } = matched(heard.text), mic = using('mic'), peak = meters?.heard.get(mic?.name)?.peak ?? heard.loudest, low = mic?.level !== null && mic?.level < LOW && peak < LOUD_PEAK;
    if (hits >= ENOUGH_WORDS) return answer(run, hits, heard.wroteMs);
    if (low) return finish('low', { level: mic.level, words: hits });
    if (peak < DEAD_PEAK) return finish('silent', { name: mic.name });
    if (!sound.saved.writes) return finish('key');
    if (peak < FAINT_PEAK) return finish('faint', { name: mic.name });
    const fault = heard.text ? ['unclear', { words: hits }] : await serviceFault('unclear');
    if (run === v.run) finish(...fault);
  }
  async function serviceFault(otherwise) {
    const { service } = await api('audio-service').catch(() => ({ service: 'down' }));
    return [{ none: 'key', refused: 'refused', offline: 'offline', down: 'down' }[service] || otherwise];
  }

  async function answer(run, hits, wroteMs = 0) {
    last = { heard: closeMeters() || last?.heard }; level = 0;
    const speaker = using('speaker');
    if (!sound.saved.talks) return finish('mute');
    if (speaker?.level === 0) return finish('hushed', { name: speaker.name });
    Object.assign(v, { at: 'reply', said: 0, words: LINE.length }); draw();
    const ctx = new AudioContext(), listener = ctx.createAnalyser(); listener.connect(ctx.destination);
    voiceOut = { ctx, listener, data: new Float32Array(listener.fftSize) };
    const words = BrokSpeaker.prepare(REPLY), mine = player = BrokSpeaker.play(words, { ctx, node: listener, onProgress: f => {
      const said = Math.min(REPLY_WORDS.length, Math.floor(f * REPLY_WORDS.length) + 1); if (run === v.run && said > v.said) { v.said = said; draw(); }
    } });
    await Promise.race([mine.ended, new Promise(r => setTimeout(r, REPLY_MS))]);
    if (run !== v.run) return;
    if (words.parts.length) return finish('good', { all: hits >= LINE.length - 1, name: speaker?.name || 'your speaker', wroteMs });
    const fault = await serviceFault('down'); if (run === v.run) finish(...fault);
  }

  const nearSpeaker = () => sound.speaker.find(d => d.kind === 'builtin' && !d.on) || sound.speaker.find(d => !d.on && ['usb', 'bluetooth', 'other'].includes(d.kind));
  const useMic = (best, title) => best ? [title || `Use ${best}`, 'mic', best] : null;
  const AGAIN = ['Try again', 'again'], REPORT = ['Copy a report', 'report'];
  const KEY = { title: 'Brok hears you, but cannot write it down', text: 'Turning your voice into words needs a Deepgram key or a model on this Mac, and there is neither yet.', acts: [['Choose one', 'listens'], REPORT] };
  const took = ms => ms ? ` It took ${(ms / 1000).toFixed(1)} seconds to write down.` : '';
  const computer = () => sound?.saved.mac === false ? 'Your computer' : 'Your Mac';
  const RESULTS = {
    good: r => ({ title: 'You two are good to go', text: `Brok heard ${r.all ? 'every word' : 'you'}, and answered through ${r.name}.${took(r.wroteMs)}`, acts: [['Done', 'done'], ['I did not hear Brok', 'unheard']] }),
    unheard: () => { const s = using('speaker'), other = nearSpeaker(); return { title: 'Brok answered, but not where you are', text: s ? `The sound went to ${s.name}${s.kind === 'monitor' ? ', which is a monitor' : ''}${s.level !== null && s.level < LOW ? `, and its volume is only ${s.level}%` : ''}.` : 'No speaker is connected.', acts: [other && [`Use ${other.name}`, 'speaker', other.name], ['Play it again', 'replay']] }; },
    low: r => ({ title: `Your microphone is turned down to ${r.level}%`, text: `${r.words ? `Brok only caught ${r.words} of ${LINE.length} words.` : 'Brok could not make out any words.'}${r.best ? ` ${r.best} picks you up much better.` : ''}`, acts: [['Turn it up', 'louder'], useMic(r.best) || REPORT] }),
    silent: r => ({ title: `${r.name} is silent`, text: r.best ? `No sound is coming from it at all. ${r.best} hears you well.` : 'No sound is coming from it at all. Check that it is plugged in and not muted, or choose another one above.', acts: [useMic(r.best) || AGAIN, REPORT] }),
    faint: r => ({ title: 'Brok can barely hear you', text: r.best ? `${r.best} picks you up much better.` : `Move closer to ${r.name}, or turn it up on the device itself.`, acts: [useMic(r.best) || AGAIN, r.best ? AGAIN : REPORT] }),
    unclear: r => ({ title: 'Brok did not catch that', text: r.best ? `${r.best} picks you up more clearly.` : 'Read the line out loud, close to the microphone.', acts: [AGAIN, useMic(r.best) || REPORT] }),
    blocked: () => sound?.saved.mac === false ? { title: 'Your computer is not letting Brok listen', text: 'Allow the microphone for Brok in your system settings, then try again.', acts: [AGAIN, REPORT] } : v.allowed ? { title: 'Your Mac needs Brok to start again', text: 'The microphone is allowed now. Quit Brok and open it again, then run this test.', acts: [AGAIN, REPORT] } : { title: 'Your Mac is not letting Brok listen', text: 'Switch on Brok in the list that opens. The test carries on by itself.', acts: [['Open System Settings', 'allow'], REPORT] },
    none: () => ({ title: 'No microphone is connected', text: 'Plug one in, and it shows up here by itself.', acts: [AGAIN, REPORT] }),
    busy: () => ({ title: 'The microphone could not be opened', text: 'Another app may be using it. Close that app, or choose another microphone above.', acts: [AGAIN, REPORT] }),
    gone: r => ({ title: `${r.name} was unplugged`, text: using('mic') ? `Brok listens to ${using('mic').name} now.` : 'Plug it back in, or connect another microphone.', acts: [AGAIN] }),
    key: () => KEY,
    refused: () => ({ title: 'Deepgram did not accept your key', text: 'Brok uses Deepgram to turn your voice into words. Copy the key again and replace the old one.', acts: [['Change the key', 'keys'], REPORT] }),
    offline: () => ({ title: 'Brok is offline', text: 'Your voice is turned into words online. Check your internet, then try again.', acts: [AGAIN, REPORT] }),
    down: () => ({ title: 'Deepgram is not answering', text: 'Your microphone works. The service that turns your voice into words does not answer right now. Try again in a few minutes.', acts: [AGAIN, REPORT] }),
    mute: () => ({ title: 'Brok hears you, but has no voice yet', text: 'Choose who speaks for Brok, further down this page.', acts: [['Choose a voice', 'speaks'], REPORT] }),
    hushed: r => ({ title: 'Your speaker is turned all the way down', text: `Brok heard you, but ${r.name} is at 0%.`, acts: [['Turn it up', 'volume'], REPORT] }),
  };

  function report() {
    const mic = using('mic'), speaker = using('speaker'), line = (d, side) => `- ${d.name} (${LOOK[d.kind](d, side)[1]})${d.level === null ? '' : `, ${d.level}%`}${d.on ? ', in use' : ''}${d.usual ? ', system default' : ''}${side === 'mic' && last.heard.has(d.name) ? `, loudest sound ${last.heard.get(d.name).peak.toFixed(4)}` : ''}`;
    return [`Brok voice report, ${last.at.toLocaleString('en-GB')}`, `Result: ${last.code}. ${RESULTS[last.code](v.result).title}`, `Words caught: ${v.words} of ${LINE.length}`, `Speaks into: ${mic?.name || 'nothing'}`, `Brok speaks from: ${speaker?.name || 'nothing'}`, `Switches with the computer: ${sound.saved.follow ? 'yes' : 'no'}. Cuts out noise: ${sound.saved.quiet ? 'yes' : 'no'}`, `Can write words down: ${sound.saved.writes ? 'yes' : 'no'}. Can speak: ${sound.saved.talks ? 'yes' : 'no'}`,
      'Microphones:', ...sound.mic.map(d => line(d, 'mic')), 'Speakers:', ...sound.speaker.map(d => line(d, 'speaker')), navigator.userAgent].join('\n');
  }

  const save = async patch => { sound.saved = await api('audio-set', patch); return refresh(); };
  async function choose(side, name) {
    const d = sound?.[side].find(x => x.name === name); if (!d) return;
    halt(); sound[side].forEach(x => { x.on = x === d; });
    Object.assign(v, { at: 'idle', result: null, helloUntil: side === 'speaker' ? Date.now() + HELLO_MS : 0 }); draw();
    await save({ [side]: d.usual && sound.saved.follow ? null : { name, usual: sound[side].find(x => x.usual)?.name } });
  }
  async function setLevel(side, value) {
    const d = using(side); if (!d) return;
    d.level = value; draw();
    if (!(await api('audio-level', { side, name: d.base, level: value })).ok) toast(`${d.name} could not be changed. Use its own buttons.`);
  }
  async function waitForPermission() {
    await post('/brok/permissions/open', { kind: 'microphone' });
    const run = v.run; clearInterval(waiting);
    waiting = setInterval(async () => {
      if (run !== v.run) return clearInterval(waiting);
      const p = await get('/brok/permissions').catch(() => ({}));
      if (run === v.run && p.microphone === 'granted') { clearInterval(waiting); v.allowed = true; test(); }
    }, 1500);
  }
  async function replay() { halt(); await refresh(); return answer(v.run, LINE.length); }
  const ACTS = {
    again: test, done: () => { halt(); Object.assign(v, { at: 'idle', result: null }); draw(); }, unheard: () => finish('unheard'), replay, keys: () => go('keys'), allow: waitForPermission,
    listens: () => host.querySelector('#who-listens')?.scrollIntoView({ block: 'start', behavior: Kit.calm() ? 'auto' : 'smooth' }), speaks: () => host.querySelector('#who-speaks')?.scrollIntoView({ block: 'start', behavior: Kit.calm() ? 'auto' : 'smooth' }),
    louder: async () => { await setLevel('mic', TURNED_UP); return test(); }, volume: async () => { await setLevel('speaker', 50); return replay(); },
    mic: async name => { await choose('mic', name); return test(); }, speaker: async name => { await choose('speaker', name); return replay(); },
    report: async () => { await navigator.clipboard.writeText(report()); v.copied = true; draw(); },
  };
  const does = {
    vcStart: test, vcAct: (_, el) => ACTS[el.dataset.act](el.dataset.arg), vcChoose: (name, el) => { if (Date.now() - dropped > 300) return choose(el.dataset.side, name); },
    vcSlide: (value, el) => { v.sliding = el.dataset.side; using(v.sliding).level = +value; draw(); }, vcSlid: async (value, el) => { v.sliding = ''; await setLevel(el.dataset.side, +value); },
    vcFollow: () => { const follow = !sound.saved.follow, pin = side => { const d = using(side); return d && (!follow || !d.usual) ? { name: d.name, usual: sound[side].find(x => x.usual)?.name } : null; }; return save({ follow, mic: pin('mic'), speaker: pin('speaker') }).then(draw); },
    vcQuiet: () => save({ quiet: !sound.saved.quiet }).then(draw),
  };

  const rows = () => Math.max(MIN_ROWS, sound?.mic.length || 0, sound?.speaker.length || 0);
  const topOf = (side, i) => FIRST_ROW + ((rows() - sound[side].length) / 2 + i) * VoiceThreads.ROW;
  const best = side => side === 'mic' ? v.result?.best : v.result?.code === 'unheard' ? nearSpeaker()?.name : '';
  function deviceHtml(side, d, i) {
    const [pic, text] = LOOK[d.kind](d, side), pick = !d.on && best(side) === d.name, over = v.over === `${side}${i}`;
    return `<button type="button" data-k="${side}${esc(d.name)}" class="dv ${side}${d.on ? ' on' : ''}${pick ? ' best' : ''}${over ? ' over' : ''}" style="top:${topOf(side, i)}px;--d:${60 * i}ms" data-do="vcChoose" data-side="${side}" data-v="${esc(d.name)}" aria-pressed="${d.on}" title="${esc(d.name)}"><i>${ICON[pic]}</i><span><b>${esc(d.name)}</b><small>${pick ? (side === 'mic' ? 'Hears you best' : 'Try this one') : text}</small></span></button>`;
  }
  function levelHtml(side, label, top) {
    const d = using(side); if (!d) return '';
    if (d.level === null) return `<div class="vol ${side}" data-k="lv${side}" style="top:${top}px"><span>${label}: use the buttons on the device</span></div>`;
    return `<label class="vol ${side}${side === 'mic' && d.level < LOW ? ' low' : ''}" data-k="lv${side}" style="top:${top}px"><span>${label}</span><input type="range" min="0" max="100" value="${d.level}" data-side="${side}" data-in="vcSlide" data-ch="vcSlid" style="--v:${d.level}%" aria-label="${side === 'mic' ? 'Microphone level' : 'Speaker volume'}"><span class="num">${d.level}%</span></label>`;
  }
  function talkHtml() {
    if (v.at === 'live') return `<div class="talk" data-k="live"><p class="cue pk up">Read this out loud</p><p class="big up b2">${LINE.map((w, i) => `<span class="wd${i < v.words ? ' on' : ''}">${esc(w)}</span>`).join(' ')}</p></div>`;
    if (v.at === 'reply') return `<div class="talk" data-k="reply"><p class="cue up">Brok is answering</p><p class="big">${REPLY_WORDS.slice(0, v.said).map((w, i) => `<span class="wd say" data-k="s${i}">${esc(w)}</span>`).join(' ')}</p></div>`;
    if (v.at === 'end') { const r = RESULTS[v.result.code](v.result); return `<div class="talk" data-k="end${v.result.code}"><h3 class="big up">${esc(r.title)}</h3><p class="why up b2">${esc(r.text)}</p><div class="acts up b3">${r.acts.filter(Boolean).map(([label, act, arg = ''], i) => button('vcAct', esc(act === 'report' && v.copied ? 'Copied' : label), { cls: i ? 'go' : 'pri go', more: ` data-act="${act}" data-arg="${esc(arg)}"` })).join('')}</div></div>`; }
    return `<div class="talk" data-k="idle"><h3 class="big up">Can you two hear each other?</h3><p class="why up b2">Read one line to Brok, and Brok answers. Drag a thread to plug in something else.</p><div class="up b3">${button('vcStart', 'Start the test', { cls: 'pri go', off: !sound })}</div></div>`;
  }
  const spoken = () => v.at === 'live' ? `Read this out loud: ${LINE.join(' ')}` : v.at === 'reply' ? 'Brok is answering' : v.at === 'end' ? (r => `${r.title}. ${r.text}`)(RESULTS[v.result.code](v.result)) : '';
  function html() {
    const height = FIRST_ROW + rows() * VoiceThreads.ROW, main = byId(S.main) || { id: S.main }, face = BrokFaces.lookOf(main, S.main), saved = sound?.saved;
    const side = (key, label) => `<div class="lab ${key}">${label}</div>${!sound ? '' : sound[key].map((d, i) => deviceHtml(key, d, i)).join('') || `<p class="nodev ${key}" style="top:${height / 2}px">${key === 'mic' ? 'No microphone connected' : 'No speaker connected'}</p>`}`;
    return `<div class="vc" data-k="vc"><div class="stage" role="group" aria-label="Microphone and speaker" style="height:${height + 60}px">${VoiceThreads.svg(face.shape, BrokFaces.COLORS[face.color])}${side('mic', 'You speak into')}${side('speaker', 'Brok speaks from')}
      ${levelHtml('mic', 'Your level', height + 32)}${levelHtml('speaker', 'Volume', height + 32)}${v.at === 'end' && ['key', 'refused'].includes(v.result.code) ? `<span class="huh" aria-hidden="true" style="top:${height / 2 - 100}px">?</span>` : ''}</div>
      ${talkHtml()}<div class="sr" role="status">${esc(spoken())}</div>
      ${saved ? `<div class="switches">${row(`Switch when ${saved.mac ? 'my Mac' : 'my computer'} switches`, 'Plug in a headset and Brok moves to it by itself', toggle('vcFollow', saved.follow, `Switch when ${saved.mac ? 'my Mac' : 'my computer'} switches`))}${row('Cut out background noise', 'Turn this off if you use a studio microphone', toggle('vcQuiet', saved.quiet, 'Cut out background noise'))}</div>` : ''}</div>`;
  }

  const FAINT = { faint: true, slack: 10 };
  const END_MOOD = {
    good: { mic: { level: .12 }, speaker: { level: .12 }, party: true, lid: .5 }, unheard: { mic: { level: .12 }, speaker: { cut: true }, rot: 10, look: 3, lid: 1.15 },
    low: { mic: { level: .07, faint: true }, speaker: FAINT, rot: -10, look: -3, lid: .45, lean: -14, size: 1.08 }, silent: { mic: { dull: true, slack: 40 }, speaker: FAINT, rot: -12, look: -3 },
    blocked: { mic: { cut: true }, speaker: FAINT, rot: 8, lid: .45, look: -2 }, key: { mic: { level: .5 }, speaker: FAINT, sway: true, rot: 10, look: 1 }, hushed: { mic: { level: .12 }, speaker: { dull: true, slack: 40 }, rot: 10, look: 3 },
  };
  Object.assign(END_MOOD, { faint: END_MOOD.low, unclear: END_MOOD.low, none: END_MOOD.blocked, busy: END_MOOD.blocked, gone: END_MOOD.blocked, refused: END_MOOD.key, offline: END_MOOD.key, down: END_MOOD.key, mute: END_MOOD.hushed });
  const hum = t => Math.max(0, Math.sin(t * 7) * .5 + Math.sin(t * 17) * .3 + .45) * (Math.sin(t * 1.9) < -.82 ? .1 : 1);
  function outLevel() {
    if (!voiceOut) return 0;
    voiceOut.listener.getFloatTimeDomainData(voiceOut.data);
    return Math.min(1, Math.sqrt(voiceOut.data.reduce((a, x) => a + x * x, 0) / voiceOut.data.length) * 7);
  }
  const mood = {
    place(el) {
      const W = el.clientWidth, inset = Math.min(250, Math.max(140, W / 2 - 148)) + 2, height = FIRST_ROW + rows() * VoiceThreads.ROW;
      return { W, inset, cx: W / 2, cy: FIRST_ROW + rows() * VoiceThreads.ROW / 2, r: Math.min(58, (W - inset * 2) * .2), height,
        rowY: i => { const side = i ? 'speaker' : 'mic', at = sound?.[side].findIndex(d => d.on) ?? -1; return at < 0 ? null : topOf(side, at) + VoiceThreads.FACE_Y; } };
    },
    now(t) {
      rings();
      const hello = Date.now() < v.helloUntil;
      if (v.at === 'live') { const loud = Math.min(1, Math.sqrt(level) * 1.6), quiet = using('mic')?.level < LOW && using('mic').level !== null; return { mic: { level: loud, faint: loud < .05, slack: loud < .05 ? 10 : 0 }, speaker: FAINT, rot: -7, look: -3, lid: quiet ? .6 : 1.1, lean: quiet ? -14 : 0, size: quiet ? 1.08 : 1 }; }
      if (v.at === 'reply') return { mic: FAINT, speaker: { level: outLevel() }, rot: 5, look: 3 };
      if (v.at === 'end') { const m = END_MOOD[v.result.code]; return { ...m, mic: { ...m.mic, level: (m.mic.level || 0) * hum(t) }, speaker: { ...m.speaker, level: (m.speaker.level || 0) * hum(t) } }; }
      return { mic: FAINT, speaker: hello ? { level: .8 * hum(t) } : FAINT, look: hello ? 2.4 : 0 };
    },
  };
  function rings() {
    for (const el of host?.querySelectorAll('.dv.mic') || []) {
      const loud = v.at === 'live' ? Math.min(1, Math.sqrt(meters?.heard.get(el.dataset.v)?.now || 0) * 2.4) : 0, want = loud > .04 ? `0 0 0 ${(loud * 12).toFixed(1)}px #ff7fbf40` : '';
      const dot = el.firstElementChild; if (dot.style.boxShadow !== want) dot.style.boxShadow = want;
    }
  }

  function grab(e) {
    const el = e.target.closest?.('.dv'); if (!el || e.button || !sound) return;
    const side = el.dataset.side, end = threads.ends[side === 'mic' ? 0 : 1], box = host.querySelector('.stage').getBoundingClientRect(), from = { x: e.clientX, y: e.clientY };
    const at = y => Math.max(0, Math.min(sound[side].length - 1, Math.round((y - box.top - topOf(side, 0) - VoiceThreads.FACE_Y) / VoiceThreads.ROW)));
    const off = new AbortController(), on = (type, fn) => addEventListener(type, fn, { signal: off.signal });
    const drop = pick => { off.abort(); if (!end.drag) return; end.drag = null; v.over = ''; dropped = Date.now(); draw(); if (pick) choose(side, pick); };
    on('pointermove', m => {
      if (!end.drag && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 6) return;
      end.drag = { x: m.clientX - box.left, y: m.clientY - box.top };
      const over = `${side}${at(m.clientY)}`; if (v.over !== over) { v.over = over; draw(); }
    });
    on('pointerup', u => drop(sound[side][at(u.clientY)]?.name)); on('pointercancel', () => drop());
  }

  function after(body) {
    for (const el of body.querySelectorAll('.vol input')) if (!v.sliding && +el.value !== using(el.dataset.side)?.level) el.value = using(el.dataset.side).level;
  }
  function enter(body) {
    host = body; Object.assign(v, { at: 'idle', result: null, over: '', sliding: '', allowed: false });
    threads ??= VoiceThreads.create(() => host, mood, i => i ? v.said : v.words);
    host.addEventListener('pointerdown', grab); navigator.mediaDevices.addEventListener('devicechange', refresh);
    watch = setInterval(() => { if (!document.hidden) refresh(); }, WATCH_MS);
    threads.start(); refresh();
  }
  function leave() {
    halt(); clearInterval(watch); threads?.stop();
    host?.removeEventListener('pointerdown', grab); navigator.mediaDevices.removeEventListener('devicechange', refresh); host = null;
    Object.assign(v, { at: 'idle', result: null });
  }
  return { html, after, enter, leave, does };
})();
