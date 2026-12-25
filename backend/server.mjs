import http from 'node:http';
import * as G from './guard.mjs';
import * as MAC from './mac.mjs';
import http2 from 'node:http2';
import net from 'node:net';
import { Duplex } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import * as P from './platform.mjs';

const pickBackupFile = () => P.pickFile('Choose a Brok backup to restore');

const here = path.dirname(fileURLToPath(import.meta.url));
export const PORT = Number(process.env.BROK_PORT || 8799);
const LOG = process.env.BROK_LOG || path.join(here, 'calls.log');
const logStream = fs.createWriteStream(LOG, { flags: 'a' });
const log = (...a) => logStream.write(a.join(' ') + '\n');

const handlers = new Map(); // "Svc/Method" (short svc) -> async (req, ctx) => plain object | Message | AsyncIterable
export function handle(key, fn) { handlers.set(key, fn); }
export const call = (key, req = {}) => handlers.get(key)?.(req, { signal: null });
export const handlerFor = key => handlers.get(key);
export const handlerCount = () => handlers.size;
export const USER = { sub: 'user_brok_local', email: 'me@brok.local', name: 'Me' };
export { log };
let COMPAT = null;
const bigJson = o => JSON.stringify(o ?? {}, function (k, v) { const raw = this[k]; return typeof v === 'bigint' ? Number(v) : raw instanceof Uint8Array ? Buffer.from(raw).toString('base64') : v; });
async function serveJsonRpc(res, body, short) {
  const fn = handlers.get(short);
  if (!fn) { res.writeHead(404); return res.end(); }
  try { const out = await fn(JSON.parse(body.toString() || '{}'), { signal: null }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(bigJson(out)); }
  catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ code: 'internal', message: String(e.message) })); }
}

// ---- http -------------------------------------------------------------------
const html = s => `<!doctype html><meta charset=utf-8><title>Brok</title><body style="font:15px -apple-system;display:grid;place-items:center;height:90vh;background:#121212;color:#f5f5f5">${s}</body>`;

// Brok's own setup endpoints (local only; JSON POSTs need same-origin, so web pages can't drive them).
const plainText = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
async function brokRoute(req, res, p, body) {
  const C = await import('./config.mjs');
  const json = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const isPost = req.method === 'POST' && (req.headers['content-type'] || '').includes('application/json');
  const input = isPost ? JSON.parse(body.toString() || '{}') : {};
  try {
    if (p === '/brok/app' || p.startsWith('/brok/app/') || (p !== '/brok/dropdown.js' && /^\/brok\/[a-z]+\.(js|css)$/.test(p))) return (await import('./webapp.mjs')).route(req, res, p, input, isPost);
    if (p === '/brok/apps/back' && req.method === 'GET') { const r = await (await import('./apps.mjs')).landing(new URL(req.url, 'http://x').searchParams); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'" }); return res.end(fs.readFileSync(new URL('./appback.html', import.meta.url), 'utf8').replace('%STATE%', r.ok ? 'yes' : 'no').replaceAll('%TITLE%', plainText(r.title)).replace('%TEXT%', plainText(r.text))); }
    if (p === '/brok/status') { const noBox = new URL(req.url, 'http://x').searchParams.get('box') === '0', browser = (await import('./hostbrowser.mjs')).status();
      return json(noBox ? { ...C.status(), browser } : { ...C.status(), box: await (await import('./box.mjs')).info(), browser }); }
    if (p === '/brok/setup') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./setup.html', import.meta.url))); }
    if (p === '/brok/dropdown.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./dropdown.js', import.meta.url))); }
    if (p === '/brok/font.woff2') { const f = path.join(path.dirname(PROTO), '../renderer/assets/X-VF-C7NyO54W.woff2'); res.writeHead(fs.existsSync(f) ? 200 : 404, { 'content-type': 'font/woff2' }); return fs.existsSync(f) ? fs.createReadStream(f).pipe(res) : res.end(); }
    if (p.startsWith('/brok/box/')) log(new Date().toISOString(), 'BOX', req.url);
    if (p.startsWith('/brok/box/')) { const BX = await import('./box.mjs'); const id = new URL(req.url, 'http://x').searchParams.get('id') || '';
      const st = id ? await BX.status(id, p.endsWith('/ensureForeverBox')) : null; const ho = st && (await import('./handoff.mjs')).current(id);
      return json(st ? { agentId: id, ...st, ...(ho ? { handoff: ho } : {}) } : null); }
    if (p === '/brok/accounts') return json(await (await import('./accounts.mjs')).list());
    if (p === '/brok/bots') { const { db } = await import('./store.mjs'); const AC = await import('./accounts.mjs');
      const CTL = await import('./control.mjs');
      const BX = await import('./box.mjs');
      return json({ box: BX.budget(), defaultModel: C.get().botModel || '', main: db.settings.mainAgentId, accounts: await AC.choices(), pausedAll: CTL.pausedAll(), caps: CTL.caps(),
        bots: Object.values(db.agents).filter(a => a.kind !== 2).map(a => ({ id: a.id, name: a.name, purpose: a.purpose || '', color: a.faceColor || a.avatarColor || '', shape: a.avatarShape || '', model: a.model || '', account: a.account || '', access: a.access || '', notify: a.notify || 'all',
          paused: CTL.pausedIds().includes(a.id), cap: CTL.caps().bots[a.id] || { day: 0, month: 0 }, spent: CTL.botSpent(a.id), blockedTools: a.blockedTools || [], logins: a.privateLogins ? 'private' : 'shared', reach: a.reachRules || '' })) }); }
    if (p === '/brok/plugins') { const PL = await import('./plugins.mjs'); const GW = await import('./gateway.mjs'); const { db } = await import('./store.mjs');
      const L = PL.launchers();
      return json({ servers: PL.list(), keys: GW.keyState(), bots: Object.values(db.agents).filter(a => a.kind !== 2).map(a => ({ id: a.id, name: a.name })), cli: L.cli, mcp: L.mcp, onPath: L.onPath }); }
    if (p === '/brok/update') { const UP = await import('./updates.mjs'); return json(UP.state()); }
    if (p === '/brok/media') { const M = await import('./media.mjs'); return json(M.state()); }
    if (p === '/brok/media-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./media.html', import.meta.url))); }
    if (p === '/brok/permissions-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./permissions.html', import.meta.url))); }
    if (p === '/brok/permissions') { const { mascotGet } = await import('./mascotlink.mjs'); try { return json(await (await mascotGet('/permissions')).json()); } catch (e) { return json({ error: e.message }); } }
    if (p === '/brok/permissions/open' && req.method === 'POST') { const { mascotPost } = await import('./mascotlink.mjs'); await mascotPost('/permissions/open?kind=' + encodeURIComponent(String(input?.kind || '')), {}).catch(() => {}); return json({ ok: true }); }
    if (p === '/brok/plugins-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./plugins.html', import.meta.url))); }
    if (p === '/brok/day-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./day.html', import.meta.url))); }
    if (p === '/brok/day/icon') { const f = await (await import('./appicons.mjs')).icon(new URL(req.url, 'http://x').searchParams.get('k'));
      if (!f) { res.writeHead(404, { 'cache-control': 'max-age=600' }); return res.end(); }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=86400' }); return res.end(fs.readFileSync(f)); }
    if (p === '/brok/voice-face') { const f = await (await import('./voicefaces.mjs')).face(new URL(req.url, 'http://x').searchParams.get('id'));
      if (!f) { res.writeHead(404, { 'cache-control': 'no-store' }); return res.end(); }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'max-age=86400' }); return res.end(fs.readFileSync(f)); }
    if (p === '/brok/usage-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./usage.html', import.meta.url))); }
    if (p === '/brok/usage-data') { const U = await import('./usage.mjs'); const { db } = await import('./store.mjs');
      const days = [7, 30, 90].includes(Number(new URL(req.url, 'http://x').searchParams.get('days'))) ? Number(new URL(req.url, 'http://x').searchParams.get('days')) : 30;
      const bots = Object.values(db.agents).filter(a => a.kind !== 2).map((a, i) => ({ id: a.id, name: a.name, color: a.faceColor || a.avatarColor || '', shape: a.avatarShape || '', order: i }));
      return json({ days: U.summary(days), bots, main: db.settings.mainAgentId }); }
    if (p === '/brok/usage-plan') return json(await (await import('./accounts.mjs')).plan());
    if (p === '/brok/bots-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./bots.html', import.meta.url))); }
    if (p === '/brok/backups') { const B = await import('./backup.mjs'); const { db } = await import('./store.mjs'); return json({ backups: B.list().map(({ path: _, ...b }) => b), last: db.lastAutoBackup || 0 }); }
    if (p === '/brok/soon') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./soon.html', import.meta.url))); }
    if (p === '/brok/backup-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(new URL('./backup.html', import.meta.url))); }
    if (p === '/brok/inbox') { const IN = await import('./inbox.mjs'); const AT = await import('./attention.mjs'); return json({ items: IN.list(), needs: [...AT.listPending(), ...(await import('./memory.mjs')).pendingItems()] }); }
    if (p === '/brok/brain') { const BR = await import('./brain.mjs'); return json(BR.graph()); }
    if (p === '/brok/brain/live') { const BR = await import('./brain.mjs'); const E = await import('./engine.mjs'); return json(BR.live(new URL(req.url, 'http://x').searchParams.get('since'), E.runningIds())); }
    if (p === '/brok/brain/ask') { const BR = await import('./brain.mjs'); return json(await BR.ask(input.q)); }
    if (p === '/brok/brain-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(new URL('./brain.html', import.meta.url))); }
    if (p === '/brok/inbox-page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(new URL('./inbox.html', import.meta.url))); }
    if (p === '/brok/accounts-usage') return json(await (await import('./accounts.mjs')).usage());
    if (p === '/brok/providers') return json((await import('./apiagent.mjs')).PROVIDERS);
    if (p === '/brok/stt-token') return json({ live: (await import('./deepgram.mjs')).enabled(), able: (await import('./stt.mjs')).available(), relaxed: (await import('./polish.mjs')).savedStyles().messages === 'very casual' });
    if (p === '/brok/alerts') return json({ alerts: (await import('./mcp.mjs')).recentAlerts(new URL(req.url, 'http://x').searchParams.get('after')), unread: (await import('./inbox.mjs')).unread() });
    if (p === '/brok/notch') return json((await import('./notch.mjs')).state());
    if (p === '/brok/pending') return json({ pending: [...(await import('./attention.mjs')).listPending(), ...(await import('./memory.mjs')).pendingItems()] });
    if (!isPost) return json({ error: 'POST json only' }, 405);
    if (p === '/brok/fresh') return json({ started: (await import('./engine.mjs')).startHandover(input.id, input.thread || input.id) });
    if (p === '/brok/fresh/undo') { const t = (await import('./threads.mjs')).get(input.thread || input.id); return json({ ok: t?.bot === input.id && !(await import('./engine.mjs')).runningIds().includes(input.id) && (await import('./handover.mjs')).undo(t) }); }
    if (p === '/brok/routines/schedule') { const r = (await import('./routines.mjs')).update(input.id, { schedule: String(input.schedule || '') || undefined }); return json({ schedule: r.schedule, when: r.triggerDescription }); }
    if (p === '/brok/command') return json(await (await import('./polish.mjs')).command(input).catch(() => ({ text: null })));
    if (p === '/brok/dictation-language') { const SI = await import('./speakin.mjs'); return json('pick' in input ? SI.pick(input.pick) : SI.hear(input)); }
    if (p === '/brok/translate') return json(await (await import('./polish.mjs')).translate(input).catch(() => ({ items: [] })));
    if (p === '/brok/polish') return json(await (await import('./polish.mjs')).polish(input).catch(() => ({ text: null })));
    if (p.startsWith('/brok/backup/')) { const B = await import('./backup.mjs'); const op = p.slice(13);
      if (op === 'export') { const r = await B.exportTo(input.pass); P.reveal(r.file); return json({ name: path.basename(r.file), bytes: r.bytes }); }
      if (op === 'now') { const r = await B.autoBackup(); return json({ name: path.basename(r.file), bytes: r.bytes }); }
      if (op === 'restore-auto') return json(await B.restore({ file: input.name, auto: true }));
      if (op === 'restore-file') { const f = await pickBackupFile(); if (!f) return json({ cancelled: true }); return json(await B.restore({ file: f, pass: input.pass })); }
      if (op === 'import-memories') { const { db } = await import('./store.mjs'); return json(B.importMemories(input.text, db.settings.mainAgentId)); }
      return json({ error: 'unknown' }, 404); }
    if (p === '/brok/brief/now') return json(await (await import('./brief.mjs')).make());
    if (p === '/brok/inbox/read') { const IN = await import('./inbox.mjs'); IN.markRead(input.id, !!input.unread); if (input.id && !input.unread) IN.feedback(input.id, 'opened'); return json({ ok: true }); }
    if (p === '/brok/inbox/feedback') { const i = (await import('./inbox.mjs')).feedback(input.id, ['more', 'less'].includes(input.verdict) ? input.verdict : 'more'); return json({ ok: !!i }); }
    if (p === '/brok/inbox/remove') { (await import('./inbox.mjs')).remove(input.id); return json({ ok: true }); }
    if (p === '/brok/inbox/clear') { (await import('./inbox.mjs')).clear(input.section); return json({ ok: true }); }
    if (p.startsWith('/brok/plugins/')) { const PL = await import('./plugins.mjs'); const GW = await import('./gateway.mjs'); const TEAMS = await import('./teams.mjs'); const op = p.slice(14);
      if (op === 'add') return json(PL.add(input.text, input.values || {}));
      if (op === 'remove') { PL.remove(input.name); return json({ ok: true }); }
      if (op === 'set') { PL.setServer(input.name, input); return json({ ok: true }); }
      if (op === 'team-key') return json({ key: GW.newTeamKey() });
      if (op === 'team-key-clear') { GW.clearTeamKey(); return json({ ok: true }); }
      if (op === 'bot-key') return json({ key: GW.newBotKey(input.id) });
      if (op === 'bot-key-clear') { GW.clearBotKey(input.id); return json({ ok: true }); }
      if (op === 'import-preview') { const { plan } = await TEAMS.preview(input.source); return json(plan); }
      if (op === 'import') return json(await TEAMS.install(input.source));
      if (op === 'export') { const r = TEAMS.exportTeam(input); P.reveal(r.file); return json(r); }
      return json({ error: 'unknown' }, 404); }
    if (p === '/brok/bots/pause-all') { const CTL = await import('./control.mjs'); return json({ text: input.paused ? CTL.pause() : CTL.resume() }); }
    if (p === '/brok/bots/caps') { (await import('./control.mjs')).setCaps(input); return json({ ok: true }); }
    if (p === '/brok/update/check') { const UP = await import('./updates.mjs'); return json(await UP.check({ quiet: true })); }
    if (p === '/brok/update/install') { const UP = await import('./updates.mjs'); try { return json(UP.install()); } catch (e) { return json({ error: e.message }, 400); } }
    if (p === '/brok/media/set') { const M = await import('./media.mjs'); try { return json(M.setPrefs(input)); } catch (e) { return json({ error: e.message }, 400); } }
    if (p === '/brok/media/key') { const M = await import('./media.mjs'); try { return json(await M.setKey(input.provider, input.key)); } catch (e) { return json({ error: e.message }, 400); } }
    if (p === '/brok/bots/set' && input.boxMax !== undefined) { const n = Number(input.boxMax) || 0; if (n < 0 || n > 6) return json({ error: 'Pick 1 to 6' }, 400); C.set({ boxMax: n || null }); return json({ ok: true }); }
    if (p === '/brok/bots/set' && input.defaultModel !== undefined) { const CM = await import('./claudemodels.mjs'); if (input.defaultModel && !CM.forEveryBot(input.defaultModel)) return json({ error: 'Unknown model' }, 400); C.set({ botModel: input.defaultModel || '' }); return json({ ok: true }); }
    if (p === '/brok/bots/set') { const { db, save } = await import('./store.mjs'); const E = await import('./engine.mjs'); const a = db.agents[input.id];
      if (!a) return json({ error: 'No such bot' }, 404);
      if (input.model !== undefined && input.model && !(await import('./claudemodels.mjs')).known(input.model)) return json({ error: 'Unknown model' }, 400);
      if (input.account !== undefined) { try { await (await import('./accounts.mjs')).setBot(a.id, input.account); } catch (e) { return json({ error: e.message }, 400); } }
      if (input.model !== undefined) a.model = input.model || undefined;
      if (input.notify !== undefined) { if (input.notify && !['all', 'important', 'mute'].includes(input.notify)) return json({ error: 'Unknown setting' }, 400); a.notify = input.notify && input.notify !== 'all' ? input.notify : undefined; }
      if (input.access !== undefined) { if (input.access && !E.ACCESS.includes(input.access)) return json({ error: 'Unknown access' }, 400); a.access = input.access || undefined; }
      if (input.paused !== undefined) { const CTL = await import('./control.mjs'); if (a.id === db.settings.mainAgentId) return json({ error: 'Brok stays on so you can talk to it' }, 400); input.paused ? CTL.pause(a.id) : CTL.resume(a.id); }
      if (input.capDay !== undefined || input.capMonth !== undefined) (await import('./control.mjs')).setBotCap(a.id, { day: input.capDay, month: input.capMonth });
      if (input.blockedTools !== undefined) (await import('./plugins.mjs')).setBlocked(a.id, input.blockedTools);
      if (typeof input.reach === 'string') a.reachRules = input.reach.trim().slice(0, 1200) || undefined;
      if (input.logins !== undefined) { if (!['shared', 'private'].includes(input.logins)) return json({ error: 'Unknown setting' }, 400); a.privateLogins = input.logins === 'private' || undefined; if (!a.privateLogins) (await import('./box.mjs')).syncLogins().catch(() => {}); }
      a.updatedAtMs = Date.now(); save(); return json({ ok: true }); }
    if (p.startsWith('/brok/accounts/')) { const AC = await import('./accounts.mjs'); const op = p.slice(15);
      if (op === 'add') return json({ id: AC.add() });
      if (op === 'link') return json({ id: await AC.link(input.dir) });
      if (op === 'add-key') return json({ id: await AC.addKey(input.key, input.label) });
      if (op === 'cancel') { AC.cancelSignIn(input.id); return json({ ok: true }); }
      if (op === 'select') return json(await AC.select(input.id));
      if (op === 'remove') { await AC.remove(input.id); return json({ ok: true }); }
      if (op === 'rename') { AC.rename(input.id, input.label); return json({ ok: true }); }
      return json({ error: 'unknown' }, 404); }
    if (p === '/brok/mac/stop') return json({ ok: (await import('./mac.mjs')).stop() });
    if (p === '/brok/mac/warm') return json({ ok: (await import('./mac.mjs')).warm() });
    if (p === '/brok/wake') { (await import('./ideas.mjs')).maybe(); return json({ started: (await import('./routines.mjs')).wake() }); }
    if (p.startsWith('/brok/day')) { const DAY = await import('./day.mjs'); const op = p.slice(9), q = new URL(req.url, 'http://x').searchParams; const day = input.day || q.get('day') || undefined;
      if (op === '/samples') return json({ added: DAY.addSamples(input.samples) });
      if (op === '' || op === '/today') return json({ ...DAY.aggregate(day, { full: true }), settings: DAY.settings(), firstDay: DAY.firstDay() });
      if (op === '/summary') return json(await DAY.summary(day, { fresh: !!input.fresh }));
      if (op === '/week') return json(DAY.week());
      if (op === '/category') { DAY.setCategory(input.key, input.category); return json({ ok: true }); }
      if (op === '/pause') return json({ paused: DAY.setPaused(input.paused) });
      if (op === '/never') return json({ never: DAY.setNever(input.apps) });
      if (op === '/settings') return json(DAY.setSettings(input));
      if (op === '/forget') { DAY.forget(input.day); return json({ ok: true }); }
      if (op === '/idea') return json({ state: DAY.ideaAction(String(input.id || ''), String(input.action || '')) });
      if (op === '/nudge') return json({ ok: DAY.nudgeAction(String(input.id || ''), String(input.action || '')) });
      if (op === '/seen') { DAY.markSeen(day); return json({ ok: true }); }
      return json({ error: 'unknown' }, 404); }
    if (p === '/brok/card/state') return json({ ok: MAC.cardState(input || {}) });
    if (p === '/brok/ideas/now') return json(await (await import('./ideas.mjs')).make());
    if (p === '/brok/memory') return json({ ok: (await import('./memory.mjs')).resolve(input.id, !!input.keep) });
    if (p === '/brok/approve') return json({ ok: (await import('./approvals.mjs')).resolve(input.requestId, Number(input.resolution) || 1) });
    if (p === '/brok/models') {
      const key = input.key || (input.provider === C.get().apiProvider ? C.get().apiKey : '');
      return json({ models: await (await import('./apiagent.mjs')).listModels({ provider: input.provider, key, baseUrl: input.baseUrl || C.get().apiBaseUrl }) });
    }
    if (p === '/brok/box-build') return json((await import('./box.mjs')).buildImage());
    if (p === '/brok/speak') {
      const D = await import('./deepgram.mjs');
      if (!D.enabled()) return json({ error: 'Voice is off: add a Deepgram API key in Brok setup.' }, 403);
      const text = await (await import('./tts.mjs')).spoken(input.text);
      if (!text) return json({ error: 'Nothing to say' }, 400);
      const up = await D.speakStream(text, input.voice);
      res.writeHead(200, { 'content-type': `audio/l16; rate=${D.RATE}`, 'cache-control': 'no-store' });
      res.on('close', () => up.destroy());
      return up.pipe(res);
    }
    if (p === '/brok/speak-warm') { (await import('./deepgram.mjs')).warm(); return json({ ok: true }); }
    if (p === '/brok/voice-check') return json(await (await import('./deepgram.mjs')).check(input.key || C.get().deepgramKey));
    if (p === '/brok/config') {
      const allowed = ['agentMode', 'maxParallel', 'archiveIdleDays', 'setupDone', 'apiProvider', 'apiBaseUrl', 'apiModel', 'apiKey', 'deepgramKey', 'deepgramVoice', 'deepgramSpeed', 'boxes', 'useChrome', 'hostBrowser', 'macSpeed'];
      C.set(Object.fromEntries(Object.entries(input).filter(([k, v]) => allowed.includes(k) && v !== '' && v != null)));
      if (input.useChrome === false) C.set({ useChrome: false });
      if (typeof input.macRules === 'string') C.set({ macRules: input.macRules.trim().slice(0, 2000) });
      if ('boxes' in input) (await import('./box.mjs')).available.reset?.();
      if (input.hostBrowser === true) (await import('./agentbrowser.mjs')).install();
      return json(C.status());
    }
    json({ error: 'not found' }, 404);
  } catch (e) { json({ error: e.message }, 400); }
}

function onRequest(req, res) {
  if (!G.allowed(req, { openFiles: req.url.startsWith('/files/') })) return G.deny(res);
  if (MAC.progress() && G.fromBrowser(req) && !req.url.startsWith('/brok/apps/back?')) return G.deny(res);
  if (COMPAT?.early(req, res)) return;
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', async () => {
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = url.pathname;
    if (p.startsWith('/rpc/') && req.method === 'POST') return serveJsonRpc(res, body, p.slice(5));
    if (COMPAT && await COMPAT.route(req, res, p, body, url)) return;
    if (p === '/dev/append' && process.env.BROK_DEV) { const T = await import('./transcript.mjs'); const o = JSON.parse(body.toString()); const row = T.append(o.agentId, o.entry); res.writeHead(200); return res.end(JSON.stringify({ seq: row.seq })); }
    if (p.startsWith('/upload/') && req.method === 'PUT') { const F = await import('./files.mjs'); const ok = F.put(p.slice(8), body); res.writeHead(ok ? 200 : 404, { etag: '"brok"' }); return res.end(); }
    if (p.startsWith('/files/')) { const F = await import('./files.mjs'); const f = F.servedPath(p.split('/')[2]); if (!f) { res.writeHead(404); return res.end(); }
      return F.stream(req, res, f, { 'access-control-allow-origin': '*' }); }
    if (p.startsWith('/brok/')) return brokRoute(req, res, p, body);
    if (p.startsWith('/mcp/')) return (await import('./mcp.mjs')).handleMcp(req, res, body, p.slice(5));
    log(new Date().toISOString(), 'HTTP', req.method, p + url.search);
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html('Brok local server'));
  });
}

// One port, two protocols: HTTP/2 cleartext (prior knowledge, used by the app for streaming) and HTTP/1.1.
const h1 = http.createServer(onRequest);
h1.on('upgrade', (req, sock, head) => import(req.url.startsWith('/brok/meet-live') ? './meetlive.mjs' : './deepgram.mjs').then(D => D.upgrade(req, sock, head)).catch(() => sock.destroy()));
const h2 = http2.createServer({}, onRequest);
const server = net.createServer(sock => {
  sock.once('data', first => {
    if (first.subarray(0, 3).toString() !== 'PRI') { sock.pause(); sock.unshift(first); h1.emit('connection', sock); sock.resume(); return; }
    // http2 reads the native handle directly, so give it a JS duplex that replays the sniffed bytes
    const d = new Duplex({ read() { sock.resume(); }, write(c, e, cb) { sock.write(c, cb); }, final(cb) { sock.end(); cb(); }, destroy(err, cb) { sock.destroy(err); cb(err); } });
    d.push(first);
    sock.on('data', c => { if (!d.push(c)) sock.pause(); });
    sock.on('end', () => d.push(null)); sock.on('error', e => d.destroy(e)); sock.on('close', () => d.destroy());
    h2.emit('connection', d);
  });
});

export async function start() {
  await import('./handlers.mjs');
  (await import('./updates.mjs')).start();
  (await import('./brief.mjs')).start();
  (await import('./meetops.mjs')).recover();
  COMPAT = await import('./compat/index.mjs').then(m => m.install()).catch(e => (e.code === 'ERR_MODULE_NOT_FOUND' ? null : (console.error(e), null)));
  server.listen(PORT, '127.0.0.1', () => console.log(`brok-backend on :${PORT} (${handlers.size} handlers)`));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) start();
