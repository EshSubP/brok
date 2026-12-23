window.BrokEars = (() => {
  const HOME = new URL(document.currentScript.src).origin;
  const HINT = / \((?:([0-9a-f]{4}:[0-9a-f]{4})|(Built-in|Bluetooth|Virtual|Aggregate|AirPlay))\)$/i;
  const STAND_INS = ['default', 'communications'];
  const SAY = {
    blocked: 'Your Mac is not letting Brok listen. Fix it in Settings, Voice.',
    none: 'No microphone is connected. Plug one in, then try again.',
    busy: 'The microphone could not be opened. Another app may be using it. Check it in Settings, Voice.',
  };
  const CODE = { NotAllowedError: 'blocked', SecurityError: 'blocked', NotFoundError: 'none', NotReadableError: 'busy', AbortError: 'busy' };
  let saved = { mic: null, speaker: null, follow: true, quiet: true };

  const load = () => fetch(`${HOME}/brok/app/audio`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(r => r.json()).then(s => { if (!s.error) saved = s; }).catch(() => {});

  const clean = label => String(label || '').replace(/^(Default|Communications) - /, '').replace(HINT, '').trim();
  function sideOf(all, kind) {
    const here = all.filter(d => d.kind === kind), count = {};
    const real = here.filter(d => d.deviceId && !STAND_INS.includes(d.deviceId)).map((d, i) => {
      const base = clean(d.label) || `${kind === 'audioinput' ? 'Microphone' : 'Speaker'} ${i + 1}`;
      count[base] = (count[base] || 0) + 1;
      return { id: d.deviceId, group: d.groupId, base, name: count[base] > 1 ? `${base} ${count[base]}` : base, hint: (d.label.match(HINT)?.[2] || '').toLowerCase() };
    });
    const stand = here.find(d => d.deviceId === 'default'), called = clean(stand?.label);
    const usual = stand && (real.find(d => d.base === called && d.group === stand.groupId) || real.find(d => d.base === called)) || real[0] || null;
    return { real, usual };
  }
  async function list() {
    const all = await navigator.mediaDevices.enumerateDevices();
    return { mic: sideOf(all, 'audioinput'), speaker: sideOf(all, 'audiooutput') };
  }

  function pick(side, want) {
    const hit = want && side.real.find(d => d.name === want.name);
    if (!hit) return side.usual;
    const macMoved = saved.follow && want.usual !== side.usual?.name && side.real.some(d => d.name === want.usual);
    return macMoved ? side.usual : hit;
  }
  async function current() {
    const [now] = await Promise.all([list(), load()]);
    return { mic: pick(now.mic, saved.mic), speaker: pick(now.speaker, saved.speaker), now, saved };
  }

  function trouble(e) {
    const code = CODE[e?.name] || 'busy';
    return Object.assign(new Error(SAY[code]), { code });
  }
  async function mic(extra = {}) {
    const { mic: chosen, now } = await current();
    const audio = { echoCancellation: true, noiseSuppression: saved.quiet, autoGainControl: true, ...extra };
    const open = id => navigator.mediaDevices.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio });
    const own = chosen && chosen !== now.mic.usual ? chosen.id : '';
    try {
      const stream = await open(own).catch(e => { if (own && ['OverconstrainedError', 'NotFoundError'].includes(e.name)) return open(''); throw e; });
      stream.brokName = clean(stream.getAudioTracks()[0]?.label) || chosen?.name || 'your microphone';
      return stream;
    } catch (e) { throw trouble(e); }
  }

  let elsewhere = false;
  async function aim(player) {
    if (!player.setSinkId) return null;
    try {
      const { speaker, now } = await current(), id = speaker && speaker !== now.speaker.usual ? speaker.id : '';
      elsewhere = !!id;
      if ((player.sinkId || '') !== id) await player.setSinkId(id);
      return speaker;
    } catch { return null; }
  }

  return { list, load, pick, current, mic, aim, trouble, elsewhere: () => elsewhere };
})();
