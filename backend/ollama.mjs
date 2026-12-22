import * as C from './config.mjs';

export const BASE = process.env.BROK_OLLAMA || 'http://127.0.0.1:11434';
const ROOMY = 65_536, SNUG = 32_768;
const OWN = /^brok-/;
const LOOK_MS = 4000;

export const CATALOGUE = [
  { id: 'gpt-oss:20b', gb: 13.8, need: 16, note: 'OpenAI, good with tools' },
  { id: 'qwen3:30b', gb: 18.6, need: 21, note: 'Alibaba, strong all round' },
  { id: 'qwen3:8b', gb: 5.2, need: 8, note: 'Alibaba, quick for simple routines' },
  { id: 'qwen3-coder:30b', gb: 18.6, need: 21, note: 'Alibaba, made for code' },
  { id: 'gpt-oss:120b', gb: 65, need: 70, note: 'OpenAI, for much bigger machines' },
];

const ask = async (path, body, ms = LOOK_MS) => {
  const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`Ollama said ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r.json();
};

let seen = { at: 0, running: false, version: '', models: [] };
export async function look(fresh = false) {
  if (!fresh && Date.now() - seen.at < 5000) return seen;
  try {
    const [version, tags] = await Promise.all([ask('/api/version'), ask('/api/tags')]);
    const models = (tags.models ?? []).filter(m => !OWN.test(m.name))
      .map(m => ({ id: m.name, gb: +(m.size / 1e9).toFixed(1), tools: (m.capabilities ?? ['tools']).includes('tools'), thinks: !(m.capabilities ?? []).includes('embedding') }));
    seen = { at: Date.now(), running: true, version: version.version, models };
  } catch { seen = { at: Date.now(), running: false, version: '', models: [] }; }
  return seen;
}
export const last = () => seen;

const needOf = gb => CATALOGUE.find(c => c.gb === gb)?.need ?? Math.ceil(gb * 1.08 + 2);
export async function state() {
  const { running, version, models } = await look();
  const listed = CATALOGUE.map(c => ({ ...c, ready: models.some(m => m.id === c.id), tools: true }));
  const extra = models.filter(m => m.thinks && !CATALOGUE.some(c => c.id === m.id)).map(m => ({ id: m.id, gb: m.gb, need: needOf(m.gb), note: 'Already on this computer', ready: true, tools: m.tools }));
  return { running, version, memGB: C.machine().memGB, models: [...listed, ...extra], pull: pull && { id: pull.id, done: pull.done, total: pull.total, speed: pull.speed, error: pull.error } };
}

let pull = null;
export function download(id) {
  if (!/^[\w./:-]{2,80}$/.test(id || '')) throw new Error('That is not a model name.');
  if (pull && !pull.error) throw new Error(`${pull.id} is still downloading. Stop it first, or wait.`);
  const job = pull = { id, done: 0, total: 0, speed: 0, error: '', ac: new AbortController() };
  follow(job).then(() => { if (pull === job) pull = null; }, e => { if (job.ac.signal.aborted) { if (pull === job) pull = null; } else job.error = e.message; }).finally(() => look(true));
  return { ok: true };
}
export function stopDownload() { pull?.ac.abort(); pull = null; }

async function follow(job) {
  const r = await fetch(BASE + '/api/pull', { method: 'POST', body: JSON.stringify({ model: job.id }), signal: job.ac.signal });
  if (!r.ok) throw new Error((await r.text()).slice(0, 160));
  const layers = new Map(), dec = new TextDecoder();
  let buf = '', mark = { at: Date.now(), done: 0 };
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const ev = JSON.parse(line);
      if (ev.error) throw new Error(ev.error);
      if (!ev.digest) continue;
      layers.set(ev.digest, { total: ev.total || 0, done: ev.completed || 0 });
      job.total = [...layers.values()].reduce((a, l) => a + l.total, 0);
      job.done = [...layers.values()].reduce((a, l) => a + l.done, 0);
      const gap = Date.now() - mark.at;
      if (gap > 2000) { job.speed = Math.max(0, (job.done - mark.done) / gap * 1000); mark = { at: Date.now(), done: job.done }; }
    }
  }
}

export const contextFor = id => needOf(seen.models.find(m => m.id === id)?.gb ?? 20) > C.machine().memGB * 0.7 ? SNUG : ROOMY;
const ownName = id => 'brok-' + id.replace(/[^\w.]+/g, '-').toLowerCase();
const made = new Set();
export async function withRoom(id) {
  const name = ownName(id);
  if (made.has(name)) return name;
  await ask('/api/create', { model: name, from: id, parameters: { num_ctx: contextFor(id) }, stream: false }, 60_000);
  made.add(name);
  return name;
}
