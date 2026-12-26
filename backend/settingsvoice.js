// Settings, Voice: the sound check, who listens, who speaks, and how dictation is written. It names no engine: what
// each one can do comes with it from the backend (hearing.mjs, speaking.mjs).
(() => {
  const { esc, ICONS, seg, button, row, fold, toggle, wave } = Kit, { D, st, page, load, draw, problem, later, field, val, confirmFirst, at } = BrokSettings;
  const FIRST_VOICES = 4, POLL_MS = 500, SLOWEST = .8, FASTEST = 1.4, SAMPLE = "Hello, it's Brok. Your morning looks clear until ten, so I left the notes from yesterday on your desk.";
  const STYLES = [['very casual', 'As I text'], ['casual', 'Casual'], ['formal', 'Formal']], STYLE_NOTE = { 'very casual': 'lowercase, flowing, few full stops', casual: 'Relaxed, with normal capitals', formal: 'Full sentences, for documents' };
  const LANGUAGES = { many: 'about 100 languages' };
  const glyph = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const HERE = glyph('M5 5.500h14v10H5zM2.500 18.500h19'), ELSEWHERE = glyph('M4 5h16v6H4zM4 13h16v6H4zM7.500 8h.01M7.500 16h.01');
  const IN_USE = '<span class="b no" style="cursor:default">In use</span>';
  const big = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
  const logo = e => `<div class="logo">${BrokLogos[e.logo] ? `<img src="${BrokLogos[e.logo]}" width="18" height="18" alt="">` : e.local ? HERE : ELSEWHERE}</div>`;
  const of = id => ` data-e="${esc(id)}"`;
  const link = (name, text, v, more = '') => `<button type="button" class="lnk" data-do="${name}" data-v="${esc(v)}"${more}>${text}</button>`;
  let player = null, poll = 0;

  function hush() { player?.stop(); player = null; st.playing = ''; draw(); }
  async function hear(id) {
    const again = st.playing === id; hush(); if (again) return;
    const sound = BrokSpeaker.prepare(SAMPLE, { voice: id }), mine = player = BrokSpeaker.play(sound);
    st.playing = id; draw(); await mine.ended;
    if (player === mine) hush();
    if (sound.failed) toast('That voice could not be played just now');
  }

  // One engine, for either job: `use` is what choosing it does. An engine with settings of its own opens them below.
  function engineRow(e, using, use) {
    const more = e.keyed && e.ready ? link('go', 'Manage key', 'keys') : e.asks && e.ready ? link('voiceAsk', st.asking === e.id ? 'Close' : 'Change', e.id) : '';
    const right = e.id === using ? IN_USE : e.ready ? button(use, 'Use', { v: e.id }) : e.keyed ? button('go', 'Add a key', { v: 'keys', cls: 'pri' }) : e.asks ? button('voiceAsk', st.asking === e.id ? 'Close' : 'Set up', { v: e.id }) : '';
    return row(e.name, e.ready ? e.gives : e.needs, `${more}${right}`, { key: e.id, left: logo(e) });
  }
  function asksHtml(e) {
    const fields = e.asks.map(a => `<label class="ln"><span class="g">${esc(a.label)}</span>${field(`va-${e.id}-${a.id}`, e.answers[a.id], { hint: a.hint, label: a.label, width: '280px' })}</label>`).join('');
    return fold(st.asking === e.id, `<div class="bb">${fields}<div class="ln"><span class="g"></span>${button('voiceAnswer', 'Save', { v: e.id, cls: 'pri' })}</div></div>`, `ask-${e.id}`);
  }

  function modelRow(e, m, listening) {
    const p = m.installing, note = m.error && !p ? 'It could not be downloaded' : [m.hint, LANGUAGES[m.languages], big(m.bytes), m.credit].filter(Boolean).join(', ');
    const drop = `model:${m.id}`;
    const right = p ? `<div class="g" style="flex:0 0 150px"><div class="bar"><i style="transform:scaleX(${(p.done / Math.max(1, p.total)).toFixed(3)})"></i></div><small class="num">${Math.round(p.done / 1e6)} of ${Math.round(p.total / 1e6)} MB</small></div>${link('modelCancel', 'Stop', m.id, of(e.id))}`
      : m.installed ? `${button('modelRemove', st.sure === drop ? `Delete ${esc(m.name)}` : 'Delete', { v: m.id, cls: st.sure === drop ? 'red' : 'no', more: of(e.id) })}${listening && e.models.inUse === m.id ? IN_USE : button('modelUse', 'Use', { v: m.id, more: of(e.id) })}`
      : button('modelInstall', m.error ? 'Try again' : 'Install', { v: m.id, more: of(e.id) });
    return row(m.name, note, right, { key: `m-${m.id}` });
  }
  const modelsHtml = (e, listening) => e.models?.supported ? `<div class="under">${e.models.models.map(m => modelRow(e, m, listening)).join('')}</div>` : '';
  const installing = () => D.voice?.hearing.engines.some(e => e.models?.models.some(m => m.installing));

  function voiceRow(e, v, using) {
    const on = st.playing === v.id, face = v.pic ? `<span class="pic" style="background-image:url('${esc(v.pic)}')"></span>` : `<span class="pic ini">${esc(v.name[0] || '?')}</span>`;
    return row(v.name, v.accent, `${on ? wave : ''}${v.id === using ? IN_USE : button('useVoice', 'Use', { v: v.id, more: of(e.id) })}`,
      { key: v.id, left: button('hear', `${face}<span class="badge">${on ? ICONS.pause : ICONS.play}</span>`, { v: v.id, cls: 'vface', label: `${on ? 'Stop' : 'Hear'} ${v.name}` }) });
  }
  function voicesHtml(e) {
    const all = D.voices?.engine === e.id ? D.voices.voices : null;
    if (!all) return problem('voices') || later;
    const using = all.some(v => v.id === e.voice) ? e.voice : all[0]?.id, shown = st.allVoices ? all : [...all.filter(v => v.id === using), ...all.filter(v => v.id !== using)].slice(0, FIRST_VOICES), sp = st.speed ?? e.speed ?? 1;
    return `${shown.map(v => voiceRow(e, v, using)).join('')}${all.length > FIRST_VOICES ? `<button type="button" class="lnk" data-do="moreVoices" style="margin-top:8px">${st.allVoices ? 'Show fewer' : `Show all ${all.length} voices`}</button>` : ''}
      ${row('Speed', e.speeds ? '' : 'This voice has one speed', `<input type="range" min="${SLOWEST}" max="${FASTEST}" step="0.1" value="${sp}" aria-label="Speed" data-in="speed" data-ch="speedDone"${of(e.id)} style="--v:${((sp - SLOWEST) / (FASTEST - SLOWEST) * 100).toFixed(1)}%"${e.speeds ? '' : ' disabled'}><span class="num" style="width:36px;text-align:end">${Number(sp).toFixed(1)}×</span>`)}`;
  }

  const model = async (el, action, id) => { D.voice = await api('voice-model', { id: el.dataset.e, action, model: id }); draw(); };
  const fresh = () => { hush(); Object.assign(st, { allVoices: false, speed: undefined }); D.voices = null; load('voices'); };

  page('voice', {
    title: 'Voice', sub: 'How Brok hears you, sounds, and writes what you say.', needs: ['voice', 'prefs', 'voices'], enter: body => VoiceCheck.enter(body), leave: () => { hush(); clearTimeout(poll); poll = 0; VoiceCheck.leave(); },
    // A download is followed until it is in: the backend goes on with it behind its answer.
    after: body => { VoiceCheck.after(body); if (installing() && !poll) poll = setTimeout(() => { poll = 0; if (at('voice')) load('voice'); }, POLL_MS); },
    html: () => {
      const V = D.voice, P = D.prefs; if (!V) return `${VoiceCheck.html()}${problem('voice')}`;
      const H = V.hearing, S = V.speaking, speaker = S.engines.find(e => e.id === S.using);
      const listens = H.engines.filter(e => e.ready || !e.byHand).map(e => `${engineRow(e, H.using, 'hearWith')}${modelsHtml(e, H.using === e.id)}`).join('');
      const speaks = S.engines.map(e => `${engineRow(e, S.using, 'speakWith')}${e.asks ? asksHtml(e) : ''}`).join('');
      return `${VoiceCheck.html()}<div class="sec" id="who-listens"><h3>Who listens</h3><p>What turns your voice into words.</p><div style="margin-top:4px">${listens}</div></div>
        <div class="sec" id="who-speaks"><h3>Brok's voice</h3><p>What Brok speaks with.</p><div style="margin-top:4px">${speaks}</div>${speaker ? `<div style="margin-top:18px">${voicesHtml(speaker)}</div>` : ''}</div>
        ${P ? `<div class="sec"><h3>Dictation</h3>${row('Writing style', STYLE_NOTE[P.styles.messages], seg('style', STYLES, P.styles.messages, 'Writing style'))}${row('In email', STYLE_NOTE[P.styles.email], seg('mailStyle', STYLES, P.styles.email, 'Writing style in email'))}${row('Clean up with AI', 'Removes filler words and fixes names', toggle('flag', P.polish, 'Clean up with AI', 'polish'))}${row('Sounds', 'Small cues when Brok listens or finishes', toggle('flag', P.sounds, 'Sounds', 'sounds'))}</div>` : ''}`;
    },
    does: {
      ...VoiceCheck.does, hear, moreVoices: () => { st.allVoices = !st.allVoices; draw(); },
      hearWith: async id => { D.voice = await api('voice-hear-with', { id }); draw(); },
      speakWith: async id => { D.voice = await api('voice-speak-with', { id }); fresh(); },
      modelInstall: (id, el) => model(el, 'install', id), modelCancel: (id, el) => model(el, 'cancel', id), modelUse: (id, el) => model(el, 'use', id),
      modelRemove: (id, el) => confirmFirst(`model:${id}`) && model(el, 'remove', id),
      voiceAsk: id => { st.asking = st.asking === id ? '' : id; draw(); },
      voiceAnswer: async id => {
        const e = D.voice.speaking.engines.find(x => x.id === id), values = Object.fromEntries(e.asks.map(a => [a.id, val(`va-${id}-${a.id}`)]));
        D.voice = await api('voice-answer', { id, values });
        for (const a of e.asks) delete st.drafts[`va-${id}-${a.id}`];
        st.asking = ''; fresh();
      },
      useVoice: async (voice, el) => { D.voice = await api('voice-use', { id: el.dataset.e, voice }); draw(); },
      speed: v => { st.speed = +v; draw(); }, speedDone: async (v, el) => { D.voice = await api('voice-speed', { id: el.dataset.e, speed: +v }); st.speed = undefined; draw(); },
      style: async v => { D.prefs = await api('prefs', { styles: { messages: v, other: v } }); draw(); }, mailStyle: async v => { D.prefs = await api('prefs', { styles: { email: v } }); draw(); },
      flag: async v => { D.prefs = await api('prefs', { [v]: !D.prefs[v] }); draw(); },
    },
  });
})();
