// Downloads a web page for a watch (watch.mjs) and finds its way around the page. Only addresses on the internet are
// read: the link, every address its name leads to and every redirect are checked, and nothing switches that off.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';
import { parseDocument } from 'htmlparser2';

export const MAX_BYTES = 4e6, WAIT_MS = 20_000, HOPS = 6;
const AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const HIDDEN = new Set(['script', 'style', 'noscript', 'template', 'svg', 'head', 'title', 'iframe', 'object', 'canvas', 'select']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'del', 'em', 'font', 'i', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);
const closed = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) closed.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 96], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001::', 32], ['2002::', 16]]) closed.addSubnet(a, n, 'ipv6');

// A look that could not be made. kind says what is wrong, and the message is for the user.
export class Fault extends Error { constructor(kind, text) { super(text); this.kind = kind; } }

// ---- which addresses may be read --------------------------------------------------
export function isPrivate(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return closed.check(mapped, 'ipv4');
  if (/^::ffff:/i.test(ip)) return true;
  return closed.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');
}
const refuse = () => new Fault('local', 'Brok only watches pages on the internet, not addresses on this computer or home network.');
export function clean(raw) {
  let s = String(raw || '').trim(); if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[\w.-]+:\d+(\/|$)/.test(s)) s = 'https://' + s;
  let u; try { u = new URL(s); } catch { throw new Fault('link', 'That does not look like a link.'); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Fault('link', 'Only normal web links can be watched.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? isPrivate(host) : !host.includes('.') || /\.(local|localhost|internal|lan|home)\.?$/i.test(host)) throw refuse();
  return u;
}
// Looks a name up as resolve does, and refuses it when any of its addresses is private.
export const lookupWith = resolve => (host, opts, cb) => resolve(host, { ...opts, all: true }, (e, list) => {
  if (e) return cb(e);
  if (!list.length || list.some(a => isPrivate(a.address))) return cb(refuse());
  return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});
const lookup = lookupWith(dns.lookup);
const OFFLINE = ['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'EADDRNOTAVAIL'];
const unreached = () => new Fault('offline', 'The page could not be reached.');
// The host of a link, once it and every address its name leads to are known to be on the internet, and one of those
// addresses, which is '' when the link names an address itself.
export async function checked(link, find = lookup) {
  const { hostname } = clean(link);
  if (net.isIP(hostname.replace(/^\[|\]$/g, ''))) return { hostname, address: '' };
  if (!/^[a-z0-9._-]+$/.test(hostname)) throw new Fault('link', 'That does not look like a link.');
  const list = await new Promise((ok, no) => find(hostname, { all: true }, (e, l) => (e ? no(e instanceof Fault ? e : unreached()) : ok(l))));
  return { hostname, address: (list.find(a => a.family === 4) || list[0]).address };
}

// ---- downloading ------------------------------------------------------------------
// What a server's answer holds: { next } for a redirect, or { status, type, body }.
export function received(res, max = MAX_BYTES) {
  return new Promise((resolve, reject) => {
    const { headers } = res;
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && headers.location) { res.resume(); return resolve({ next: headers.location }); }
    const enc = headers['content-encoding'], un = enc === 'gzip' || enc === 'deflate' ? zlib.createUnzip() : enc === 'br' ? zlib.createBrotliDecompress() : null;
    const from = un ? res.pipe(un) : res, parts = []; let size = 0;
    const stop = e => { res.destroy(); un?.destroy(); reject(e); };
    from.on('data', d => { size += d.length; if (size > max) stop(new Fault('big', 'That page is too big to watch.')); else parts.push(d); });
    from.on('end', () => resolve({ status: res.statusCode, type: headers['content-type'] || '', body: Buffer.concat(parts) }));
    from.on('error', stop); res.on('error', stop); res.on('aborted', () => stop(new Error('cut short')));
  });
}
function ask(u) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'http:' ? http : https).get(u, { lookup, agent: false, headers: { 'user-agent': AGENT, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'en-GB,en;q=0.9', 'accept-encoding': 'gzip, deflate, br' } },
      res => received(res).then(resolve, reject));
    const t = setTimeout(() => { reject(new Fault('slow', 'The page took too long to answer.')); req.destroy(); }, WAIT_MS);
    req.on('close', () => clearTimeout(t));
    req.on('error', reject);
  });
}
function decoded(type, body) {
  const cs = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1] || 'utf-8';
  try { return new TextDecoder(cs).decode(body); } catch { return body.toString('utf8'); }
}
// The page at a link, as { url, status, type, text }. one makes a single request; every address it is given was checked.
export async function get(link, one = ask) {
  let u = clean(link);
  for (let i = 0; i < HOPS; i++) {
    let r;
    try { r = await one(u); }
    catch (e) { throw e instanceof Fault ? e : OFFLINE.includes(e.code) ? unreached() : new Fault('fail', 'The page did not answer.'); }
    if (r.next) { u = clean(new URL(r.next, u).href); continue; }
    return { url: u.href, status: r.status, type: r.type, text: decoded(r.type, r.body) };
  }
  throw new Fault('fail', 'The page keeps sending visitors somewhere else.');
}

// ---- reading what came ---------------------------------------------------------------
const kids = n => (n.children || []).filter(c => c.type === 'tag' || c.type === 'script' || c.type === 'style');
export const tidy = t => String(t).replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
function raw(n) {
  if (n.type === 'text') return n.data.replace(/\s+/g, ' ');
  if (n.type === 'root') return n.children.map(raw).join('');
  if (n.type !== 'tag' || HIDDEN.has(n.name) || 'hidden' in n.attribs || /display:\s*none/i.test(n.attribs.style || '')) return '';
  if (n.name === 'br') return '\n';
  const t = n.children.map(raw).join('');
  return INLINE.has(n.name) ? t : `\n${t}\n`;
}
const find = (n, test) => { for (const c of kids(n)) { if (test(c)) return c; const h = find(c, test); if (h) return h; } return null; };
const allOf = (n, test, out = []) => { for (const c of kids(n)) { if (test(c)) out.push(c); allOf(c, test, out); } return out; };
export const parse = html => parseDocument(html);
export const textOf = n => tidy(raw(n));
export const titleOf = doc => { const og = find(doc, n => n.name === 'meta' && n.attribs.property === 'og:title')?.attribs.content, t = find(doc, n => n.name === 'title'); return tidy(og || (t ? t.children.map(c => c.data || '').join('') : '')).replaceAll('\n', ' ').slice(0, 120); };
export const asksPassword = doc => !!find(doc, n => n.name === 'input' && n.attribs.type === 'password');
// Whether a page came nearly empty because its own scripts are meant to fill it in.
export function needsScripts(doc, text) {
  if (text.length >= 200 || !find(doc, n => n.name === 'script')) return false;
  return text.length < 40 || /javascript/i.test(text) || !!find(doc, n => n.name === 'noscript' && /javascript/i.test(kids(n).map(textOf).join(' ') + n.children.map(c => c.data || '').join(' ')));
}
const allText = n => n?.data ?? (n?.children || []).map(allText).join('');
// The entries of an RSS or Atom feed, or null when it is not one.
export function feedOf(xml) {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml.slice(0, 1200))) return null;
  const doc = parseDocument(xml, { xmlMode: true }), plain = s => textOf(parse(s)).replaceAll('\n', ' ');
  const own = (n, name) => kids(n).find(c => c.name === name), said = (n, name) => plain(allText(own(n, name)));
  const items = allOf(doc, n => n.name === 'item' || n.name === 'entry').slice(0, 300).map(n => {
    const text = said(n, 'title') || 'Untitled';
    return { key: said(n, 'guid') || said(n, 'id') || said(n, 'link') || own(n, 'link')?.attribs.href || text, text: text.slice(0, 200) };
  });
  return { items, title: said(find(doc, n => ['channel', 'feed'].includes(n.name)) || doc, 'title').slice(0, 120) };
}

// ---- one part of a page ------------------------------------------------------------------
// A part is kept as its path (from the nearest id, or from body) and its signature, which finds it when the page moves.
export function at(doc, path) {
  if (!path) return find(doc, n => n.name === 'body') || doc;
  const [head, ...steps] = path.split('>');
  let n = head === 'body' ? find(doc, x => x.name === 'body') : find(doc, x => x.attribs?.id === decodeURIComponent(head.slice(1)));
  for (const s of steps) {
    if (!n) return null;
    const [tag, i] = s.split(':');
    n = kids(n).filter(c => c.name === tag)[+i - 1] || null;
  }
  return n;
}
const sigOf = n => n.name + (n.attribs.class || '').trim().split(/\s+/).filter(Boolean).sort().map(c => '.' + c).join('') + (n.attribs.itemprop ? '@' + n.attribs.itemprop : '');
export function locate(doc, path, sig, wasNumber) {
  const n = at(doc, path);
  if (!path || !sig || n && sigOf(n) === sig) return n;
  const like = sig.includes('.') || sig.includes('@') ? allOf(doc, x => sigOf(x) === sig) : [];
  if (like.length === 1) return like[0];
  return n && !like.length && n.name === sig.split(/[.@]/)[0] && /\d/.test(textOf(n)) === !!wasNumber ? n : null;
}
const nameable = id => id && id.length < 60 && !/\d{3,}|[:>\s]/.test(id);
function pathOf(doc, n) {
  const steps = [];
  for (; n && n.type === 'tag'; n = n.parent) {
    if (nameable(n.attribs.id) && find(doc, x => x.attribs?.id === n.attribs.id) === n) return ['#' + encodeURIComponent(n.attribs.id), ...steps].join('>');
    if (n.name === 'body') return ['body', ...steps].join('>');
    const same = kids(n.parent || { children: [] }).filter(c => c.name === n.name);
    steps.unshift(`${n.name}:${same.indexOf(n) + 1}`);
  }
  return ['body', ...steps].join('>');
}
export function partsOf(doc, max = 240) {
  const out = [], seen = new Set();
  const walk = n => {
    for (const c of kids(n)) {
      if (out.length >= max) return;
      if (HIDDEN.has(c.name) || ['nav', 'footer'].includes(c.name)) continue;
      const own = c.children.some(x => x.type === 'text' && x.data.trim()), t = own ? textOf(c).replaceAll('\n', ' ') : '';
      if (own && t.length < 300) { if (t && !seen.has(t)) { seen.add(t); out.push({ path: pathOf(doc, c), sig: sigOf(c), text: t, tag: c.name }); } } else walk(c);
    }
  };
  walk(at(doc, ''));
  return out;
}
