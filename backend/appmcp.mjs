import * as AUTH from './appauth.mjs';

const CALL_MS = 150_000, TOOLS_MS = 10 * 60_000, MAX_BYTES = 12e6;
const NOT_SENT = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'EADDRNOTAVAIL', 'UND_ERR_CONNECT_TIMEOUT'];
const WAITS = [1500, 4000];
const sessions = new Map(), lists = new Map(), turnedDown = new Map();
let n = 0;

export const drop = id => { sessions.delete(id); lists.delete(id); };

const unsure = 'The connection dropped before it answered, so this may or may not have gone through. Look before doing it again.';
const dropped = safe => new Error(safe ? 'The connection dropped before it answered. Try again.' : unsure);
async function post(url, opts, safe) {
  for (let i = 0; ; i++) {
    try { return await fetch(url, { ...opts, signal: AbortSignal.timeout(CALL_MS) }); }
    catch (e) {
      const code = e.cause?.code || e.cause?.errors?.[0]?.code;
      const sent = !NOT_SENT.includes(code);
      if (sent && (!safe || e.name === 'TimeoutError')) throw dropped(safe);
      if (i >= WAITS.length) throw sent ? dropped(safe) : new Error('It could not be reached. The internet may be off, nothing was sent.');
      await new Promise(z => setTimeout(z, WAITS[i]));
    }
  }
}

async function answer(res, id) {
  const live = /event-stream/.test(res.headers.get('content-type') || ''), dec = new TextDecoder();
  let buf = '', size = 0;
  const pick = text => { let m; try { m = JSON.parse(text); } catch { return null; } return (Array.isArray(m) ? m : [m]).find(x => x?.id === id && ('result' in x || 'error' in x)) || null; };
  for await (const part of res.body || []) {
    size += part.length;
    if (size > MAX_BYTES) throw new Error('The answer was too big. Ask for less at a time.');
    buf += dec.decode(part, { stream: true });
    if (!live) continue;
    const events = buf.split(/\r?\n\r?\n/); buf = events.pop();
    for (const e of events) {
      const hit = pick(e.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n'));
      if (hit) return hit;
    }
  }
  const last = pick(live ? buf.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n') : buf);
  if (last) return last;
  throw new Error('It gave no answer.');
}

async function send(app, method, params, { note = false, retried = false, safe = method !== 'tools/call', session = sessions.get(app.id) } = {}) {
  const id = note ? undefined : ++n, bearer = app.open ? '' : await AUTH.token(app.id);
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (bearer) headers.authorization = 'Bearer ' + bearer;
  if (session) { headers['mcp-protocol-version'] = session.version; if (session.id) headers['mcp-session-id'] = session.id; }
  const res = await post(AUTH.safeUrl(app.url), { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', ...(note ? {} : { id }), method, ...(params ? { params } : {}) }) }, safe);
  if (res.status === 401) {
    res.body?.cancel().catch(() => {});
    if (app.open) throw new AUTH.SignedOut('Signed out');
    if (retried) {
      const times = (turnedDown.get(app.id) || 0) + 1; turnedDown.set(app.id, times);
      if (times < 3) throw new Error('It turned the sign in down just now. Try again in a minute.');
      turnedDown.delete(app.id); throw new AUTH.SignedOut('Signed out');
    }
    await AUTH.token(app.id, bearer);
    return send(app, method, params, { note, retried: true, safe, session });
  }
  turnedDown.delete(app.id);
  if (res.status === 404 && session?.id) { res.body?.cancel().catch(() => {}); throw Object.assign(new Error('Session ended'), { ended: true }); }
  if (note) { res.body?.cancel().catch(() => {}); return null; }
  if (!res.ok) { const t = (await res.text().catch(() => '')).slice(0, 300); throw new Error(res.status === 403 ? `Your account there is not allowed to do this. ${t}` : res.status === 429 ? 'It is asking for a short pause. Try again in a minute.' : `It answered with error ${res.status}. ${t}`); }
  const m = await answer(res, id).catch(e => { throw /^(The|It) /.test(e.message) ? e : dropped(safe); });
  if (m.error) throw new Error(m.error.message || 'It refused.');
  return { result: m.result, session: res.headers.get('mcp-session-id') || '' };
}

const starting = new Map();
function start(app) {
  if (sessions.has(app.id)) return sessions.get(app.id);
  if (!starting.has(app.id)) starting.set(app.id, (async () => {
    const r = await send(app, 'initialize', { protocolVersion: AUTH.PROTOCOL, capabilities: {}, clientInfo: { name: 'Brok', version: '1.0' } }, { session: null });
    const s = { id: r.session, version: r.result?.protocolVersion || AUTH.PROTOCOL, name: r.result?.serverInfo?.title || r.result?.serverInfo?.name || '' };
    await send(app, 'notifications/initialized', null, { note: true, session: s });
    sessions.set(app.id, s);
    return s;
  })().finally(() => starting.delete(app.id)));
  return starting.get(app.id);
}

async function ask(app, method, params, safe) {
  await start(app);
  try { return (await send(app, method, params, { safe })).result; }
  catch (e) { if (!e.ended) throw e; sessions.delete(app.id); await start(app); return (await send(app, method, params, { safe })).result; }
}

export const hello = app => start(app);
export async function tools(app) {
  const had = lists.get(app.id);
  if (had && Date.now() - had.at < TOOLS_MS) return had.all;
  const all = []; let cursor;
  for (let i = 0; i < 20; i++) { const r = await ask(app, 'tools/list', cursor ? { cursor } : {}); all.push(...(r?.tools || [])); cursor = r?.nextCursor; if (!cursor) break; }
  lists.set(app.id, { at: Date.now(), all });
  return all;
}
export const call = (app, name, args, safe = false) => ask(app, 'tools/call', { name, arguments: args || {} }, safe);
