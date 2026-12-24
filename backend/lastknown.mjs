// Answers at once with what was last seen, and looks again behind the answer once that is old.
// Only something never seen is waited for. What was seen is kept in a file, so a restart does not forget it.
//   lastKnown({ look(id) -> value, freshMs, file }) -> { get(id) -> { value, checking }, settled() }
import fs from 'node:fs';
import path from 'node:path';

export function lastKnown({ look, freshMs, file }) {
  const seen = new Map(), looking = new Map();
  try { for (const [id, s] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) if (s && typeof s.at === 'number') seen.set(id, s); } catch {}
  const keep = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(Object.fromEntries(seen))); } catch {} };
  function again(id) {
    if (!looking.has(id)) looking.set(id, Promise.resolve().then(() => look(id)).then(value => { seen.set(id, { at: Date.now(), value }); keep(); }, () => {}).finally(() => looking.delete(id)));
    return looking.get(id);
  }
  async function get(id) {
    const had = seen.get(id);
    if (!had) await again(id); else if (Date.now() - had.at > freshMs) again(id);
    return { value: seen.get(id)?.value ?? null, checking: looking.has(id) };
  }
  return { get, settled: () => Promise.all(looking.values()) };
}
