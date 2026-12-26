const { app, BrowserWindow, globalShortcut, ipcMain, screen, Tray, Menu, nativeImage, systemPreferences, clipboard, desktopCapturer, powerMonitor, shell } = require('electron');
const http = require('node:http');
const crypto = require('node:crypto');
const IM = require('./imessage.cjs');
const AM = require('./applemail.cjs');
const AN = require('./applenotes.cjs');
const AW = require('./appwindow.cjs');
const createHands = require('./hands.cjs');
const createCalls = require('./calls.cjs');
const createAnywhere = require('./anywhere.cjs');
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
    syncStages();
  }, 250);
}

function syncTopOffset() {
  if (!win || win.isDestroyed()) return;
  const offset = Math.max(0, targetDisplay().bounds.y - win.getBounds().y);
  win.webContents.send('top-offset', offset);
}

// macOS sends every mouse move on the screen to a click-through window that forwards them, and the notch page works on each one.
// So forward only while the cursor is near the notch, and pass on one move whenever that changes so hover and the eyes catch up.
function followCursor(w, { area, cursor, every = 100, reach = 120 }) {
  let forward = true, interactive = false;
  const apply = () => w.setIgnoreMouseEvents(!interactive, { forward });
  const near = (p, r) => !r || (p.x >= r.x - reach && p.x <= r.x + r.width + reach && p.y >= r.y - reach && p.y <= r.y + r.height + reach);
  const timer = setInterval(() => {
    if (w.isDestroyed()) return clearInterval(timer);
    const p = cursor(), want = interactive || near(p, area());
    if (want === forward) return;
    forward = want;
    apply();
    const b = w.getBounds();
    w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x - b.x, y: p.y - b.y });
  }, every);
  apply();
  return { setInteractive: (yes) => { interactive = !!yes; forward ||= interactive; apply(); } };
}

let notchMouse = null;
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
  notchMouse = followCursor(win, { area: panelRect, cursor: () => screen.getCursorScreenPoint() });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => sendSounds());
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
const field = { at: null, pid: 0, moved: false, timer: null };
const fieldOf = (pid) => kitLater('focused', { pid }).then((d) => (d.frame ? { role: d.role, ...d.frame } : null)).catch(() => null);
const sameField = (a, b) => a.role === b.role && Math.abs(a.x - b.x) <= 3 && Math.abs(a.w - b.w) <= 3 && a.y < b.y + b.h && b.y < a.y + a.h;
function watchField(pid) {
  clearInterval(field.timer);
  Object.assign(field, { at: null, pid, moved: false, timer: null });
  if (!brokkit || !pid) return;
  const started = Date.now();
  fieldOf(pid).then((f) => { if (field.pid === pid) field.at = f; });
  field.timer = setInterval(async () => {
    if (Date.now() - started > 240_000) return clearInterval(field.timer);
    if (!field.at || field.moved) return;
    const now = await fieldOf(pid);
    if (field.pid === pid && now && !sameField(field.at, now)) { field.moved = true; insLog('dictation field changed'); }
  }, 400);
}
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

function saveSnippet(name, text) {
  if (!name || !text) return false;
  try {
    let dict = { words: [], snippets: {} };
    if (fs.existsSync(DICT_FILE)) dict = JSON.parse(fs.readFileSync(DICT_FILE, 'utf8'));
    dict.snippets = { ...dict.snippets, [name]: text };
    fs.mkdirSync(path.dirname(DICT_FILE), { recursive: true });
    fs.writeFileSync(DICT_FILE, JSON.stringify(dict, null, 2));
    return true;
  } catch (e) { insLog('snippet not saved: ' + e.message); return false; }
}

function openDictionary() {
  if (!fs.existsSync(DICT_FILE)) {
    fs.mkdirSync(path.dirname(DICT_FILE), { recursive: true });
    fs.writeFileSync(DICT_FILE, JSON.stringify({ words: ['Brok'], snippets: { 'my sign off': 'Best regards' } }, null, 2));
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
  const back = createHands.keepClipboard(), mark = '\u2063brok' + Date.now();
  clipboard.writeText(mark);
  try { keytap.pressCmdC(); } catch {}
  await wait(180);
  const got = clipboard.readText();
  back();
  return got === mark ? '' : got;
}

const SCREEN_TOKEN = crypto.randomBytes(24).toString('base64url');
const openDiskSettings = () => spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'], { stdio: 'ignore' }).on('error', () => {});
const openScreenSettings = () => spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'], { stdio: 'ignore' }).on('error', () => {});

async function grabScreen(which = -1) {
  const all = screen.getAllDisplays();
  const d = all[which] || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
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
const kitLater = async (op, args = {}) => JSON.parse(await brokkit.callAsync(op, JSON.stringify(args)));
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
let panel = null;
ipcMain.on('panel', (_e, r) => { panel = r; });
function panelRect() {
  if (!panel || !win || win.isDestroyed()) return null;
  const b = win.getBounds();
  return { x: b.x + panel.x, y: b.y + panel.y, width: panel.width, height: panel.height };
}
const stages = new Map();
const held = { pointer: null, marks: null, selection: null };
const alive = (w) => w && !w.isDestroyed();
function stageFor(d) {
  if (!isMac || d.id === targetDisplay().id) return win;
  const had = stages.get(d.id);
  if (alive(had)) return had;
  const s = new BrowserWindow({
    ...d.bounds, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, skipTaskbar: true,
    alwaysOnTop: true, fullscreenable: false, focusable: false, enableLargerThanScreen: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'stagepreload.cjs'), backgroundThrottling: false },
  });
  s.setAlwaysOnTop(true, 'screen-saver');
  s.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  s.setIgnoreMouseEvents(true, { forward: true });
  s.ready = new Promise((r) => s.webContents.once('did-finish-load', r));
  s.ready.then(() => { if (!alive(s)) return; s.webContents.send('top-offset', d.workArea.y - d.bounds.y); s.showInactive(); });
  s.loadFile(path.join(__dirname, 'stage.html'));
  s.on('closed', () => { if (stages.get(d.id) === s) stages.delete(d.id); });
  stages.set(d.id, s);
  return s;
}
function syncStages() {
  for (const [id, s] of stages) {
    const d = screen.getAllDisplays().find((x) => x.id === id);
    if (!d || d.id === targetDisplay().id) { s.destroy(); stages.delete(id); continue; }
    s.setBounds(d.bounds);
    s.webContents.send('top-offset', d.workArea.y - d.bounds.y);
  }
}
function sendTo(w, channel, payload) {
  if (!alive(w)) return;
  Promise.resolve(w.ready).then(() => { if (alive(w)) w.webContents.send(channel, payload); });
}
function moveTo(kind, w, channel, gone) {
  if (held[kind] && held[kind] !== w) sendTo(held[kind], channel, gone);
  held[kind] = w;
}
function showPointer(p) {
  if (!p) return sendTo(held.pointer, 'pointer', null);
  const w = stageFor(screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) }));
  if (!alive(w)) return;
  moveTo('pointer', w, 'pointer', null);
  const b = w.getBounds();
  sendTo(w, 'pointer', { ...p, x: p.x - b.x, y: p.y - b.y });
}
function showMarks(m) {
  const first = m && !m.clear && (m.add || [])[0];
  if (!first) return sendTo(held.marks, 'marks', m);
  const w = stageFor(screen.getDisplayNearestPoint({ x: Math.round(first.x + (first.w || 0) / 2), y: Math.round(first.y + (first.h || 0) / 2) }));
  if (!alive(w)) return;
  moveTo('marks', w, 'marks', { clear: true });
  const b = w.getBounds(), local = (k) => ({ ...k, x: k.x - b.x, y: k.y - b.y });
  sendTo(w, 'marks', { ...m, add: m.add.map(local) });
  followScroll(w, (m.forMs || 30000) + 1000);
}
function showSelection(b) {
  if (!b || !b.w) return sendTo(held.selection, 'selection', null);
  const w = stageFor(screen.getDisplayNearestPoint({ x: Math.round(b.x + b.w / 2), y: Math.round(b.y + b.h / 2) }));
  if (!alive(w)) return;
  moveTo('selection', w, 'selection', null);
  const o = w.getBounds();
  sendTo(w, 'selection', { ...b, x: b.x - o.x, y: b.y - o.y });
}
let scrollFollow = null;
function followScroll(w, ms) {
  clearInterval(scrollFollow);
  if (!brokkit) return;
  try { kit('scrolled'); } catch { return; }
  const until = Date.now() + ms;
  scrollFollow = setInterval(() => {
    if (Date.now() > until || !alive(w) || held.marks !== w) return clearInterval(scrollFollow);
    let s; try { s = kit('scrolled'); } catch { return clearInterval(scrollFollow); }
    const b = w.getBounds(), here = s.x >= b.x && s.x < b.x + b.width && s.y >= b.y && s.y < b.y + b.height;
    if (!here) return;
    if (s.rough) { clearInterval(scrollFollow); return sendTo(w, 'marks', { clear: true }); }
    if (s.dx || s.dy) sendTo(w, 'marks-shift', { dx: s.dx, dy: s.dy });
  }, 33);
}
const iconCache = new Map();
async function appIcon(bundleId) {
  if (!bundleId) return '';
  if (iconCache.has(bundleId)) return iconCache.get(bundleId);
  const where = await osa(`POSIX path of (path to application id "${bundleId.replace(/[^\w.-]/g, '')}")`);
  const url = where ? await app.getFileIcon(where, { size: 'normal' }).then((i) => i.toDataURL()).catch(() => '') : '';
  iconCache.set(bundleId, url);
  return url;
}
let picking = false;
async function grabArea() {
  if (picking) return { error: 'Already waiting for you.' };
  const dir = path.join(os.homedir(), 'Brok', 'screens');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `area-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`);
  const main = AW.mainWindow();
  picking = true;
  main?.hide();
  try {
    await new Promise((r) => execFile('/usr/sbin/screencapture', ['-i', '-s', '-x', '-o', file], () => r()));
  } finally { picking = false; main?.show(); main?.focus(); }
  return fs.existsSync(file) && fs.statSync(file).size > 0 ? { path: file, name: path.basename(file) } : { cancelled: true };
}
async function pickThing() {
  if (!brokkit || !keytap) return { error: 'The notch app is missing its Mac helper.' };
  if (picking) return { error: 'Already waiting for you to point at something.' };
  if (!systemPreferences.isTrustedAccessibilityClient(false)) { setupDictation(); return { error: 'Brok needs Accessibility permission to see what you point at.' }; }
  if (hands && (await hands.run('touched')).stopped !== 'ended') return { error: 'Brok is using your Mac right now. Try again when it is done.' };
  const main = AW.mainWindow();
  picking = true;
  main?.hide();
  win?.webContents.send('pick-hint', true);
  kit('watch', { on: true });
  kit('touched', { reset: true });
  let spot = null, seen = '', ctrlAt = 0, result = { cancelled: true };
  const until = Date.now() + 45_000;
  try {
    while (Date.now() < until) {
      const t = kit('touched');
      if (t.clicks && spot) { result = spot; break; }
      if (t.keys || t.escapes || t.clicks) break;
      const m = keytap.mods();
      if ((m & 1) && !(m & 6)) { if (!ctrlAt) ctrlAt = Date.now(); }
      else if (ctrlAt) {
        const tap = Date.now() - ctrlAt < 600 && !(m & 6);
        ctrlAt = 0;
        if (tap && spot) { result = spot; break; }
      }
      const p = screen.getCursorScreenPoint();
      const u = await kitLater('at', p).catch(() => ({}));
      const owner = u.pid && !u.own ? kit('running').find((r) => r.pid === u.pid) : null;
      if (owner && !createHands.OFF_LIMITS.has(owner.bundleId) && u.frame) {
        const [x, y, w, h] = u.frame, key = `${u.pid}|${u.frame.join(',')}`;
        spot = { app: owner.name, bundleId: owner.bundleId, role: u.role || '', label: String(u.label || '').slice(0, 300) };
        if (key !== seen) { seen = key; showMarks({ add: [{ kind: 'highlight', x, y, w, h }], replace: true, forMs: 60_000 }); }
      } else if (seen) { seen = ''; spot = null; showMarks({ clear: true }); }
      await new Promise((r) => setTimeout(r, 90));
    }
  } finally {
    showMarks({ clear: true });
    kit('watch', { on: false });
    kit('touched', { reset: true });
    win?.webContents.send('pick-hint', false);
    picking = false;
    if (main && !main.isDestroyed()) { main.show(); main.focus(); }
  }
  if (result.cancelled) return result;
  return { ...result, icon: await appIcon(result.bundleId) };
}
const DAY_EVERY_MS = 10_000, DAY_SEND_MS = 60_000;
const day = { buf: [], sentAt: Date.now(), busy: false };
async function dayTick() {
  if (prefs.dayTracking === false || day.busy) return;
  day.busy = true;
  try {
    const r = await kitLater('screens');
    const front = r.front || {};
    if (createHands.OFF_LIMITS.has(front.bundleId)) front.secret = true;
    for (const d of r.screens || []) for (const w of d.windows || []) if (front.secret && w.pid === front.pid) w.title = '';
    day.buf.push({ t: Date.now(), idle: powerMonitor.getSystemIdleTime(), locked: !!r.locked, front: { app: front.app, title: front.secret ? '' : front.title, secret: !!front.secret }, screens: r.screens });
  } catch {} finally { day.busy = false; }
  if (Date.now() - day.sentAt >= DAY_SEND_MS && day.buf.length) {
    const samples = day.buf.splice(0, day.buf.length);
    day.sentAt = Date.now();
    fetch(`${BASE}/brok/day/samples`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ samples }) }).catch(() => { if (day.buf.length < 1800) day.buf.unshift(...samples); });
  }
}
function takePrefs(p) {
  for (const k of ['polish', 'sounds', 'rightClick', 'dayTracking']) if (typeof p[k] === 'boolean') prefs[k] = p[k];
  Object.assign(prefs.styles, p.styles);
  savePrefs(); sendSounds(); refreshTray();
}
const tellCall = (c) => fetch(`${BASE}/brok/app/meet-call`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) }).catch(() => {});
function allowCallSound() {
  const { session } = require('electron');
  session.defaultSession.setDisplayMediaRequestHandler((request, done) => {
    if (!alive(win) || request.frame !== win.webContents.mainFrame) return done(null);
    done({ video: request.frame, audio: 'loopback' });
  });
}
ipcMain.handle('open-call', (e) => (alive(win) && e.sender === win.webContents ? win.webContents.executeJavaScript('MeetRec.openCall()', true).catch((err) => { insLog('call sound: ' + err.message); return false; }) : false));
const sendSounds = () => { if (alive(win)) win.webContents.send('sounds', prefs.sounds !== false); };
function showCard(c) {
  if (!alive(win)) return;
  if (c) win.webContents.send('cue', 'card');
  win.webContents.send('card', c);
}
ipcMain.on('stage-interactive', (e, yes) => { const w = BrowserWindow.fromWebContents(e.sender); if (alive(w)) w.setIgnoreMouseEvents(!yes, { forward: true }); });
const POINT_EVERY_MS = 300, POINT_REST = 2, POINT_KEEP = 5, POINT_FRESH_MS = 120_000;
const point = { timer: null, items: [], last: '', rest: 0, at: 0 };
function pointingSample() {
  if (!brokkit) return;
  const mouse = screen.getCursorScreenPoint();
  brokkit.callAsync('at', JSON.stringify(mouse)).then((raw) => {
    const u = JSON.parse(raw);
    if (u.own || !u.label) { point.last = ''; point.rest = 0; return; }
    const owner = kit('running').find((r) => r.pid === u.pid) || {}, app = owner.name || '';
    const key = `${app}|${u.role}|${u.label}`;
    point.rest = key === point.last ? point.rest + 1 : 1;
    point.last = key;
    if (point.rest !== POINT_REST || point.items.some((i) => i.key === key)) return;
    point.items.push({ key, app, bundleId: owner.bundleId || '', role: u.role || '', label: String(u.label).slice(0, 200) });
    if (point.items.length > POINT_KEEP) point.items.shift();
  }).catch(() => {});
}
ipcMain.on('pointing', (_e, on) => {
  clearInterval(point.timer); point.timer = null;
  if (on) { point.items = []; point.last = ''; point.rest = 0; point.timer = setInterval(pointingSample, POINT_EVERY_MS); pointingSample(); }
  else point.at = Date.now();
});
const pointing = () => (point.items.length && (point.timer || Date.now() - point.at < POINT_FRESH_MS) ? point.items.map(({ key, ...i }) => i) : null);
const hands = brokkit && createHands({ brokkit, selfIds: SELF_IDS, lastOther: () => lastOther, show: showPointer, mark: showMarks, panelRect, card: showCard, pointing });
ipcMain.on('card-copy', (_e, text) => clipboard.writeText(String(text || '')));
ipcMain.on('draw-marks', (_e, m) => { if (m && Array.isArray(m.add)) showMarks({ add: m.add.slice(0, 8), replace: !!m.replace }); });
let glowOn = false;
function setGlow(on) {
  glowOn = on;
  if (!isMac) return;
  if (on) for (const d of screen.getAllDisplays()) sendTo(stageFor(d), 'glow', true);
  else { sendTo(win, 'glow', false); for (const s of stages.values()) sendTo(s, 'glow', false); }
}
ipcMain.on('glow', (_e, on) => { if (on !== glowOn) setGlow(on); });
ipcMain.on('card-send', (_e, text) => { if (alive(win) && text) win.webContents.send('typed', String(text)); });
ipcMain.on('card-state', (_e, s) => { if (s && s.id) fetch(`${BASE}/brok/card/state`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: String(s.id), gone: !!s.gone, done: Array.isArray(s.done) ? s.done.slice(0, 12) : undefined }) }).catch(() => {}); });
ipcMain.handle('card-save', (_e, { name, text, ext }) => {
  const safe = String(name || 'Brok card').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Brok card';
  const dir = path.join(app.getPath('downloads'));
  let file = path.join(dir, `${safe}.${ext === 'csv' ? 'csv' : 'md'}`);
  for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${safe} ${i}.${ext === 'csv' ? 'csv' : 'md'}`);
  fs.writeFileSync(file, String(text || ''));
  shell.showItemInFolder(file);
  return path.basename(file);
});
async function serveHands(req, res) {
  const { op, args } = await readBody(req);
  const r = hands ? await hands.run(op, args).catch((e) => { insLog(`hands ${op}: ${e.message}`); return { error: e.message }; }) : { error: 'The notch app is missing its Mac helper.' };
  if (r.error === 'accessibility') setupDictation();
  if (r.error === 'screen') openScreenSettings();
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r));
}
const osa = (script) => new Promise((resolve) => execFile('/usr/bin/osascript', ['-e', script], { timeout: 6000 }, (e, out) => resolve(e ? '' : String(out).trim())));
async function focusSnapshot({ text = false, maxChars = 60000, pid = 0 } = {}) {
  let f = {}; try { f = kit('front'); } catch {}
  const frontIsUs = !f.bundleId || SELF_IDS.has(f.bundleId);
  let target = frontIsUs ? lastOther : { ...f, at: Date.now() };
  if (pid) { let r = null; try { r = kit('running').find((x) => x.pid === pid); } catch {} if (!r) return { none: true }; target = { ...r, at: Date.now() }; }
  if (!target) return { none: true };
  if (createHands.OFF_LIMITS.has(target.bundleId)) return { app: target.name, bundleId: target.bundleId, offLimits: true };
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

const PANES = { accessibility: 'Privacy_Accessibility', screen: 'Privacy_ScreenCapture', microphone: 'Privacy_Microphone', disk: 'Privacy_AllFiles', calendar: 'Privacy_Calendars', reminders: 'Privacy_Reminders', contacts: 'Privacy_Contacts', automation: 'Privacy_Automation' };
function permissions() {
  const media = (k) => { try { return systemPreferences.getMediaAccessStatus(k); } catch { return 'unknown'; } };
  const pim = (k) => { try { return brokkit ? kit('access', { kind: k }).status : 'unknown'; } catch { return 'unknown'; } };
  let disk = 'denied';
  try { fs.closeSync(fs.openSync(path.join(os.homedir(), 'Library/Application Support/com.apple.TCC/TCC.db'), 'r')); disk = 'granted'; } catch {}
  return {
    accessibility: systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'denied',
    screen: media('screen'), microphone: media('microphone'), disk,
    calendar: pim('calendar'), reminders: pim('reminders'), contacts: pim('contacts'),
  };
}
function startScreenServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.headers.authorization !== `Bearer ${SCREEN_TOKEN}`) { res.writeHead(404); return res.end(); }
    if (url.pathname === '/messages') return serveMessages(url, res);
    if (url.pathname.startsWith('/mail')) return serveMail(url, req, res);
    if (url.pathname === '/pim' && req.method === 'POST') return servePim(req, res);
    if (url.pathname === '/hands' && req.method === 'POST') return serveHands(req, res);
    if (url.pathname === '/permissions') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(permissions())); }
    if (url.pathname === '/permissions/open' && req.method === 'POST') {
      const kind = url.searchParams.get('kind') || '';
      const ask = (kind === 'microphone' && permissions().microphone === 'not-determined') || (['calendar', 'reminders', 'contacts'].includes(kind) && permissions()[kind] === 'notDetermined');
      if (ask && kind === 'microphone') await systemPreferences.askForMediaAccess('microphone').catch(() => {});
      else if (ask) { try { kit('request', { kind }); } catch {} }
      else if (PANES[kind]) spawn('/usr/bin/open', [`x-apple.systempreferences:com.apple.preference.security?${PANES[kind]}`], { detached: true, stdio: 'ignore' }).unref();
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}');
    }
    if (url.pathname === '/sound' && req.method === 'POST') {
      let raw = ''; for await (const c of req) raw += c;
      let r; try { const x = JSON.parse(raw || '{}'); r = await kitLater('name' in x ? 'soundLevel' : 'sound', x); } catch (e) { r = { error: e.message }; }
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r));
    }
    if (url.pathname === '/prefs' && req.method === 'POST') {
      let raw = ''; for await (const c of req) raw += c;
      try { takePrefs(JSON.parse(raw)); } catch {}
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}');
    }
    if (url.pathname === '/grab' && req.method === 'POST') { const r = await grabArea().catch((e) => ({ error: e.message })); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r)); }
    if (url.pathname === '/tour' && req.method === 'POST') {
      const on = url.searchParams.get('on') === '1';
      let at = {};
      if (alive(win)) {
        win.webContents.send('tour', on);
        if (on) {
          await new Promise((r) => setTimeout(r, 700));
          const b = win.getBounds(), n = await win.webContents.executeJavaScript('(() => { const r = document.getElementById("notch").getBoundingClientRect(); return [r.left + r.width / 2, r.bottom]; })()').catch(() => null);
          if (n) at = { x: b.x + n[0], y: b.y + n[1] };
        }
      }
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(at));
    }
    if (url.pathname === '/pick' && req.method === 'POST') { const r = await pickThing().catch((e) => ({ error: e.message })); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r)); }
    if (url.pathname === '/focus') {
      const snap = await focusSnapshot({ text: url.searchParams.get('text') === '1', maxChars: Math.min(200000, Number(url.searchParams.get('max')) || 60000), pid: Number(url.searchParams.get('pid')) || 0 }).catch((e) => ({ error: e.message }));
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(snap));
    }
    if (url.pathname !== '/screen') { res.writeHead(404); return res.end(); }
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      try { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }); } catch {}
      openScreenSettings();
      res.writeHead(403); return res.end();
    }
    try {
      const all = screen.getAllDisplays(), mouseOn = all.findIndex((x) => x.id === screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id);
      const want = url.searchParams.has('display') ? Number(url.searchParams.get('display')) : mouseOn;
      const jpg = await grabScreen(want);
      if (!jpg) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'x-displays': String(all.length), 'x-display': String(want), 'x-mouse-display': String(mouseOn) }); res.end(jpg);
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
    if (tr.pid !== target.pid) { if (tr.pid) await kitLater('lines', { pid: tr.pid, enhanced: false }).catch(() => {}); tr.pid = target.pid; tr.first = true; }
    const r = await kitLater('lines', { pid: target.pid, enhanced: true });
    if (run !== tr.run) return;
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
    { label: 'Talk to Brok  (click the notch, or Control Space)', click: () => win?.webContents.send('talk') },
    { label: 'Type to Brok  (Control Shift Space)', click: () => openBar() },
    { label: 'Dictate  (hold ⌥)', enabled: false },
    { label: 'Command mode  (hold ⌃⌥)', enabled: false },
    { label: 'Translate the chat in front  (⌃⌘T)', type: 'checkbox', checked: tr.on, click: (i) => setTranslate(i.checked) },
    { label: 'Polish dictation with AI', type: 'checkbox', checked: prefs.polish, click: (i) => { prefs.polish = i.checked; savePrefs(); } },
    { label: 'Right click anywhere with ⌘', type: 'checkbox', checked: prefs.rightClick !== false, click: (i) => { prefs.rightClick = i.checked; savePrefs(); } },
    { label: 'Track my day', type: 'checkbox', checked: prefs.dayTracking !== false, click: (i) => { prefs.dayTracking = i.checked; savePrefs(); } },
    { label: 'Sounds', type: 'checkbox', checked: prefs.sounds !== false, click: (i) => { prefs.sounds = i.checked; savePrefs(); sendSounds(); } },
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
    watchField(front.pid);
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
  setInterval(dayTick, DAY_EVERY_MS);
  if (isMac) {
    app.dock?.hide();
    installHelpers();
    openAtLogin();
  }
  createWindow();
  if (isMac) allowCallSound();
  if (isMac && brokkit) createCalls({ kitLater, tell: tellCall });
  setupTray();
  AW.start().then(up => { if (up && process.argv.includes('--login')) AW.openMain(); });
  try { globalShortcut.register('Control+Command+O', () => AW.openMain()); } catch {}
  try { globalShortcut.register('Control+Command+T', () => setTranslate(!tr.on)); } catch {}
  const talk = () => win?.webContents.send('talk');
  try { if (!globalShortcut.register('Control+Space', talk)) globalShortcut.register('Control+Option+Space', talk); } catch {}
  try { globalShortcut.register('Control+Shift+Space', () => openBar()); } catch {}
  setTimeout(makeBar, 3000);
  if (isMac && brokkit && keytap) createAnywhere({
    kit, kitLater, keytap, base: BASE, log: insLog, enabled: () => prefs.rightClick !== false, language: () => dictationLanguage,
    askAbout: (about) => openBar(about), say: (text) => sendTo(win, 'read-out', text), talk, translateChat: () => setTranslate(true), glow: showSelection, saveSnippet,
  });
  startChordWatch();
  startScreenServer();
  trackFocus();
  const wake = () => fetch(BASE + '/brok/wake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
  for (const ev of ['unlock-screen', 'resume', 'user-did-become-active']) powerMonitor.on(ev, () => setTimeout(wake, 4000));
  setTimeout(wake, 8000);
});

ipcMain.on('log', (_e, m) => insLog('voice ' + m));
ipcMain.on('interactive', (_e, yes) => notchMouse?.setInteractive(yes));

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
  clearInterval(field.timer);
  if (field.moved) {
    insLog('replace skipped, the cursor moved to another field');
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
  if (!isMac || !keytap || field.moved) return;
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
  const go = t.page ? `openPage(${pg}, { item: ${JSON.stringify(String(t.item || ''))}, view: ${JSON.stringify(String(t.view || ''))} })` : t.takeover ? `openAgent(${id}).then(() => openTakeover(${id}))` : `openAgent(${id})`;
  const js = `(async () => { for (let i = 0; i < 80 && !window.brokReady; i++) await new Promise(r => setTimeout(r, 100)); await ${go}; })()`;
  const run = () => w.webContents.executeJavaScript(js).catch(() => {});
  if (!w.webContents.getURL() || w.webContents.isLoading()) w.webContents.once('did-finish-load', run); else run();
});
ipcMain.on('quit', () => app.quit());

const BAR_W = 620, BAR_H = 80;
let bar = null;
function barSpot() {
  const d = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  const a = d.workArea;
  return { x: Math.round(a.x + (a.width - BAR_W) / 2), y: Math.round(a.y + a.height * 0.22), width: BAR_W, height: BAR_H };
}
function makeBar() {
  if (bar) return;
  bar = new BrowserWindow({ ...barSpot(), type: 'panel', show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'barpreload.cjs') } });
  bar.setAlwaysOnTop(true, 'pop-up-menu');
  bar.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  bar.on('blur', () => { if (bar?.isVisible()) bar.hide(); });
  bar.on('closed', () => { bar = null; });
  bar.loadFile(path.join(__dirname, 'bar.html'));
}
let barAbout = null;
function openBar(about) {
  if (bar && bar.isVisible()) return closeBar();
  barAbout = about?.app ? about : null;
  makeBar();
  bar.setBounds(barSpot());
  const show = () => { bar.show(); bar.focus(); bar.webContents.focus(); bar.webContents.send('bar-open', barAbout && { app: barAbout.app, here: !!barAbout.here, text: (barAbout.text || '').replace(/\s+/g, ' ').trim().slice(0, 80) }); };
  if (bar.webContents.isLoading()) bar.webContents.once('did-finish-load', show); else show();
}
function closeBar() {
  if (!bar || !bar.isVisible()) return;
  bar.hide();
}
ipcMain.on('bar-close', closeBar);
ipcMain.on('open-bar', () => openBar());
ipcMain.on('bar-send', (_e, text) => {
  closeBar(); if (!text) return;
  const a = barAbout; barAbout = null;
  const about = !a ? text : a.here ? `${text}\n\n(This is about what is in front of me in ${a.app}. Use look_here.)` : `> Selected in ${a.app}: ${a.text.replace(/\s*\n\s*/g, ' ').trim()}\n\n${text}`;
  win?.webContents.send('typed', about, text);
});

app.on('will-quit', () => { if (tr.on && tr.pid) { try { kit('lines', { pid: tr.pid, enhanced: false }); } catch {} } globalShortcut.unregisterAll(); tap?.kill(); });
app.on('window-all-closed', () => {});
const READY_AT = Date.now();
app.on('activate', () => { if (Date.now() - READY_AT > 4000) AW.openMain(); });
