// Reads a web page for a watch (watchpage.mjs) through a Bot's own Chrome on this computer (hostbrowser.mjs), with its
// sign-ins, out of sight, and without the Bot or any AI. A look has the Chrome to itself: it starts it, reads one page
// and closes it again. When the Bot has it open the look is a Fault of kind busy, to be tried again later, and a Bot
// that wants it during a look waits in browsergate.mjs. Looks run one at a time.
import fs from 'node:fs';
import os from 'node:os';
import { db } from './store.mjs';
import * as R from './webread.mjs';
import * as AB from './agentbrowser.mjs';
import * as HB from './hostbrowser.mjs';
import { drivesHost } from './browsers.mjs';

// The whole of a look, and how long a page that never goes quiet is waited for, in ms.
const LOOK_MS = 40_000, QUIET_MS = 12_000;
const OFF = { AGENT_BROWSER_HEADED: 'false', AGENT_BROWSER_IDLE_TIMEOUT_MS: '60000', AGENT_BROWSER_DOWNLOAD_PATH: os.devNull };
// Chrome looks names up itself, and a name can change its answer. So the page's own is tied to the address that was checked.
const tied = ({ hostname, address }) => (address ? { AGENT_BROWSER_ARGS: `--host-resolver-rules=MAP ${hostname} ${address.includes(':') ? `[${address}]` : address}` } : {});
// Runs in the page: waits until its words stand still, then gives what is there. A feed is given as it was sent.
const SEEN = `(async () => {
  const words = () => document.body?.innerText || '', type = document.contentType;
  for (let i = 0, same = 0, was = ''; i < 20 && same < 3; i++) { const is = words(); same = is && is === was ? same + 1 : 0; was = is; await new Promise(r => setTimeout(r, 250)); }
  const text = type.includes('html') ? document.documentElement.outerHTML : document.getElementById('webkit-xml-viewer-source-xml')?.innerHTML ?? words();
  return { url: location.href, status: performance.getEntriesByType('navigation')[0]?.responseStatus || 200, type, text: text.length > ${R.MAX_BYTES} ? null : text };
})()`;

const nameOf = agentId => db.agents[agentId]?.name || 'Brok';
const inUse = agentId => new R.Fault('busy', `${nameOf(agentId)}’s browser is open right now, and Brok does not disturb it. Try again in a few minutes.`);
const slow = () => new R.Fault('slow', 'The page took too long to answer.');
function unopened(agentId, error) {
  if (/ProcessSingleton|SingletonLock/.test(error)) return inUse(agentId);
  if (/ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE|NETWORK_CHANGED)/.test(error)) return new R.Fault('offline', 'The page could not be reached.');
  if (/ERR_ABORTED/.test(error)) return new R.Fault('link', 'That link is a file, not a page.');
  return new R.Fault('fail', 'The page did not open in the browser.');
}

// host and engine are the browser and what drives it, and check refuses an address that is not on the internet. Tests
// bring their own.
export function reader({ host = HB, engine = AB, check = R.checked, own = drivesHost, limit = LOOK_MS } = {}) {
  let before = Promise.resolve();
  const inTurn = job => { const mine = before.then(job); before = mine.catch(() => {}); return mine; };

  async function visit(agentId, link, launch) {
    const how = { where: HB.LOOK, env: { ...launch, ...OFF } };
    let late = false, ours = false; const clock = setTimeout(() => { late = true; host.quit(agentId); }, limit);
    // A command after the time is up would start the Chrome again.
    const run = async (...command) => { if (late) throw slow(); const r = await engine.run(agentId, how, command); if (late) throw slow(); return r; };
    try {
      const opened = await run('open', link);
      if (!opened.success) throw unopened(agentId, String(opened.error));
      ours = true;
      await run('wait', '--load', 'networkidle', '--timeout', String(QUIET_MS));
      // A page may have opened another one over itself. The first tab is the page that was asked for.
      await run('tab', 't1');
      const seen = (await run('eval', SEEN)).data?.result;
      if (!/^https?:/.test(seen?.url)) throw new R.Fault('fail', 'The page did not open in the browser.');
      return seen;
    } finally {
      clearTimeout(clock);
      await new Promise(done => engine.close(agentId, how.where, done));
      if (ours && await engine.isOpen(agentId, how.where)) host.quit(agentId);
    }
  }
  return {
    // Why a Bot's browser cannot be used now, for the user, or '' when it can.
    missing: () => host.missing(),
    // The page as webread.mjs's get gives it, as the browser shows it. signIn is what the user can do when it wants one,
    // or '' when the Bot does not use this browser itself.
    get: (agentId, link) => inTurn(async () => {
      const launch = { ...host.launch(agentId), ...tied(await check(link)) }, hold = host.holdOf(agentId); fs.writeFileSync(hold, '');
      try {
        if (await engine.isOpen(agentId)) throw inUse(agentId);
        const seen = await visit(agentId, link, launch), { hostname } = await check(seen.url);
        if (seen.text === null) throw new R.Fault('big', 'That page is too big to watch.');
        // Chrome calls a feed plain text.
        return { ...seen, type: R.feedOf(seen.text) ? 'text/xml' : seen.type, signIn: await own(agentId) ? `Ask ${nameOf(agentId)} to sign in to ${hostname} in its browser` : '' };
      } finally { fs.rmSync(hold, { force: true }); }
    }),
  };
}
