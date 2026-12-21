import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { mascotGet, mascotPost } from './mascotlink.mjs';
import * as V from './vision.mjs';
import * as P from './platform.mjs';
import { fileURLToPath } from 'node:url';
import { touchesSecret } from './approvals.mjs';

const HOME = os.homedir();
const LIBRARY = path.join(HOME, 'Brok/library');
const DOWNLOADS = path.join(HOME, 'Downloads');
const TERMINALS = new Set(['com.apple.Terminal', 'com.googlecode.iterm2', 'com.mitchellh.ghostty', 'dev.warp.Warp-Stable', 'com.github.wez.wezterm', 'net.kovidgoyal.kitty', 'org.alacritty',
  'com.microsoft.VSCode', 'com.todesktop.230313mzl4w4u92', 'com.exafunction.windsurf', 'dev.zed.Zed']);
const VIDEO_SITES = /(^|\.)(x\.com|twitter\.com|youtube\.com|youtu\.be|instagram\.com|tiktok\.com|vimeo\.com|reddit\.com|facebook\.com|fb\.watch|threads\.net|twitch\.tv|soundcloud\.com|linkedin\.com)$/i;

const run = (cmd, args, opts = {}) => new Promise((resolve) => execFile(cmd, args, { timeout: 10_000, maxBuffer: 50 * 1024 * 1024, ...opts }, (e, out, err) => resolve({ ok: !e, out: String(out || ''), err: String(err || e?.message || '') })));

export async function snapshot({ text = false, max = 60000, timeoutMs = 8000, pid = 0 } = {}) {
  const r = await mascotGet(`/focus?text=${text ? 1 : 0}&max=${max}${pid ? `&pid=${pid}` : ''}`, { timeoutMs });
  return r.json();
}

const ago = (ms) => { const s = Math.round((Date.now() - ms) / 1000); return s < 90 ? `${s} seconds ago` : s < 5400 ? `${Math.round(s / 60)} minutes ago` : `${Math.round(s / 3600)} hours ago`; };

export async function voiceNote() {
  let s;
  try { s = await snapshot({ timeoutMs: 2500 }); } catch { return ''; }
  if (!s || s.none || !s.app) return '';
  const where = [`the app ${s.app}`, s.title && `window “${s.title.slice(0, 160)}”`, s.url && `web page ${s.url}`].filter(Boolean).join(', ');
  const sel = s.selection ? ` They had this text selected: «${s.selection.slice(0, 1500)}».` : '';
  return `[Brok system] When the user spoke they were using ${where}${s.inFront ? '' : ` (last used ${ago(s.seenAt)})`}.${sel} If they say this, here, what I'm looking at, or ask you to summarise, remember, save or download something, they mean that. Call look_here to read it in full.\n\n`;
}

function claudeRoots() {
  const roots = [];
  for (const d of fs.readdirSync(HOME)) if (/^\.claude(-[\w.-]+)?$/.test(d)) roots.push(path.join(HOME, d, 'projects'));
  const brok = path.join(P.DATA, 'claude-accounts');
  try { for (const d of fs.readdirSync(brok)) roots.push(path.join(brok, d, 'projects')); } catch {}
  return roots.filter((r) => fs.existsSync(r));
}

async function claudeProcesses() {
  const ps = await run('/bin/ps', ['-axo', 'pid=,tty=,command=']);
  const procs = [];
  for (const line of ps.out.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/); if (!m) continue;
    const [, pid, tty, cmd] = m;
    if (!/(^|\/)claude(\s|$)/.test(cmd.split(' ')[0]) || /\s(-p|--print|--chrome-native-host)(\s|$)/.test(cmd) || tty === '??') continue;
    procs.push({ pid: +pid, tty, resume: (cmd.match(/--resume\s+([0-9a-f-]{36})/) || [])[1] || '' });
  }
  await Promise.all(procs.map(async (p) => { const r = await run('/usr/sbin/lsof', ['-a', '-p', String(p.pid), '-d', 'cwd', '-Fn']); p.cwd = (r.out.match(/^n(.+)$/m) || [])[1] || ''; }));
  return procs.filter((p) => p.cwd && !p.cwd.includes('/Brok/bots/'));
}

function sessionFile(p) {
  const files = [];
  const dir = p.cwd.replace(/[^A-Za-z0-9]/g, '-');
  for (const root of claudeRoots()) {
    const d = path.join(root, dir); if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) if (f.endsWith('.jsonl')) { const full = path.join(d, f); files.push({ full, id: f.slice(0, -6), mtime: fs.statSync(full).mtimeMs }); }
  }
  if (!files.length) return null;
  files.sort((a, b) => b.mtime - a.mtime);
  const own = p.resume && files.filter((f) => f.id === p.resume);
  return (own && own.length ? own[0] : files[0]);
}

async function throughTmux(tty) {
  if (!tty) return tty;
  const dir = `/private/tmp/tmux-${process.getuid()}`;
  let socks = []; try { socks = fs.readdirSync(dir).map((f) => path.join(dir, f)); } catch {}
  const hits = await Promise.all(socks.map(async (sock) => {
    const r = await run('tmux', ['-S', sock, 'list-clients', '-F', '#{client_tty} #{pane_tty}'], { timeout: 3000 });
    const line = r.ok && r.out.split('\n').find((l) => l.startsWith(tty + ' '));
    return line ? line.split(' ')[1] : '';
  }));
  return hits.find(Boolean) || tty;
}

async function findSession(s) {
  const procs = await claudeProcesses();
  if (!procs.length) return null;
  const tty = (await throughTmux(s.tty || '')).replace('/dev/', '');
  let pick = tty && procs.find((p) => p.tty === tty);
  const withFiles = procs.map((p) => ({ p, f: sessionFile(p) })).filter((x) => x.f);
  if (pick) return withFiles.find((x) => x.p === pick) || null;
  if (tty) return null;
  const title = (s.title || '').toLowerCase();
  const named = withFiles.filter((x) => title && title.includes(path.basename(x.p.cwd).toLowerCase()));
  const pool = named.length ? named : withFiles;
  return pool.sort((a, b) => b.f.mtime - a.f.mtime)[0] || null;
}

const strip = (t) => String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').replace(/<(command-[\w-]+|local-command-[\w-]+)>[\s\S]*?<\/\1>/g, '').trim();
function toolLine(b) {
  const i = b.input || {};
  const what = i.command || i.file_path || i.path || i.pattern || i.url || i.query || i.description || JSON.stringify(i);
  return `  · ${b.name}: ${String(what).replace(/\s+/g, ' ').slice(0, 160)}`;
}

function readSession(file, maxChars = 50000) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const out = []; let first = '', started = 0, last = 0, turns = 0, title = '';
  for (const l of lines) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type === 'summary' && o.summary) title = o.summary;
    if (o.type === 'ai-title' && o.title) title = o.title;
    const at = Date.parse(o.timestamp || '') || 0; if (at) { started ||= at; last = at; }
    const c = o.message?.content;
    if (o.type === 'user' && !o.isMeta) {
      if (typeof c === 'string') { const t = strip(c); if (t) { out.push(`\nUser: ${t.slice(0, 3000)}`); first ||= t; turns++; } }
      else if (Array.isArray(c)) for (const b of c) {
        if (b.type === 'text') { const t = strip(b.text); if (t) { out.push(`\nUser: ${t.slice(0, 3000)}`); first ||= t; turns++; } }
        if (b.type === 'tool_result' && b.is_error) out.push(`  (that failed: ${strip(typeof b.content === 'string' ? b.content : JSON.stringify(b.content)).slice(0, 200)})`);
      }
    }
    if (o.type === 'assistant' && Array.isArray(c)) for (const b of c) {
      if (b.type === 'text' && b.text.trim()) out.push(`Claude: ${b.text.trim().slice(0, 4000)}`);
      if (b.type === 'tool_use') out.push(toolLine(b));
    }
  }
  let body = out.join('\n');
  const cut = body.length > maxChars;
  if (cut) body = body.slice(-maxChars);
  const head = [`Claude Code session${title ? ` “${title}”` : ''}`, started && `started ${new Date(started).toLocaleString('en-GB')}`, last && `last activity ${ago(last)}`, `${turns} messages from the user`].filter(Boolean).join(', ');
  return `${head}.\nIt began with: ${first.slice(0, 600)}\n${cut ? '\n(Earlier part left out, this is the most recent part.)\n' : ''}${body}`;
}

const PLAIN_DOC = /\.(md|markdown|txt|text|log|csv|tsv|json|ya?ml|toml|ini|xml|html?|css|scss|[cm]?[jt]sx?|py|rb|go|rs|swift|java|kt|c|h|cc|cpp|hpp|m|mm|php|sql|sh|zsh|bash|fish|lua|r|tex|org|rst|srt|vtt)$/i;
const RICH_DOC = /\.(rtf|rtfd|docx?|odt|webarchive|pages)$/i;
const DOC_MAX_BYTES = 2_000_000, DOC_MAX_CHARS = 60_000;
const textutil = (file) => new Promise((resolve) => execFile('/usr/bin/textutil', ['-convert', 'txt', '-stdout', file], { timeout: 8000, maxBuffer: 8 << 20 }, (e, out) => resolve(e ? '' : String(out))));

export async function wholeDocument(url) {
  if (!url || !/^file:/i.test(url)) return null;
  let file;
  try { file = fileURLToPath(url); } catch { return null; }
  if (touchesSecret('', 'Read', { file_path: file })) return { file, refused: true };
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  if (!st.isFile() && !/\.(rtfd|pages)$/i.test(file)) return null;
  if (st.isFile() && st.size > DOC_MAX_BYTES) return { file, tooBig: true };
  let text = '';
  if (PLAIN_DOC.test(file)) text = fs.readFileSync(file, 'utf8');
  else if (RICH_DOC.test(file) && !/\.pages$/i.test(file)) text = await textutil(file);
  else return { file, unreadable: true };
  return { file, text: text.length > DOC_MAX_CHARS ? text.slice(0, DOC_MAX_CHARS) + '\n(cut here, the document goes on)' : text };
}

export async function lookHere({ screenshot = false } = {}) {
  const s = await snapshot({ text: true, max: 60000 });
  if (s.none) return 'The notch app has not seen any other app in front yet, so there is nothing to look at. Ask the user what they mean.';
  if (s.offLimits) return `${s.app} holds passwords, so Brok does not read it. Tell the user.`;
  const head = [`App: ${s.app}${s.inFront ? ' (in front right now)' : ` (last used ${ago(s.seenAt)}, Brok is in front now)`}`,
    s.title && `Window: ${s.title}`, s.url && `Web page: ${s.url}${s.tabTitle ? ` (${s.tabTitle})` : ''}`,
    s.selection && `Selected text:\n${s.selection}`].filter(Boolean).join('\n');
  const parts = [head];
  const pointed = await mascotPost('/hands', { op: 'pointed', args: {} }, { timeoutMs: 3000 }).then((r) => r.json()).catch(() => null);
  const during = (pointed?.during || []).map((i) => `${i.role.toLowerCase()} "${i.label}" in ${i.app}`);
  if (during.length) parts.push(`While the user was speaking, their mouse rested on these, in order. "This", "that" and "here" most likely mean the last one:\n${during.join('\n')}`);
  if (s.needsAccessibility) parts.push('(Brok cannot read windows until the user allows "Brok" in System Settings > Privacy & Security > Accessibility.)');
  let content = '';
  if (TERMINALS.has(s.bundleId)) {
    const hit = await findSession(s).catch(() => null);
    if (hit) content = `${readSession(hit.f.full)}\n\n(Working folder: ${hit.p.cwd})`;
  }
  const doc = await wholeDocument(s.document).catch(() => null);
  if (doc?.refused) parts.push(`The open file ${doc.file} holds passwords or keys, so Brok does not read it.`);
  else if (doc?.text?.trim()) content = `The whole open document, ${doc.file}:\n${doc.text.trim()}`;
  else if (doc?.file) parts.push(`Open file: ${doc.file}${doc.tooBig ? ' (too big to read whole)' : ''}`);
  if (!content && s.text && s.text.trim().length > 40) content = `Text in the window:\n${s.text.trim()}`;
  if (content) parts.push(content);
  if (screenshot || !content) { try { parts.push((await V.captureScreens()).map((s) => `Screenshot, ${s.label}:\n${V.imageMarker(s.file)}`).join('\n\n')); } catch (e) { parts.push(`(No screenshot: ${e.message})`); } }
  return parts.join('\n\n');
}

const slug = (t) => String(t || 'saved').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'saved';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export async function saveToLibrary({ title, text = '', url = '', app = '', note = '', tags = [], screenshot = false }) {
  if (!title) throw new Error('Give it a short title.');
  const dir = path.join(LIBRARY, 'saved'); fs.mkdirSync(dir, { recursive: true });
  let base = `${today()}-${slug(title)}`, n = 1;
  while (fs.existsSync(path.join(dir, base + '.md'))) base = `${today()}-${slug(title)}-${++n}`;
  let shot = '';
  if (screenshot) { try { const src = await V.captureScreen(); shot = `saved/${base}${path.extname(src) || '.jpg'}`; fs.copyFileSync(src, path.join(LIBRARY, shot)); } catch {} }
  const md = [`# ${title}`, '', url && `Source: ${url}`, app && `Saved from: ${app}`, `Saved: ${new Date().toLocaleString('en-GB')}`, tags.length && `Tags: ${tags.join(', ')}`,
    note && `\n${note}`, shot && `\n![screenshot](${path.basename(shot)})`, text && `\n---\n\n${text}`].filter(Boolean).join('\n');
  fs.writeFileSync(path.join(dir, base + '.md'), md + '\n');
  const idxFile = path.join(LIBRARY, 'index.json');
  let idx = []; try { idx = JSON.parse(fs.readFileSync(idxFile, 'utf8')); } catch {}
  idx.push({ file: `saved/${base}.md`, type: 'saved', title, source: url || app || '', collected: today(), topics: tags, summary: note || text.slice(0, 200), ...(shot ? { screenshot: shot } : {}) });
  fs.writeFileSync(idxFile, JSON.stringify(idx, null, 2));
  return `Saved to the library as ${path.join(dir, base + '.md')}${shot ? ' with a screenshot' : ''}.`;
}

function uniquePath(dir, name) {
  const ext = path.extname(name), stem = path.basename(name, ext).slice(0, 100) || 'download';
  let p = path.join(dir, stem + ext), n = 1;
  while (fs.existsSync(p)) p = path.join(dir, `${stem} (${++n})${ext}`);
  return p;
}

export async function download({ url, to = 'downloads' }) {
  let u; try { u = new URL(String(url)); } catch { throw new Error('That is not a web address.'); }
  const dir = to === 'library' ? path.join(LIBRARY, 'downloads') : DOWNLOADS; fs.mkdirSync(dir, { recursive: true });
  if (VIDEO_SITES.test(u.hostname)) {
    const r = await run('yt-dlp', ['--no-playlist', '--no-progress', '-f', 'bv*+ba/b', '--merge-output-format', 'mp4', '-o', path.join(dir, '%(title).80s [%(id)s].%(ext)s'), '--print', 'after_move:filepath', u.href], { timeout: 15 * 60_000 });
    const file = r.out.trim().split('\n').filter(Boolean).pop();
    if (r.ok && file && fs.existsSync(file)) return `Downloaded to ${file}`;
    if (!/youtu/.test(u.hostname) && /no video|unsupported url|no media/i.test(r.err)) return 'There is no video at that address. If they want the page itself, use save_to_library instead.';
    throw new Error(`The download failed: ${r.err.trim().split('\n').pop().slice(0, 300)}`);
  }
  const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok) throw new Error(`The site answered ${res.status}.`);
  const type = res.headers.get('content-type') || '';
  if (/text\/html/i.test(type)) return 'That address is a web page, not a file. To keep the page, use save_to_library with its text and address.';
  const cd = res.headers.get('content-disposition') || '';
  const name = decodeURIComponent((cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1] || path.basename(u.pathname) || 'download');
  const file = uniquePath(dir, name);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return `Downloaded to ${file}`;
}

const str = (d) => ({ type: 'string', description: d });
export const TOOLS = [
  { name: 'look_here', description: "Read what the user is working on right now: the app and window they were last in before talking to you (never Brok itself), their selected text, the web address, and the full content. For a Claude Code session in a terminal or editor it returns that session's whole history (what they asked, what Claude did, where it stands); for a web page or other app, the text in the window; otherwise a screenshot. Use whenever they say this, here, what I'm looking at, or ask you to summarise, explain, remember, save or download what is in front of them.",
    inputSchema: { type: 'object', properties: { screenshot: { type: 'boolean', description: 'Also include a screenshot (for images, video or layout)' } } },
    run: (a, x) => lookHere({ screenshot: !!x.screenshot }) },
  { name: 'save_to_library', description: "Keep something the user wants saved (an article, a post, a snippet, an idea, what is on their screen) in the shared library, so any Bot can find it later. Include the useful text and the address. For a lasting fact about the user themselves, use remember instead.",
    inputSchema: { type: 'object', required: ['title'], properties: { title: str('Short title'), text: str('The content worth keeping'), url: str('Where it came from'), app: str('App it came from'), note: str('One or two lines on what it is and why it was saved'), tags: { type: 'array', items: { type: 'string' } }, screenshot: { type: 'boolean', description: 'Also keep a screenshot' } } },
    run: (a, x) => saveToLibrary({ ...x, tags: Array.isArray(x.tags) ? x.tags : [] }) },
  { name: 'download', description: "Download a file, video or image to the user's computer. Videos from X, YouTube, Instagram, TikTok, Reddit and similar are fetched in the best quality. Goes to Downloads by default, or the shared library.",
    inputSchema: { type: 'object', required: ['url'], properties: { url: str('Address of the file, post or video'), to: { type: 'string', enum: ['downloads', 'library'] } } },
    run: (a, x) => download(x) },
];
