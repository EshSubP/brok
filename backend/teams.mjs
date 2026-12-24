import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { db, save, now } from './store.mjs';
import * as SK from './skills.mjs';
import * as CM from './claudemodels.mjs';
import * as R from './routines.mjs';

const OUT = path.join(os.homedir(), 'Brok/teams');
const COLOURS = ['blue', 'green', 'orange', 'red', 'purple', 'pink'];
const COLOUR_MAP = { yellow: 'orange', amber: 'orange', cyan: 'blue', teal: 'green', chrome: 'blue', gray: 'blue', grey: 'blue', indigo: 'purple', violet: 'purple', lime: 'green', magenta: 'pink', rose: 'pink' };
const colour = c => COLOURS.includes(c) ? c : COLOUR_MAP[c] || COLOURS[Math.floor(Math.random() * COLOURS.length)];
const slug = s => String(s || 'team').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'team';
let create = null, createRoom = null;
export const wire = (c, r) => { create = c; createRoom = r; };

function toCron(s) {
  if (!s) return null;
  if (typeof s === 'string') return s;
  const time = String(s.time || s.at || '09:00').match(/(\d{1,2}):(\d{2})/) || [, '9', '0'];
  const [hh, mm] = [Number(time[1]), Number(time[2])];
  const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const days = (s.days || s.weekdays || []).map(d => typeof d === 'number' ? d : DAYS[String(d).slice(0, 3).toLowerCase()]).filter(d => d !== undefined);
  switch (s.type) {
    case 'cron': return s.expression || s.cron || null;
    case 'interval': { const n = Math.max(5, Number(s.everyMinutes) || 60); return n < 60 ? `*/${n} * * * *` : n % 60 === 0 && n < 1440 ? `0 */${n / 60} * * *` : `${mm} ${hh} * * *`; }
    case 'once': { const t = new Date(s.at || s.date || s.when); return Number.isFinite(t.getTime()) ? `@once ${new Date(t - t.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)}` : null; }
    case 'weekly': case 'weekdays': case 'days': return `${mm} ${hh} * * ${days.length ? days.join(',') : '1-5'}`;
    case 'daily': return `${mm} ${hh} * * ${days.length ? days.join(',') : '*'}`;
    default: return s.expression || null;
  }
}

async function getText(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'brok-team-import' } });
  if (!r.ok) throw new Error(`Could not download ${url} (${r.status})`);
  return r.text();
}
function ghParts(u) {
  const m = u.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/([^/]+)\/?(.*))?$/);
  return m ? { owner: m[1], repo: m[2].replace(/\.git$/, ''), ref: m[3] || 'HEAD', dir: (m[4] || '').replace(/\/(team|bot)\.md$/, '').replace(/\/$/, '') } : null;
}
async function load(source) {
  const src = String(source || '').trim();
  if (!src) throw new Error('Give a link, a folder or the Markdown text');
  if (src.startsWith('---')) return { text: src, skill: async () => null };
  if (/^https?:\/\//.test(src)) {
    const gh = ghParts(src);
    if (gh) {
      const raw = f => `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${gh.ref}/${gh.dir ? gh.dir + '/' : ''}${f}`;
      const pkg = gh.dir.match(/(?:^|\/)teams\/([^/]+)$/);
      const text = await getText(raw('team.md')).catch(() => getText(raw('bot.md'))).catch(e => pkg ? getText(`https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${gh.ref}/${gh.dir.replace(/teams\/[^/]+$/, '')}packages/${pkg[1]}.md`) : Promise.reject(e));
      return { text, skill: n => getText(raw(`skills/${n}/SKILL.md`)).catch(() => null) };
    }
    return { text: await getText(src), skill: async () => null };
  }
  const p = src.replace(/^~/, os.homedir());
  const st = fs.statSync(p);
  const dir = st.isDirectory() ? p : path.dirname(p);
  const file = st.isDirectory() ? ['team.md', 'bot.md'].map(f => path.join(p, f)).find(f => fs.existsSync(f)) : p;
  if (!file) throw new Error('That folder has no team.md or bot.md');
  return { text: fs.readFileSync(file, 'utf8'), skill: async n => { const f = path.join(dir, 'skills', n, 'SKILL.md'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; } };
}
function frontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error('This is not a team file (no frontmatter)');
  return { meta: YAML.parse(m[1]) || {}, body: m[2] };
}
const skillParts = raw => { const m = String(raw).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/); const meta = m ? YAML.parse(m[1]) || {} : {}; return { description: meta.description || '', content: (m ? m[2] : raw).trim() }; };

export async function preview(source) {
  const { text, skill: fileSkill } = await load(source);
  const { meta } = frontmatter(text);
  const books = Object.fromEntries((meta.playbooks || []).filter(b => b?.key).map(b => [b.key, b]));
  const skill = async n => books[n] ? `---\ndescription: ${JSON.stringify(books[n].summary || books[n].name || n)}\n---\n\n# ${books[n].name || n}\n\n${books[n].triggers?.length ? `Use when: ${books[n].triggers.join(', ')}.\n\n` : ''}${books[n].instructions || books[n].steps || ''}` : fileSkill(n);
  const leader = meta.team?.leader;
  const agents = (meta.agents || []).filter(a => a?.name);
  const plan = {
    name: meta.name || meta.team?.name || 'Team', tagline: meta.tagline || '',
    bots: agents.map(a => {
      const soul = a.soul || a.instructions || a.prompt || '';
      const taken = n => Object.values(db.agents).some(b => b.name.toLowerCase() === n.toLowerCase());
      let name = String(a.name).slice(0, 36), k = 2; const base = name;
      while (taken(name)) name = `${base} ${k++}`;
      const asLead = a.key === leader && !soul.trim();
      return { key: a.key || slug(a.name), name, renamed: name !== base ? base : '', purpose: String(a.title || a.description || '').slice(0, 120), instructions: String(soul || a.description || '').slice(0, 8000),
        colour: colour(a.appearance?.color), model: CM.familyOf(a.model) || undefined, skills: [...new Set([...(a.skills || []), ...(a.playbooks || [])])],
        skip: asLead ? 'Brok leads this team' : '' };
    }),
    rooms: (meta.rooms || []).map(r => ({ name: r.name, description: r.bulletin || r.description || '', members: r.members || [] })),
    routines: (meta.routines || []).map(r => ({ name: r.name, agent: r.agent || r.bot || r.owner, prompt: r.prompt || r.instructions || '', schedule: toCron(r.schedule) || '0 9 * * 1-5' })),
    apps: meta.requirements?.apps || [],
  };
  return { plan, skill };
}

export async function install(source) {
  const { plan, skill } = await preview(source);
  const byKey = {}, made = [];
  const main = db.settings.mainAgentId;
  for (const b of plan.bots) {
    if (b.skip) { byKey[b.key] = main; continue; }
    const a = create({ name: b.name, purpose: b.purpose, title: b.purpose, description: b.instructions, avatarColor: b.colour, avatarShape: ['pebble', 'cloud', 'teardrop'][made.length % 3], origin: 'import' });
    a.privateLogins = true;
    if (b.model) a.model = b.model;
    byKey[b.key] = a.id; made.push(a.name);
    for (const n of b.skills) { const raw = await skill(n); if (raw) { const s = skillParts(raw); SK.save(a.id, { name: n, description: s.description, content: s.content }); } }
  }
  const rooms = [];
  for (const r of plan.rooms) {
    const ids = r.members.map(k => byKey[k]).filter(Boolean);
    if (ids.length) { createRoom({ name: r.name, description: r.description, memberAgentIds: ids }); rooms.push(r.name); }
  }
  const routines = [];
  for (const r of plan.routines) {
    const id = byKey[r.agent]; if (!id || !r.prompt) continue;
    try { const rt = R.create(id, { name: r.name, prompt: r.prompt, schedule: r.schedule }); R.update(rt.id, { isEnabled: false }); routines.push(r.name); } catch {}
  }
  save();
  return { team: plan.name, bots: made, skipped: plan.bots.filter(b => b.skip).map(b => `${b.name} (${b.skip})`), rooms, routines, apps: plan.apps };
}

export function exportTeam({ name, bots } = {}) {
  const main = db.settings.mainAgentId;
  const pick = (bots?.length ? bots : Object.keys(db.agents)).map(q => db.agents[q] || Object.values(db.agents).find(a => a.name.toLowerCase() === String(q).toLowerCase())).filter(a => a && a.kind !== 2);
  if (!pick.length) throw new Error('No Bots to share');
  const keyOf = new Map(pick.map(a => [a.id, slug(a.name)]));
  const teamName = name || 'My Brok team', folder = path.join(OUT, slug(teamName));
  fs.rmSync(folder, { recursive: true, force: true }); fs.mkdirSync(folder, { recursive: true });
  const agents = pick.map(a => {
    const skills = SK.list(a.id);
    for (const s of skills) { const d = path.join(folder, 'skills', s.id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${s.id}\ndescription: ${JSON.stringify(s.description)}\n---\n\n${s.body.trim()}\n`); }
    return { key: keyOf.get(a.id), name: a.name, title: a.purpose || a.title || '', description: a.purpose || '', soul: a.id === main ? 'You lead this team: hand work to the Bot whose job fits and report back to the person.' : a.description || '', ...(a.model ? { model: a.model } : {}), appearance: { color: a.avatarColor || 'blue' }, ...(skills.length ? { skills: skills.map(s => s.id) } : {}) };
  });
  const rooms = Object.values(db.agents).filter(r => r.kind === 2).map(r => ({ key: slug(r.name), name: r.name, ...(r.description ? { bulletin: r.description } : {}), members: (r.memberAgentIds || []).filter(id => keyOf.has(id)).map(id => keyOf.get(id)) })).filter(r => r.members.length);
  const routines = Object.values(db.routines).filter(r => keyOf.has(r.agentId)).map(r => ({ key: slug(r.name), name: r.name, agent: keyOf.get(r.agentId), prompt: r.prompt,
    schedule: /^@email/.test(r.schedule) ? '@email' : r.schedule, enabledAfterInstall: false }));
  const meta = { brokteam: 1, id: slug(teamName), release: '1.0.0', name: teamName, tagline: 'A team shared from Brok.', summary: 'Bots, skills, rooms and routines arrive as new copies; routines start paused and chats, memories and keys never travel.',
    category: 'Community', author: { name: 'Brok user' }, license: 'Unspecified', outcomes: ['Recreate this team without chat history or private settings.'], setupMinutes: 3,
    requirements: { apps: [], capabilities: [] }, team: { name: teamName, leader: keyOf.get(main) || agents[0].key }, agents, ...(rooms.length ? { rooms } : {}), ...(routines.length ? { routines } : {}) };
  const body = [`# ${teamName}`, '', 'A team shared from Brok.', '', '## Activation', '', 'Import this folder in Brok (ask Brok to import a team and give it the folder or its link), or give this file and its skills folder to any AI agent and ask it to work as these bots.', '',
    '## Team', '', ...agents.flatMap(a => [`### ${a.name}`, '', a.title || '', '', a.soul || '', '']), '## Chief of Staff', '', agents.find(a => a.key === meta.team.leader)?.name || '', '',
    '## Routines', '', ...(routines.length ? routines.map(r => `- ${r.name} (${r.agent}): ${r.schedule}`) : ['None.']), '', '## Completion rule', '', 'Nothing here holds chats, memory, keys or passwords. Routines arrive paused.', ''];
  const file = path.join(folder, 'team.md');
  fs.writeFileSync(file, `---\n${YAML.stringify(meta, { lineWidth: 0 })}---\n\n${body.join('\n')}`);
  return { folder, file, bots: agents.map(a => a.name), rooms: rooms.map(r => r.name), routines: routines.map(r => r.name), at: now() };
}
