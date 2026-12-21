// Skills = real Claude Code skills: <bot folder>/.claude/skills/<slug>/SKILL.md, loaded by Claude Code
// automatically (project setting source). Bots save them with the brok save_skill tool; the UI lists/edits them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from './transcript.mjs';
import * as P from './platform.mjs';

export const WORK = process.env.BROK_WORKDIR || path.join(P.DATA, 'bots');
const dir = agentId => path.join(WORK, agentId, '.claude/skills');
export const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'skill';

function parse(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {}; if (m) for (const l of m[1].split('\n')) { const i = l.indexOf(':'); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^["']|["']$/g, ''); }
  return { name: meta.name || path.basename(path.dirname(file)), description: meta.description || '', body: m ? m[2] : raw };
}
export function list(agentId) {
  const d = dir(agentId); if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(n => fs.existsSync(path.join(d, n, 'SKILL.md'))).map(n => ({ id: n, ...parse(path.join(d, n, 'SKILL.md')), mtime: fs.statSync(path.join(d, n, 'SKILL.md')).mtimeMs }));
}
export function save(agentId, { name, description, content }) {
  const s = slug(name); const d = path.join(dir(agentId), s); fs.mkdirSync(d, { recursive: true });
  const file = path.join(d, 'SKILL.md');
  if (fs.existsSync(file)) { const hist = path.join(d, '.history'); fs.mkdirSync(hist, { recursive: true }); fs.copyFileSync(file, path.join(hist, Date.now() + '.md')); }
  const desc = String(description || '').replace(/\n/g, ' ');
  fs.writeFileSync(file, `---\nname: ${s}\ndescription: ${desc}\n---\n\n${content}\n`);
  T.emitStateChanged(agentId, ['skills', 'botSkills']);
  return { name: s, description: desc, content, sourcePath: file };
}
export function remove(agentId, name) {
  fs.rmSync(path.join(dir(agentId), slug(name)), { recursive: true, force: true });
  T.emitStateChanged(agentId, ['skills', 'botSkills']);
}

const histDir = (agentId, id) => path.join(dir(agentId), slug(id), '.history');
export function fileOf(agentId, id) { return path.join(dir(agentId), slug(id), 'SKILL.md'); }
export function versions(agentId, id) {
  const h = histDir(agentId, id); if (!fs.existsSync(h)) return [];
  return fs.readdirSync(h).filter(n => /^\d+\.md$/.test(n)).map(n => Number(n.slice(0, -3))).sort((a, b) => b - a);
}
export function rollback(agentId, id) {
  const [at] = versions(agentId, id), file = fileOf(agentId, id);
  if (!at || !fs.existsSync(file)) throw new Error('There is no earlier version of this skill.');
  const h = histDir(agentId, id), old = path.join(h, at + '.md');
  const now = Math.max(Date.now(), at + 1);
  fs.copyFileSync(file, path.join(h, now + '.md'));
  fs.copyFileSync(old, file); fs.rmSync(old);
  T.emitStateChanged(agentId, ['skills', 'botSkills']);
  return { restored: at };
}
export function overview(agentId) {
  return list(agentId).map(s => ({ id: s.id, name: s.name, description: s.description, mtime: s.mtime, path: fileOf(agentId, s.id), earlier: versions(agentId, s.id)[0] || 0 }));
}
