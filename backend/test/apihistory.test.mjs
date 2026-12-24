import test from 'node:test';
import assert from 'node:assert/strict';
import * as AH from '../apihistory.mjs';
import { heal } from '../apiagent.mjs';

const long = (n, c = 'x') => c.repeat(n);
// One step in Anthropic's shape: the model calls a tool, the result comes back.
const claudeStep = (id, result, input = { command: 'ls' }) => [
  { role: 'assistant', content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id, name: 'Bash', input }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result, is_error: false }] }];
// The same step in the OpenAI chat shape.
const openStep = (id, result, args = { command: 'ls' }) => [
  { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'Bash', arguments: JSON.stringify(args) } }] },
  { role: 'tool', tool_call_id: id, content: result }];
const chat = (step, n, each = 30_000) => [{ role: 'user', content: 'Please tidy the project.' }, ...Array.from({ length: n }, (_, i) => step('t' + i, long(each))).flat(), { role: 'assistant', content: [{ type: 'text', text: 'All done.' }] }];
const plain = v => JSON.parse(JSON.stringify(v));

test('a history within its budget is left alone', () => {
  const h = chat(claudeStep, 5), was = plain(h);
  assert.equal(AH.trim(h), 0);
  assert.deepEqual(h, was);
});

test('size counts text, results, what steps were called with, and pictures', () => {
  assert.equal(AH.size([{ role: 'user', content: 'abcde' }]), 5);
  assert.equal(AH.size([{ role: 'user', content: [{ type: 'text', text: 'abc' }, { type: 'tool_result', tool_use_id: 'a', content: 'defg' }] }]), 7);
  assert.equal(AH.size([{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'ab' }, { type: 'image', source: {} }] }] }]), 6002);
  assert.equal(AH.size(openStep('a', 'result')), JSON.stringify({ command: 'ls' }).length + 6);
  assert.equal(AH.size([{ role: 'assistant', content: null }]), 0);
});

for (const [name, step] of [['Anthropic', claudeStep], ['OpenAI', openStep]]) {
  test(`${name}: old results are stubbed, oldest first, until the history fits`, () => {
    const h = chat(step, 20), went = AH.trim(h);
    assert.ok(went > 0);
    assert.ok(AH.size(h) <= AH.LIMIT_CHARS * 0.6 + 30_000, 'down to the share that is kept');
    const results = h.filter(m => m.role === 'tool' || (Array.isArray(m.content) && m.content.some(b => b.type === 'tool_result'))).map(m => m.role === 'tool' ? m.content : m.content[0].content);
    const stubbed = results.map(r => r.startsWith('[Brok trimmed'));
    assert.equal(stubbed[0], true); assert.equal(stubbed.at(-1), false);
    assert.equal(stubbed.join().includes('false,true'), false, 'a stubbed result never comes after a whole one');
    assert.match(results[0], /it was 30,000 characters long/);
    assert.equal(h[0].content, 'Please tidy the project.'); assert.equal(h.length, 42, 'no message is dropped');
  });

  test(`${name}: the newest messages stay whole even when they alone are over the budget`, () => {
    const h = chat(step, 20), was = plain(h.slice(-12));
    AH.trim(h, 10_000);
    assert.deepEqual(h.slice(-12), was);
    assert.ok(h.slice(0, -12).every(m => AH.size([m]) < 500));
  });

  test(`${name}: every call still has its result after a trim`, () => {
    const h = chat(step, 20); AH.trim(h);
    assert.deepEqual(heal(plain(h)), plain(h), 'nothing for the repair to do');
  });

  test(`${name}: trimming again changes nothing`, () => {
    const h = chat(step, 20); AH.trim(h);
    const once = plain(h);
    assert.equal(AH.trim(h), 0); assert.deepEqual(h, once);
  });

  test(`${name}: long text a step was called with is stubbed too, and stays readable`, () => {
    const h = [{ role: 'user', content: 'Write it.' }, ...Array.from({ length: 20 }, (_, i) => step('w' + i, 'Wrote the file.', { file_path: `/tmp/${i}.txt`, content: long(30_000), mode: 420 })).flat()];
    AH.trim(h);
    const first = h[1], input = first.tool_calls ? JSON.parse(first.tool_calls[0].function.arguments) : first.content[1].input;
    assert.equal(input.file_path, '/tmp/0.txt'); assert.equal(input.mode, 420); assert.match(input.content, /^\[Brok trimmed/);
  });
}

test('a result that holds a picture loses it with the text', () => {
  const h = chat((id, r) => claudeStep(id, [{ type: 'text', text: r }, { type: 'image', source: { type: 'base64', data: 'AAAA' } }]), 20);
  AH.trim(h);
  assert.equal(typeof h[2].content[0].content, 'string');
});

test('arguments that are not JSON are left as they are', () => {
  const h = chat(openStep, 20); h[1].tool_calls[0].function.arguments = long(1000, '{');
  AH.trim(h);
  assert.equal(h[1].tool_calls[0].function.arguments, long(1000, '{'));
});

test('a provider saying the history is too long is recognised', () => {
  for (const m of ['Anthropic 400: prompt is too long: 250000 tokens > 200000 maximum', "OpenAI 400: This model's maximum context length is 128000 tokens", 'Groq 413: Request too large', 'Ollama 400: exceeds the context window', 'too many tokens'])
    assert.equal(AH.tooLong(new Error(m)), true, m);
  for (const m of ['Anthropic 401: invalid x-api-key', 'OpenAI 429: rate limit', 'fetch failed', 'Port 4130 refused']) assert.equal(AH.tooLong(new Error(m)), false, m);
  assert.equal(AH.tooLong(undefined), false);
});

test('a step the model finds too long is tried again on a shorter history', async () => {
  const h = chat(claudeStep, 10), sizes = [];
  const said = await AH.fitted(h, async () => { sizes.push(AH.size(h)); if (AH.size(h) > 100_000) throw new Error('Ollama 400: exceeds the context window'); return 'ok'; });
  assert.equal(said, 'ok');
  assert.ok(sizes.length > 1 && sizes.at(-1) <= 100_000 && sizes[0] > sizes.at(-1), String(sizes));  assert.equal(h.at(-2).content[0].content.length, 30_000, 'the last result is still whole');
});

test('it gives up when nothing more can be trimmed, and on any other error at once', async () => {
  const h = chat(claudeStep, 3); let calls = 0;
  await assert.rejects(AH.fitted(h, async () => { calls++; throw new Error('prompt is too long'); }), /too long/);
  assert.ok(calls <= 4, `tried ${calls} times`);
  calls = 0;
  await assert.rejects(AH.fitted(chat(claudeStep, 20), async () => { calls++; throw new Error('Anthropic 401: invalid x-api-key'); }), /401/);
  assert.equal(calls, 1);
});
