const EVERY_MS = 4000;
const APPS = [[/^us\.zoom\./, 'Zoom'], [/^com\.microsoft\.teams/, 'Teams'], [/^com\.apple\.(FaceTime|avconferenced)/, 'FaceTime'], [/^com\.tinyspeck\.slackmacgap/, 'Slack'], [/^com\.hnc\.Discord/, 'Discord'], [/^net\.whatsapp\.WhatsApp/, 'WhatsApp'], [/^(com\.cisco\.webex|Cisco-Systems\.Spark)/, 'Webex']];
const BROWSER = /^(com\.google\.Chrome|com\.brave\.Browser|com\.microsoft\.edgemac|company\.thebrowser|org\.mozilla\.firefox|com\.apple\.(Safari|WebKit)|com\.vivaldi|com\.operasoftware|org\.chromium)/;
const SITES = [[/^Meet\s*[-–:]|Google Meet/, 'Google Meet'], [/Microsoft Teams/, 'Teams'], [/Zoom (Meeting|Workplace|Webinar)/i, 'Zoom'], [/Whereby/, 'Whereby'], [/Webex/, 'Webex'], [/Huddle/, 'Slack'], [/Jitsi Meet/, 'Jitsi']];
const MEET_CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

const nameOf = (title) => { const t = /^Meet\s*[-–:]\s*([^|]+?)(?:\s+[-–]\s+[^-–]+)?$/.exec(title || '')?.[1]?.trim() || ''; return MEET_CODE.test(t) ? '' : t.slice(0, 80); };

module.exports = function createCalls({ kitLater, tell }) {
  let on = null, seen = 0, busy = false;
  async function find() {
    const list = (await kitLater('micApps')).apps || [], ids = list.map((a) => a.bundleId);
    for (const [is, app] of APPS) if (ids.some((id) => is.test(id))) return { app, title: '' };
    if (!ids.some((id) => BROWSER.test(id))) return null;
    if (on?.site) return on;
    const r = await kitLater('screens');
    const titles = [r.front?.title, ...(r.screens || []).flatMap((s) => (s.windows || []).map((w) => w.title))].filter(Boolean);
    for (const t of titles) for (const [is, app] of SITES) if (is.test(t)) return { app, title: nameOf(t), site: true };
    return null;
  }
  async function look() {
    if (busy) return;
    busy = true;
    try {
      const call = await find();
      if (on && call?.app !== on.app) { tell({ app: on.app, on: false }); on = null; seen = 0; }
      if (call && !on && ++seen >= 2) { on = call; tell({ app: call.app, title: call.title, on: true }); }
      if (!call) seen = 0;
    } catch {} finally { busy = false; }
  }
  setInterval(look, EVERY_MS);
};
module.exports.nameOf = nameOf;
