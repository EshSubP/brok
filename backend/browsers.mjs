// Which browser a Bot drives in a turn, and what it is told about it. The engine attaches whatever forBot returns as
// the Bot's `browser` MCP server, so nothing there names a browser or the program that drives one.
//   forBot(agentId, box) -> { mcp, prompt } or null
// A Bot with a computer of its own (box.mjs) drives the Chromium inside it. A Bot without one gets a Chrome on this
// computer (hostbrowser.mjs), if the user turned that on. Both are driven by agent-browser (agentbrowser.mjs). Until
// that has been downloaded, a Bot's computer is driven by the Playwright that ships with Brok.
import { fileURLToPath } from 'node:url';
import { db } from './store.mjs';
import * as BX from './box.mjs';
import * as AB from './agentbrowser.mjs';
import * as HB from './hostbrowser.mjs';

// Bundled, and run with Brok's own Node: the background service has no node or npx on PATH.
const PLAYWRIGHT_MCP = fileURLToPath(new URL('./node_modules/@playwright/mcp/cli.js', import.meta.url));

function boxPrompt(agentId, howto) {
  return `You also have your own computer: a Linux desktop with Chromium that the user can watch live in your Computer tab. ` +
    `Use your browser tools (mcp__browser__*) for anything on the web that needs a real browser (logging in, clicking, forms, reading dynamic pages). ` + howto +
    `For a shell inside your computer run: ${BX.shellPrefix(agentId)} '<command>'. Your ${process.platform === 'darwin' ? 'Mac' : 'own'} tools (shell, files) still work on the user's computer. ` +
    (db.agents[agentId]?.privateLogins ? '' : 'Your browser shares website logins with the other Bots: if any teammate is logged into a site, you are too, so open the site before asking anyone to log in. Logging out also logs the team out, so never log out. ') +
    'Your browser remembers sessions and saved passwords. On a login page, first check whether the browser filled in the account (or offers it when you click the field) and just sign in. If it did not, or a site needs a human (captcha, 2FA code, payment confirmation), leave the browser on that page and call request_takeover; the user does it on your screen and hands it back. When they log in for you, ask them to click Save if the browser offers to save the password.';
}

function inBox(agentId, box, engine) {
  const address = `http://127.0.0.1:${box.cdp}`;
  if (!engine.want()) return { mcp: { command: process.execPath, args: [PLAYWRIGHT_MCP, '--cdp-endpoint', address], env: { ELECTRON_RUN_AS_NODE: '1' } }, prompt: boxPrompt(agentId, '') };
  // The session is named after the address: a computer that slept comes back at another one, and a session still
  // open on the old one would go on answering for it. The Chromium there is always on show and is not the engine's
  // to start again, so those two arguments are not offered.
  return { mcp: engine.server(agentId, { where: `box${box.cdp}`, env: { AGENT_BROWSER_CDP: address }, locked: ['headed', 'relaunch'] }), prompt: boxPrompt(agentId, engine.HOWTO) };
}

export function forBot(agentId, box, { host = HB, engine = AB } = {}) {
  if (box?.cdp) return inBox(agentId, box, engine);
  return host.ready() ? { mcp: host.mcp(agentId), prompt: host.prompt() } : null;
}
// Whether the browser on this computer is the one a Bot drives itself, so that it can sign in there.
export const drivesHost = async agentId => db.settings.mainAgentId !== agentId && !(await BX.available());
// A deleted Bot's browser on this computer. The one in its own computer goes with that computer.
export const forget = agentId => HB.forget(agentId);
