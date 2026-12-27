// What a Bot's page may ask of the window it is shown in, and which web links a Bot may offer. The window loads this
// file and so does the backend, so both follow the same rules.
(() => {
  const MAX = { send: 2000, link: 2000 };
  // The link as it will be opened, or null when it is not a plain web address.
  function webLink(v) {
    if (typeof v !== 'string' || v.length > MAX.link) return null;
    let u; try { u = new URL(v.trim()); } catch { return null; }
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null;
  }
  const ASKS = {
    send: v => typeof v === 'string' && v.trim() ? { send: v.trim().slice(0, MAX.send) } : null,
    open: v => { const open = webLink(v); return open && { open }; },
  };
  // What a window message asks for: { send }, { open } or null. frames are the page frames the window made itself, and
  // pressed says whether the person has just clicked or typed: a page can ask for nothing on its own.
  function asked({ source, data }, frames, pressed) {
    if (!pressed || !source || !frames.some(f => f.contentWindow === source)) return null;
    return Object.hasOwn(ASKS, String(data?.brokPage)) ? ASKS[data.brokPage](data.value) : null;
  }
  globalThis.BrokBridge = { MAX, webLink, asked };
})();
