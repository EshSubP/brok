// Draws what a Bot shows in the chat: the parts of a card (described in cards.mjs) and the sealed frame of a page.
(() => {
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const isNumber = v => /^[-+−]?[£$€¥]?\s?\d[\d,.\s]*(%|[a-z]{1,3})?$/i.test(v);
  const changed = r => r.was ? `<s>${esc(r.was)}</s><span class="changed">${esc(r.value)}</span>` : esc(r.value);
  function table({ columns, rows }) {
    const num = columns.map((_, x) => rows.some(r => r[x]) && rows.every(r => !r[x] || isNumber(r[x])) ? ' class="num"' : '');
    const line = (cells, tag) => `<tr>${cells.map((c, x) => `<${tag}${num[x]}>${esc(c)}</${tag}>`).join('')}</tr>`;
    return `<div class="wide"><table>${columns.some(Boolean) ? `<thead>${line(columns, 'th')}</thead>` : ''}<tbody>${rows.map(r => line(r, 'td')).join('')}</tbody></table></div>`;
  }
  // A button says what pressing it sends, unless that is just its label, and a link says where it goes.
  function button(b) {
    if (b.open) return `<a class="btn" href="${esc(b.open)}" target="_blank" rel="noopener noreferrer" title="${esc(b.open)}">${esc(b.label)}<small>${esc(b.open.split('/')[2])}</small></a>`;
    return `<button class="btn" data-act="card-send" data-say="${esc(b.send)}">${esc(b.label)}${b.send === b.label ? '' : `<small>Sends “${esc(b.send)}”</small>`}</button>`;
  }
  const DRAW = {
    text: v => `<div class="text">${BrokMarkdown.md(v)}</div>`,
    rows: v => `<div class="rows">${v.map(r => `<div class="row"><span>${esc(r.label)}</span><span>${changed(r)}</span></div>`).join('')}</div>`,
    table,
    badge: v => `<div><span class="badge ${esc(v.tone)}">${esc(v.label)}</span></div>`,
    progress: v => `<div class="progress">${v.label ? `<div class="row"><span>${esc(v.label)}</span><span>${v.percent}%</span></div>` : ''}<div class="bar" role="progressbar" aria-label="${esc(v.label || 'Progress')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v.percent}"><i style="width:${v.percent}%"></i></div></div>`,
    image: v => `<img class="img" src="${esc(v.src)}" alt="${esc(v.alt)}">`,
    buttons: v => `<div class="btns">${v.map(button).join('')}</div>`,
  };
  const card = m => `<section class="shown"><h4>${esc(m.card.title)}</h4>${m.card.caption ? `<p class="soft">${esc(m.card.caption)}</p>` : ''}${m.card.parts.map(p => { const [k, v] = Object.entries(p)[0]; return DRAW[k]?.(v) ?? ''; }).join('')}</section>`;
  const page = (m, id) => `<div class="shownpage" style="height:${Number(m.page.height)}px"><iframe data-page src="/brok/app/page-frame?id=${encodeURIComponent(id)}&v=${Number(m.rev)}" title="${esc(m.page.title)}" sandbox="allow-scripts" referrerpolicy="no-referrer" loading="lazy"></iframe></div>`;
  // The line above says whose it is. Brok writes it, outside the part a Bot fills, so a card cannot pass for Brok's own.
  function html(r, bot) {
    const m = r.b.message || {}, made = { card, page }[m.type];
    if (!made) return null;
    const who = m.by === 'brok' ? 'Notice from the Brok app' : `${m.type === 'card' ? 'Card' : 'Page'} by your Bot, ${esc(bot)}`;
    return `<div class="row" data-row="${esc(r.id)}"><div class="who">${who}${m.type === 'page' ? `<span class="nm">${esc(m.page.title)}</span>` : ''}</div>${made(m, r.id)}</div>`;
  }
  window.BrokShown = { html, kinds: Object.keys(DRAW) };
})();
