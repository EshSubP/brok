const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const SIMPLE_TYPE = /^(text\/plain|application\/x-www-form-urlencoded|multipart\/form-data)?$/i;
let warned = 0;

export function allowed(req, { openFiles = false } = {}) {
  if (!LOCAL_HOST.test(String(req.headers.host || ''))) return refuse(req, 'host');
  const origin = req.headers.origin;
  if (!origin) return true;
  let u = null; try { u = new URL(origin); } catch {}
  if (u && /^https?:$/.test(u.protocol)) return LOCAL_HOST.test(u.host) || openFiles || refuse(req, 'origin');
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  const type = String(req.headers['content-type'] || '').split(';')[0].trim();
  return !SIMPLE_TYPE.test(type) || refuse(req, 'type');
}

function refuse(req, why) {
  if (Date.now() - warned > 10_000) { warned = Date.now(); console.warn(`refused ${why}: ${req.method} ${req.url} host=${req.headers.host} origin=${req.headers.origin || ''}`); }
  return false;
}

export function fromBrowser(req) {
  const agent = String(req.headers['user-agent'] || '');
  return /^Mozilla\//.test(agent) && !(/Electron\//.test(agent) && /brok/i.test(agent));
}

export function deny(res) { res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Forbidden'); }
