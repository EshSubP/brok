window.Dictate = (() => {
  const BARS = 5, PAUSE_MS = 350, SETTLE_ANIMATION_MS = 260, POLISH_WAIT_MS = 8500, NOTICE_S = 3;
  const LIMITS = { silenceMs: 30_000, emptyMs: 12_000, maxMs: 180_000 };
  const box = $('input'), ghost = $('ghost'), frame = box.closest('.frame'), micBtn = $('mic'), say = $('voiceSay');
  const bars = [...micBtn.querySelectorAll('.bars i')];
  let state = 'idle', run = 0, recorder = null, before = '', after = '', agent = '', levels = [], guess = null, guessTimer = 0, last = null, landed = false, finishing = null;

  const key = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();
  const joined = said => before + (before && said && !/\s$/.test(before) ? ' ' : '') + said + (after && said && !/^\s/.test(after) ? ' ' : '') + after;

  function setState(next) {
    state = next;
    frame.dataset.voice = next;
    box.readOnly = next !== 'idle';
    micBtn.disabled = next === 'polishing';
    micBtn.title = next === 'listening' ? 'Stop and keep the text' : 'Speak';
    micBtn.setAttribute('aria-label', micBtn.title);
    micBtn.setAttribute('aria-pressed', String(next === 'listening'));
    $('attach').title = next === 'idle' ? 'Add files' : 'Cancel';
    $('attach').setAttribute('aria-label', $('attach').title);
    say.textContent = next === 'listening' ? 'Listening' : next === 'polishing' ? 'Tidying up what you said' : '';
    renderComposer();
  }

  function span(className, text) { const el = document.createElement('span'); el.className = className; el.textContent = text; return el; }
  function paint(said, { partial = '', changedFrom = null } = {}) {
    const [head, words, tail] = ghost.children;
    const list = said.match(/\S+\s*/g) || [];
    const firstPartial = list.length - (partial.match(/\S+/g) || []).length;
    const lead = joined(said).slice(0, joined(said).indexOf(said, before.length));
    if (head.textContent !== lead) head.textContent = lead;
    const old = changedFrom && new Set(key(changedFrom).split(' '));
    list.forEach((text, i) => {
      let el = words.children[i];
      const isNew = !el || (old && !old.has(key(text)));
      if (isNew) { const made = span('w in', text); el ? el.replaceWith(made) : words.append(made); el = made; }
      else if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('soft', i >= firstPartial);
    });
    while (words.children.length > list.length) words.lastChild.remove();
    tail.textContent = said ? joined(said).slice(lead.length + said.length) : after;
    ghost.classList.toggle('waiting', !said);
  }

  function write(said) {
    box.value = said ? joined(said) : before + after;
    grow();
    box.scrollTop = ghost.scrollTop = after ? box.scrollTop : box.scrollHeight;
    renderComposer();
  }

  function showLevel(peak) {
    levels = [...levels, Math.min(1, Math.sqrt(peak) * 1.1)].slice(-BARS);
    bars.forEach((bar, i) => { bar.style.transform = `scaleY(${.18 + .82 * (levels[levels.length - 1 - Math.abs(i - (BARS >> 1))] || 0)})`; });
  }

  const polish = text => Promise.race([
    api('dictate-polish', { text, agentId: agent, before }).then(r => r.text || '').catch(() => ''),
    new Promise(r => setTimeout(() => r(''), POLISH_WAIT_MS)),
  ]);
  function guessPolish(text) {
    clearTimeout(guessTimer);
    guessTimer = setTimeout(() => { if (key(text) && guess?.key !== key(text)) guess = { key: key(text), result: polish(text) }; }, PAUSE_MS);
  }

  function reset() {
    clearTimeout(guessTimer);
    recorder = null; guess = null; levels = [];
    bars.forEach(b => { b.style.transform = ''; });
    setState('idle');
  }
  function clearGhost() { ghost.classList.remove('waiting'); for (const part of ghost.children) part.textContent = ''; }

  async function start() {
    if (state !== 'idle') return;
    const me = ++run;
    const focused = document.activeElement === box, from = focused ? box.selectionStart : box.value.length, to = focused ? box.selectionEnd : from;
    before = box.value.slice(0, from); after = box.value.slice(to); agent = cur; last = null; landed = false;
    clearGhost(); paint(''); setState('listening');
    box.focus({ preventScroll: true });
    try {
      const made = await BrokVoice.listen({ ...LIMITS, agentId: agent, onLevel: p => { if (me === run) showLevel(p); },
        onText: ({ text, shown, partial }) => { if (me !== run || state !== 'listening') return; write(shown); paint(shown, { partial }); ghost.scrollTop = box.scrollTop; guessPolish(text); } });
      if (me !== run) return made.cancel();
      recorder = made;
      finishing = made.done.then(text => finish(me, text), e => { if (me === run) { write(''); clearGhost(); reset(); toast(e.message); } });
    } catch (e) {
      if (me !== run) return;
      clearGhost(); reset(); toast(e.message);
    }
  }

  async function finish(me, heard) {
    if (me !== run) return;
    if (!heard) { if (recorder.seconds() > NOTICE_S) toast(`Brok heard nothing from ${recorder.name}. Check it in Settings, Voice.`); write(''); clearGhost(); reset(); box.focus(); return; }
    const shown = recorder ? recorder.look(heard) : heard;
    write(shown); paint(shown); setState('polishing');
    const asked = await api('dictate-language', { said: heard }).catch(() => ({}));
    if (me !== run) return;
    if (asked.switched) { write(''); clearGhost(); reset(); box.focus(); toast(asked.message); return; }
    const ready = guess?.key === key(heard) ? guess.result : polish(heard);
    const text = await ready || shown;
    if (me !== run) return;
    write(text); paint(text, { changedFrom: heard }); reset();
    last = { agent, text }; landed = true;
    const caret = box.value.length - after.length;
    box.focus(); box.setSelectionRange(caret, caret);
    frame.dataset.voice = 'landing';
    setTimeout(() => { if (me === run && state === 'idle') { frame.dataset.voice = 'idle'; clearGhost(); } }, SETTLE_ANIMATION_MS);
    saveDraft(); renderList();
  }

  async function stop() { if (state === 'listening') { setState('polishing'); recorder ? recorder.stop() : cancel(); } await finishing; return landed; }
  function cancel() {
    if (state === 'idle') return;
    run++; recorder?.cancel();
    write(''); clearGhost(); reset(); box.focus();
  }
  function leave() {
    if (state === 'idle') return;
    run++; recorder?.cancel(); clearGhost(); reset();
  }
  function sent(text) {
    if (last?.agent === cur && text && !text.includes(last.text)) api('dictate-learn', { heard: last.text, sent: text }).then(r => { if (r.learned?.length) toast(`Brok will remember ${r.learned.join(', ')}`); }).catch(() => {});
    last = null;
  }

  micBtn.onmousedown = e => e.preventDefault();
  micBtn.onclick = () => state === 'listening' ? stop() : start();
  box.addEventListener('input', () => { if (frame.dataset.voice === 'landing') { frame.dataset.voice = 'idle'; clearGhost(); } });
  box.addEventListener('scroll', () => { ghost.scrollTop = box.scrollTop; });
  addEventListener('keydown', e => { if (e.key === 'Escape' && state !== 'idle') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); } }, true);
  setState('idle');
  return { active: () => state !== 'idle', stop, cancel, leave, sent };
})();
