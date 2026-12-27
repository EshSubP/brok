// The browser of a Bot that has no computer of its own: a Chrome on this computer, out of sight, each Bot in a profile
// of its own, never the user's, and with a cookie key of its own instead of the user's keychain (the engine starts
// Chrome that way itself). The user turns it on in Settings. agentbrowser.mjs drives it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as C from './config.mjs';
import * as P from './platform.mjs';
import * as AB from './agentbrowser.mjs';

const profileOf = agentId => path.join(AB.DIR, 'profiles', AB.safe(agentId));

// The browsers Brok can drive, best first. On a Mac by app, elsewhere by command.
const APPS = ['Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge'];
const COMMANDS = [['google-chrome', 'Google Chrome'], ['google-chrome-stable', 'Google Chrome'], ['chromium', 'Chromium'], ['chromium-browser', 'Chromium'], ['brave-browser', 'Brave Browser'], ['microsoft-edge', 'Microsoft Edge']];
const onPath = cmd => (process.env.PATH || '/usr/bin:/bin').split(':').filter(Boolean).map(d => path.join(d, cmd)).find(f => fs.existsSync(f)) || null;
const DISK = { mac: P.MAC, home: os.homedir(), exists: f => fs.existsSync(f), which: onPath };
export function chrome(probe = DISK) {
  if (probe.mac) {
    for (const name of APPS) for (const root of ['/Applications', path.join(probe.home, 'Applications')]) {
      const bin = path.join(root, `${name}.app`, 'Contents/MacOS', name);
      if (probe.exists(bin)) return { name, bin };
    }
    return null;
  }
  for (const [cmd, name] of COMMANDS) { const bin = probe.which(cmd); if (bin) return { name, bin }; }
  return null;
}

export const enabled = () => C.get().hostBrowser === true;
// For Settings: { enabled, supported, engine: ready | downloading | failed | missing, error, chrome }.
export const status = () => ({ enabled: enabled(), ...AB.state(), chrome: chrome()?.name || '' });
// Whether a Bot can be given this browser now.
export const ready = (engine = AB) => enabled() && !!chrome() && engine.want();

// Why a Bot cannot be given it now, for the user, or '' when it can.
export function missing(engine = AB) {
  if (ready(engine)) return '';
  if (!AB.asset()) return 'The Bots’ browser is not available on this kind of computer.';
  if (!chrome()) return 'With Google Chrome installed, and “Give Bots a browser on this computer” turned on in Settings, Brok can look at pages like this.';
  if (!enabled()) return 'Turn on “Give Bots a browser on this computer” in Settings, and Brok can look at pages like this.';
  return AB.state().engine === 'failed' ? 'The Bots’ browser could not be downloaded. Settings says why.' : 'The Bots’ browser is still being downloaded, so try again in a few minutes.';
}

// How the engine starts a Bot's Chrome.
export function launch(agentId) {
  fs.mkdirSync(profileOf(agentId), { recursive: true });
  return { AGENT_BROWSER_PROFILE: profileOf(agentId), AGENT_BROWSER_EXECUTABLE_PATH: chrome()?.bin || '' };
}
// The session in which Brok itself uses a Bot's Chrome, apart from the Bot's own (browserlook.mjs).
export const LOOK = 'look';
// A profile can be open in one Chrome only. While this file is fresh, Brok itself has it open, and the gate keeps the
// Bot's calls waiting.
export const holdOf = agentId => profileOf(agentId) + '.hold';
// The Bot's `browser` MCP server.
export const mcp = agentId => AB.server(agentId, { env: { ...launch(agentId), BROWSERGATE_HOLD: holdOf(agentId) } });
// End the Chrome that has a Bot's profile open. Chrome keeps its own process id in the name its lock points to. A lock
// left by a crash may name a program that has nothing to do with it, so only a process started on this profile is ended.
const commandOf = pid => execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
export function quit(agentId, { command = commandOf, end = pid => process.kill(pid) } = {}) {
  const profile = profileOf(agentId);
  try {
    const pid = Number(/-(\d+)$/.exec(fs.readlinkSync(path.join(profile, 'SingletonLock')))[1]);
    if (pid > 1 && `${command(pid).trim()} `.includes(` --user-data-dir=${profile} `)) end(pid);
  } catch {}
}

export function prompt() {
  return `You also have your own web browser on the user's ${P.MAC ? 'Mac' : 'computer'}: a Chrome with a profile of its own, not the user's, so it starts signed out and keeps the sign-ins it gets. It works out of sight. ` +
    'Use your browser tools (mcp__browser__agent_browser_*) for anything on the web that needs a real browser (logging in, clicking, forms, reading dynamic pages). ' + AB.HOWTO +
    'When a site needs a human (signing in, a captcha, a 2FA code, a payment confirmation), call agent_browser_open on that page with headed true: the browser window then appears on the user\'s screen. Ask them with ask_user to do that step there and to say when it is done, then carry on, and open your next page with headed false so the window goes away again. Never ask for a password in the chat.';
}

// A deleted Bot: close its browser and remove its profile, sign-ins included.
export const forget = agentId => AB.close(agentId, LOOK, () => AB.close(agentId, '', () => fs.rmSync(profileOf(agentId), { recursive: true, force: true })));
