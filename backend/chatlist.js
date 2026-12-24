// A Bot's chats, as the sidebar lists them. A Bot has a main chat, whose id is the Bot's own, and may hold more
// chats, its threads. This is the list's logic only, kept apart from the page so it can be tested without one.
(() => {
  const SHOWN = 5;
  // A Bot's threads: its chats other than the main one, in the order the backend gives (pinned, then newest first).
  const of = a => (a?.threads || []).filter(t => t.id !== a.id);
  const find = (a, id) => of(a).find(t => t.id === id);
  // The Bot a chat belongs to, by the chat's id.
  const bot = (agents, chat) => agents.find(a => a.id === chat || find(a, chat));
  const name = t => t?.title || 'New chat';
  // A chat that was started and never used, to be taken again so empty chats do not pile up.
  const spare = a => of(a).find(t => !t.title && !t.last && !t.archivedAt);
  // A Bot works in one chat at a time: at names it. Live in a chat means working there, not busy in another one.
  const liveIn = (a, chat, live) => !!a && live.includes(a.id) && (a.at || a.id) === chat;
  // The rows to show under a Bot: the pinned, the few used most recently and the open one. With all, every thread,
  // archived last. more says whether there is anything the short list leaves out.
  function shown(a, { open = null, all = false, limit = SHOWN } = {}) {
    const mine = of(a), kept = mine.filter(t => !t.archivedAt), loose = kept.filter(t => !t.pinned);
    const few = mine.filter(t => t.id === open || (!t.archivedAt && (t.pinned || loose.indexOf(t) < limit)));
    return { rows: all ? [...kept, ...mine.filter(t => t.archivedAt)] : few, more: few.length < mine.length, total: mine.length };
  }
  window.ChatList = { of, find, bot, name, spare, liveIn, shown };
})();
