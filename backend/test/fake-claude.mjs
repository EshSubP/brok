// A stand-in for the claude CLI, for tests. It speaks the stream-json protocol the engine uses: it answers each message
// with "echo: <last line of the message>" and writes one JSON line per start to FAKE_CLAUDE_LOG, so a test can see which
// session a turn resumed and which tools address it was given. Words in a message steer it: "slow" waits before answering, "big" reports a long context, and
// the hand-over prompt gets a hand-over note. FAKE_CLAUDE_GONE names a file of session ids it has lost: resuming one
// fails as the real CLI does. FAKE_CLAUDE_HEARD names a file that gets every message it is sent.
import fs from 'node:fs';
import readline from 'node:readline';

const args = process.argv.slice(2), at = args.indexOf('--resume'), resumed = at >= 0 ? args[at + 1] : '';
const session = resumed || `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const out = o => process.stdout.write(JSON.stringify(o) + '\n');
if (process.env.FAKE_CLAUDE_LOG) fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ session, resumed: !!resumed, system: args[args.indexOf('--append-system-prompt') + 1], mcp: args.includes('--mcp-config') ? args[args.indexOf('--mcp-config') + 1] : '' }) + '\n');
const lost = process.env.FAKE_CLAUDE_GONE && fs.existsSync(process.env.FAKE_CLAUDE_GONE) ? fs.readFileSync(process.env.FAKE_CLAUDE_GONE, 'utf8').split('\n') : [];
if (resumed && lost.includes(resumed)) { process.stderr.write(`No conversation found with session ID: ${resumed}\n`); process.exit(1); }
out({ type: 'system', subtype: 'init', session_id: session, model: 'fake-model' });

let busy = Promise.resolve(), open = true;
const answer = async text => {
  await new Promise(r => setTimeout(r, /\bslow\b/.test(text) ? 1200 : 20));
  const reply = text.includes('[Brok handover]') ? `<handover>${'I keep notes short and check my work. '.repeat(12)}</handover>` : `echo: ${text.trim().split('\n').at(-1)}`;
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: reply } } });
  out({ type: 'stream_event', event: { type: 'content_block_stop' } });
  const usage = { input_tokens: /\bbig\b/.test(text) ? 500_000 : 100, output_tokens: 10 };
  out({ type: 'assistant', message: { content: [{ type: 'text', text: reply }], usage } });
  out({ type: 'result', subtype: 'success', is_error: false, result: reply, usage, total_cost_usd: 0 });
};
readline.createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line);
  if (process.env.FAKE_CLAUDE_HEARD) fs.appendFileSync(process.env.FAKE_CLAUDE_HEARD, JSON.stringify({ session, text: String(msg.message.content) }) + '\n');
  out({ type: 'user', isReplay: true, message: msg.message });
  busy = busy.then(() => answer(String(msg.message.content)));
}).on('close', () => { open = false; busy.then(() => process.exit(0)); });
process.on('SIGINT', () => process.exit(130));
