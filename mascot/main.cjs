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
const prefs = { polish: true, styles: { messages: 'casual', email: 'formal', other: 'formal' } };
const DICT_FILE = path.join(os.homedir(), 'Library/Application Support/Brok/dictation.json');
try { Object.assign(prefs, JSON.parse(fs.readFileSync(PREFS, 'utf8'))); } catch {}
const savePrefs = () => { try { fs.writeFileSync(PREFS, JSON.stringify(prefs)); } catch {} };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ctx = { app: '' };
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

function setupTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'brok.png')).resize({ width: 18, height: 18 });
  tray = new Tray(img);
  tray.setToolTip('Brok');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Brok', accelerator: 'Control+Command+O', click: () => AW.openMain() },
    { type: 'separator' },
    { label: 'Talk to Brok  (click the notch)', click: () => win?.webContents.send('ptt-toggle') },
    { label: 'Dictate  (hold ⌥)', enabled: false },
    { label: 'Command mode  (hold ⌃⌥)', enabled: false },
    { label: 'Polish dictation with AI', type: 'checkbox', checked: prefs.polish, click: (i) => { prefs.polish = i.checked; savePrefs(); } },
    { label: 'Writing style', submenu: [styleMenu('messages', 'Messages and chat'), styleMenu('email', 'Email'), styleMenu('other', 'Everything else')] },
    { label: 'Edit words and snippets…', click: openDictionary },
    { type: 'separator' },
    { label: 'Set up dictation (Accessibility)…', click: setupDictation },
    { label: 'Let Brok see your screen…', click: openScreenSettings },
    { label: 'Let Brok read your messages…', click: openDiskSettings },
    { type: 'separator' },
    { label: 'Quit Brok mascot', click: () => app.quit() },
  ]));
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
    insLog('chord down ' + mode);
    win?.webContents.send(mode === 'dictate' ? 'dictate-start' : 'command-start', { lead: /\S$/.test(ctx.before || '') ? ' ' : '' });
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
  }
  createWindow();
  setupTray();
  AW.start();
  try { globalShortcut.register('Control+Command+O', () => AW.openMain()); } catch {}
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
ipcMain.on('replace-typed', async (_e, { from, to }) => {
  if (!isMac || !keytap) return;
  let p = 0; const max = Math.min(from.length, to.length);
  while (p < max && from[p] === to[p]) p++;
  const tail = to.slice(p);
  insLog('replace back=' + (from.length - p) + ' add=' + tail.length);
  try { if (from.length > p) keytap.backspace(from.length - p); } catch {}
  if (tail.includes('\n')) pasteText(tail); else await typeFlowing(tail);
});
ipcMain.handle('polish', (_e, text) => text ? backend('/brok/polish', { text, app: ctx.app, title: ctx.title, before: ctx.before, styles: prefs.styles, ai: prefs.polish }, 4000) : null);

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
  try { if (back > 0) keytap.backspace(back); if (text) keytap.typeText(String(text)); } catch {}
});
// Dictation posts the paste from inside Brok itself (native keytap), so it runs under the app's own
// Accessibility grant. Prompt for that grant and open the pane; the user enables "Brok".
function setupDictation() {
  try { systemPreferences.isTrustedAccessibilityClient(true); } catch {}
  setTimeout(() => spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'], { stdio: 'ignore' }).on('error', () => {}), 400);
}
ipcMain.on('open-app', () => AW.openMain());
ipcMain.on('quit', () => app.quit());

app.on('will-quit', () => { globalShortcut.unregisterAll(); tap?.kill(); });
app.on('window-all-closed', () => {});
const READY_AT = Date.now();
app.on('activate', () => { if (Date.now() - READY_AT > 4000) AW.openMain(); });
