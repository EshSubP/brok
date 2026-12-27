// The card on which the user says yes to a watch (watch.mjs), and the list of watches on the Routines page. The card is
// Brok's own question, not a card a Bot made: nothing is watched until Start watching is pressed.
(() => {
  const { esc, paint } = Kit;
  const NUMBERS = ['below', 'above'];
  const lower = t => t.charAt(0).toLowerCase() + t.slice(1), upper = t => t.charAt(0).toUpperCase() + t.slice(1);
  const btn = (act, text, v, cls = '', more = '') => `<button type="button" class="btn ${cls}" data-w="${act}" data-v="${esc(v)}"${more}>${text}</button>`;
  const pick = (act, on, text, v) => `<button type="button" aria-pressed="${!!on}" data-w="${act}" data-v="${esc(v)}">${esc(text)}</button>`;
  const group = (label, inner) => `<span>${label}</span><div class="picks" role="group" aria-label="${label}">${inner}</div>`;

  function ask(d, bot) {
    const { cond } = d, busy = d.status === 'busy', id = esc(d.id), typed = cond.value !== undefined;
    const sees = d.kind === 'email' ? 'Only unread email counts.' : d.count !== null ? `${d.count} on the list now.` : d.part ? `It says “${esc(d.text)}” now.` : '';
    return `<h4>${esc(d.name)}</h4><p class="soft">${esc(bot)} would like to watch this for you. ${esc(d.where)}${sees ? `. ${sees}` : ''}</p>
      ${d.missed ? `<p class="soft">“${esc(d.missed)}” is not on the page as Brok reads it, so the whole page is watched unless you choose a part.${d.why ? ` ${esc(d.why)}` : ''}</p>` : ''}
      <div class="opts">
        ${d.parts.length ? group('Watch', d.parts.map(p => pick('part', p.path === d.part, p.text, p.path)).join('') + pick('part', !d.part, 'All of the page', '')) : ''}
        ${group('Tell me when', d.conds.map(c => pick('is', c.is === cond.is, c.say, `${c.is}|${c.value ?? ''}`)).join(''))}
        ${typed ? `<label for="wv-${id}">${NUMBERS.includes(cond.is) ? 'Amount' : 'Words'}</label><input id="wv-${id}" autocomplete="off" maxlength="200" data-wc="value" data-v="${cond.is}" value="${esc(cond.value)}">` : ''}
        ${group('Look', d.often.map(o => pick('every', o.every === d.every, upper(o.say), o.every)).join(''))}
        <label for="wt-${id}">Then</label><textarea id="wt-${id}" rows="${Math.min(12, Math.max(1, Math.ceil(d.then.length / 48)))}" maxlength="1200" placeholder="Only tell me. Or say what your Bot should do, such as check other shops" data-wc="then">${esc(d.then)}</textarea>
      </div>
      ${d.fault ? `<p class="bad" role="alert">${esc(d.fault)}</p>` : ''}
      <div class="btns">${btn('start', busy ? 'Taking a first look' : 'Start watching', d.id, 'pri', busy ? ' disabled' : '')}${btn('no', 'Not now', d.id, '', busy ? ' disabled' : '')}</div>`;
  }
  const DONE = {
    on: (d, bot) => `<h4>${bot} is watching ${esc(d.name)}</h4><p class="soft">Brok looks ${esc(d.often.find(o => o.every === d.every).say)} and tells you when: ${esc(lower(d.conds.find(c => c.is === d.cond.is).say))}.${d.already ? ' That is so already, so you hear when it next becomes so.' : ''}</p><div class="btns"><button type="button" class="btn" data-page="routines">See what is watched</button></div>`,
    no: d => `<p class="soft">You chose not to watch ${esc(d.name)}.</p>`,
    gone: d => `<p class="soft">The offer to watch ${esc(d.name)} is no longer open. Ask again if you still want it.</p>`,
  };
  function askHtml(r) {
    const d = r.b.message.draft, bot = byId(d.agentId)?.name || 'Your Bot', st = DONE[d.status] ? d.status : 'ask';
    return `<div class="row" data-morph="w" data-row="${esc(r.id)}" data-draft="${esc(d.id)}" data-st="${st}"><div class="who">${st === 'ask' ? 'Question from the Brok app' : 'Watching'}</div><section class="shown wask">${st === 'ask' ? ask(d, bot) : DONE[st](d, esc(bot))}</section></div>`;
  }

  // A change a Bot wants to a watch the user has already agreed to.
  const CHANGE = {
    ask: (c, bot) => `<h4>Change the watch on ${esc(c.name)}?</h4><p class="soft">${bot} would like to change this. ${esc(c.where)}. It stays as it is until you agree.</p>
      <div class="rows">${c.rows.map(r => `<div class="chg"><b>${esc(r.label)}</b><span>From</span><p>${esc(r.from)}</p><span>To</span><p>${esc(r.to)}</p></div>`).join('')}</div>
      ${c.fault ? `<p class="bad" role="alert">${esc(c.fault)}</p>` : ''}
      <div class="btns">${btn('yes', 'Change it', c.id, 'pri')}${btn('keep', 'Leave it as it is', c.id)}</div>`,
    yes: c => `<p class="soft">You agreed to the change to the watch on ${esc(c.name)}.</p>`,
    no: c => `<p class="soft">You left the watch on ${esc(c.name)} as it was.</p>`,
    gone: c => `<p class="soft">This change to the watch on ${esc(c.name)} is no longer open.</p>`,
  };
  function changeHtml(r) {
    const c = r.b.message.change;
    return `<div class="row" data-morph="w" data-row="${esc(r.id)}" data-st="${c.status}"><div class="who">${c.status === 'ask' ? 'Question from the Brok app' : 'Watching'}</div><section class="shown wask">${CHANGE[c.status](c, esc(byId(c.agentId)?.name || 'Your Bot'))}</section></div>`;
  }

  function state(w) {
    if (w.fault) return w.fault;
    if (!w.on) return 'Paused';
    if (w.busy) return 'Looking now';
    return `${w.changedAt ? `Last change ${lower(when(w.changedAt))}` : 'No change yet'}. Last looked ${lower(when(w.lookedAt))}`;
  }
  const line = w => `<div class="line" data-k="${esc(w.id)}"><div class="nm"><b>${esc(w.name)}</b><small>${esc(w.where)}, ${esc(w.often)}. Tells you when: ${esc(lower(w.tells))}</small><small${w.fault ? ' class="bad"' : ''}>${esc(state(w))}</small></div>${btn('now', 'Look now', w.id, '', w.busy ? ' disabled' : '')}${btn('stop', 'Stop', w.id)}<button type="button" class="toggle${w.on ? ' on' : ''}" role="switch" aria-checked="${w.on}" aria-label="Watch ${esc(w.name)}" data-w="pause" data-v="${esc(w.id)}" data-on="${w.on ? 1 : 0}"></button></div>`;
  const listHtml = list => list.length ? `<div class="group" style="margin-bottom:22px"><div class="lbl">Watching. Looking uses no AI</div>${list.map(line).join('')}</div>` : '';
  const box = agentId => `<div data-watches="${esc(agentId || '')}"></div>`;
  async function news() {
    const el = document.querySelector('#page [data-watches]'); if (!el) return;
    const { list } = await api('watches', { agentId: el.dataset.watches }); paint(el, listHtml(list));
  }

  // What was typed is saved before the watch starts, and a watch does not start on something that could not be saved.
  let saved = Promise.resolve();
  const set = (el, body) => (saved = api('watch-draft-set', { id: el.closest('[data-draft]').dataset.draft, ...body }));
  const does = {
    part: (v, el) => set(el, { part: v }), every: (v, el) => set(el, { every: +v }),
    is: (v, el) => { const i = v.indexOf('|'); return set(el, { is: v.slice(0, i), value: v.slice(i + 1) }); },
    start: async v => { await saved; await api('watch-start', { id: v }); }, no: v => api('watch-no', { id: v }),
    yes: v => api('watch-change-yes', { id: v }), keep: v => api('watch-change-no', { id: v }),
    now: v => api('watch-now', { id: v }), pause: (v, el) => api('watch-pause', { id: v, paused: el.dataset.on === '1' }),
    stop: v => confirm('Stop watching this for good?') && api('watch-remove', { id: v }),
  };
  const run = job => Promise.resolve().then(job).catch(e => toast(e.message));
  document.addEventListener('click', e => { const t = e.target.closest('[data-w]'); if (t && !t.disabled) run(() => does[t.dataset.w](t.dataset.v, t)); });
  document.addEventListener('change', e => { const t = e.target.closest('[data-wc]'); if (t) run(() => set(t, t.dataset.wc === 'value' ? { is: t.dataset.v, value: t.value } : { then: t.value })); });

  window.BrokWatch = { askHtml, changeHtml, listHtml, box, news };
})();
