import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { db, save, now } from './store.mjs';
import { call } from './server.mjs';
import * as P from './platform.mjs';
import * as C from './config.mjs';
import * as AC from './accounts.mjs';
import * as KEYS from './keys.mjs';
import * as OL from './ollama.mjs';
import * as BX from './box.mjs';
import * as DG from './deepgram.mjs';
import * as EM from './email.mjs';
import * as NOTES from './notes.mjs';
import * as T from './transcript.mjs';
import { mascotGet, mascotPost } from './mascotlink.mjs';

const HERE = P.MAC ? 'this Mac' : 'this computer';
const KEPT = P.MAC ? 'Kept in your Mac\'s keychain.' : 'Kept on this computer only.';
const GB = 1e9;
const rest = ms => new Promise(r => setTimeout(r, ms));
const sh = (bin, args, timeout = 60_000) => new Promise((ok, no) => execFile(bin, args, { timeout, maxBuffer: 1 << 22 }, (e, out, err) => e ? no(new Error(String(err || e.message).trim().slice(-200))) : ok(String(out) + String(err))));

export const TEAM = [
  { id: 'nova', name: 'Nova', color: 'blue', shape: 'pebble', purpose: 'Watches the news in your field',
    description: 'You keep an eye on the news, releases and conversations in the user\'s field. Report only what matters to them, newest first, each with one line on why it matters and a link. Leave out anything you could not check.' },
  { id: 'atlas', name: 'Atlas', color: 'violet', shape: 'cloud', purpose: 'Looks things up properly',
    description: 'You are the researcher. Compare several good sources, say how sure you are, and always give the links. Start with the answer in one or two sentences, then the detail.' },
  { id: 'dash', name: 'Dash', color: 'green', shape: 'square', purpose: 'Uses websites for you',
    description: 'You do things on websites in your own browser: forms, bookings, comparing prices, boring clicking. Show the user the last page before anything is bought, booked or sent, and wait for a yes.' },
  { id: 'patch', name: 'Patch', color: 'orange', shape: 'heart', purpose: 'Writes and fixes code',
    description: 'You write and fix code. Read what is there first, keep changes small, run it or test it before you say it works, and explain what you changed in plain words.' },
  { id: 'penny', name: 'Penny', color: 'yellow', shape: 'flower', purpose: 'Looks after your email and calendar',
    description: 'You look after the user\'s email and calendar. Say what needs an answer, write drafts in their own style, and point out clashes. Never send anything: leave drafts for the user.' },
];

const bots = () => Object.values(db.agents).filter(a => a.kind !== 2);
const mainId = () => call('BotService/EnsureDefaultMainAgent').agentId;
export function fresh() {
  if (db.settings.welcomedAt) return false;
  const main = mainId();
  return bots().every(a => a.id === main || a.origin === 'welcome');
}

export function team(keep) {
  if (!fresh()) return { ok: true };
  const lead = db.agents[mainId()];
  lead.avatarShape ||= 'teardrop'; lead.faceColor ||= 'magenta';
  const want = new Set(keep), have = new Map(bots().map(a => [a.name, a]));
  for (const t of TEAM) {
    const a = have.get(t.name);
    if (want.has(t.id) && !a) {
      const { agent } = call('BotService/CreateAgent', { name: t.name, purpose: t.purpose, title: t.purpose, description: t.description, avatarShape: t.shape, avatarColor: t.color, origin: 'welcome', introductionSuppressed: true });
      Object.assign(db.agents[agent.id], { faceColor: t.color, createdAtMs: lead.createdAtMs - 1 - TEAM.indexOf(t) });
    }
    if (!want.has(t.id) && a?.origin === 'welcome' && !(db.transcripts[a.id] ?? []).length) { call('BotService/DeleteAgent', { id: a.id }); T.emitRoster(a.id, 3); }
  }
  save();
  for (const a of bots()) T.emitRoster(a.id, 2);
  return { ok: true };
}

export function finish() {
  db.settings.welcomedAt = now(); save();
  C.set({ setupDone: true });
  return { ok: true };
}

const dockerApp = '/Applications/Docker.app';
const roomFor = async bytes => { const s = await fs.promises.statfs(P.HOME); return s.bavail * s.bsize > bytes; };
const localPick = () => { const mem = Number(process.env.BROK_MEM_GB) || C.machine().memGB; return mem >= 24 ? 'gpt-oss:20b' : mem >= 12 ? 'qwen3:8b' : ''; };
const sizeOf = id => OL.CATALOGUE.find(c => c.id === id)?.gb || 0;

async function grab(url, file, ctx) {
  const r = await fetch(url, { signal: ctx.signal });
  if (!r.ok) throw new Error('The download did not start. Check your internet connection and try again.');
  const total = Number(r.headers.get('content-length')) || 0;
  let done = 0; const to = fs.createWriteStream(file);
  for await (const chunk of r.body) { done += chunk.length; ctx.progress(done, total); if (!to.write(chunk)) await new Promise(ok => to.once('drain', ok)); }
  await new Promise((ok, no) => to.end(e => e ? no(e) : ok()));
  if (total && done !== total) throw new Error('The download stopped early. Try again.');
  ctx.progress(0, 0);
}
async function trusted(app, team) {
  const seen = await sh('/usr/bin/codesign', ['--verify', '--strict', app], 180_000).then(() => sh('/usr/bin/codesign', ['-dv', app])).catch(() => '');
  if (!seen.includes(`TeamIdentifier=${team}`)) throw new Error('The download was not signed by its maker, so Brok did not install it.');
}
async function putApp(from, team) {
  await trusted(from, team);
  const to = path.join('/Applications', path.basename(from));
  if (fs.existsSync(to)) return;
  try { await sh('/usr/bin/ditto', [from, to], 300_000); }
  catch { fs.rmSync(to, { recursive: true, force: true }); throw new Error('Brok may not add apps to your Applications folder. Choose “I will do it” instead.'); }
}
async function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brok-setup-'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function useKey(id) {
  if (id === 'anthropic') {
    if (C.claudeBin()) await AC.select(AC.accountForKey(KEYS.read('anthropic')));
    else C.set({ agentMode: 'api' });
    return;
  }
  const LIKE = { openai: [/^gpt-5(\.\d+)?$/, /^gpt-5(\.\d+)?-mini$/, /^gpt-4\.1$/, /^gpt-4o$/], google: [/^gemini-[\d.]+-pro$/, /^gemini-[\d.]+-flash$/], openrouter: [/^anthropic\/claude-sonnet/, /^openai\/gpt-5/], groq: [/^openai\/gpt-oss-120b$/, /llama.*70b/], xai: [/^grok-4/, /^grok/] }[id] || [];
  const all = await KEYS.models(id), model = LIKE.map(re => all.filter(m => re.test(m)).at(-1)).find(Boolean) || all[0];
  if (!model) throw new Error('That key works, but it has no models to use.');
  C.set({ apiProvider: id, apiModel: model, apiKey: KEYS.read(id), agentMode: 'api' });
}
function useLocal(id) { C.set({ apiProvider: 'ollama', apiModel: id, agentMode: 'api' }); }

const THINKERS = ['anthropic', 'openai', 'google', 'openrouter', 'groq', 'xai'];
const signedIn = async () => (await AC.list()).accounts.find(a => a.kind !== 'key' && a.status.loggedIn);
const perms = async () => { try { return await (await mascotGet('/permissions')).json(); } catch { return null; } };

const hear = v => KEYS.add(v, 'deepgram').catch(e => { throw new Error(/did not accept/.test(e.message) ? 'Deepgram did not accept that key. Copy it again and paste it here.' : e.message); });

const PLANS = {
  claude: {
    auto: [`Get Claude Code on ${HERE}`, { you: 'Sign in on the page that opens', btn: 'I have signed in' }],
    hand: ['Paste this into Terminal', 'Type claude and sign in', 'Come back here'], cmd: 'curl -fsSL https://claude.ai/install.sh | bash', note: 'Needs a paid Claude plan.',
    async run(ctx) {
      if (!C.claudeBin()) await sh('/bin/bash', ['-c', 'set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash'], 10 * 60_000).catch(() => {});
      if (!C.claudeBin()) throw new Error('Claude Code could not be installed. Choose “I will do it” to see the steps.');
      let hit = await signedIn();
      ctx.step(1);
      if (!hit) {
        const id = AC.add();
        ctx.onStop(() => AC.cancelSignIn(id));
        while (!hit) {
          await ctx.you({ until: async () => !(await AC.list()).signingIn.includes(id) });
          for (let i = 0; i < 4 && (await AC.list()).signingIn.includes(id); i++) await rest(1000);
          hit = await signedIn();
          if (hit) break;
          if (!(await AC.list()).signingIn.includes(id)) throw new Error('That sign in did not finish. Press Try again to open the page once more.');
          ctx.warn('Claude has not confirmed it yet. Finish on the page that opened.');
        }
      }
      if (hit.current) C.set({ agentMode: 'claude' }); else await AC.select(hit.id);
      db.settings.welcomeBrain = 'claude'; save();
    },
  },
  key: {
    auto: ['Open your provider\'s key page', { you: 'Make a key there and paste it here', btn: 'Save key', key: 'API key' }, 'Check that it works'],
    hand: ['Make a key on your provider\'s website', 'Paste it here'], key: 'API key', note: KEPT,
    async run(ctx, { provider }) {
      const s = KEYS.SERVICES.find(k => k.id === provider && THINKERS.includes(k.id)) || KEYS.SERVICES[0];
      P.open(s.url);
      await ctx.saved(1, v => KEYS.add(v, s.id).then(r => useKey(r.id)));
      db.settings.welcomeBrain = 'key'; save();
    },
    async save(v, { provider }) { const r = await KEYS.add(v, THINKERS.includes(provider) ? provider : 'anthropic'); await useKey(r.id); db.settings.welcomeBrain = 'key'; save(); },
  },
  local: {
    auto: () => { const id = localPick(); return id && ['Install Ollama', `Download the model, ${Math.round(sizeOf(id))} GB`, 'Ask it a first question']; },
    none: 'Choose Claude or a key here: a model of its own needs at least 12 GB of memory.',
    hand: ['Install Ollama from ollama.com and open it', 'Paste this into Terminal', 'Come back here'], cmd: () => `ollama pull ${localPick() || 'qwen3:8b'}`, note: () => `Slower than Claude, but nothing leaves ${HERE}.`,
    async run(ctx) {
      const id = localPick();
      if (!(await OL.look(true)).running) {
        const app = '/Applications/Ollama.app';
        if (P.MAC && !fs.existsSync(app)) await withTemp(async dir => {
          const zip = path.join(dir, 'ollama.zip');
          await grab('https://ollama.com/download/Ollama-darwin.zip', zip, ctx);
          await sh('/usr/bin/ditto', ['-x', '-k', zip, dir], 180_000);
          await putApp(path.join(dir, 'Ollama.app'), '3MU9H2V9Y9');
        });
        if (P.MAC) await sh('/usr/bin/open', ['-g', app]).catch(() => {});
        for (let i = 0; i < 40 && !(await OL.look(true)).running; i++) await ctx.rest(1500);
        if (!OL.last().running) throw new Error(P.MAC ? 'Ollama did not start. Open it once from Applications, then try again.' : 'Ollama is not running. Choose “I will do it” to see how to install it.');
      }
      ctx.step(1);
      if (!OL.last().models.some(m => m.id === id)) {
        if (!(await roomFor((sizeOf(id) + 4) * GB))) throw new Error(`There is not enough free disk space. The model needs about ${Math.round(sizeOf(id) + 4)} GB.`);
        OL.download(id); ctx.onStop(() => OL.stopDownload());
        for (;;) {
          await ctx.rest(1000);
          const s = await OL.state();
          if (s.pull?.error) throw new Error('The download stopped. Try again and it carries on where it was.');
          if (!s.pull) break;
          ctx.progress(s.pull.done, s.pull.total);
        }
        if (!(await OL.look(true)).models.some(m => m.id === id)) throw new Error('The model did not arrive. Try again.');
      }
      ctx.step(2);
      const name = await OL.withRoom(id);
      const r = await fetch(OL.BASE + '/api/generate', { method: 'POST', body: JSON.stringify({ model: name, prompt: 'Say hello in one word.', stream: false }), signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(300_000)]) });
      if (!r.ok) throw new Error('The model did not answer. Close some apps to free memory, then try again.');
      useLocal(id);
      db.settings.welcomeBrain = 'local'; save();
    },
    async check() { const s = await OL.look(true), hit = s.models.find(m => m.id === localPick()) || s.models.find(m => m.tools && m.thinks); if (!hit) return; useLocal(hit.id); db.settings.welcomeBrain = 'local'; save(); },
  },
  docker: {
    auto: () => (P.MAC || BX.installed()) && ['Download Docker Desktop', 'Open it', { you: 'Accept the terms in Docker, and type your password if it asks', btn: 'I have accepted' }, 'Build the Bots\' computer, about 1 GB'],
    hand: P.MAC ? ['Install Docker Desktop from docker.com, or paste this into Terminal if you use Homebrew', 'Open Docker and accept its terms', 'Come back here'] : ['Paste this into a terminal', 'Log out and in again', 'Come back here'],
    cmd: P.MAC ? 'brew install --cask docker-desktop' : 'curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker $USER', note: 'Free for personal use.',
    async run(ctx) {
      if (!BX.installed()) await withTemp(async dir => {
        if (!(await roomFor(6 * GB))) throw new Error('There is not enough free disk space. Docker needs about 6 GB.');
        const dmg = path.join(dir, 'Docker.dmg'), at = path.join(dir, 'disk');
        await grab(`https://desktop.docker.com/mac/main/${process.arch === 'arm64' ? 'arm64' : 'amd64'}/Docker.dmg`, dmg, ctx);
        await sh('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', at, dmg], 180_000);
        try { await putApp(path.join(at, 'Docker.app'), '9BNSXJN65R'); } finally { await sh('/usr/bin/hdiutil', ['detach', '-force', at]).catch(() => {}); }
      });
      ctx.step(1);
      if (!(await BX.up()) && P.MAC && fs.existsSync(dockerApp)) await sh('/usr/bin/open', ['-g', dockerApp]).catch(() => {});
      for (let i = 0; i < 6 && !(await BX.up()); i++) await ctx.rest(2000);
      ctx.step(2);
      while (!(await BX.up())) { await ctx.you({ until: BX.up }); if (!(await BX.up())) ctx.warn('Docker is not running yet. It can take a minute after you accept.'); }
      ctx.step(3);
      C.set({ boxes: true });
      if (!(await BX.info()).imageReady) {
        BX.buildImage();
        while (BX.building()) await ctx.rest(1500);
      }
      BX.available.reset();
      if (!(await BX.info()).imageReady) throw new Error('The Bots\' computer could not be built. Check your internet connection and try again.');
    },
  },
  voice: {
    auto: ['Open Deepgram for you', { you: 'Make a key there and paste it here', btn: 'Save key', key: 'Deepgram key' }, 'Check that it works'],
    hand: ['Go to console.deepgram.com and make an account', 'Create a key and paste it here'], key: 'Deepgram key', note: KEPT,
    async run(ctx) { P.open('https://console.deepgram.com'); await ctx.saved(1, hear); },
    save: v => hear(v),
  },
  mac: {
    auto: ['Ask for the microphone', { you: 'Switch on Brok under Accessibility', btn: 'It is on' }, { you: 'Switch on Brok under Screen Recording', btn: 'It is on' }],
    hand: ['Open System Settings, Privacy and Security', 'Switch on Brok under Microphone, Accessibility and Screen Recording', 'Come back here'], note: 'You can switch these off any time.',
    async run(ctx) {
      const open = kind => mascotPost('/permissions/open?kind=' + kind, {}), on = async kind => (await perms())?.[kind] === 'granted';
      if (!(await perms())) throw new Error('The notch app is not running. Open Brok from Applications, then try again.');
      if (!(await on('microphone'))) { open('microphone').catch(() => {}); for (let i = 0; i < 40 && (await perms())?.microphone === 'not-determined'; i++) await ctx.rest(1000); }
      for (const [i, kind] of [[1, 'accessibility'], [2, 'screen']]) {
        ctx.step(i);
        if (await on(kind)) continue;
        await open(kind);
        for (let tries = 0; !(await on(kind)); tries++) {
          const pressed = await ctx.you({ until: () => on(kind) });
          if (!pressed || await on(kind)) break;
          if (kind === 'screen' && tries) { ctx.after('Screen Recording starts to work the next time you open Brok.'); break; }
          ctx.warn(kind === 'screen' ? 'Your Mac does not show it as on yet. If you just switched it on, press again and carry on.' : 'It still looks switched off. Find Brok in the list and switch it on.');
        }
      }
    },
  },
  notes: {
    auto: [`Look for Obsidian on ${HERE}`, { you: 'Choose the folder your Bots may read', btn: 'Choose a folder', folder: true }, 'Count your notes'],
    hand: [P.MAC ? 'No notes app yet? Install Obsidian from obsidian.md, or paste this into Terminal if you use Homebrew' : 'No notes app yet? Install Obsidian from obsidian.md', 'Make a vault, which is just a folder', 'Come back and choose it'],
    cmd: P.MAC ? 'brew install --cask obsidian' : '', folder: true, note: 'Your Bots only read them. Any folder of text files works.',
    async run(ctx) {
      await ctx.rest(500);
      await ctx.saved(1, v => NOTES.use(v), { vaults: NOTES.vaults().slice(0, 4) });
    },
    save: v => NOTES.use(v),
  },
  email: {
    auto: [{ you: 'Type your email address', btn: 'Next', text: 'Email address' }, 'Open the right page for it', { you: 'Make an app password there and paste it here', btn: 'Connect', key: 'App password' }, 'Test the connection'],
    hand: ['Make an app password in your email account\'s security settings', 'Type your address and paste it here'], address: true, key: 'App password', note: 'Nothing is ever sent for you.',
    async run(ctx) {
      let who;
      await ctx.saved(0, async v => { who = await EM.lookUp(v); });
      if (who.viaMail) {
        if (!P.MAC) throw new Error(`${who.name} needs Apple Mail, so it only connects on a Mac.`);
        const steps = await EM.throughMail(who.address);
        if (steps.connected) return;
        ctx.steps(['Type your email address', 'Open Internet Accounts for you', { you: `Add ${who.address} there, then open the Mail app once`, btn: 'I have added it' }, 'Find it in Mail']); ctx.step(2);
        for (;;) { await ctx.you({}); if ((await EM.throughMail(who.address)).connected) return; ctx.warn('It is not in the Mail app yet. Open Mail once so it can download your messages.'); }
      }
      if (who.page) P.open(who.page);
      await ctx.saved(2, v => EM.signIn(who.address, { password: v }), { help: who.steps });
    },
    async save(v, { address }) { const who = await EM.lookUp(address); if (who.viaMail) throw new Error(`${who.name} connects through the Mail app. Choose “Let Brok do it”.`); await EM.signIn(who.address, { password: v }); },
  },
};
const ITEMS = ['brain', 'docker', 'voice', ...(P.MAC ? ['mac'] : []), 'notes', 'email'];
const planId = (item, brain) => item === 'brain' ? (['claude', 'key', 'local'].includes(brain) ? brain : 'claude') : item;
const val = (v, d) => typeof v === 'function' ? v() : v ?? d;

const jobs = new Map();
class Stopped extends Error {}
function start(item, input) {
  const id = planId(item, input.brain), plan = PLANS[id];
  if (!plan || !ITEMS.includes(item)) throw new Error('Unknown step');
  const steps = val(plan.auto);
  if (!steps) throw new Error(val(plan.none) || 'Brok cannot do this one here. Choose “I will do it”.');
  jobs.get(item)?.stop();
  const ac = new AbortController(), ends = [];
  const job = { id, steps, at: 0, state: 'run', warn: '', after: '', error: '', extra: null, done: 0, total: 0, answer: null, stop() { ac.abort(); for (const f of ends.splice(0)) try { f(); } catch {} job.answer?.(null, true); if (jobs.get(item) === job) jobs.delete(item); } };
  const live = () => { if (ac.signal.aborted) throw new Stopped(); };
  const ctx = {
    signal: ac.signal,
    onStop: f => ends.push(f),
    step: i => { live(); Object.assign(job, { at: i, state: 'run', warn: '', extra: null, done: 0, total: 0 }); },
    steps: s => { job.steps = s; },
    warn: t => { job.warn = t; },
    after: t => { job.after = t; },
    progress: (done, total) => { live(); job.done = done; job.total = total; },
    rest: async ms => { await rest(ms); live(); },
    you: ({ until, extra = null }) => new Promise((ok, no) => {
      Object.assign(job, { state: 'you', extra });
      let looking = false;
      const t = until && setInterval(async () => { if (looking) return; looking = true; try { if (await until()) end(null); } catch {} finally { looking = false; } }, 1500);
      const end = (v, dead) => { clearInterval(t); if (job.answer !== end) return; job.answer = null; if (dead) return no(new Stopped()); Object.assign(job, { state: 'run', warn: '', extra: null }); ok(v); };
      job.answer = end;
    }),
    async saved(i, fn, extra) {
      ctx.step(i);
      for (;;) {
        const v = await ctx.you({ extra });
        if (i + 1 < job.steps.length) job.at = i + 1;
        try { await fn(String(v?.value ?? '').trim()); return live(); } catch (e) { live(); ctx.step(i); job.warn = e.message; }
      }
    },
  };
  jobs.set(item, job);
  Promise.resolve().then(() => plan.run(ctx, input)).then(() => { job.state = 'done'; job.at = job.steps.length; }, e => { if (e instanceof Stopped || ac.signal.aborted) return; job.state = 'error'; job.error = e.message || 'That did not work. Try again.'; });
  return { ok: true };
}

function brainReady(signed) {
  const c = C.get();
  if (C.mode() === 'claude') return AC.isKey(AC.currentId()) ? 'key' : signed ? 'claude' : '';
  return C.apiReady() ? (c.apiProvider === 'ollama' ? 'local' : 'key') : '';
}
const settled = (p, d, ms = 6000) => Promise.race([Promise.resolve(p).catch(() => d), rest(ms).then(() => d)]);

export async function state({ brain } = {}) {
  const [signed, box, mac] = await Promise.all([settled(signedIn(), null), settled(BX.info(), {}), P.MAC ? settled(perms(), null) : null]);
  const using = brainReady(signed), notes = NOTES.out(), mail = (db.emailAccounts ?? []).map(a => a.address);
  const ready = {
    brain: using === 'local' ? `${C.get().apiModel} on ${HERE}` : using === 'key' ? 'Using your key' : using === 'claude' ? 'Using your Claude plan' : '',
    docker: box.imageReady ? 'Every Bot has a computer' : '', voice: DG.enabled() ? 'Brok can hear and speak' : '',
    mac: mac && ['microphone', 'accessibility', 'screen'].every(k => mac[k] === 'granted') ? 'All three are on' : '',
    notes: notes && !notes.missing ? `${notes.name}, ${notes.count} notes` : '', email: mail.join(', '),
  };
  if (box.imageReady && !(db.settings ??= {}).dockerWasReady) { db.settings.dockerWasReady = true; save(); }
  const items = Object.fromEntries(ITEMS.map(k => {
    const id = planId(k, brain), p = PLANS[id], j = jobs.get(k), mine = j && j.id === id ? j : null, auto = val(p.auto);
    const step = mine?.state === 'you' ? mine.steps[mine.at] : null, ok = (!!ready[k] && (k !== 'brain' || using === id)) || mine?.state === 'done';
    return [k, { ready: ok, any: !!ready[k] || ok, how: ok || k !== 'brain' ? ready[k] : '', auto: (mine?.steps || auto || []).map(s => s.you || s), hand: p.hand, cmd: val(p.cmd, ''), note: val(p.note, ''), none: auto ? '' : val(p.none) || 'Docker needs your password to install here, so this one is yours to do.',
      cannot: !auto && !!p.none, key: p.key || '', folder: !!p.folder, address: !!p.address,
      job: mine && mine.state !== 'done' ? { state: mine.state, at: mine.at, warn: mine.warn, error: mine.error, done: mine.done, total: mine.total, extra: mine.extra, ask: step && { btn: step.btn, key: step.key || '', text: step.text || '', folder: !!step.folder } } : null, after: mine?.after || '' }];
  }));
  return { fresh: fresh(), welcomed: !!db.settings.welcomedAt, mac: P.MAC, here: HERE, brain: using || db.settings.welcomeBrain || 'claude', items, local: localPick() && Math.round(sizeOf(localPick())), mem: C.machine().memGB,
    providers: KEYS.SERVICES.filter(s => THINKERS.includes(s.id)).map(s => ({ id: s.id, name: s.name })), team: TEAM.map(({ id, name, color, shape }) => ({ id, name, color, shape, in: bots().some(a => a.name === name) })) };
}

const jobOf = x => { const j = jobs.get(x.item); if (!j) throw new Error('That step is no longer running. Start it again.'); return j; };
export const OPS = {
  welcome: x => state(x),
  'welcome-team': x => team(Array.isArray(x.keep) ? x.keep : []),
  'welcome-run': x => start(x.item, x),
  'welcome-answer': x => { const j = jobOf(x); j.answer?.({ value: x.value ?? '' }); return { ok: true }; },
  'welcome-stop': x => { jobs.get(x.item)?.stop(); return { ok: true }; },
  'welcome-save': async x => { const p = PLANS[planId(x.item, x.brain)]; if (!p?.save) throw new Error('Unknown step'); jobs.get(x.item)?.stop(); await p.save(String(x.value || '').trim(), x); return { ok: true }; },
  'welcome-check': async x => { BX.available.reset(); AC.recheck(); const p = PLANS[planId(x.item, x.brain)]; await p?.check?.(); if (x.item === 'brain' && x.brain === 'claude' && await signedIn()) { const hit = await signedIn(); if (!hit.current) await AC.select(hit.id); else C.set({ agentMode: 'claude' }); } return state(x); },
  'welcome-left': async () => {
    const x = await state(), asleep = db.settings?.dockerWasReady && (await settled(BX.info(), {})).installed;
    return { left: Object.keys(x.items).filter(k => !x.items[k].any && !(k === 'docker' && asleep)) };
  },
  'welcome-notch': async x => {
    try { const at = await (await mascotPost(`/tour?on=${x.on ? 1 : 0}`, {}, { timeoutMs: 3000 })).json(); return { shown: !!x.on && Number.isFinite(at.y), x: at.x, y: at.y }; } catch { return { shown: false }; }
  },
  'welcome-done': () => finish(),
  notes: () => ({ notes: NOTES.out(), vaults: NOTES.vaults().slice(0, 6) }),
  'notes-use': async x => ({ notes: await NOTES.use(x.path) }),
  'notes-forget': () => { NOTES.forget(); return { ok: true }; },
};
