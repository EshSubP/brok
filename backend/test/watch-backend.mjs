// The backend with a stand-in for the internet and a short minute, so a watch can be tried end to end: every page comes
// from the server at WATCH_SITE, whatever its link, and a minute lasts WATCH_MINUTE ms. Run it like server.mjs.
import * as W from '../watch.mjs';
import { start } from '../server.mjs';

W.configure({ minute: Number(process.env.WATCH_MINUTE), tick: 50, settle: 20, again: 20, fetch: async link => {
  const r = await fetch(new URL(new URL(link).pathname, process.env.WATCH_SITE));
  return { url: link, status: r.status, type: r.headers.get('content-type') || '', text: await r.text() };
} });
await start();
