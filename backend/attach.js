const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i, VIDEO = /\.(mp4|webm|mov)$/i;
const FILE_KINDS = {
  red: 'pdf ppt pptx key', green: 'csv xls xlsx numbers tsv', blue: 'doc docx pages txt md rtf odt', amber: 'zip tar gz rar 7z dmg',
  violet: 'js mjs cjs ts tsx jsx json py go rs swift c h cpp java rb php sh html css sql yml yaml toml xml', pink: 'mp3 m4a wav aac flac ogg',
};
const extOf = name => /\.([a-z0-9]{1,5})$/i.exec(name || '')?.[1].toLowerCase() || '';
const colourOf = ext => Object.keys(FILE_KINDS).find(k => FILE_KINDS[k].split(' ').includes(ext)) || 'plain';
const countItems = n => n === 0 ? 'Empty folder' : n === 1 ? '1 item' : `${n.toLocaleString('en-GB')} items`;
const parentOf = path => String(path || '').split('/').slice(-2, -1)[0] || '';
const PLAY = '<span class="play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8.5 5.8v12.4a.8.8 0 0 0 1.2.7l9.6-6.2a.8.8 0 0 0 0-1.4L9.7 5.1a.8.8 0 0 0-1.2.7z"/></svg></span>';
const CROSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';

function mediaKind(f) {
  if (f.folder || f.broken) return '';
  const is = re => re.test(f.name || '') || re.test(f.path || '');
  return is(IMAGE) ? 'image' : is(VIDEO) ? 'video' : '';
}

function nameHtml(name) {
  const cut = name.length > 18 ? name.length - 9 : name.length;
  return `<b title="${esc(name)}"><span>${esc(name.slice(0, cut))}</span>${cut < name.length ? `<span>${esc(name.slice(cut))}</span>` : ''}</b>`;
}

function fileMeta(f) {
  if (!f.folder) return f.size == null ? '' : fmtSize(f.size);
  const inside = parentOf(f.path);
  return [f.items == null ? 'Folder' : countItems(f.items), inside && `in ${inside}`].filter(Boolean).join(' · ');
}

function fileBody(f) {
  const ext = extOf(f.name);
  const mark = f.folder ? `<span class="fi folder">${ICON.folder}</span>` : `<span class="fi ${colourOf(ext)}">${ext ? esc(ext) : ICON.file}</span>`;
  return `${mark}<span class="fn">${nameHtml(f.name || 'File')}<small>${esc(fileMeta(f))}</small></span>`;
}

function mediaButton(f) {
  const kind = mediaKind(f), src = f.thumb || fileUrl(f.path);
  const inner = kind === 'image' ? `<img src="${esc(src)}" alt="" draggable="false">` : `<video src="${esc(src)}#t=0.1" muted playsinline preload="auto"></video>${PLAY}`;
  return `<button class="see" data-look="${esc(src)}" data-kind="${kind}" data-name="${esc(f.name)}" aria-label="Open ${esc(f.name)}" title="${esc(f.name)}">${inner}</button>`;
}

function pendingTile(f) {
  const remove = `<button class="rm" data-unchip="${f.id}" aria-label="Remove ${esc(f.name)}">${CROSS}</button>`;
  if (mediaKind(f)) return `<div class="tile pic">${mediaButton(f)}<i class="ring"></i>${remove}</div>`;
  return `<div class="tile doc"${f.folder ? ` title="${esc(f.path)}"` : ''}>${fileBody(f)}<i class="ring"></i>${remove}</div>`;
}

function chipHtml(p) {
  const remove = label => `<button data-unchip="${p.id}" aria-label="${label}">${CROSS}</button>`;
  if (p.quote) return `<span class="chip quote" title="${esc(p.quote.text)}">${ICON.reply}<span>Replying to <b>${esc(p.quote.who)}</b> ${esc(p.quote.text)}</span>${remove('Stop replying')}</span>`;
  if (p.spot) return `<span class="chip spot" title="${esc(spotName(p.spot))}">${p.spot.icon ? `<img src="${esc(p.spot.icon)}" alt="">` : ''}<span><b>${esc(p.spot.app)}</b> ${esc(p.spot.label || p.spot.role || '')}</span>${remove('Remove')}</span>`;
  return pendingTile(p);
}

const uploading = p => !p.path && !p.spot && !p.quote;
let chipCount = 0;
function drawChips() {
  for (const p of pending) p.id ??= ++chipCount;
  const box = $('chips'), chat = $('chat'), atEnd = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40;
  patchRows(pending.map(p => [p.id, chipHtml(p)]), box);
  for (const el of box.children) {
    const p = pending.find(x => x.id === el._k);
    el.classList.toggle('up', uploading(p)); el.style.setProperty('--p', p.done || 0);
    el.setAttribute('aria-busy', uploading(p));
  }
  if (atEnd) chat.scrollTop = chat.scrollHeight;
}

function forget(items) { for (const p of items) if (p.thumb) URL.revokeObjectURL(p.thumb); }
function removeChip(id) {
  const p = pending.find(x => x.id === id); if (!p) return;
  pending = pending.filter(x => x !== p);
  p.request?.abort(); forget([p]);
  drawChips(); renderComposer(); $('input').focus();
}

function putFile(url, file, item) {
  return new Promise((done, fail) => {
    const request = item.request = new XMLHttpRequest();
    request.open('PUT', url);
    request.upload.onprogress = e => { if (e.lengthComputable) { item.done = e.loaded / e.total; drawChips(); } };
    request.onload = () => request.status === 200 ? done() : fail(new Error());
    request.onerror = request.onabort = () => fail(new Error());
    request.send(file);
  });
}

async function upload(item, file) {
  try {
    const { token, url } = await api('upload-begin', { agentId: cur, name: item.name, size: file.size });
    await putFile(url, file, item);
    const saved = await api('upload-done', { token });
    item.path = saved.path;
  } catch {
    if (!pending.includes(item)) return;
    pending = pending.filter(p => p !== item); forget([item]);
    toast(`Could not add ${item.name}. Try it again.`);
  }
  drawChips(); renderComposer();
}

async function addFiles(files) {
  const added = files.map(file => {
    const item = { name: file.name || 'pasted.png', size: file.size };
    if (mediaKind(item)) item.thumb = URL.createObjectURL(file);
    return { item, file };
  });
  pending.push(...added.map(a => a.item)); drawChips(); renderComposer(); $('input').focus();
  for (const { item, file } of added) if (pending.includes(item)) await upload(item, file);
}

async function addFolders(paths) {
  for (const path of paths) {
    if (pending.some(p => p.path === path)) continue;
    try { pending.push(await api('folder', { path })); } catch (e) { toast(e.message); }
  }
  drawChips(); renderComposer(); $('input').focus();
}
async function pickFolders() { closeMenu(); addFolders(await window.brokWindow.pickFolders()); }

function takeTransfer(transfer) {
  const files = [], folders = [];
  for (const item of transfer.items) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile(), folder = item.webkitGetAsEntry?.()?.isDirectory;
    if (file) (folder ? folders : files).push(file);
  }
  if (files.length) addFiles(files);
  if (!folders.length) return files.length > 0;
  if (window.brokWindow) addFolders(folders.map(f => window.brokWindow.pathOf(f)).filter(Boolean));
  else toast('Folders can only be added in the Brok app');
  return true;
}

function sentFile(f) {
  if (mediaKind(f)) return `<div class="tile pic">${mediaButton(f)}</div>`;
  return `<button class="tile doc path" data-path="${esc(f.path)}" title="Click to open, Command click to show in Finder">${fileBody(f)}</button>`;
}
function sentFiles(list) {
  const files = list.map(r => ({ ...r.b, path: r.b.file_path }));
  const media = files.filter(mediaKind), docs = files.filter(f => !mediaKind(f));
  const shown = media.length === 1 ? oneMedia(media[0]) : group(media);
  return `<div class="row me files">${shown}${group(docs)}</div>`;
}
const group = files => files.length ? `<div class="sent">${files.map(sentFile).join('')}</div>` : '';
function oneMedia(f) {
  if (mediaKind(f) === 'video') return attachment(f.path, f.name);
  const width = f.width && Math.round(Math.min(420, f.width, 420 * f.width / f.height));
  const space = width ? ` style="width:${width}px;aspect-ratio:${f.width}/${f.height}"` : '';
  return `<button class="solo" data-look="${esc(fileUrl(f.path))}" data-kind="image" data-name="${esc(f.name)}" aria-label="Open ${esc(f.name)}"><img src="${esc(fileUrl(f.path))}" alt=""${space}></button>`;
}

let lookedFrom = null;
function look(src, kind, name) {
  lookedFrom = document.activeElement;
  const media = kind === 'video' ? `<video src="${esc(src)}" controls autoplay playsinline></video>` : `<img src="${esc(src)}" alt="${esc(name)}">`;
  modal(`<figure class="look" role="dialog" aria-modal="true" aria-label="${esc(name || 'Picture')}">${media}<figcaption>${esc(name)}</figcaption><button class="round" data-act="close" aria-label="Close" title="Close">${CROSS}</button></figure>`);
  $('modal').querySelector('.look .round').focus({ focusVisible: false });
}
function leaveLook() { lookedFrom?.focus({ focusVisible: false }); lookedFrom = null; $('modal').querySelector('.look video')?.pause(); }

function showDrop(on) {
  if (on && !document.body.classList.contains('dropping')) {
    const bot = byId(cur);
    $('drop').innerHTML = `<div>${face(bot, 's64')}<b>Drop to give to ${esc(bot?.name || 'Brok')}</b><span>Files, pictures or whole folders</span></div>`;
  }
  document.body.classList.toggle('dropping', on);
  clearTimeout(showDrop.timer);
  if (on) showDrop.timer = setTimeout(() => showDrop(false), 900);
}
const carriesFiles = e => !!e.dataTransfer?.types.includes('Files');

addEventListener('dragenter', e => { if (carriesFiles(e) && view === 'chat') showDrop(true); });
addEventListener('dragleave', e => { if (!e.relatedTarget) showDrop(false); });
addEventListener('dragover', e => {
  e.preventDefault(); if (!carriesFiles(e)) return;
  e.dataTransfer.dropEffect = view === 'chat' ? 'copy' : 'none';
  if (view === 'chat') showDrop(true);
});
addEventListener('drop', e => { e.preventDefault(); showDrop(false); if (view === 'chat') takeTransfer(e.dataTransfer); });
addEventListener('click', e => { const t = e.target.closest?.('[data-look]'); if (t) look(t.dataset.look, t.dataset.kind, t.dataset.name); });
addEventListener('error', e => {
  const src = e.target.closest?.('[data-look]')?.dataset.look; if (!src) return;
  for (const p of pending) if (p.thumb === src || (p.path && fileUrl(p.path) === src)) p.broken = true;
  for (const r of rows.values()) if (r.b.kind === 'user-attachment' && fileUrl(r.b.file_path) === src) r.b.broken = true;
  drawChips(); schedule();
}, true);
