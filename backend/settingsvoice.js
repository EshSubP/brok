// Settings, Voice: the sound check, who listens, who speaks, and how dictation is written. It names no engine: what
// each one can do comes with it from the backend (hearing.mjs, speaking.mjs).
// Each job's engines are rows, as the Models page lists where models come from, and each row opens a page of its own
// (voice/hear:<id>, voice/speak:<id>) with what that engine offers: its models, its voices, its settings.
(() => {
  const { esc, ICONS, seg, button, row, toggle, wave } = Kit, { D, st, page, load, draw, problem, later, field, val, confirmFirst, at } = BrokSettings;
  const POLL_MS = 500, SLOWEST = .8, FASTEST = 1.4, SAMPLE = "Hello, it's Brok. Your morning looks clear until ten, so I left the notes from yesterday on your desk.";
  const STYLES = [['very casual', 'As I text'], ['casual', 'Casual'], ['formal', 'Formal']], STYLE_NOTE = { 'very casual': 'lowercase, flowing, few full stops', casual: 'Relaxed, with normal capitals', formal: 'Full sentences, for documents' };
  const LANGUAGES = { many: 'about 100 languages' };
  // The two jobs: where the backend's state keeps each, what choosing an engine for it does, and what doing it is called.
  const JOBS = { hear: { of: () => D.voice.hearing, use: 'hearWith', doing: 'listens' }, speak: { of: () => D.voice.speaking, use: 'speakWith', doing: 'speaks' } };
  const glyph = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const HERE = glyph('M5 5.500h14v10H5zM2.500 18.500h19'), ELSEWHERE = glyph('M4 5h16v6H4zM4 13h16v6H4zM7.500 8h.01M7.500 16h.01');
  const IN_USE = '<span class="b no" style="cursor:default">In use</span>';
  const big = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
  const logo = e => `<div class="logo">${BrokLogos[e.logo] ? `<img src="${BrokLogos[e.logo]}" width="18" height="18" alt="">` : e.local ? HERE : ELSEWHERE}</div>`;
  const of = id => ` data-e="${esc(id)}"`;
  const link = (name, text, v, more = '') => `<button type="button" class="lnk" data-do="${name}" data-v="${esc(v)}"${more}>${text}</button>`;
  let player = null, poll = 0, asked = null;

  // The page's address, as { job, id }: both empty on the Voice page itself.
  const address = () => { const [job = '', id = ''] = st.sub.split(':'); return { job, id }; };
  // The engine whose page is open, as { job, e }, or null on the Voice page or before the backend has answered.
  function opened() {
    const { job, id } = address(), e = JOBS[job] && D.voice ? JOBS[job].of().engines.find(x => x.id === id) : null;
    return e ? { job, e } : null;
  }

  function hush() { player?.stop(); player = null; st.playing = ''; draw(); }
  async function hear(id) {
    const again = st.playing === id; hush(); if (again) return;
    const sound = BrokSpeaker.prepare(SAMPLE, { voice: id }), mine = player = BrokSpeaker.play(sound);
    st.playing = id; draw(); await mine.ended;
    if (player === mine) hush();
    if (sound.failed) toast('That voice could not be played just now');
  }
  // The voices of one engine, or of the one that speaks when id is empty. Only the answer last asked for is kept.
  function voicesOf(id) {
    const mine = asked = {}; D.voices = null; D.voicesErr = '';
    api('voice-voices', { id }).then(v => { if (asked === mine) { D.voices = v; draw(); } }, e => { if (asked === mine) { D.voicesErr = e.message; draw(); } });
  }
  const voicesHere = () => { const { job, id } = address(); voicesOf(job === 'speak' ? id : ''); };

  // Where an engine stands, in a word or two, at the right of its row.
  const standing = (e, using) => e.id === using ? 'In use' : e.models?.models.some(m => m.installing) ? 'Downloading' : e.ready ? 'Ready'
    : e.keyed ? 'Needs a key' : e.models?.supported ? 'No model yet' : e.asks ? 'Not set up' : 'Not available';
  // One engine, for either job, as a row that opens its page.
  const engineLink = (job, e, using) => `<button type="button" class="rw hv" data-k="${esc(`${job}:${e.id}`)}" data-do="go" data-v="${esc(`voice/${job}:${e.id}`)}">${logo(e)}<div class="g"><b>${esc(e.name)}</b><small>${esc(e.ready ? e.gives : e.needs)}</small></div><span class="dim stat">${standing(e, using)}</span><span class="fwd">${ICONS.chev(12)}</span></button>`;
  // At the top of an engine's page: whether it does the job, and the one thing to do about that.
  function engineState(job, e, using) {
    const more = e.keyed && e.ready ? link('go', 'Manage key', 'keys') : '';
    const right = e.id === using ? IN_USE : e.ready ? button(JOBS[job].use, 'Use', { v: e.id }) : e.keyed ? button('go', 'Add a key', { v: 'keys', cls: 'pri' }) : '';
    const title = e.id === using ? `Brok ${JOBS[job].doing} with this` : e.ready ? 'Ready to use' : 'Not ready yet';
    return row(title, e.ready ? e.gives : e.needs, `${more}${right}`, { key: 'state', left: logo(e) });
  }
  function asksHtml(e) {
    const fields = e.asks.map(a => `<label class="ln"><span class="g">${esc(a.label)}</span>${field(`va-${e.id}-${a.id}`, e.answers[a.id], { hint: a.hint, label: a.label, width: '280px' })}</label>`).join('');
    return `<div class="sec"><h3>Settings</h3><div class="bb">${fields}<div class="ln"><span class="g"></span>${button('voiceAnswer', 'Save', { v: e.id, cls: 'pri' })}</div></div></div>`;
  }

  function modelRow(e, m, listening) {
    const p = m.installing, note = m.error && !p ? 'It could not be downloaded' : [m.hint, LANGUAGES[m.languages], big(m.bytes), m.credit].filter(Boolean).join(', ');
    const drop = `model:${m.id}`;
    const right = p ? `<div class="g" style="flex:0 0 150px"><div class="bar"><i style="transform:scaleX(${(p.done / Math.max(1, p.total)).toFixed(3)})"></i></div><small class="num">${Math.round(p.done / 1e6)} of ${Math.round(p.total / 1e6)} MB</small></div>${link('modelCancel', 'Stop', m.id, of(e.id))}`
      : m.installed ? `${button('modelRemove', st.sure === drop ? `Delete ${esc(m.name)}` : 'Delete', { v: m.id, cls: st.sure === drop ? 'red' : 'no', more: of(e.id) })}${listening && e.models.inUse === m.id ? IN_USE : button('modelUse', 'Use', { v: m.id, more: of(e.id) })}`
      : button('modelInstall', m.error ? 'Try again' : 'Install', { v: m.id, more: of(e.id) });
    return row(m.name, note, right, { key: `m-${m.id}` });
  }
  const modelsHtml = (e, listening) => e.models?.supported ? `<div class="sec"><h3>Models</h3><p>Each runs on this Mac. Install one, then use it.</p><div class="rows" id="models">${e.models.models.map(m => modelRow(e, m, listening)).join('')}</div></div>` : '';
  const installing = () => D.voice?.hearing.engines.some(e => e.models?.models.some(m => m.installing));

  const faceOf = v => v.pic ? `<span class="pic" style="background-image:url('${esc(v.pic)}')"></span>` : `<span class="pic ini">${esc(v.name[0] || '?')}</span>`;
  const play = v => { const on = st.playing === v.id; return button('hear', `${faceOf(v)}<span class="badge">${on ? ICONS.pause : ICONS.play}</span>`, { v: v.id, cls: 'vface', label: `${on ? 'Stop' : 'Hear'} ${v.name}` }); };
  const voiceRow = (e, v, using) => row(v.name, v.accent, `${st.playing === v.id ? wave : ''}${v.id === using ? IN_USE : button('useVoice', 'Use', { v: v.id, more: of(e.id) })}`, { key: v.id, left: play(v) });
  const voicesOfEngine = e => D.voices?.engine === e.id ? D.voices.voices : null;
  const saved = (e, all) => all.some(v => v.id === e.voice) ? e.voice : all[0]?.id;
  // Every voice of an engine, and its speed. A voice is in use only while its engine speaks.
  function voicesHtml(e, speaking) {
    const all = voicesOfEngine(e);
    if (!all) return problem('voices') || later;
    const using = speaking ? saved(e, all) : null, sp = st.speed ?? e.speed ?? 1;
    return `<div class="sec"><h3>Voices</h3><div class="rows" id="voices">${all.map(v => voiceRow(e, v, using)).join('')}</div>
      ${row('Speed', e.speeds ? '' : 'This voice has one speed', `<input type="range" min="${SLOWEST}" max="${FASTEST}" step="0.1" value="${sp}" aria-label="Speed" data-in="speed" data-ch="speedDone"${of(e.id)} style="--v:${((sp - SLOWEST) / (FASTEST - SLOWEST) * 100).toFixed(1)}%"${e.speeds ? '' : ' disabled'}><span class="num" style="width:36px;text-align:end">${Number(sp).toFixed(1)}×</span>`)}</div>`;
  }
  // On the Voice page: the one voice Brok speaks with, and the way to the others.
  function voiceNow(e) {
    const all = voicesOfEngine(e), v = all?.find(x => x.id === saved(e, all));
    if (!v) return all ? '' : problem('voices');
    return `<div class="rows" id="voice-now">${row(v.name, v.accent, `${st.playing === v.id ? wave : ''}${link('go', `All ${all.length} voices`, `voice/speak:${e.id}`)}`, { key: 'now', left: play(v) })}</div>`;
  }

  function mainHtml() {
    const { hearing: H, speaking: S } = D.voice, P = D.prefs, speaker = S.engines.find(e => e.id === S.using);
    const listens = H.engines.filter(e => e.ready || !e.byHand).map(e => engineLink('hear', e, H.using)).join('');
    const speaks = S.engines.map(e => engineLink('speak', e, S.using)).join('');
    return `${VoiceCheck.html()}<div class="sec" id="who-listens"><h3>Who listens</h3><p>What turns your voice into words. Open one to set it up.</p><div class="rows srcs" id="listens">${listens}</div></div>
      <div class="sec" id="who-speaks"><h3>Brok's voice</h3><p>What Brok speaks with. Open one to hear its voices.</p>${speaker ? voiceNow(speaker) : ''}<div class="rows srcs" id="speaks">${speaks}</div></div>
      ${P ? `<div class="sec"><h3>Dictation</h3>${row('Writing style', STYLE_NOTE[P.styles.messages], seg('style', STYLES, P.styles.messages, 'Writing style'))}${row('In email', STYLE_NOTE[P.styles.email], seg('mailStyle', STYLES, P.styles.email, 'Writing style in email'))}${row('Clean up with AI', 'Removes filler words and fixes names', toggle('flag', P.polish, 'Clean up with AI', 'polish'))}${row('Sounds', 'Small cues when Brok listens or finishes', toggle('flag', P.sounds, 'Sounds', 'sounds'))}</div>` : ''}`;
  }
  function engineHtml({ job, e }) {
    const using = JOBS[job].of().using;
    const rest = job === 'hear' ? modelsHtml(e, using === e.id) : `${e.asks ? asksHtml(e) : ''}${e.ready ? voicesHtml(e, using === e.id) : ''}`;
    return `<div class="sec"><div class="rows" id="state">${engineState(job, e, using)}</div></div>${rest}`;
  }

  const model = async (el, action, id) => { D.voice = await api('voice-model', { id: el.dataset.e, action, model: id }); draw(); };
  const fresh = () => { hush(); st.speed = undefined; voicesHere(); };
  const onMain = () => !st.sub;

  page('voice', {
    title: () => opened()?.e.name || 'Voice', sub: () => st.sub ? '' : 'How Brok hears you, sounds, and writes what you say.', needs: ['voice', 'prefs'],
    // An engine's page can be opened before the backend has said which engines there are, so its voices are asked for
    // by the page's address. The sound check runs only on the Voice page itself.
    enter: body => { voicesHere(); if (onMain()) VoiceCheck.enter(body); },
    leave: () => { hush(); clearTimeout(poll); poll = 0; if (onMain()) VoiceCheck.leave(); },
    // A download is followed until it is in: the backend goes on with it behind its answer.
    after: body => { if (onMain()) VoiceCheck.after(body); if (installing() && !poll) poll = setTimeout(() => { poll = 0; if (at('voice')) load('voice'); }, POLL_MS); },
    html: () => {
      if (!D.voice) return onMain() ? `${VoiceCheck.html()}${problem('voice')}` : problem('voice') || later;
      const o = opened();
      return o ? engineHtml(o) : st.sub ? '<p class="dim" style="margin-top:18px">Brok no longer offers that.</p>' : mainHtml();
    },
    does: {
      ...VoiceCheck.does, hear,
      hearWith: async id => { D.voice = await api('voice-hear-with', { id }); draw(); },
      speakWith: async id => { D.voice = await api('voice-speak-with', { id }); fresh(); },
      modelInstall: (id, el) => model(el, 'install', id), modelCancel: (id, el) => model(el, 'cancel', id), modelUse: (id, el) => model(el, 'use', id),
      modelRemove: (id, el) => confirmFirst(`model:${id}`) && model(el, 'remove', id),
      voiceAnswer: async id => {
        const e = D.voice.speaking.engines.find(x => x.id === id), values = Object.fromEntries(e.asks.map(a => [a.id, val(`va-${id}-${a.id}`)]));
        D.voice = await api('voice-answer', { id, values });
        for (const a of e.asks) delete st.drafts[`va-${id}-${a.id}`];
        fresh();
      },
      useVoice: async (voice, el) => { D.voice = await api('voice-use', { id: el.dataset.e, voice }); draw(); },
      speed: v => { st.speed = +v; draw(); }, speedDone: async (v, el) => { D.voice = await api('voice-speed', { id: el.dataset.e, speed: +v }); st.speed = undefined; draw(); },
      style: async v => { D.prefs = await api('prefs', { styles: { messages: v, other: v } }); draw(); }, mailStyle: async v => { D.prefs = await api('prefs', { styles: { email: v } }); draw(); },
      flag: async v => { D.prefs = await api('prefs', { [v]: !D.prefs[v] }); draw(); },
    },
  });
})();
