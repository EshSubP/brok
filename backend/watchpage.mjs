// What a watch (watch.mjs) sees of a web page: its text, or one part of it, or the list it holds. A page Brok cannot
// watch is a Fault that says why. There are two ways to read a page: by.fetch downloads it, as webread.mjs's get does, and
// by.browser opens it in the Bot's own Chrome (browserlook.mjs), only when the download is not enough.
import * as R from './webread.mjs';
import * as C from './changed.mjs';

const TEXT_MAX = 60_000, PARTS = 6;
const SIGNIN = /(^|[/._-])(log-?in|sign-?in|signin|sso|auth|oauth2?|account\/begin)([/._?-]|$)/i;
const HUMAN = /(verify (that )?you are (a )?human|checking your browser|enable javascript and cookies|unusual traffic|are you a robot|access denied|just a moment)/i;
// What a download cannot see and a browser may.
export const NEEDS_BROWSER = new Set(['script', 'signin', 'blocked', 'lost']);
const asksSignIn = link => SIGNIN.test(new URL(link).pathname);
const lost = () => new R.Fault('lost', 'The part it watched is not on the page any more.');
function signedOut(r, next) {
  const what = !r.browser ? 'Brok can only watch pages that open without signing in.' : r.signIn ? `${r.signIn}, then ${next}.` : 'The Bot that watches it has no browser it can sign in with, so let another Bot watch it.';
  return new R.Fault('signin', `The page wants you to sign in. ${what}`);
}

function answered({ status, type }) {
  if (status === 404 || status === 410) throw new R.Fault('gone', 'The page is not there any more.');
  if ([401, 403, 429].includes(status)) throw new R.Fault('blocked', 'The site does not let Brok look at this page.');
  if (status >= 400) throw new R.Fault('fail', 'The page has a problem of its own right now.');
  if (/^(image|audio|video|application\/(pdf|zip|octet))/i.test(type)) throw new R.Fault('link', 'That link is a file, not a page.');
}
// w is { url, part, sig, number }, get reads its link, and next is what to do after signing in. Gives { text, items,
// title }, and for a page of HTML its doc, with lost set when the part is not on it. items is a list when what is there
// is one.
async function read(w, get, next) {
  const r = await get(w.url); answered(r);
  if (/json|text\/plain/i.test(r.type)) return { text: R.tidy(r.text).slice(0, TEXT_MAX), items: C.itemsIn(r.text), title: '' };
  const feed = R.feedOf(r.text);
  if (feed) return { ...feed, text: feed.items.map(i => i.text).join('\n').slice(0, TEXT_MAX) };
  const doc = R.parse(r.text), whole = R.textOf(R.at(doc, ''));
  if (whole.length < 1500 && HUMAN.test(whole)) throw new R.Fault('blocked', 'The site does not let Brok look at this page.');
  const n = R.locate(doc, w.part, w.sig, w.number), moved = asksSignIn(r.url) && !asksSignIn(w.url);
  if (moved || (R.asksPassword(doc) && (!n || (!w.part && whole.length < 1500)))) throw signedOut(r, next);
  if (r.browser && !whole) throw new R.Fault('script', 'The page stays empty, also in a browser, so there is nothing for Brok to see.');
  if (!r.browser && R.needsScripts(doc, whole)) throw new R.Fault('script', 'The page only fills in with JavaScript, which Brok does not run, so there is nothing for it to see.');
  return { doc, lost: !n, text: n ? R.textOf(n).slice(0, TEXT_MAX) : '', items: null, title: R.titleOf(doc) };
}
const inBrowser = (by, agentId) => async url => ({ ...await by.browser.get(agentId, url), browser: true });
const hinted = (e, hint) => new R.Fault(e.kind, `${e.message} ${hint}`);
// What a watch sees now. reader says which way of reading worked, for the watch to keep: a page that needed the browser
// is not downloaded again first.
export async function look(w, by) {
  const see = async (get, reader) => { const r = await read(w, get, 'press Look now'); if (r.lost) throw lost(); return { ...r, reader }; };
  const kept = w.reader === 'browser', missing = kept ? by.browser.missing() : '';
  if (kept && !missing) return see(inBrowser(by, w.agentId), 'browser');
  try { return await see(by.fetch, ''); }
  catch (e) {
    if (!NEEDS_BROWSER.has(e.kind)) throw e;
    const why = missing || by.browser.missing();
    if (!why) return see(inBrowser(by, w.agentId), 'browser');
    throw e.kind === 'lost' && !kept ? e : hinted(e, why);
  }
}

// The first look at a link, for the user to choose from: { title, text, list, count, parts, part, sig, missed, why,
// reader }. find is the text of the part that matters; missed is set when it is not on the page, and why says what kept
// the browser from looking for it.
export async function firstLook({ url, agentId }, find, by) {
  const see = async (get, reader) => ({ ...choices(await read({ url }, get, 'offer this watch again'), find), reader });
  let first = null, fault = null;
  try { first = await see(by.fetch, ''); if (!first.missed) return first; }
  catch (e) { if (!NEEDS_BROWSER.has(e.kind)) throw e.kind === 'gone' ? new R.Fault('gone', 'That page could not be found. Check the link.') : e; fault = e; }
  const why = by.browser.missing();
  if (why) { if (fault) throw hinted(fault, why); return { ...first, why }; }
  try { const r = await see(inBrowser(by, agentId), 'browser'); return first && r.missed ? first : r; }
  catch (e) { if (fault) throw e; return { ...first, why: e.message }; }
}
function choices(r, find) {
  const seen = { title: r.title, text: r.text, list: !!r.items, count: r.items?.length ?? null, parts: [], part: '', sig: '', missed: '' };
  if (!r.doc) return seen;
  const all = R.partsOf(r.doc), want = R.tidy(find || '').replaceAll('\n', ' ').toLowerCase(), holds = p => p.text.toLowerCase().includes(want);
  const hit = want && (all.find(p => p.text.toLowerCase() === want) || all.filter(holds).sort((a, b) => a.text.length - b.text.length)[0]);
  const near = [hit, ...all.filter(p => C.isMoney(p.text)), ...all.filter(p => /^h[1-3]$/.test(p.tag))].filter((p, i, l) => p && l.indexOf(p) === i);
  return { ...seen, parts: near.slice(0, PARTS).map(({ path, sig, text }) => ({ path, sig, text })), ...(hit ? { part: hit.path, sig: hit.sig, text: hit.text } : {}), missed: want && !hit ? String(find).slice(0, 120) : '' };
}
