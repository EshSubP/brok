import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as C from './config.mjs';
import * as KS from './keystore.mjs';
import * as F from './files.mjs';

const SERVICE = 'Brok Media Key';
const DIR = path.join(os.homedir(), 'Brok', 'generated');

export const PROVIDERS = {
  openai: { name: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', image: 'gpt-image-1', video: 'sora-2', note: 'Images with GPT Image, videos with Sora' },
  google: { name: 'Google Gemini', keyUrl: 'https://aistudio.google.com/apikey', image: 'gemini-2.5-flash-image', video: 'veo-3.0-fast-generate-001', note: 'Images with Gemini, videos with Veo' },
  fal: { name: 'fal', keyUrl: 'https://fal.ai/dashboard/keys', image: 'fal-ai/flux-pro/v1.1', video: 'fal-ai/kling-video/v2.1/standard/text-to-video', note: 'Flux images, Kling, Veo, Wan and more videos' },
  replicate: { name: 'Replicate', keyUrl: 'https://replicate.com/account/api-tokens', image: 'black-forest-labs/flux-1.1-pro', video: 'minimax/video-01', note: 'Any image or video model on Replicate' },
};
const ORDER = { image: ['openai', 'google', 'fal', 'replicate'], video: ['google', 'openai', 'fal', 'replicate'] };

const known = new Map();
const key = p => { if (!known.has(p)) known.set(p, KS.read(SERVICE, p)); return known.get(p); };
export const keyOf = key;
export function storeKey(p, value) { if (value) KS.write(SERVICE, p, value); else KS.remove(SERVICE, p); known.set(p, value); }
const cfg = () => C.get().media || {};
const model = (p, kind) => cfg().models?.[`${p}.${kind}`] || PROVIDERS[p][kind];

export function state() {
  return { image: cfg().image || 'auto', video: cfg().video || 'auto',
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, ...p, hasKey: !!key(id), imageModel: model(id, 'image'), videoModel: model(id, 'video') })) };
}

export const modelsOf = p => ({ image: model(p, 'image'), video: model(p, 'video') });
export function current() {
  const choose = kind => { const wish = cfg()[kind]; if (wish && wish !== 'auto') return wish; return ORDER[kind].find(key) || (kind === 'image' ? 'free' : ''); };
  return { image: choose('image'), video: choose('video') };
}

export function setPrefs({ image, video, models }) {
  const m = { ...cfg() };
  const ok = (v, kind) => v === 'auto' || (kind === 'image' && v === 'free') || PROVIDERS[v];
  if (image !== undefined) { if (!ok(image, 'image')) throw new Error('Unknown image provider'); m.image = image; }
  if (video !== undefined) { if (!ok(video, 'video')) throw new Error('Unknown video provider'); m.video = video; }
  if (models) { m.models = { ...(m.models || {}) }; for (const [k, v] of Object.entries(models)) { const [p, kind] = k.split('.'); if (!PROVIDERS[p] || !['image', 'video'].includes(kind)) continue; const s = String(v || '').trim(); if (s && s !== PROVIDERS[p][kind]) m.models[k] = s.slice(0, 120); else delete m.models[k]; } }
  C.set({ media: m }); return state();
}

const CHECK = {
  openai: k => fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${k}` } }),
  google: k => fetch('https://generativelanguage.googleapis.com/v1beta/models', { headers: { 'x-goog-api-key': k } }),
  replicate: k => fetch('https://api.replicate.com/v1/account', { headers: { authorization: `Bearer ${k}` } }),
};
export async function setKey(provider, value) {
  if (!PROVIDERS[provider]) throw new Error('Unknown provider');
  const k = String(value || '').trim();
  if (k) await check(provider, k);
  storeKey(provider, k); return state();
}
export async function check(provider, k) {
  const r = await CHECK[provider]?.(k).catch(() => null);
  if (r && (r.status === 401 || r.status === 403)) throw new Error(`${PROVIDERS[provider].name} did not accept that key.`);
}

function pick(kind, wanted) {
  if (wanted && wanted !== 'auto') {
    if (wanted === 'free' && kind === 'image') return 'free';
    if (!PROVIDERS[wanted]) throw new Error(`Unknown provider ${wanted}. Use ${Object.keys(PROVIDERS).join(', ')}.`);
    if (!key(wanted)) throw new Error(`No ${PROVIDERS[wanted].name} key yet. Ask the user to add one in Settings, Accounts and keys.`);
    return wanted;
  }
  const pref = cfg()[kind];
  if (pref && pref !== 'auto') return pick(kind, pref);
  const p = ORDER[kind].find(key);
  if (p) return p;
  if (kind === 'image') return 'free';
  throw new Error('Video needs a key from OpenAI, Google, fal or Replicate. Ask the user to add one in Settings, Accounts and keys (or tell them where to get one), then try again.');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function ok(r, who) { if (r.ok) return r; let t = ''; try { t = await r.text(); } catch {} const m = (() => { try { const j = JSON.parse(t); return j.error?.message || j.detail || j.message || j.error; } catch { return t; } })(); throw new Error(`${who}: ${String(m || r.status).slice(0, 300)}`); }
const jsonOf = async (r, who) => (await ok(r, who)).json();
const download = async (url, headers = {}) => Buffer.from(await (await ok(await fetch(url, { headers, redirect: 'follow' }), 'Download')).arrayBuffer());
const readRef = p => { const abs = path.resolve(String(p).replace(/^~(?=\/)/, os.homedir())); if (!fs.existsSync(abs)) throw new Error('No such image: ' + p); return { abs, buf: fs.readFileSync(abs), mime: F.mime(abs) || 'image/png' }; };
const dataUri = r => `data:${r.mime};base64,${r.buf.toString('base64')}`;
const blobOf = r => new Blob([r.buf], { type: r.mime });
const until = async (fn, { every = 4000, max = 12 * 60_000, who }) => { const end = Date.now() + max; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`${who} took too long. Try again later.`); await sleep(every); } };

function shapeOf(x) {
  const a = String(x.aspect || '').toLowerCase();
  if (a.includes('land') || a === '16:9' || a === 'wide') return 'landscape';
  if (a.includes('port') || a === '9:16' || a === 'tall') return 'portrait';
  if (x.width && x.height) return x.width > x.height * 1.2 ? 'landscape' : x.height > x.width * 1.2 ? 'portrait' : 'square';
  return a ? 'square' : null;
}
const RATIO = { square: '1:1', landscape: '16:9', portrait: '9:16' };

function save(buf, ext, prefix) {
  if (!buf || buf.length < 1000) throw new Error('The service returned an empty file.');
  fs.mkdirSync(DIR, { recursive: true });
  const f = path.join(DIR, `${prefix}_${Date.now()}.${ext}`); fs.writeFileSync(f, buf); return f;
}
const extOf = (mime, fallback) => /png/.test(mime) ? 'png' : /jpe?g/.test(mime) ? 'jpg' : /webp/.test(mime) ? 'webp' : /mp4/.test(mime) ? 'mp4' : /webm/.test(mime) ? 'webm' : fallback;

async function falRun(k, mdl, input, who) {
  const h = { authorization: `Key ${k}`, 'content-type': 'application/json' };
  const sub = await jsonOf(await fetch(`https://queue.fal.run/${mdl}`, { method: 'POST', headers: h, body: JSON.stringify(input) }), who);
  await until(async () => { const s = await jsonOf(await fetch(sub.status_url, { headers: h }), who); if (s.status === 'COMPLETED') return true; if (s.status === 'FAILED' || s.error) throw new Error(`${who}: ${s.error || 'failed'}`); return false; }, { who });
  return jsonOf(await fetch(sub.response_url, { headers: h }), who);
}

async function replicateRun(k, mdl, input, who) {
  const h = { authorization: `Bearer ${k}`, 'content-type': 'application/json', prefer: 'wait=55' };
  const [owner, rest] = mdl.split('/'); const [name, version] = (rest || '').split(':');
  const url = version ? 'https://api.replicate.com/v1/predictions' : `https://api.replicate.com/v1/models/${owner}/${name}/predictions`;
  let p = await jsonOf(await fetch(url, { method: 'POST', headers: h, body: JSON.stringify(version ? { version, input } : { input }) }), who);
  p = await until(async () => { if (p.status === 'succeeded') return p; if (p.status === 'failed' || p.status === 'canceled') throw new Error(`${who}: ${p.error || p.status}`); p = await jsonOf(await fetch(p.urls.get, { headers: h }), who); return p.status === 'succeeded' ? p : null; }, { who, every: 5000 });
  const out = Array.isArray(p.output) ? p.output[0] : p.output?.url || p.output;
  if (!out) throw new Error(`${who}: no output`);
  return download(out);
}

const IMAGE = {
  free: async (x, shape) => {
    const [w, h] = shape === 'landscape' ? [1536, 864] : shape === 'portrait' ? [864, 1536] : [Math.min(1536, Math.max(256, Math.round(x.width || 1024))), Math.min(1536, Math.max(256, Math.round(x.height || 1024)))];
    const r = await ok(await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(x.prompt.slice(0, 900))}?width=${w}&height=${h}&nologo=true&model=flux&seed=${Math.floor(Math.random() * 1e9)}`, { headers: { accept: 'image/*' } }), 'Free image service');
    const mime = r.headers.get('content-type') || ''; return { buf: Buffer.from(await r.arrayBuffer()), ext: extOf(mime, 'jpg') };
  },
  openai: async (x, shape, k) => {
    const size = { square: '1024x1024', landscape: '1536x1024', portrait: '1024x1536' }[shape || 'square'];
    const h = { authorization: `Bearer ${k}` }; let j;
    if (x.reference) {
      const fd = new FormData(); fd.append('model', model('openai', 'image')); fd.append('prompt', x.prompt); fd.append('size', size);
      const r = readRef(x.reference); fd.append('image', blobOf(r), path.basename(r.abs));
      j = await jsonOf(await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: h, body: fd }), 'OpenAI');
    } else j = await jsonOf(await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ model: model('openai', 'image'), prompt: x.prompt, size, n: 1 }) }), 'OpenAI');
    const d = j.data?.[0]; if (d?.b64_json) return { buf: Buffer.from(d.b64_json, 'base64'), ext: 'png' };
    if (d?.url) return { buf: await download(d.url), ext: 'png' };
    throw new Error('OpenAI returned no image');
  },
  google: async (x, shape, k) => {
    const parts = [{ text: x.prompt + (shape && shape !== 'square' ? `\nMake it ${shape === 'landscape' ? 'a wide 16:9' : 'a tall 9:16'} image.` : '') }];
    if (x.reference) { const r = readRef(x.reference); parts.push({ inline_data: { mime_type: r.mime, data: r.buf.toString('base64') } }); }
    const j = await jsonOf(await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model('google', 'image')}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': k, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'] } }) }), 'Google');
    const img = (j.candidates?.[0]?.content?.parts || []).map(p => p.inlineData || p.inline_data).find(Boolean);
    if (!img) throw new Error('Google returned no image' + (j.candidates?.[0]?.finishReason ? ` (${j.candidates[0].finishReason})` : ''));
    const mime = img.mimeType || img.mime_type || 'image/png'; return { buf: Buffer.from(img.data, 'base64'), ext: extOf(mime, 'png') };
  },
  fal: async (x, shape, k) => {
    const ref = x.reference && readRef(x.reference);
    const mdl = ref ? (cfg().models?.['fal.edit'] || 'fal-ai/flux-pro/kontext') : model('fal', 'image');
    const j = await falRun(k, mdl, { prompt: x.prompt, ...(ref ? { image_url: dataUri(ref) } : { image_size: { square: 'square_hd', landscape: 'landscape_16_9', portrait: 'portrait_16_9' }[shape || 'square'] }) }, 'fal');
    const u = j.images?.[0]?.url || j.image?.url; if (!u) throw new Error('fal returned no image');
    return { buf: await download(u), ext: extOf(j.images?.[0]?.content_type || '', 'jpg') };
  },
  replicate: async (x, shape, k) => {
    const ref = x.reference && readRef(x.reference);
    const mdl = ref ? (cfg().models?.['replicate.edit'] || 'black-forest-labs/flux-kontext-pro') : model('replicate', 'image');
    const buf = await replicateRun(k, mdl, { prompt: x.prompt, aspect_ratio: RATIO[shape || 'square'], ...(ref ? { input_image: dataUri(ref) } : {}) }, 'Replicate');
    return { buf, ext: buf[0] === 0x89 ? 'png' : buf[0] === 0x52 ? 'webp' : 'jpg' };
  },
};

const VIDEO = {
  openai: async (x, shape, k) => {
    const h = { authorization: `Bearer ${k}` };
    const secs = [4, 8, 12].reduce((b, s) => Math.abs(s - (x.seconds || 8)) < Math.abs(b - (x.seconds || 8)) ? s : b, 8);
    const fd = new FormData(); fd.append('model', model('openai', 'video')); fd.append('prompt', x.prompt); fd.append('seconds', String(secs)); fd.append('size', shape === 'portrait' ? '720x1280' : '1280x720');
    if (x.image) { const r = readRef(x.image); fd.append('input_reference', blobOf(r), path.basename(r.abs)); }
    let v = await jsonOf(await fetch('https://api.openai.com/v1/videos', { method: 'POST', headers: h, body: fd }), 'OpenAI');
    await until(async () => { v = await jsonOf(await fetch(`https://api.openai.com/v1/videos/${v.id}`, { headers: h }), 'OpenAI'); if (v.status === 'failed') throw new Error('OpenAI: ' + (v.error?.message || 'video failed')); return v.status === 'completed'; }, { who: 'OpenAI', every: 6000 });
    return { buf: await download(`https://api.openai.com/v1/videos/${v.id}/content`, h), ext: 'mp4' };
  },
  google: async (x, shape, k) => {
    const h = { 'x-goog-api-key': k, 'content-type': 'application/json' };
    const inst = { prompt: x.prompt }; if (x.image) { const r = readRef(x.image); inst.image = { bytesBase64Encoded: r.buf.toString('base64'), mimeType: r.mime }; }
    let op = await jsonOf(await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model('google', 'video')}:predictLongRunning`, { method: 'POST', headers: h, body: JSON.stringify({ instances: [inst], parameters: { aspectRatio: shape === 'portrait' ? '9:16' : '16:9' } }) }), 'Google');
    op = await until(async () => { const o = await jsonOf(await fetch(`https://generativelanguage.googleapis.com/v1beta/${op.name}`, { headers: h }), 'Google'); if (o.error) throw new Error('Google: ' + o.error.message); return o.done ? o : null; }, { who: 'Google', every: 8000 });
    const s = op.response?.generateVideoResponse?.generatedSamples?.[0] || op.response?.generatedVideos?.[0];
    const uri = s?.video?.uri; if (!uri) throw new Error('Google returned no video' + (op.response?.generateVideoResponse?.raiMediaFilteredReasons ? ': ' + op.response.generateVideoResponse.raiMediaFilteredReasons.join(' ') : ''));
    return { buf: await download(uri, { 'x-goog-api-key': k }), ext: 'mp4' };
  },
  fal: async (x, shape, k) => {
    const ref = x.image && readRef(x.image);
    const mdl = ref ? (cfg().models?.['fal.imageVideo'] || model('fal', 'video').replace('text-to-video', 'image-to-video')) : model('fal', 'video');
    const j = await falRun(k, mdl, { prompt: x.prompt, duration: (x.seconds || 5) > 7 ? '10' : '5', aspect_ratio: RATIO[shape || 'landscape'], ...(ref ? { image_url: dataUri(ref) } : {}) }, 'fal');
    const u = j.video?.url || j.videos?.[0]?.url; if (!u) throw new Error('fal returned no video');
    return { buf: await download(u), ext: 'mp4' };
  },
  replicate: async (x, shape, k) => {
    const ref = x.image && readRef(x.image);
    return { buf: await replicateRun(k, model('replicate', 'video'), { prompt: x.prompt, aspect_ratio: RATIO[shape || 'landscape'], ...(ref ? { first_frame_image: dataUri(ref), image: dataUri(ref) } : {}) }, 'Replicate'), ext: 'mp4' };
  },
};

export async function image(x) {
  const prompt = String(x.prompt || '').trim(); if (!prompt) throw new Error('Describe the image first.');
  const p = pick('image', x.provider);
  if (p === 'free' && x.reference) throw new Error('Editing an image needs a key from OpenAI, Google, fal or Replicate (Settings, Accounts and keys).');
  const r = await IMAGE[p]({ ...x, prompt }, shapeOf(x), p === 'free' ? '' : key(p));
  return { file: save(r.buf, r.ext, 'img'), provider: p === 'free' ? 'the free image service' : PROVIDERS[p].name };
}

export async function video(x) {
  const prompt = String(x.prompt || '').trim(); if (!prompt) throw new Error('Describe the video first.');
  const p = pick('video', x.provider);
  const r = await VIDEO[p]({ ...x, prompt, seconds: Number(x.seconds) || 0 }, shapeOf(x) || 'landscape', key(p));
  return { file: save(r.buf, r.ext, 'vid'), provider: PROVIDERS[p].name };
}
