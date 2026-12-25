// What the API-key path sends a model is the thread's whole history, and old tool results are most of its weight.
// When the history outgrows its budget, the oldest results, and the long text old steps were called with, are swapped
// for a short stub. Only what the model is sent changes: the chat the user reads is the transcript, which keeps every
// step. Works on both shapes of history: Anthropic's content blocks and the OpenAI chat format.
export const LIMIT_CHARS = Number(process.env.BROK_API_HISTORY_CHARS || 400_000);   // about 100,000 tokens
const KEEP_SHARE = 0.6;       // a trim goes down to this share of the limit, so the next step does not trim again
const KEEP_MESSAGES = 12;     // the newest messages stay whole whatever their size
const KEEP_AT_LEAST = 2;      // even when the model has said it cannot read the history: its last step and the result
const SMALL = 400;            // nothing shorter is worth a stub
const PICTURE = 6000;         // a picture weighs about as much as this many characters
const STEPS_RETRIED = 3;

const stub = n => `[Brok trimmed this to save room: it was ${n.toLocaleString('en')} characters long. Run the step again if you need it.]`;
const sizeOf = v => typeof v === 'string' ? v.length : v == null ? 0 : Array.isArray(v) ? v.reduce((n, b) => n + blockSize(b), 0) : JSON.stringify(v).length;
const blockSize = b => typeof b === 'string' ? b.length : !b ? 0 : b.type === 'text' ? sizeOf(b.text) : b.type === 'tool_result' ? sizeOf(b.content)
  : b.type === 'tool_use' ? sizeOf(b.input) : b.type === 'image' || b.type === 'image_url' ? PICTURE : JSON.stringify(b).length;
const messageSize = m => sizeOf(m.content) + (m.tool_calls ?? []).reduce((n, t) => n + sizeOf(t.function?.arguments), 0);
export const size = history => history.reduce((n, m) => n + messageSize(m), 0);

// The text a step was called with, long values swapped for stubs. It stays an object of the same shape.
const shorter = input => input && typeof input === 'object' && !Array.isArray(input)
  ? Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === 'string' && v.length > SMALL ? stub(v.length) : v])) : input;
const parsed = text => { try { return JSON.parse(text); } catch { return null; } };

// Every part of a message that can be trimmed, as a function that trims it.
function* parts(m) {
  if (m.role === 'tool') yield () => { m.content = stub(sizeOf(m.content)); };
  for (const t of m.tool_calls ?? []) if (t.function) yield () => { const args = parsed(t.function.arguments); if (args) t.function.arguments = JSON.stringify(shorter(args)); };
  for (const b of Array.isArray(m.content) ? m.content : []) {
    if (b?.type === 'tool_result') yield () => { b.content = stub(sizeOf(b.content)); };
    if (b?.type === 'tool_use') yield () => { b.input = shorter(b.input); };
  }
}

// Trim the oldest steps until the history fits, leaving the newest messages whole. Returns how many characters went.
export function trim(history, limit = LIMIT_CHARS, keep = KEEP_MESSAGES) {
  const before = size(history); let total = before;
  if (total <= limit) return 0;
  for (const m of history.slice(0, Math.max(0, history.length - keep))) {
    if (total <= limit * KEEP_SHARE) break;
    const was = messageSize(m);
    if (was <= SMALL) continue;
    for (const cut of parts(m)) cut();
    total -= Math.max(0, was - messageSize(m));
  }
  return before - total;
}

// A provider's way of saying the history is more than the model can read.
export const tooLong = e => /prompt is too long|context.{0,20}(length|window|limit)|too many tokens|maximum context|\b413\b/i.test(e?.message ?? '');

// Run one step for the model. A history that turns out too long for it is trimmed harder and the step tried again:
// the budget above is a guess, and a small model reads far less. Each try halves the size aimed for and the number
// of newest messages left whole.
export async function fitted(history, step) {
  for (let tries = 0; ; tries++) {
    trim(history);
    try { return await step(); }
    catch (e) { if (tries >= STEPS_RETRIED || !tooLong(e) || !trim(history, size(history) / 2, Math.max(KEEP_AT_LEAST, KEEP_MESSAGES >> (tries + 1)))) throw e; }
  }
}
