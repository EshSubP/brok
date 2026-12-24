(() => {
const plain = b => b.kind === 'send-message' ? (b.message?.type === 'text' ? b.message.content : '') : b.kind === 'message' ? b.content : '';
const fail = e => toast(e?.message || 'That did not work');
const ask = (op, body, done) => async () => { const r = await api(op, body); toast(typeof done === 'function' ? done(r) : done); };
const copy = (text, done = 'Copied') => async () => { await navigator.clipboard.writeText(text); toast(done); };
const others = id => S.agents.filter(a => a.id !== id);
const pickBot = (skip, run) => others(skip).slice(0, 12).map(a => ({ label: a.name, face: a.room || a.avatarUrl ? '' : blob(a), icon: 'chat', run: () => run(a) }));
const quoteTo = async (a, who, text) => {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  await openAgent(a.id);
  pending = pending.filter(p => !p.quote);
  pending.unshift({ quote: { who, text: flat.length > 1200 ? flat.slice(0, 1197).trimEnd() + '…' : flat } });
  drawChips(); renderComposer(); $('input').focus();
};
const write = text => { $('input').value = text; grow(); renderComposer(); $('input').focus(); };
const remember = text => ask('remember', { agentId: cur, text }, r => r.text);
const asTask = text => ask('task-add', { agentId: cur, text }, 'Added to Tasks');
// The menu asks before a risky item runs, so these are already confirmed.
const freshChat = (id, thread = null) => () => freshStart(id, thread, true);

function pathOf(el) {
  const held = el.closest('[data-path]')?.dataset.path; if (held) return held;
  const seen = el.closest('[data-look]')?.dataset.look || el.closest('a.att')?.getAttribute('href') || el.closest('img.img,video.img')?.getAttribute('src') || '';
  try { return seen.startsWith('/brok/app/file') ? new URL(seen, location.href).searchParams.get('path') : ''; } catch { return ''; }
}
function fileMenu(path, el) {
  const name = path.split('/').filter(Boolean).pop() || path, shown = el.closest('[data-look],img.img');
  return { title: name, items: [
    shown ? { label: 'Look closer', icon: 'search', run: () => shown.click() } : null,
    { label: 'Open', icon: 'open', run: () => api('reveal', { path, agentId: cur, open: true }) },
    { label: 'Show in Finder', icon: 'folder', run: () => api('reveal', { path, agentId: cur }) },
    { label: 'Give it to a Bot', icon: 'chat', sub: () => pickBot('', async a => { await openAgent(a.id); pending.push({ path, name }); drawChips(); renderComposer(); $('input').focus(); }) },
    { label: 'Copy its path', icon: 'copy', run: copy(path, 'Path copied') },
    path.startsWith('/') && /\.[a-z0-9]{1,8}$/i.test(name) ? { label: 'Move to Trash', icon: 'trash', risky: true, run: ask('trash', { path, agentId: cur }, `${name} is in the Trash`) } : null,
  ] };
}
function messageMenu(r) {
  const b = r.b, text = String(plain(b) || '').trim(); if (!text) return null;
  const mine = b.kind === 'message' && b.role === 'user' && !b.fromAgent, who = b.fromAgent?.name || b.author?.name || byId(cur)?.name || 'Brok';
  if (mine) return { title: 'Your message', items: [
    { label: 'Edit and send again', icon: 'edit', run: () => write(splitQuote(text)?.rest || text) },
    { label: 'Copy', icon: 'copy', run: copy(text) },
    { label: 'Make it a routine', icon: 'clock', run: () => write(`Make this a routine, every morning at 9: ${splitQuote(text)?.rest || text}`) },
    { label: 'Make it a task', icon: 'tick', run: asTask(text) },
    { label: 'Send to another Bot', icon: 'chat', sub: () => pickBot(cur, a => quoteTo(a, S.name || 'Me', text)) },
  ] };
  sayText.set(r.id, text); quoteWho.set(r.id, who);
  return { title: `Message from ${who}`, items: [
    { label: 'Reply', icon: 'reply', run: () => quoteMsg(r.id) },
    { label: 'Copy', icon: 'copy', run: copy(text) },
    { label: reading?.id === r.id ? 'Stop reading' : 'Read aloud', icon: 'speak', run: () => readAloud(r.id) },
    { label: 'Remember this', icon: 'pin', run: remember(text) },
    { label: 'Send to another Bot', icon: 'chat', sub: () => pickBot(cur, a => quoteTo(a, who, text)) },
    { label: 'Make it a task', icon: 'tick', run: asTask(text) },
  ] };
}
function pickedMenu(text) {
  return { title: 'The words you selected', items: [
    { label: 'Copy', icon: 'copy', run: copy(text) },
    { label: `Ask ${byId(cur)?.name || 'Brok'} about it`, icon: 'spark', run: () => quoteTo(byId(cur), 'Selected', text) },
    { label: 'Remember this', icon: 'pin', run: remember(text) },
    { label: 'Send to another Bot', icon: 'chat', sub: () => pickBot(cur, a => quoteTo(a, byId(cur)?.name || 'Brok', text)) },
  ] };
}
async function runRoutine(a, x, y) {
  const list = (await api('overview')).routines.filter(r => r.agentId === a.id);
  const start = r => ask('routine-run', { id: r.automationId }, `${r.name} started`);
  if (!list.length) return toast(`${a.name} has no routines yet`);
  if (list.length === 1) return start(list[0])();
  window.CtxMenu.open({ x, y, title: 'Run which routine?', items: list.slice(0, 12).map(r => ({ label: r.name, icon: 'play', run: start(r) })), onError: fail });
}
function botMenu(a, x, y) {
  const busy = isLive(a.id), main = a.id === S.main, there = async f => { await openAgent(a.id); return f(); };
  if (a.room) return { title: a.name, items: [
    { label: 'Open the room', icon: 'chat', run: () => openAgent(a.id) },
    { label: 'About', icon: 'info', run: () => there(() => openSide('info')) },
    { label: 'Fresh start', icon: 'fresh', risky: true, run: freshChat(a.id) },
  ] };
  return { title: busy ? `${a.name} is working` : a.paused ? `${a.name} is paused` : a.name, items: [
    a.avatarUrl ? null : { label: 'Change its look', icon: 'edit', run: () => editLook(a) },
    { label: busy ? 'Watch what it is doing' : 'Open computer', icon: 'screen', run: () => there(() => openSide('computer')) },
    busy ? { label: 'Stop the job', icon: 'stop', risky: true, run: ask('interrupt', { agentId: a.id }, 'Stopped') } : { label: 'Run a routine now', icon: 'play', run: () => runRoutine(a, x, y) },
    main ? null : a.paused ? { label: 'Resume', icon: 'play', run: ask('bot-pause', { id: a.id, paused: false }, `${a.name} is back on`) } : { label: 'Pause', icon: 'pause', risky: busy, run: ask('bot-pause', { id: a.id, paused: true }, `${a.name} is paused`) },
    { label: 'New chat', icon: 'chat', run: () => newChat(a.id) },
    { label: 'Fresh start in its main chat', icon: 'fresh', risky: true, run: freshChat(a.id) },
    { label: `About ${a.name}`, icon: 'info', run: () => there(() => openSide('info')) },
  ] };
}
function chatMenu() {
  return { title: 'This chat', items: [
    { label: 'Find in this chat', icon: 'search', hint: '⌘F', run: openFind },
    window.brokWindow ? { label: 'Point at something', icon: 'point', run: pointAt } : null,
    { label: 'Add files', icon: 'folder', run: () => $('file').click() },
    byId(cur)?.room ? null : { label: 'New chat', icon: 'chat', hint: '⇧⌘N', run: () => newChat(cur) },
    { label: 'Fresh start', icon: 'fresh', risky: true, run: freshChat(cur, curThread) },
  ] };
}
// One thread in a Bot's list. A routine's chat is named after its routine and stays with its Bot.
function threadMenu(a, t) {
  const own = t.kind === 'chat';
  const set = (op, body, done) => async () => { await api(op, { thread: t.id, ...body }); await refresh(); toast(done); };
  return { title: threadName(t), items: [
    { label: 'Open', icon: 'chat', run: () => openAgent(a.id, t.id) },
    own ? { label: 'Rename', icon: 'edit', run: () => renameChat(t) } : null,
    t.archivedAt ? null : { label: t.pinned ? 'Unpin' : 'Pin to the top', icon: 'pin', run: set('thread-pin', { on: !t.pinned }, t.pinned ? 'Unpinned' : 'Pinned') },
    { label: t.archivedAt ? 'Bring back from the archive' : 'Archive', icon: 'folder', run: set('thread-archive', { on: !t.archivedAt }, t.archivedAt ? 'Back in the list' : 'Archived. Show all brings it back into view') },
    own && S.agents.some(o => o.id !== a.id && !o.room) ? { label: 'Move to another Bot', icon: 'reply', off: liveIn(a, t.id), run: () => moveChat(a, t) } : null,
    { label: 'Fresh start', icon: 'fresh', risky: true, run: freshChat(a.id, t.id) },
    { label: 'Delete with its messages', icon: 'trash', risky: true, off: liveIn(a, t.id), run: async () => { await api('thread-delete', { thread: t.id }); await refresh(); toast('Chat deleted'); } },
  ] };
}
function boxMenu(box) {
  const from = box.selectionStart, to = box.selectionEnd, some = from !== to, put = t => { box.focus(); box.setSelectionRange(from, to); document.execCommand('insertText', false, t); };
  return { title: 'Your words', items: [
    { label: 'Cut', icon: 'cut', hint: '⌘X', off: !some, run: async () => { await navigator.clipboard.writeText(box.value.slice(from, to)); box.focus(); box.setSelectionRange(from, to); document.execCommand('delete'); } },
    { label: 'Copy', icon: 'copy', hint: '⌘C', off: !some, run: copy(box.value.slice(from, to)) },
    { label: 'Paste', icon: 'paste', hint: '⌘V', run: async () => put(await navigator.clipboard.readText()) },
    { label: 'Select everything', icon: 'tick', hint: '⌘A', off: !box.value, run: () => { box.focus(); box.select(); } },
  ] };
}

function menuFor(t, x, y) {
  const box = t.closest('textarea,input[type=text],input:not([type])'); if (box) return boxMenu(box);
  const path = pathOf(t); if (path) return fileMenu(path, t);
  const words = String(getSelection() || '').trim();
  if (words && t.closest('#rows') && getSelection().containsNode(t, true)) return pickedMenu(words);
  const inList = t.closest('#list [data-agent]'), id = inList?.dataset.agent, thread = threadOf(byId(id), inList?.dataset.thread);
  if (thread) return threadMenu(byId(id), thread);
  if (id && byId(id)) return botMenu(byId(id), x, y);
  if (t.closest('#identBtn') && byId(cur)) return botMenu(byId(cur), x, y);
  if (view !== 'chat' || !t.closest('#chat')) return null;
  let top = t; while (top && top.parentElement?.id !== 'rows') top = top.parentElement;
  const row = top?._k?.startsWith('r:') && t.closest('.msg') && rows.get(top._k.slice(2));
  return row && messageMenu(row) || chatMenu();
}
addEventListener('contextmenu', e => {
  if (!(e.target instanceof Element) || e.target.closest('iframe')) return;
  let { clientX: x, clientY: y } = e;
  if (!x && !y) { const r = e.target.getBoundingClientRect(); x = r.left + Math.min(40, r.width / 2); y = r.top + r.height / 2; }
  const menu = menuFor(e.target, x, y); if (!menu) return;
  e.preventDefault(); closeMenu();
  window.CtxMenu.open({ x, y, ...menu, onError: fail });
});
})();
