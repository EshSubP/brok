// What a watch (watch.mjs) sees of a web page: its text, or one part of it, or the list it holds. A page Brok cannot
// watch is a Fault that says why. fetch downloads a link as webread.mjs's get does, so another reader can stand in.
import * as R from './webread.mjs';
import * as C from './changed.mjs';

const TEXT_MAX = 60_000, PARTS = 6;
const SIGNIN = /(^|[/._-])(log-?in|sign-?in|signin|sso|auth|oauth2?|account\/begin)([/._?-]|$)/i;
const HUMAN = /(verify (that )?you are (a )?human|checking your browser|enable javascript and cookies|unusual traffic|are you a robot|access denied|just a moment)/i;
const asksSignIn = link => SIGNIN.test(new URL(link).pathname);

function answered({ status, type }) {
  if (status === 404 || status === 410) throw new R.Fault('gone', 'The page is not there any more.');
  if ([401, 403, 429].includes(status)) throw new R.Fault('blocked', 'The site does not let Brok look at this page.');
  if (status >= 400) throw new R.Fault('fail', 'The page has a problem of its own right now.');
  if (/^(image|audio|video|application\/(pdf|zip|octet))/i.test(type)) throw new R.Fault('link', 'That link is a file, not a page.');
}
// w is { url, part, sig, number }. Gives { text, items, title }, and for a page of HTML its doc, with lost set when the
// part is not on it. items is a list when what is there is one.
async function read(w, fetch) {
  const r = await fetch(w.url); answered(r);
  if (/json|text\/plain/i.test(r.type)) return { text: R.tidy(r.text).slice(0, TEXT_MAX), items: C.itemsIn(r.text), title: '' };
  const feed = R.feedOf(r.text);
  if (feed) return { ...feed, text: feed.items.map(i => i.text).join('\n').slice(0, TEXT_MAX) };
  const doc = R.parse(r.text), whole = R.textOf(R.at(doc, ''));
  if (whole.length < 1500 && HUMAN.test(whole)) throw new R.Fault('blocked', 'The site does not let Brok look at this page.');
  const n = R.locate(doc, w.part, w.sig, w.number), moved = asksSignIn(r.url) && !asksSignIn(w.url);
  if (moved || (R.asksPassword(doc) && (!n || (!w.part && whole.length < 1500)))) throw new R.Fault('signin', 'The page wants you to sign in. Brok can only watch pages that open without signing in.');
  if (R.needsScripts(doc, whole)) throw new R.Fault('script', 'The page only fills in with JavaScript, which Brok does not run, so there is nothing for it to see.');
  return { doc, lost: !n, text: n ? R.textOf(n).slice(0, TEXT_MAX) : '', items: null, title: R.titleOf(doc) };
}
export async function look(w, fetch) {
  const r = await read(w, fetch);
  if (r.lost) throw new R.Fault('lost', 'The part it watched is not on the page any more.');
  return r;
}

// The first look at a link, for the user to choose from: { title, text, list, count, parts, part, sig, missed }. find
// is the text of the part that matters; missed is set when it is not on the page.
export async function firstLook(url, find, fetch) {
  const r = await read({ url }, fetch).catch(e => { throw e.kind === 'gone' ? new R.Fault('gone', 'That page could not be found. Check the link.') : e; });
  const seen = { title: r.title, text: r.text, list: !!r.items, count: r.items?.length ?? null, parts: [], part: '', sig: '', missed: '' };
  if (!r.doc) return seen;
  const all = R.partsOf(r.doc), want = R.tidy(find || '').replaceAll('\n', ' ').toLowerCase(), holds = p => p.text.toLowerCase().includes(want);
  const hit = want && (all.find(p => p.text.toLowerCase() === want) || all.filter(holds).sort((a, b) => a.text.length - b.text.length)[0]);
  const near = [hit, ...all.filter(p => C.isMoney(p.text)), ...all.filter(p => /^h[1-3]$/.test(p.tag))].filter((p, i, l) => p && l.indexOf(p) === i);
  return { ...seen, parts: near.slice(0, PARTS).map(({ path, sig, text }) => ({ path, sig, text })), ...(hit ? { part: hit.path, sig: hit.sig, text: hit.text } : {}), missed: want && !hit ? String(find).slice(0, 120) : '' };
}
