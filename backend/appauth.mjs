import crypto from 'node:crypto';
import * as VAULT from './appvault.mjs';

const PORT = Number(process.env.BROK_PORT || 8799);
export const BACK = `http://127.0.0.1:${PORT}/brok/apps/back`;
export const PROTOCOL = '2025-06-18';
const WAIT_MS = Number(process.env.BROK_APP_WAIT_MS) || 10 * 60_000;
const NET_MS = 15_000;

export class SignedOut extends Error {}

export function safeUrl(raw) {
  let u; try { u = new URL(String(raw)); } catch { throw new Error('That is not a link Brok can use.'); }
  const local = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('The link has to start with https.');
  if (u.username || u.password) throw new Error('Leave the user name and password out of the link.');
  return u;
}

const reach = async (url, opts = {}) => {
  safeUrl(url);
  try { return await fetch(url, { ...opts, signal: AbortSignal.timeout(NET_MS) }); }
  catch { throw new Error('It could not be reached. Check your internet connection and try again.'); }
};
const readJson = async url => { try { const r = await reach(url, { headers: { accept: 'application/json' } }); return r.ok ? await r.json() : null; } catch { return null; } };

async function discover(url) {
  const u = safeUrl(url);
  const r = await reach(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'Brok', version: '1.0' } } }) });
  if (r.status >= 500) throw new Error('It is not answering just now. Try again in a minute.');
  const said = r.headers.get('www-authenticate') || '';
  r.body?.cancel().catch(() => {});
  const named = said.match(/resource_metadata="?([^",\s]+)/)?.[1], tail = u.pathname.replace(/\/$/, '');
  let res = null;
  for (const x of [named, `${u.origin}/.well-known/oauth-protected-resource${tail}`, `${u.origin}/.well-known/oauth-protected-resource`].filter(Boolean)) { res = await readJson(x); if (res?.authorization_servers?.length) break; }
  if (r.ok && !res?.authorization_servers?.length) return { open: true };
  if (r.status !== 401 && r.status !== 403 && !res?.authorization_servers?.length) throw new Error('That link does not lead to an app Brok can use.');
  const issuer = res?.authorization_servers?.[0] || u.origin, a = safeUrl(issuer), at = a.pathname.replace(/\/$/, '');
  let meta = null;
  for (const x of [`${a.origin}/.well-known/oauth-authorization-server${at}`, `${a.origin}/.well-known/openid-configuration${at}`, `${a.origin}${at}/.well-known/openid-configuration`, `${a.origin}/.well-known/oauth-authorization-server`]) { meta = await readJson(x); if (meta?.authorization_endpoint && meta?.token_endpoint) break; meta = null; }
  if (!meta) throw new Error('Its sign in page could not be found.');
  if (meta.code_challenge_methods_supported && !meta.code_challenge_methods_supported.includes('S256')) throw new Error('Its sign in is too old to be safe, so Brok does not use it.');
  for (const k of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint']) if (meta[k]) safeUrl(meta[k]);
  const scopes = said.match(/scope="([^"]+)"/)?.[1]?.split(' ') || res?.scopes_supported || [];
  if (meta.scopes_supported?.includes('offline_access') && !scopes.includes('offline_access')) scopes.push('offline_access');
  return { meta, resource: res?.resource || url, scope: scopes.join(' ') };
}

async function register(meta) {
  if (!meta.registration_endpoint) throw new Error('This app does not let Brok sign in by itself. If it gives you a key, add it under Your own servers.');
  const can = meta.token_endpoint_auth_methods_supported || ['client_secret_basic'];
  const how = ['none', 'client_secret_post', 'client_secret_basic'].find(m => can.includes(m)) || 'none';
  const r = await reach(meta.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ client_name: 'Brok', redirect_uris: [BACK], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: how }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.client_id) throw new Error('This app only lets assistants in that it has approved, and Brok is not one of them yet.');
  return { id: j.client_id, secret: j.client_secret || '', how: j.token_endpoint_auth_method || how };
}

async function trade(auth, params, again = false) {
  const { client } = auth, headers = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, form = new URLSearchParams(params);
  if (client.secret && client.how === 'client_secret_basic') headers.authorization = 'Basic ' + Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString('base64');
  else { form.set('client_id', client.id); if (client.secret && client.how !== 'none') form.set('client_secret', client.secret); }
  if (auth.resource) form.set('resource', auth.resource);
  const go = () => reach(auth.token, { method: 'POST', headers, body: form.toString(), redirect: 'error' });
  const r = await go().catch(async e => { if (!again) throw e; await new Promise(z => setTimeout(z, 1500)); return go(); });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.access_token) {
    if (['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(j?.error)) throw new SignedOut('The sign in is no longer valid.');
    throw new Error('The sign in could not be finished. Try again.');
  }
  return { access: j.access_token, refresh: j.refresh_token || params.refresh_token || '', until: j.expires_in ? Date.now() + Number(j.expires_in) * 1000 : 0, at: Date.now() };
}

const flows = new Map(), bare = u => u.replace(/\/$/, '');
export const waiting = id => [...flows.values()].some(f => f.id === id);
export const pageOf = id => [...flows.values()].find(f => f.id === id)?.page || '';

export async function begin(id, url) {
  const d = await discover(url);
  if (d.open) return { open: true };
  const client = await register(d.meta);
  cancel(id);
  const state = crypto.randomBytes(24).toString('base64url'), verifier = crypto.randomBytes(48).toString('base64url');
  const page = safeUrl(d.meta.authorization_endpoint);
  const q = { response_type: 'code', client_id: client.id, redirect_uri: BACK, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...(d.scope ? { scope: d.scope } : {}), ...(d.resource ? { resource: d.resource } : {}) };
  for (const [k, v] of Object.entries(q)) page.searchParams.set(k, v);
  const flow = { id, state, verifier, page: page.href, issuer: d.meta.issuer || '', needsIss: !!d.meta.authorization_response_iss_parameter_supported,
    auth: { client, token: d.meta.token_endpoint, revoke: d.meta.revocation_endpoint || '', resource: d.resource } };
  flow.done = new Promise((res, rej) => { flow.finish = res; flow.fail = rej; });
  flow.done.catch(() => {});
  flow.timer = setTimeout(() => end(flow, new Error('The sign in took too long. Try again.')), WAIT_MS);
  flows.set(state, flow);
  return { page: flow.page, done: flow.done };
}

function end(flow, error) {
  if (!flows.delete(flow.state)) return;
  clearTimeout(flow.timer);
  error ? flow.fail(error) : flow.finish();
}
export function cancel(id) { for (const f of [...flows.values()]) if (f.id === id) end(f, new Error('')); }

export async function back(q) {
  const flow = flows.get(q.get('state') || '');
  if (!flow || flow.used) return { ok: false, text: 'This sign in is no longer open. Start again from Brok.' };
  flow.used = true;
  const stop = text => { end(flow, new Error(text)); return { ok: false, id: flow.id, text }; };
  if (q.get('iss') ? flow.issuer && bare(q.get('iss')) !== bare(flow.issuer) : flow.needsIss) return stop('The answer came from the wrong place, so Brok ignored it. Try again.');
  if (q.get('error') || !q.get('code')) return stop(q.get('error') === 'access_denied' ? 'You said no on the sign in page, so nothing was connected.' : 'The sign in did not go through. Try again.');
  try {
    const t = await trade(flow.auth, { grant_type: 'authorization_code', code: q.get('code'), redirect_uri: BACK, code_verifier: flow.verifier });
    if (!flows.has(flow.state)) return { ok: false, id: flow.id, text: 'You cancelled this in Brok, so nothing was connected.' };
    VAULT.write(flow.id, { ...flow.auth, ...t });
    end(flow);
    return { ok: true, id: flow.id };
  } catch (e) { return stop(e.message); }
}

const renewing = new Map();
export async function token(id, stale = '', early = false) {
  const v = VAULT.read(id);
  if (!v) throw new SignedOut('Signed out');
  const old = early && v.refresh ? true : stale ? v.access === stale : v.until && v.until - 60_000 < Date.now();
  if (!old) return v.access;
  if (!v.refresh) { if (!stale && v.until > Date.now()) return v.access; throw new SignedOut('Signed out'); }
  if (!renewing.has(id)) renewing.set(id, trade(v, { grant_type: 'refresh_token', refresh_token: v.refresh }, true).then(t => {
    const now = VAULT.read(id);
    if (!now) throw new SignedOut('Signed out');
    if (now.access === v.access) try { VAULT.write(id, { ...v, ...t }); } catch (e) { console.error(`app sign in kept in memory only: ${e.message}`); }
    return VAULT.read(id).access;
  }).catch(e => {
    const now = VAULT.read(id);
    if (e instanceof SignedOut && now && now.access !== v.access) return now.access;
    throw e;
  }).finally(() => renewing.delete(id)));
  return renewing.get(id);
}

export async function forget(id) {
  const v = VAULT.read(id);
  cancel(id); VAULT.remove(id);
  if (!v?.revoke) return;
  for (const t of [v.refresh, v.access].filter(Boolean)) {
    const form = new URLSearchParams({ token: t, client_id: v.client.id });
    if (v.client.secret) form.set('client_secret', v.client.secret);
    await reach(v.revoke, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() }).catch(() => {});
  }
}
