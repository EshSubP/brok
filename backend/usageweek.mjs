import { db, now } from './store.mjs';
import * as AC from './accounts.mjs';

const HOUR = 3600_000, WEEK = 7 * 24 * HOUR, STEP = 2 * HOUR;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseReset(text, from = now()) {
  const m = /(?:([a-z]{3})[a-z]*\s+(\d{1,2})(?:,)?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(String(text || ''));
  if (!m) return 0;
  const [, mon, day, hour, min, half] = m, d = new Date(from);
  if (mon) { const i = MONTHS.indexOf(mon.toLowerCase()); if (i < 0) return 0; d.setMonth(i, Number(day)); }
  d.setHours(Number(hour) % 12 + (half.toLowerCase() === 'pm' ? 12 : 0), Number(min || 0), 0, 0);
  if (d.getTime() < from - HOUR) mon ? d.setFullYear(d.getFullYear() + 1) : d.setDate(d.getDate() + 1);
  return d.getTime();
}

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
