// A page a Bot wrote, shown in the chat in a sealed frame (show_html): what is taken in, what Brok adds to it, and the
// headers that keep it sealed. bridge.js holds what such a page may ask of the window.
import fs from 'node:fs';

export const LIMITS = { html: 512 * 1024, title: 80, plain: 2000, height: { least: 80, usual: 360, most: 720 } };
const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');

export function cleanPage({ html, title, height }) {
  const name = String(title ?? '').replace(/\s+/g, ' ').trim(), body = String(html ?? ''), tall = Number(height) || LIMITS.height.usual;
  if (!name) throw new Error('title: is missing.');
  if (name.length > LIMITS.title) throw new Error(`title: at most ${LIMITS.title} characters.`);
  if (!body.trim()) throw new Error('html: is empty.');
  if (Buffer.byteLength(body) > LIMITS.html) throw new Error(`html: at most ${LIMITS.html / 1024} KB. Make the page smaller.`);
  return { title: name, height: Math.round(Math.min(LIMITS.height.most, Math.max(LIMITS.height.least, tall))), html: body };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
export function plainPage({ title, html }) {
  const said = html.replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ').replace(/<!--[\s\S]*?(-->|$)/g, ' ').replace(/<[/!a-z][^>]*(>|$)/gi, ' ')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITIES[e]).replace(/\s+/g, ' ').trim();
  return `${title}\n${said}`.trim().slice(0, LIMITS.plain);
}

// ---- the sealed document --------------------------------------------------------
// The window's own colours and the look its cards have, so short markup matches the chat.
const COLOURS = /:root \{[^}]*\}/.exec(read('./app.html'))[0];
const BASE = 'html { color-scheme:dark; background:var(--bg); } body { margin:0; padding:14px 16px; color:var(--text); font:14px/20px -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif; overflow-wrap:anywhere; } *, *::before, *::after { box-sizing:border-box; }';
// No header stops WebRTC, which would reach other computers. It is taken away before the page's own scripts run, and so
// are frames inside the page as they appear, since each would bring its own.
const BRIDGE = `(() => {
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) { delete window[k]; Object.defineProperty(window, k, { value: undefined }); }
  delete Element.prototype.attachShadow;
  const FRAMES = 'iframe,frame,object,embed', drop = Element.prototype.remove, inside = Element.prototype.querySelectorAll, is = Element.prototype.matches;
  new MutationObserver(list => { for (const { addedNodes } of list) for (const n of addedNodes) if (n.nodeType === 1) for (const f of [n, ...inside.call(n, FRAMES)]) if (is.call(f, FRAMES)) drop.call(f); }).observe(document, { childList: true, subtree: true });
  document.documentElement.classList.add('shown');
  const ask = (brokPage, value) => parent.postMessage({ brokPage, value: String(value) }, '*');
  window.brok = Object.freeze({ send: text => ask('send', text), open: url => ask('open', url) });
  addEventListener('click', e => {
    const a = e.target.closest?.('a[href]');
    if (a && !e.defaultPrevented && /^https?:/.test(a.protocol)) { e.preventDefault(); brok.open(a.href); }
  });
})();`;
const HEAD = `<!doctype html><meta charset="utf-8"><style>${COLOURS}\n${BASE}\n${read('./shown.css')}</style><script>${BRIDGE}</script>\n`;
// Brok's part always comes first and the page follows as written, whole document or fragment: a browser folds a second
// doctype, html or head into the first.
export const seal = page => HEAD + page.html;

const SEALED = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";
export const headers = host => ({
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-dns-prefetch-control': 'off', 'referrer-policy': 'no-referrer',
  'content-security-policy': `${SEALED}; frame-ancestors http://${host}`,
});
// For the window itself. A frame may always send itself to another address, and only the page around it can forbid that.
// The computers of Bots are shown from ports on this machine.
export const WINDOW_RULES = "frame-src 'self' http://127.0.0.1:*";

// A chat row as the window gets it: the page itself is fetched by its frame.
export function lean(body) {
  if (body.message?.type !== 'page') return body;
  const { html, ...page } = body.message.page;
  return { ...body, message: { ...body.message, page } };
}
