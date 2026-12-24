// When a plan limit lifts, read from the words Claude uses for it: "resets 11:45pm", "resets Dec 29 at 5:30am".
const HOUR = 3600_000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseReset(text, from = Date.now()) {
  const m = /(?:([a-z]{3})[a-z]*\s+(\d{1,2})(?:,)?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(String(text || ''));
  if (!m) return 0;
  const [, mon, day, hour, min, half] = m, d = new Date(from);
  if (mon) { const i = MONTHS.indexOf(mon.toLowerCase()); if (i < 0) return 0; d.setMonth(i, Number(day)); }
  d.setHours(Number(hour) % 12 + (half.toLowerCase() === 'pm' ? 12 : 0), Number(min || 0), 0, 0);
  if (d.getTime() < from - HOUR) mon ? d.setFullYear(d.getFullYear() + 1) : d.setDate(d.getDate() + 1);
  return d.getTime();
}
