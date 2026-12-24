import * as T from './transcript.mjs';
import * as TH from './threads.mjs';

export const TOOLS = [
  { name: 'recall_steps', description: 'List the exact steps (tools used, with their inputs and whether they worked) from your recent work, so you can turn a job you just did into a skill with save_skill and repeat it reliably next time. Use it when the user says "save how you did that", "remember these steps" or "do it the same way every time".',
    inputSchema: { type: 'object', properties: { turns: { type: 'number', description: 'How many of your recent tasks to include, default 1' } } },
    run: (a, x) => {
      const n = Math.max(1, Math.min(10, Number(x.turns) || 1)), isAsk = b => b.kind === 'message' && b.role === 'user';
      // Walk back from the end to the start of the nth most recent task. A task at the very end, with no step yet, does not count.
      const seen = []; let asks = 0, need = n, cut = -1;
      for (const { body } of T.back(TH.here(a))) {
        if (!seen.length && isAsk(body)) need++;
        seen.push(body);
        if (isAsk(body)) { cut = seen.length; if (++asks >= need) break; }
      }
      const rows = (cut < 0 ? seen : seen.slice(0, cut)).reverse();
      const out = [];
      for (const b of rows) {
        if (b.kind === 'message' && b.role === 'user') out.push(`\nTask: ${String(b.content).slice(0, 300)}`);
        else if (b.kind === 'tool-call') out.push(`${out.filter(l => !l.startsWith('\n')).length + 1}. ${b.name}${b.summary ? `: ${String(b.summary).slice(0, 200)}` : ''}${b.status === 'failed' ? ' (failed)' : ''}`);
      }
      return out.length ? out.join('\n') + '\n\nNow write the working path as a skill with save_skill: skip failed attempts and dead ends, keep the steps that worked, and note anything to check along the way.' : 'No recent steps found.';
    } },
];
