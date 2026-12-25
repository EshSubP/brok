const { app, BrowserWindow, dialog, ipcMain, shell, session, nativeTheme } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const LABEL = 'local.brok.backend';
const MAC = process.platform === 'darwin';
const AGENT = path.join(os.homedir(), 'Library/LaunchAgents', LABEL + '.plist');
let main = null, child = null;

const portOpen = () => new Promise(res => { const s = net.connect(PORT, '127.0.0.1'); const done = v => { s.destroy(); res(v); }; s.once('connect', () => done(true)); s.once('error', () => done(false)); s.setTimeout(800, () => done(false)); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function hostedElsewhere() {
  if (!MAC || !fs.existsSync(AGENT)) return false;
  const bin = (fs.readFileSync(AGENT, 'utf8').match(/<key>ProgramArguments<\/key><array><string>([^<]+)<\/string>/) || [])[1];
  return !!bin && fs.existsSync(bin) && !bin.startsWith(path.dirname(process.execPath));
}

async function waitPort(n) { for (let i = 0; i < n; i++) { if (await portOpen()) return true; await sleep(200); } return portOpen(); }

function runChild(dir, logDir) {
  const out = fs.openSync(path.join(logDir, 'brok-backend.log'), 'a');
  const bin = [os.homedir() + '/.local/bin', os.homedir() + '/.npm-global/bin', os.homedir() + '/.claude/local', '/usr/local/bin', '/usr/bin', '/bin'];
  child = spawn(process.execPath, [path.join(dir, 'server.mjs')], { cwd: dir, stdio: ['ignore', out, out],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', BROK_LOG: path.join(logDir, 'brok-calls.log'), PATH: [...bin, process.env.PATH || ''].join(':') } });
  child.on('exit', code => { child = null; if (!app.quitting && code !== 0) setTimeout(() => runChild(dir, logDir), 3000); });
}

function agentPlist(dir, logDir) {
  const env = { ELECTRON_RUN_AS_NODE: '1', BROK_LOG: path.join(logDir, 'brok-calls.log'),
    PATH: `${os.homedir()}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: os.homedir() };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${process.execPath}</string><string>${path.join(dir, 'server.mjs')}</string></array>
  <key>WorkingDirectory</key><string>${dir}</string>
  <key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('')}</dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${path.join(logDir, 'brok-backend.log')}</string>
  <key>StandardErrorPath</key><string>${path.join(logDir, 'brok-backend.log')}</string>
</dict></plist>
`;
}

async function bootout() {
  const job = `gui/${process.getuid()}/${LABEL}`;
  spawnSync('/bin/launchctl', ['bootout', job]);
  for (let i = 0; i < 50 && spawnSync('/bin/launchctl', ['print', job], { stdio: 'ignore' }).status === 0; i++) await sleep(100);
}

async function ensureBackend() {
  const dir = path.join(process.resourcesPath || '', 'backend');
  const packaged = app.isPackaged && fs.existsSync(path.join(dir, 'server.mjs')) && !hostedElsewhere();
  const logDir = path.join(os.homedir(), 'Library/Logs/Brok');
  const plist = MAC && packaged ? agentPlist(dir, logDir) : '';
  const stale = !!plist && fs.existsSync(AGENT) && fs.readFileSync(AGENT, 'utf8') !== plist;
  if (!stale && await portOpen()) return true;
  if (!packaged) return waitPort(50);
  if (!MAC) {
    const logDir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'brok', 'logs'); fs.mkdirSync(logDir, { recursive: true });
    if (!child) runChild(dir, logDir);
    return waitPort(150);
  }
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(path.dirname(AGENT), { recursive: true });
  if (!fs.existsSync(AGENT) || fs.readFileSync(AGENT, 'utf8') !== plist) {
    await bootout();
    fs.writeFileSync(AGENT, plist);
  }
  spawnSync('/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, AGENT]);
  spawnSync('/bin/launchctl', ['kickstart', `gui/${process.getuid()}/${LABEL}`]);
  return waitPort(150);
}

function stopBackend() { app.quitting = true; if (child) { child.kill('SIGTERM'); child = null; } }

function allowMedia() {
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    const url = String(details?.requestingUrl || wc.getURL());
    const local = url.startsWith(BASE) || /^http:\/\/127\.0\.0\.1:\d+\//.test(url) || url.startsWith(pathToFileURL(__dirname).href);
    const notch = url === pathToFileURL(path.join(__dirname, 'index.html')).href;
    cb((notch && perm === 'display-capture') || local && ['media', 'clipboard-read', 'clipboard-sanitized-write', 'notifications'].includes(perm));
  });
}

function showDock() {
  if (!app.dock) return;
  app.dock.show();
  for (const ms of [600, 2000]) setTimeout(() => { if (main && !main.isDestroyed() && !app.dock.isVisible()) app.dock.show(); }, ms);
}

ipcMain.handle('pick-folders', async (e) => {
  if (!main || e.sender !== main.webContents) return [];
  const picked = await dialog.showOpenDialog(main, { properties: ['openDirectory', 'multiSelections'], buttonLabel: 'Add' });
  return picked.filePaths;
});

function openMain() {
  if (main && !main.isDestroyed()) { if (main.isMinimized()) main.restore(); showDock(); main.show(); main.focus(); return main; }
  nativeTheme.themeSource = 'dark';
  main = new BrowserWindow({
    width: 1280, height: 840, minWidth: 820, minHeight: 560, show: false, title: 'Brok',
    ...(MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } } : { autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png') }), backgroundColor: '#0f0f10',
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true, preload: path.join(__dirname, 'windowpreload.cjs') },
  });
  main.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  main.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(BASE)) { e.preventDefault(); shell.openExternal(url); } });
  main.once('ready-to-show', () => main.show());
  main.on('closed', () => { main = null; app.dock?.hide(); });
  showDock();
  main.loadURL(BASE + '/brok/app').catch(() => {});
  return main;
}

async function start({ openIfSetup = true } = {}) {
  allowMedia();
  const up = await ensureBackend();
  if (!up || !openIfSetup) return up;
  try { const s = await (await fetch(BASE + '/brok/status?box=0')).json(); if (s.needsSetup) openMain(); } catch {}
  return up;
}

module.exports = { start, openMain, ensureBackend, stopBackend, mainWindow: () => (main && !main.isDestroyed() ? main : null) };
