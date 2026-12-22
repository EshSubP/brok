const { screen, desktopCapturer, systemPreferences, clipboard } = require('electron');
const { execFile } = require('node:child_process');

const OFF_LIMITS = new Set(['com.apple.keychainaccess', 'com.apple.Passwords', 'com.1password.1password', 'com.agilebits.onepassword7', 'com.bitwarden.desktop', 'com.dashlane.dashlanephonefinal', 'com.lastpass.LastPass', 'com.apple.SecurityAgent', 'com.apple.LocalAuthentication.UIAgent']);
const PRESSES_WELL = new Set(['Button', 'Link', 'CheckBox', 'RadioButton', 'MenuItem', 'PopUpButton', 'MenuButton', 'DisclosureTriangle', 'Tab', 'Switch', 'Group', 'Image']);
const PACE = { careful: { glide: 650, after: 500 }, normal: { glide: 230, after: 0 }, fast: { glide: 110, after: 0 } };
const SHOT_MAX_EDGE = 1960;
const CHANGED = 'The screen changed before that step. Look at the new list.';
const BUSY = 'The user clicked or typed during this step, so it may not be finished. Look again before going on.';
const QUIET_MS = 1200;
const FRONT_QUIET_MS = 2500;
const NEVER_PAUSED = 'The user kept working, and this step needs the app in front for a moment. Find a way that works in the background, or finish and say what is left.';
const TEXT_ROLES = new Set(['TextField', 'TextArea', 'SearchField', 'ComboBox']);
const MODIFIER = /\b(cmd|command|ctrl|control|alt|option)\b/i;
const TEACH_MS = 120000;
const TEACH_SLACK = 10;
const JOB_IDLE_MS = 5 * 60_000;
const cutShort = (r, what) => (r.cut ? { error: `${what}. ${BUSY}`, cut: true } : r);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 15000 }, (e, out, err) => resolve({ ok: !e, text: String(err || out || '').trim() })));

function keepClipboard() {
  const formats = clipboard.availableFormats();
  if (formats.includes('public.file-url')) { const buf = clipboard.readBuffer('public.file-url'); return () => clipboard.writeBuffer('public.file-url', buf); }
  const image = clipboard.readImage(), saved = { text: clipboard.readText(), html: clipboard.readHTML(), rtf: clipboard.readRTF() };
  if (!image.isEmpty()) saved.image = image;
  for (const k of Object.keys(saved)) if (!saved[k]) delete saved[k];
  return () => (Object.keys(saved).length ? clipboard.write(saved) : clipboard.clear());
}

module.exports = function createHands({ brokkit, selfIds, lastOther, show, mark, panelRect, card: putCard, pointing = () => null }) {
  const call = async (op, args = {}) => JSON.parse(await brokkit.callAsync(op, JSON.stringify(args)));
  const callNow = (op, args = {}) => JSON.parse(brokkit.call(op, JSON.stringify(args)));
  const job = { on: false, app: null, window: null, enhanced: new Set(), pace: PACE.normal };

  function appInFront() {
    const front = callNow('front');
    return front.bundleId && !selfIds.has(front.bundleId) ? front : null;
  }
  const stillOpen = (app) => callNow('running').some((r) => r.pid === app.pid);
  const currentApp = () => (job.on && job.app && stillOpen(job.app) ? job.app : appInFront() || job.app || lastOther());

  function interruption() {
    if (!job.on) return 'ended';
    if (job.cancelled) return 'stop';
    return callNow('touched').escapes ? 'escape' : null;
  }
  const userMoved = () => { const t = callNow('touched'); return t.clicks || t.keys; };

  async function quiet({ ms = QUIET_MS, maxMs = 60000, moves = false } = {}) {
    const started = Date.now();
    for (;;) {
      const stopped = interruption();
      if (stopped) return { stopped };
      const t = callNow('touched');
      if ((moves ? Math.min(t.idleMs, t.stillMs) : t.idleMs) >= ms) break;
      if (Date.now() - started > maxMs) return { error: NEVER_PAUSED };
      await wait(150);
    }
    callNow('touched', { reset: true });
    return { ok: true, waitedMs: Date.now() - started };
  }

  function point(x, y, label = '', hold = false) {
    show({ x, y, label, hold, glide: job.pace.glide });
    return wait(hold ? 0 : job.pace.glide);
  }

  async function readWindow(app) {
    job.enhanced.add(app.pid);
    return call('tree', { pid: app.pid });
  }

  const fingerprint = (t) => `${t.title}|${(t.items || []).length}|${(t.items || []).slice(0, 60).map((i) => i.label).join('')}`;
  async function settledWindow(app, patienceMs) {
    const until = Date.now() + patienceMs;
    let tree = await readWindow(app), last = fingerprint(tree);
    while (Date.now() < until) {
      await wait(160);
      tree = await readWindow(app);
      const now = fingerprint(tree);
      if (now === last && (tree.items || []).length > 3) break;
      last = now;
    }
    return tree;
  }

  async function see({ patienceMs = 700 }) {
    job.softFocus = null;
    const app = currentApp();
    if (!app) return { app: '', items: [], running: callNow('running').map((r) => r.name) };
    job.app = app;
    const running = callNow('running').map((r) => r.name);
    if (OFF_LIMITS.has(app.bundleId)) return { app: app.name, offLimits: true, running, items: [] };
    const tree = await settledWindow(app, patienceMs);
    job.window = tree.window || null;
    return { ...tree, app: app.name, bundleId: app.bundleId, pid: app.pid, running };
  }

  async function windowShot(w) {
    const found = callNow('windowId', { pid: job.app.pid, x: w.x, y: w.y, w: w.w, h: w.h });
    if (!found.id) return null;
    const scale = Math.min(2, SHOT_MAX_EDGE / Math.max(w.w, w.h));
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: Math.round(w.w * scale), height: Math.round(w.h * scale) } }).catch(() => []);
    const src = sources.find((s) => s.id.startsWith(`window:${found.id}:`));
    if (!src || src.thumbnail.isEmpty()) return null;
    const got = src.thumbnail.getSize();
    return { jpeg: src.thumbnail.toJPEG(80).toString('base64'), width: got.width, height: got.height, originX: w.x, originY: w.y, perPixel: w.w / got.width };
  }

  async function shot() {
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') return { error: 'screen' };
    if (callNow('onScreen').bundles.some((b) => OFF_LIMITS.has(b))) return { error: 'A password app is open on the screen, so no picture was taken. It has to be closed first.' };
    const w = job.window;
    const own = w && job.app ? await windowShot(w) : null;
    if (own) return own;
    const d = w ? screen.getDisplayMatching({ x: Math.round(w.x), y: Math.round(w.y), width: Math.round(w.w), height: Math.round(w.h) }) : screen.getPrimaryDisplay();
    const scale = Math.min(1, SHOT_MAX_EDGE / Math.max(d.size.width, d.size.height));
    const size = { width: Math.round(d.size.width * scale), height: Math.round(d.size.height * scale) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const src = sources.find((s) => s.display_id === String(d.id)) || sources[0];
    if (!src || src.thumbnail.isEmpty()) return { error: 'The screen could not be captured.' };
    const got = src.thumbnail.getSize();
    return { jpeg: src.thumbnail.toJPEG(80).toString('base64'), width: got.width, height: got.height, originX: d.bounds.x, originY: d.bounds.y, perPixel: d.size.width / got.width };
  }

  const underPanel = (x, y) => { const r = panelRect(); return !!r && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height; };
  function check() {
    const stopped = interruption();
    if (stopped) return { stopped };
    return userMoved() ? { error: BUSY } : null;
  }

  const stopCheck = () => { const stopped = interruption(); return stopped ? { stopped } : null; };
  const sharing = () => appInFront()?.pid === job.app?.pid;
  async function besideUser() {
    const no = stopCheck();
    if (no || !sharing()) return no;
    const q = await quiet();
    return q.stopped || q.error ? q : null;
  }

  async function inFront(fn) {
    const q = await quiet({ ms: FRONT_QUIET_MS, moves: true });
    if (q.stopped || q.error) return q;
    const mouse = screen.getCursorScreenPoint();
    try { return await fn(); }
    finally { await handBack(); callNow('warp', mouse); }
  }

  async function ready() {
    const no = check();
    if (no) return no;
    const front = appInFront();
    if (front?.pid === job.app.pid) return null;
    if (front && !job.giveBack) job.giveBack = front;
    await call('activate', { pid: job.app.pid });
    await wait(250);
    if (appInFront()?.pid !== job.app.pid) return { error: `${job.app.name} did not come to the front.` };
    return check();
  }

  async function spot({ x, y }, agreed) {
    if (underPanel(x, y)) return { error: "Brok's own notch covers that spot. Scroll or move the window first." };
    const at = await call('at', { x, y });
    if (at.own) return { error: "That is Brok's own window, which is off limits." };
    if (at.pid !== job.app.pid) return { error: 'Another window covers that spot.' };
    if (!agreed.includes(at.label || '')) return { covered: { role: at.role, label: at.label || '' } };
    return null;
  }

  async function realClick({ x, y, count = 1, right = false, agreed = [] }) {
    const no = (await ready()) || (await spot({ x, y }, agreed)) || (await ready());
    return no || call('click', { x, y, count, right });
  }

  async function pressItem({ n, role, count = 1, right = false, label = '', agreed = [], place }) {
    const at = await call('where', { n });
    if (at.error) return at;
    await point(at.x, at.y, label);
    const now = await call('where', { n });
    if (now.error) return now;
    if (now.label !== label) return { error: CHANGED };
    if (place === 'menu bar') return inFront(async () => check() || call('barClick', { n }));
    if (PRESSES_WELL.has(role) && count === 1 && !right) {
      const no = stopCheck();
      if (no) return no;
      const r = await call('press', { n });
      if (r.ok) return r;
    }
    if (place) return { error: `“${label}” in the ${place} could not be pressed.` };
    return inFront(() => realClick({ x: now.x, y: now.y, count, right, agreed: [label, ...agreed] }));
  }

  async function focusItem({ n, label = '', agreed = [] }) {
    const at = await call('where', { n });
    if (at.error) return at;
    if (at.label !== label) return { error: CHANGED };
    if (at.secure) return { error: 'secure' };
    await point(at.x, at.y, label);
    const no = await besideUser();
    if (no) return no;
    const f = await call('focusField', { n });
    if (f.ok || f.error) return f;
    if (TEXT_ROLES.has(at.role)) { job.softFocus = n; return { ok: true }; }
    return inFront(() => realClick({ x: at.x, y: at.y, agreed: [label, ...agreed] }));
  }

  async function drag({ x, y, toX, toY, agreed = [] }) {
    if (underPanel(toX, toY)) return { error: "Brok's own notch covers that spot." };
    const end = await call('at', { x: toX, y: toY });
    if (end.own || end.pid !== job.app.pid) return { error: 'Another window covers the place to drop it.' };
    const no = (await ready()) || (await spot({ x, y }, agreed)) || (await ready());
    return no || cutShort(await call('drag', { x, y, toX, toY }), 'The drag was cut short');
  }

  async function liveState({ n, x, y }) {
    const app = currentApp();
    if (!app) return { app: null };
    job.app = app;
    const [focused, target, under] = [await call('focused', { pid: app.pid }), n === undefined ? null : await call('where', { n }), x === undefined ? null : await call('at', { x, y })];
    return { app: { name: app.name, bundleId: app.bundleId, pid: app.pid }, offLimits: OFF_LIMITS.has(app.bundleId), focused, target, under };
  }

  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
  async function openTarget({ target }) {
    const isLink = /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/');
    const known = new Set(callNow('running').map((a) => a.pid));
    const r = await run('/usr/bin/open', ['-g', ...(isLink ? [target] : ['-a', target])]);
    if (!r.ok) return { error: r.text || `Could not open ${target}.` };
    const handler = isLink ? callNow('handler', { url: target.startsWith('/') ? `file://${encodeURI(target)}` : target }).bundleId : '';
    for (let i = 0; i < 30; i++) {
      await wait(120);
      const apps = callNow('running');
      const app = isLink ? apps.find((a) => a.bundleId === handler)
        : apps.find((a) => sameName(a.name, target)) || apps.find((a) => a.name.toLowerCase().includes(target.toLowerCase())) || apps.find((a) => !known.has(a.pid));
      if (app && (!isLink || i > 3)) { job.app = app; return { ok: true }; }
    }
    return { ok: true };
  }

  async function paste({ text, html }) {
    const restore = keepClipboard();
    if (html) clipboard.write({ text, html }); else clipboard.writeText(text);
    const r = await call('key', { keys: 'cmd+v' });
    await wait(350);
    if (clipboard.readText() === text) restore();
    return r;
  }
  async function typeInFront({ text, replace, html }) {
    const no = await ready();
    if (no) return no;
    const f = await call('focused', { pid: job.app.pid });
    if (f.secure || f.secureInput) return { error: 'secure' };
    if (replace) { await call('key', { keys: 'cmd+a' }); await wait(40); }
    const late = check();
    if (late) return late;
    if (html || text.length > 180 || /[\n\t]/.test(text)) return paste({ text, html });
    const r = await call('type', { text });
    return r.cut ? { error: `${BUSY} Only the first ${r.typed} of ${text.length} characters went in.`, cut: true } : r;
  }
  async function typeText({ text, replace, n, html }) {
    if (html) return inFront(() => typeInFront({ text, replace, html }));
    const no = await besideUser();
    if (no) return no;
    const into = n ?? job.softFocus;
    const r = await call('typeInto', { pid: job.app.pid, text, replace: !!replace, ...(into === undefined || into === null ? {} : { n: into }) });
    return r.error === 'front' ? inFront(() => typeInFront({ text, replace })) : r;
  }

  async function scrollInFront({ x, y, dy }) {
    if (underPanel(x, y)) return { error: 'Scroll somewhere lower.' };
    const no = await ready();
    if (no) return no;
    if ((await call('at', { x, y })).pid !== job.app.pid) return { error: 'Another window covers that spot.' };
    return cutShort(await call('scroll', { x, y, dy }), 'The scroll was cut short');
  }

  const actions = {
    press: pressItem, focus: focusItem, open: openTarget, type: typeText,
    click: (a) => inFront(() => realClick(a)),
    drag: (a) => inFront(() => drag(a)),
    key: async ({ keys }) => {
      if (MODIFIER.test(keys)) return inFront(async () => (await ready()) || call('key', { keys }));
      return (await besideUser()) || call('key', { keys, pid: job.app.pid });
    },
    scroll: async ({ x, y, dy }) => {
      const no = stopCheck();
      if (no) return no;
      const r = await call('scrollIn', { pid: job.app.pid, x, y, dy });
      return r.error ? inFront(() => scrollInFront({ x, y, dy })) : r;
    },
    menu: ({ path }) => inFront(async () => (await ready()) || call('menu', { pid: job.app.pid, path })),
    point: ({ x, y, label }) => point(x, y, label, true).then(() => ({ ok: true })),
    wait: ({ ms }) => wait(Math.min(6000, ms || 500)).then(() => ({ ok: true })),
  };

  async function act({ kind, pid, ...args }) {
    const no = stopCheck();
    if (no) return no;
    if (!['type', 'focus'].includes(kind)) job.softFocus = null;
    if (job.app && OFF_LIMITS.has(job.app.bundleId) && kind !== 'open') return { error: 'That app holds passwords and is off limits.' };
    if (kind !== 'open' && currentApp()?.pid !== pid) return { error: CHANGED };
    if (!actions[kind]) return { error: `Unknown step ${kind}.` };
    return actions[kind](args);
  }

  async function handBack() {
    const app = job.giveBack;
    job.giveBack = null;
    if (app && job.app && stillOpen(app) && appInFront()?.pid === job.app.pid) await call('activate', { pid: app.pid });
    return { ok: true };
  }

  function card({ card: c }) {
    if (!c || !c.title) return { error: 'No card.' };
    putCard(c);
    return { ok: true };
  }

  function draw({ marks = [], replace = false }) {
    mark({ add: marks, replace });
    return { ok: true };
  }

  async function teach({ x, y, w, h, label = '' }) {
    const inside = (p) => p.x >= x - TEACH_SLACK && p.x <= x + w + TEACH_SLACK && p.y >= y - TEACH_SLACK && p.y <= y + h + TEACH_SLACK;
    const seq = callNow('touched').click.seq, until = Date.now() + TEACH_MS;
    mark({ add: [{ kind: 'ring', x, y, w, h, text: label }], replace: true, forMs: TEACH_MS });
    try {
      while (Date.now() < until) {
        const stopped = interruption();
        if (stopped) return { stopped };
        const t = callNow('touched');
        if (t.click.seq !== seq) return inside(t.click) ? { ok: true } : { elsewhere: { x: Math.round(t.click.x), y: Math.round(t.click.y) } };
        await wait(120);
      }
      return { timeout: true };
    } finally {
      mark({ clear: true });
      await wait(400);
      callNow('touched', { reset: true });
    }
  }

  async function pointed() {
    const mouse = screen.getCursorScreenPoint();
    const under = await call('at', mouse);
    const owner = callNow('running').find((r) => r.pid === under.pid);
    const front = appInFront();
    const focused = front && !OFF_LIMITS.has(front.bundleId) ? await call('focused', { pid: front.pid }) : {};
    const doc = front && !OFF_LIMITS.has(front.bundleId) ? await call('focus', { pid: front.pid }).catch(() => ({})) : {};
    return {
      mouse, app: owner?.name || '', offLimits: !!owner && OFF_LIMITS.has(owner.bundleId),
      under: under.own ? null : { role: under.role || '', label: under.label || '' },
      selected: focused.selected || '', selectedIn: focused.selected ? front.name : '',
      document: /^file:/i.test(doc.document || '') ? decodeURIComponent(doc.document.replace(/^file:\/\//i, '')) : '', documentIn: front?.name || '',
      during: (pointing() || []).filter((i) => !OFF_LIMITS.has(i.bundleId)).map(({ bundleId, ...i }) => i),
    };
  }

  const ops = {
    begin({ speed } = {}) {
      if (!systemPreferences.isTrustedAccessibilityClient(false)) return { error: 'accessibility' };
      job.pace = PACE[speed] || PACE.normal;
      job.on = true; job.cancelled = false; job.softFocus = null; job.app = currentApp(); job.lastCall = Date.now();
      callNow('watch', { on: true });
      return { ok: true };
    },
    async end() {
      await handBack();
      job.on = false;
      callNow('watch', { on: false });
      await call('release', { pids: [...job.enhanced] });
      job.enhanced.clear(); job.app = null; job.softFocus = null;
      show(null);
      return { ok: true };
    },
    cancel() { if (job.on) job.cancelled = true; return { ok: true }; },
    see, shot, quiet,
    act: async (a) => { const r = await act(a); if (job.pace.after && !r?.error) await wait(job.pace.after); return r; }, handBack, draw, card, teach, pointed, live: liveState,
    touched: () => ({ stopped: interruption() }),
    settle: () => callNow('touched', { reset: true }),
  };
  setInterval(() => { if (job.on && Date.now() - job.lastCall > JOB_IDLE_MS) ops.end().catch(() => {}); }, 30_000);
  return { run: async (op, args) => { job.lastCall = Date.now(); return ops[op] ? ops[op](args || {}) : { error: 'Unknown operation.' }; } };
};
module.exports.OFF_LIMITS = OFF_LIMITS;
module.exports.keepClipboard = keepClipboard;
