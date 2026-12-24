import { db, now } from './store.mjs';
import * as AC from './accounts.mjs';
import { parseReset } from './resets.mjs';

export { parseReset };

const HOUR = 3600_000, WEEK = 7 * 24 * HOUR, STEP = 2 * HOUR;
const find = (limits, re) => limits.find(l => re.test(l.label));
const about = l => l && { percent: l.percent, resetAt: parseReset(l.resets), resets: l.resets || '' };

export async function week() {
  const id = AC.planAccount(), { limits } = await AC.planOf(id);
  const weekly = about(find(limits, /week.*all/i) || find(limits, /week/i)), session = about(find(limits, /session/i));
  if (!weekly?.resetAt) return { weekly: weekly || null, session: session || null, bots: {} };
  const start = weekly.resetAt - WEEK, bots = {};
  for (const r of db.usage ?? []) {
    if (r.at < start || (r.account && r.account !== id) || (r.via && r.via !== 'plan')) continue;
    const i = Math.floor((r.at - start) / STEP), a = bots[r.agentId] ??= Array(WEEK / STEP).fill(0);
    if (i < a.length) a[i] = +(a[i] + r.costUsd).toFixed(4);
  }
  return { weekly, session, start, stepMs: STEP, bots };
}
