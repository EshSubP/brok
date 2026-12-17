const { app, BrowserWindow, globalShortcut, ipcMain, screen, Tray, Menu, nativeImage, systemPreferences, clipboard, desktopCapturer, powerMonitor } = require('electron');
const http = require('node:http');
const crypto = require('node:crypto');
const IM = require('./imessage.cjs');
const AM = require('./applemail.cjs');
const AN = require('./applenotes.cjs');
const AW = require('./appwindow.cjs');
const { spawn, execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const insLog = (m) => { try { fs.appendFileSync(path.join(os.homedir(), 'Brok/flow-insert.log'), new Date().toString() + ' ' + m + '\n'); } catch {} };
let keytap = null;
try { keytap = require(path.join(__dirname, 'keytap.node')); } catch (e) { insLog('keytap load failed: ' + e.message); }
let brokkit = null;
try { brokkit = require(path.join(__dirname, 'brokkit.node')); } catch (e) { insLog('brokkit load failed: ' + e.message); }

// TCC grants Accessibility/Input Monitoring per binary, and attributes anything INSIDE an .app bundle to the
// bundle itself. So the key-posting helpers must live standalone, outside the bundle, to be granted on their own.
const HELPER_DIR = path.join(os.homedir(), 'Brok', 'bin');
const FLOW_INSERT = path.join(HELPER_DIR, 'flow-insert');
function openAtLogin() {
  if (!app.isPackaged) return;
  const bundle = path.resolve(process.execPath, '../../..');
  if (!bundle.endsWith('.app')) return;
  const file = path.join(os.homedir(), 'Library/LaunchAgents/local.brok.mascot.plist');
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.brok.mascot</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/open</string>
    <string>-a</string>
    <string>${bundle}</string>
    <string>--args</string>
    <string>--login</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><false/>
</dict>
</plist>
`;
  try { if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== plist) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, plist); } } catch {}
}

function installHelpers() {
  try { fs.mkdirSync(HELPER_DIR, { recursive: true }); fs.copyFileSync(path.join(__dirname, 'flow-insert'), FLOW_INSERT); fs.chmodSync(FLOW_INSERT, 0o755); } catch {}
}

const HOTKEY = process.env.BROK_MASCOT_HOTKEY || 'Control+Command+B';
const DICTATE_HOTKEY = process.env.BROK_DICTATE_HOTKEY || 'Control+Command+D';
const isMac = process.platform === 'darwin';
let win = null;
let tray = null;
let tap = null;
let armTimer = null;
let talking = false;

function targetDisplay() {
  if (isMac) return screen.getAllDisplays().find((x) => x.internal) || screen.getPrimaryDisplay();
  return screen.getPrimaryDisplay();
}

function computeBounds() {
  const d = targetDisplay();
  const b = d.bounds, wa = d.workArea;
  return isMac
    ? { x: b.x, y: b.y, width: b.width, height: b.height }
    : { x: Math.round(wa.x + (wa.width - 470) / 2), y: wa.y, width: 470, height: 150 };
}

// Lid open/close and monitor changes move or resize the target display, so re-pin the window to it.
// Without this the notch stays stranded on the display it was created for and stops responding to hover.
let repositionTimer = null;
function reposition() {
  clearTimeout(repositionTimer);
  repositionTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    win.setBounds(computeBounds());
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    setTimeout(syncTopOffset, 300);
  }, 250);
}

function syncTopOffset() {
  if (!win || win.isDestroyed()) return;
  const offset = Math.max(0, targetDisplay().bounds.y - win.getBounds().y);
  win.webContents.send('top-offset', offset);
}

function createWindow() {
  const bounds = computeBounds();
  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    focusable: false,
    enableLargerThanScreen: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'index.html'));
  if (isMac) {
    const force = () => { if (!win) return; win.setBounds(computeBounds()); setTimeout(syncTopOffset, 300); };
    win.once('ready-to-show', force);
    win.webContents.once('did-finish-load', force);
    setTimeout(force, 400);
    screen.on('display-metrics-changed', reposition);
    screen.on('display-added', reposition);
    screen.on('display-removed', reposition);
  }
}

const BASE = 'http://127.0.0.1:8799';
const PREFS = path.join(app.getPath('userData'), 'prefs.json');
const prefs = { polish: true, styles: { messages: 'very casual', email: 'formal', other: 'very casual' } };
const DICT_FILE = path.join(os.homedir(), 'Library/Application Support/Brok/dictation.json');
try { Object.assign(prefs, JSON.parse(fs.readFileSync(PREFS, 'utf8'))); } catch {}
const savePrefs = () => { try { fs.writeFileSync(PREFS, JSON.stringify(prefs)); } catch {} };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ctx = { app: '' };
const EMAIL_APP = /\b(mail|gmail|outlook|superhuman|spark|thunderbird|proton mail)\b/i;
const CHAT_APP = /\b(messages|whatsapp|slack|discord|telegram|signal|messenger|instagram|teams|brok|wechat)\b/i;
function frontApp() { try { return kit('front'); } catch { return {}; } }
function captureContext() {
  ctx = { app: '' };
  try { Object.assign(ctx, keytap.focusContext() || {}); } catch {}
  execFile('/usr/bin/lsappinfo', ['front'], (e, asn) => {
    if (e || !asn.trim()) return;
    execFile('/usr/bin/lsappinfo', ['info', '-only', 'name', asn.trim()], (e2, out) => {
      const m = !e2 && /="([^"]*)"/.exec(out || '');
      ctx.app = m ? m[1] : '';
    });
  });
}

function openDictionary() {
  if (!fs.existsSync(DICT_FILE)) {
    fs.mkdirSync(path.dirname(DICT_FILE), { recursive: true });
    fs.writeFileSync(DICT_FILE, JSON.stringify({ words: ['Brok', 'Scout', 'Sage', 'Pilot'], snippets: { 'my sign off': 'Best regards' } }, null, 2));
  }
  spawn('open', ['-t', DICT_FILE], { stdio: 'ignore' }).on('error', () => {});
}

function styleMenu(kind, label) {
  return { label, submenu: ['formal', 'casual', 'very casual'].map((v) => ({
    label: v[0].toUpperCase() + v.slice(1), type: 'radio', checked: prefs.styles[kind] === v,
    click: () => { prefs.styles[kind] = v; savePrefs(); },
  })) };
}

let dictationLanguage = '';
const TRAY_LANGUAGES = ['Chinese', 'Spanish', 'French', 'German', 'Hindi', 'Japanese', 'Korean'];
ipcMain.on('dictation-language', (_e, name) => { dictationLanguage = name; refreshTray(); });
async function pickLanguage(name) {
  try {
    const r = await fetch(BASE + '/brok/dictation-language', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pick: name }), signal: AbortSignal.timeout(3000) }).then((x) => x.json());
    dictationLanguage = r.language || '';
  } catch (e) { insLog('dictation language: ' + e.message); }
  refreshTray();
}
function languageMenu() {
  const names = ['English', ...new Set([...TRAY_LANGUAGES, ...(dictationLanguage ? [dictationLanguage] : [])])];
  return { label: 'Dictate in', submenu: names.map((name) => ({ label: name, type: 'radio', checked: name === (dictationLanguage || 'English'), click: () => pickLanguage(name) })) };
}

function pasteText(str) {
  const prev = clipboard.readText();
  clipboard.writeText(str);
  setTimeout(() => {
    try { keytap.pressCmdV(); } catch (e) { insLog('pressCmdV error: ' + e.message); }
    setTimeout(() => { if (clipboard.readText() === str) clipboard.writeText(prev); }, 300);
  }, 20);
}

async function typeFlowing(str) {
  const chunks = str.match(/\S+\s*|\s+/g) || [];
  for (let i = 0; i < chunks.length; i++) { try { keytap.typeText(chunks[i]); } catch {} await wait(Math.max(9, 30 - i * 3)); }
}

async function backend(route, payload, ms) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(ms) });
    const j = await r.json();
    insLog(route + ' app=' + ctx.app + ' ms=' + (Date.now() - t0) + ' ' + (j.text ? 'ok' : 'none'));
    return j.text || null;
  } catch { insLog(route + ' failed ms=' + (Date.now() - t0)); return null; }
}

async function copySelection() {
  const prev = clipboard.readText(), mark = '\u2063brok' + Date.now();
  clipboard.writeText(mark);
  try { keytap.pressCmdC(); } catch {}
  await wait(180);
  const got = clipboard.readText();
  clipboard.writeText(prev);
  return got === mark ? '' : got;
}

const SCREEN_TOKEN = crypto.randomBytes(24).toString('base64url');
const openDiskSettings = () => spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'], { stdio: 'ignore' }).on('error', () => {});
const openScreenSettings = () => spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'], { stdio: 'ignore' }).on('error', () => {});

async function grabScreen() {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = Math.min(1, 2000 / (d.size.width * d.scaleFactor));
  const size = { width: Math.round(d.size.width * d.scaleFactor * scale), height: Math.round(d.size.height * d.scaleFactor * scale) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const src = sources.find((x) => x.display_id === String(d.id)) || sources[0];
  return src && !src.thumbnail.isEmpty() ? src.thumbnail.toJPEG(82) : null;
}

function serveMessages(url, res) {
  if (!IM.canRead()) { openDiskSettings(); res.writeHead(403); return res.end(); }
  try {
    const hours = Math.min(168, Math.max(1, Number(url.searchParams.get('hours')) || 14));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(url.searchParams.has('stats') ? IM.stats() : IM.recent(hours)));
  } catch (e) { insLog('messages failed: ' + e.message); res.writeHead(500); res.end(); }
}

const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } }); });

async function serveMail(url, req, res) {
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  try {
    if (url.pathname === '/mail/draft' && req.method === 'POST') {
      const err = await AM.draft(await readBody(req));
      if (err) { insLog('mail draft failed: ' + err); res.writeHead(/not allowed|-1743/i.test(err) ? 403 : 500); return res.end(); }
      return json({ ok: true });
    }
    const state = AM.access();
    if (state === 'denied') { openDiskSettings(); res.writeHead(403); return res.end(); }
    if (state === 'none') return json(url.searchParams.has('stats') ? { accounts: [] } : []);
    if (url.pathname === '/mail/message') {
      const raw = AM.message(Number(url.searchParams.get('id')));
      if (!raw) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': 'message/rfc822' }); return res.end(raw);
    }
    if (url.searchParams.has('stats')) return json({ accounts: AM.accounts() });
    const hours = Math.min(720, Math.max(1, Number(url.searchParams.get('hours')) || 24));
    return json(AM.recent({ account: url.searchParams.get('account') || '', hours, limit: Math.min(100, Number(url.searchParams.get('limit')) || 40) }));
  } catch (e) { insLog('mail failed: ' + e.message); res.writeHead(500); res.end(); }
}

const PIM_KIND = { events: 'calendar', addEvent: 'calendar', reminders: 'reminders', addReminder: 'reminders', completeReminder: 'reminders', contacts: 'contacts' };
const PIM_PANE = { calendar: 'Privacy_Calendars', reminders: 'Privacy_Reminders', contacts: 'Privacy_Contacts', notes: 'Privacy_Automation' };
const kit = (op, args = {}) => JSON.parse(brokkit.call(op, JSON.stringify(args)));
const openPane = (kind) => spawn('/usr/bin/open', [`x-apple.systempreferences:com.apple.preference.security?${PIM_PANE[kind]}`], { detached: true, stdio: 'ignore' }).unref();
async function pimAccess(kind) {
  let st = kit('access', { kind }).status;
  if (st === 'notDetermined') {
    kit('request', { kind });
    for (let i = 0; i < 120 && st === 'notDetermined'; i++) { await new Promise((r) => setTimeout(r, 500)); st = kit('access', { kind }).status; }
  }
  return st;
}
async function servePim(req, res) {
  const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  try {
    const { op, args = {} } = await readBody(req);
    if (op === 'notes') {
      const r = await AN.notes(args);
      if (r && r.denied) { openPane('notes'); return json({ denied: 'notes' }, 403); }
      return json(r);
    }
    const kind = op === 'calendars' ? (args.kind === 'reminders' ? 'reminders' : 'calendar') : PIM_KIND[op];
    if (!kind) return json({ error: 'Unknown operation.' }, 400);
    if (!brokkit) return json({ error: 'The calendar helper is missing from the notch app.' }, 500);
    const st = await pimAccess(kind);
    if (st !== 'granted') { openPane(kind); return json({ denied: kind, status: st }, 403); }
    return json(kit(op, args));
  } catch (e) { insLog('pim failed: ' + e.message); json({ error: e.message }, 500); }
}

const SELF_IDS = new Set(['local.brok.mascot', 'local.brok.bot', 'com.github.Electron']);
const CHROMIUM = new Set(['com.google.Chrome', 'com.google.Chrome.canary', 'com.brave.Browser', 'com.microsoft.edgemac', 'company.thebrowser.Browser', 'com.vivaldi.Vivaldi', 'com.operasoftware.Opera']);
let lastOther = null;
function trackFocus() {
  if (!brokkit) return;
  setInterval(() => { try { const f = kit('front'); if (f.bundleId && !SELF_IDS.has(f.bundleId)) lastOther = { ...f, at: Date.now() }; } catch {} }, 1500);
}
const osa = (script) => new Promise((resolve) => execFile('/usr/bin/osascript', ['-e', script], { timeout: 6000 }, (e, out) => resolve(e ? '' : String(out).trim())));
async function focusSnapshot({ text = false, maxChars = 60000 } = {}) {
  let f = {}; try { f = kit('front'); } catch {}
  const frontIsUs = !f.bundleId || SELF_IDS.has(f.bundleId);
  const target = frontIsUs ? lastOther : { ...f, at: Date.now() };
  if (!target) return { none: true };
  const out = { app: target.name, bundleId: target.bundleId, pid: target.pid, inFront: !frontIsUs, seenAt: target.at };
  try { Object.assign(out, kit('focus', { pid: target.pid, text, maxChars })); } catch {}
  if (CHROMIUM.has(target.bundleId)) {
    const r = await osa(`tell application id "${target.bundleId}" to return (URL of active tab of front window) & linefeed & (title of active tab of front window)`);
    if (r) { const [u, ...t] = r.split('\n'); out.url = u; out.tabTitle = t.join('\n'); }
  } else if (target.bundleId === 'com.apple.Safari') {
    const r = await osa('tell application id "com.apple.Safari" to return (URL of front document) & linefeed & (name of front document)');
    if (r) { const [u, ...t] = r.split('\n'); out.url = u; out.tabTitle = t.join('\n'); }
  } else if (target.bundleId === 'com.apple.Terminal') {
    out.tty = await osa('tell application id "com.apple.Terminal" to return tty of selected tab of front window');
  } else if (target.bundleId === 'com.googlecode.iterm2') {
    out.tty = await osa('tell application id "com.googlecode.iterm2" to return tty of current session of current window');
  }
  if (out.error === 'accessibility') { delete out.error; out.needsAccessibility = true; }
  return out;
}

function startScreenServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.headers.authorization !== `Bearer ${SCREEN_TOKEN}`) { res.writeHead(404); return res.end(); }
    if (url.pathname === '/messages') return serveMessages(url, res);
    if (url.pathname.startsWith('/mail')) return serveMail(url, req, res);
    if (url.pathname === '/pim' && req.method === 'POST') return servePim(req, res);
    if (url.pathname === '/focus') {
      const snap = await focusSnapshot({ text: url.searchParams.get('text') === '1', maxChars: Math.min(200000, Number(url.searchParams.get('max')) || 60000) }).catch((e) => ({ error: e.message }));
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(snap));
    }
    if (url.pathname !== '/screen') { res.writeHead(404); return res.end(); }
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      try { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }); } catch {}
      openScreenSettings();
      res.writeHead(403); return res.end();
    }
    try {
      const jpg = await grabScreen();
      if (!jpg) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(jpg);
    } catch (e) { insLog('screen capture failed: ' + e.message); res.writeHead(500); res.end(); }
  });
  server.on('error', (e) => insLog('screen server: ' + e.message));
  server.listen(8798, '127.0.0.1', () => {
    const f = path.join(os.homedir(), 'Library/Application Support/Brok/mascot.token');
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, SCREEN_TOKEN, { mode: 0o600 }); } catch {}
  });
}

const FOREIGN = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0590-\u05ff\u0e00-\u0e7f\u0900-\u097f]/;
const tr = { on: false, lang: '', seen: new Set(), items: [], timer: null, busy: false, pid: 0, first: true, warned: false, run: 0, lastId: 0, tries: new Map() };
const TRANSLATE_TRIES = 3;

function trSend() { win?.webContents.send('translate', { on: tr.on, lang: tr.lang, items: tr.items.slice(-4) }); }

function setTranslate(on) {
  tr.on = !!on; tr.run++;
  clearInterval(tr.timer); tr.timer = null;
  if (!tr.on && tr.pid) { try { kit('lines', { pid: tr.pid, enhanced: false }); } catch {} }
  tr.seen.clear(); tr.tries.clear(); tr.items = []; tr.first = true; tr.pid = 0; tr.warned = false;
  if (tr.on) { tr.timer = setInterval(trTick, 1500); trTick(); }
  trSend();
  refreshTray();
}

async function ocrLines(win0) {
  const d = screen.getDisplayMatching({ x: Math.round(win0.x), y: Math.round(win0.y), width: Math.round(win0.w), height: Math.round(win0.h) });
  const sf = d.scaleFactor, size = { width: Math.round(d.size.width * sf), height: Math.round(d.size.height * sf) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const src = sources.find((x) => x.display_id === String(d.id)) || sources[0];
  if (!src || src.thumbnail.isEmpty()) return [];
  const rx = Math.max(0, Math.round((win0.x - d.bounds.x) * sf)), ry = Math.max(0, Math.round((win0.y - d.bounds.y) * sf));
  const rect = { x: rx, y: ry, width: Math.min(size.width - rx, Math.round(win0.w * sf)), height: Math.min(size.height - ry, Math.round(win0.h * sf)) };
  const file = path.join(os.tmpdir(), 'brok-translate.png');
  fs.writeFileSync(file, src.thumbnail.crop(rect).toPNG());
  const r = kit('ocr', { path: file });
  try { fs.unlinkSync(file); } catch {}
  return (r.lines || []).map((l) => ({ text: l.text, x: win0.x + l.x * win0.w, y: win0.y + l.y * win0.h, w: l.w * win0.w, h: l.h * win0.h }));
}

async function trTick() {
  if (!tr.on || tr.busy || !brokkit) return;
  tr.busy = true;
  const run = tr.run;
  try {
    let f = {}; try { f = kit('front'); } catch {}
    const target = f.bundleId && !SELF_IDS.has(f.bundleId) ? f : lastOther;
    if (!target) return;
    if (tr.pid !== target.pid) { if (tr.pid) { try { kit('lines', { pid: tr.pid, enhanced: false }); } catch {} } tr.pid = target.pid; tr.first = true; }
    const r = kit('lines', { pid: target.pid, enhanced: true });
    if (r.error === 'accessibility') { if (!tr.warned) { tr.warned = true; tr.items.push({ id: 'warn', side: 'note', en: 'Brok needs Accessibility to read this chat. Turn Brok on in Privacy and Security, Accessibility.' }); trSend(); } return; }
    const w = r.window; if (!w) return;
    const minX = w.w > 900 ? w.x + w.w * 0.3 : w.x;
    const inside = (l) => l.y + l.h > w.y + 40 && l.y < w.y + w.h && l.x >= minX && l.x < w.x + w.w && l.x + l.w > w.x;
    let lines = (r.lines || []).filter(inside);
    if (lines.length < 5 && Date.now() - (tr.ocrAt || 0) > 5000 && systemPreferences.getMediaAccessStatus('screen') === 'granted') {
      tr.ocrAt = Date.now();
      const o = await ocrLines(w).catch(() => []);
      if (o.some((l) => FOREIGN.test(l.text))) lines = o.filter((l) => l.x >= minX);
    }
    lines = lines.filter((l) => FOREIGN.test(l.text) && l.text.trim().length > 0).sort((a, b) => a.y - b.y);
    const fresh = [], queued = new Set();
    for (const l of lines) {
      const key = l.text.trim();
      if (tr.seen.has(key) || queued.has(key)) continue;
      queued.add(key);
      const right = w.x + w.w - (l.x + l.w);
      fresh.push({ id: 't' + ++tr.lastId, text: key, side: right < w.w * 0.12 && l.x > w.x + w.w * 0.4 ? 'you' : 'them' });
    }
    const send = tr.first ? fresh.slice(-4) : fresh.slice(-8);
    if (tr.first) for (const m of fresh.slice(0, -4)) tr.seen.add(m.text);
    tr.first = false;
    if (!send.length) return;
    const j = await fetch(BASE + '/brok/translate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: send }), signal: AbortSignal.timeout(20000) }).then((x) => x.json()).catch(() => ({ items: [] }));
    if (run !== tr.run) return;
    if (j.language && !/english/i.test(j.language)) tr.lang = j.language;
    for (const m of send) { const t = (j.items || []).find((x) => String(x.id) === m.id); if (t && t.en) { tr.seen.add(m.text); tr.items.push({ id: m.id, side: m.side, text: m.text, en: t.en }); continue; }
      const tries = (tr.tries.get(m.text) || 0) + 1; tr.tries.set(m.text, tries);
      if (tries >= TRANSLATE_TRIES) tr.seen.add(m.text);
    }
    tr.items = tr.items.filter((x) => x.side !== 'note').slice(-12);
    trSend();
  } catch (e) { insLog('translate: ' + e.message); }
  finally { tr.busy = false; }
}

ipcMain.on('translate-set', (_e, on) => setTranslate(on));

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open Brok', accelerator: 'Control+Command+O', click: () => AW.openMain() },
    { type: 'separator' },
    { label: 'Talk to Brok  (click the notch)', click: () => win?.webContents.send('ptt-toggle') },
    { label: 'Dictate  (hold ⌥)', enabled: false },
    { label: 'Command mode  (hold ⌃⌥)', enabled: false },
    { label: 'Translate the chat in front  (⌃⌘T)', type: 'checkbox', checked: tr.on, click: (i) => setTranslate(i.checked) },
    { label: 'Polish dictation with AI', type: 'checkbox', checked: prefs.polish, click: (i) => { prefs.polish = i.checked; savePrefs(); } },
    languageMenu(),
    { label: 'Writing style', submenu: [styleMenu('messages', 'Messages and chat'), styleMenu('email', 'Email'), styleMenu('other', 'Everything else')] },
    { label: 'Edit words and snippets…', click: openDictionary },
    { type: 'separator' },
    { label: 'Set up dictation (Accessibility)…', click: setupDictation },
    { label: 'Let Brok see your screen…', click: openScreenSettings },
    { label: 'Let Brok read your messages…', click: openDiskSettings },
    { type: 'separator' },
    { label: 'Quit Brok mascot', click: () => app.quit() },
  ]);
}
function refreshTray() { tray?.setContextMenu(trayMenu()); }
function setupTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'brok.png')).resize({ width: 18, height: 18 });
  tray = new Tray(img);
  tray.setToolTip('Brok');
  refreshTray();
}

function startTalk() { if (!talking) { talking = true; win?.webContents.send('ptt-start'); } }
function stopTalk() { if (talking) { talking = false; win?.webContents.send('ptt-stop'); } }

function startTap() {
  if (!isMac) return;
  const bin = path.join(__dirname, 'ptt-tap');
  tap = spawn(bin, [], { stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  tap.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line === 'TOGGLE') win?.webContents.send('ptt-toggle');
      else if (line === 'DICTATE_DOWN') win?.webContents.send('dictate-start');
      else if (line === 'DICTATE_UP') win?.webContents.send('dictate-stop');
    }
  });
  tap.stdout.on('data', (d) => { if (/READY/.test(d.toString())) console.error('[ptt] tap ready'); });
  tap.stderr.on('data', (d) => console.error('[ptt] ' + d.toString().trim()));
  tap.on('exit', (c) => { console.error('[ptt] tap exited ' + c); tap = null; });
}

// Hold ⌥ alone to dictate, hold ⌃⌥ for command mode. Physical key state is polled in-process (no Input Monitoring),
// so our own synthetic keystrokes never read as the chord being released. Option must be held alone for
// DICTATE_ARM_MS so quick ⌥ shortcuts and ⌃⌥ never start dictation.
const DICTATE_ARM_MS = 300;
let chordMode = null, optSince = 0;
function startChordWatch() {
  if (!keytap || !keytap.mods) return;
  const start = (mode) => {
    chordMode = mode; optSince = 0;
    captureContext();
    const front = frontApp(), place = `${front.name || ''} ${ctx.title || ''}`;
    const style = prefs.styles[EMAIL_APP.test(place) ? 'email' : CHAT_APP.test(place) ? 'messages' : 'other'];
    insLog('chord down ' + mode);
    win?.webContents.send(mode === 'dictate' ? 'dictate-start' : 'command-start', { lead: /\S$/.test(ctx.before || '') ? ' ' : '', relaxed: style === 'very casual', target: front.pid || 0 });
  };
  setInterval(() => {
    let m = 0; try { m = keytap.mods(); } catch { return; }
    const ctrl = m & 1, cmd = m & 2, opt = m & 4;
    if (!chordMode) {
      if (ctrl && opt && !cmd) return start('command');
      if (!(opt && !ctrl && !cmd)) { optSince = 0; return; }
      if (!optSince) optSince = Date.now();
      else if (Date.now() - optSince >= DICTATE_ARM_MS) start('dictate');
    } else if (!(chordMode === 'dictate' ? opt : ctrl && opt)) {
      chordMode = null; optSince = 0;
      insLog('chord up');
      win?.webContents.send('dictate-stop');
    }
  }, 60);
}

app.whenReady().then(() => {
  if (isMac) {
    app.dock?.hide();
    installHelpers();
    openAtLogin();
  }
  createWindow();
  setupTray();
  AW.start().then(up => { if (up && process.argv.includes('--login')) AW.openMain(); });
  try { globalShortcut.register('Control+Command+O', () => AW.openMain()); } catch {}
  try { globalShortcut.register('Control+Command+T', () => setTranslate(!tr.on)); } catch {}
  startChordWatch();
  startScreenServer();
  trackFocus();
  const wake = () => fetch(BASE + '/brok/wake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  for (const ev of ['unlock-screen', 'resume', 'user-did-become-active']) powerMonitor.on(ev, () => setTimeout(wake, 4000));
  setTimeout(wake, 8000);
});

ipcMain.on('log', (_e, m) => insLog('voice ' + m));
ipcMain.on('interactive', (_e, yes) => { if (win) win.setIgnoreMouseEvents(!yes, { forward: true }); });

ipcMain.on('insert-text', (_e, text) => {
  if (!isMac || !text) return;
  const str = String(text);
  if (keytap) {
    insLog('keytap trusted=' + keytap.trusted() + ' len=' + str.length);
    if (str.includes('\n')) pasteText(str); else typeFlowing(str);
    return;
  }
  const p = spawn(FLOW_INSERT, [], { stdio: ['pipe', 'ignore', 'ignore'] });
  p.on('error', () => {});
  p.stdin.write(str); p.stdin.end();
});
function backspace(n) { for (let left = n; left > 0; left -= 2000) { try { keytap.backspace(Math.min(left, 2000)); } catch {} } }
ipcMain.handle('replace-typed', async (_e, { from, to, target }) => {
  if (!isMac || !keytap) return true;
  const here = frontApp().pid;
  if (target && here && here !== target) {
    insLog('replace skipped, another app is in front');
    if (to.trim()) clipboard.writeText(to.trim());
    return false;
  }
  let p = 0; const max = Math.min(from.length, to.length);
  while (p < max && from[p] === to[p]) p++;
  const tail = to.slice(p);
  insLog('replace back=' + (from.length - p) + ' add=' + tail.length);
  backspace(from.length - p);
  if (tail.includes('\n')) pasteText(tail); else await typeFlowing(tail);
  return true;
});
ipcMain.handle('polish', (_e, text) => text ? backend('/brok/polish', { text, app: ctx.app, title: ctx.title, before: ctx.before, styles: prefs.styles, ai: prefs.polish, translateTo: tr.on ? (tr.lang || 'Chinese') : undefined }, tr.on || dictationLanguage ? 9000 : 4000) : null);

ipcMain.handle('command', async (_e, instruction) => {
  if (!instruction || !keytap) return null;
  const selected = ctx.selected || await copySelection();
  const out = await backend('/brok/command', { instruction, selected, app: ctx.app, title: ctx.title, before: ctx.before }, 20000);
  if (out) pasteText(out);
  return out;
});
// Live dictation: delete back then type the new tail, so streamed transcript self-corrects in place.
ipcMain.on('live-type', (_e, { back, text }) => {
  if (!isMac || !keytap) return;
  backspace(back);
  try { if (text) keytap.typeText(String(text)); } catch {}
});
// Dictation posts the paste from inside Brok itself (native keytap), so it runs under the app's own
// Accessibility grant. Prompt for that grant and open the pane; the user enables "Brok".
function setupDictation() {
  try { systemPreferences.isTrustedAccessibilityClient(true); } catch {}
  setTimeout(() => spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'], { stdio: 'ignore' }).on('error', () => {}), 400);
}
ipcMain.on('open-app', (_e, t) => {
  const w = AW.openMain();
  if (!t || !w) return;
  const id = JSON.stringify(String(t.bot || t.takeover || '')), pg = JSON.stringify(String(t.page || ''));
  const go = t.page ? `openPage(${pg}, { item: ${JSON.stringify(String(t.item || ''))} })` : t.takeover ? `openAgent(${id}).then(() => openTakeover(${id}))` : `openAgent(${id})`;
  const js = `(async () => { for (let i = 0; i < 80 && !window.brokReady; i++) await new Promise(r => setTimeout(r, 100)); await ${go}; })()`;
  const run = () => w.webContents.executeJavaScript(js).catch(() => {});
  if (!w.webContents.getURL() || w.webContents.isLoading()) w.webContents.once('did-finish-load', run); else run();
});
ipcMain.on('quit', () => app.quit());

app.on('will-quit', () => { if (tr.on && tr.pid) { try { kit('lines', { pid: tr.pid, enhanced: false }); } catch {} } globalShortcut.unregisterAll(); tap?.kill(); });
app.on('window-all-closed', () => {});
const READY_AT = Date.now();
app.on('activate', () => { if (Date.now() - READY_AT > 4000) AW.openMain(); });
