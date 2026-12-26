import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const C = await import('../config.mjs');
const V = await import('../speechserver.mjs');
const { wav, SPEECH_RATE } = await import('../pcm.mjs');

const realFetch = globalThis.fetch;
// The server answers each address with `routes[path](init)`; anything else is not found.
function serve(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => { const path = new URL(url).pathname; calls.push({ path, body: init.body && JSON.parse(init.body) }); return routes[path]?.(init, calls) ?? new Response('{}', { status: 404 }); };
  return calls;
}
const read = async stream => { const parts = []; for await (const part of stream) parts.push(part); return Buffer.concat(parts); };
test.after(() => { globalThis.fetch = realFetch; });
C.set({ speechServerUrl: 'http://127.0.0.1:8004' });

test('an address with or without /v1 is the same server, and only this computer counts as local', () => {
  assert.equal(V.apiRoot('http://127.0.0.1:8004/'), 'http://127.0.0.1:8004/v1');
  assert.equal(V.apiRoot('http://127.0.0.1:8004/v1'), 'http://127.0.0.1:8004/v1');
  for (const here of ['http://localhost:8004', 'http://127.0.0.1', 'http://[::1]:8880/v1']) assert.equal(V.onThisComputer(here), true, here);
  for (const away of ['https://voices.example.com', 'http://127.0.0.1.example.com', 'http://192.168.1.4:8004', '']) assert.equal(V.onThisComputer(away), false, away);
});

test('voices are the server’s own, its models when it names none, and one default when it names neither', async () => {
  serve({ '/v1/audio/voices': () => Response.json({ voices: ['amy.wav', { filename: 'ben.wav', display_name: 'Ben' }, { id: '' }] }) });
  assert.deepEqual(await V.speaks.voices(), [{ accent: '', id: 'amy.wav', name: 'amy.wav' }, { accent: '', id: 'ben.wav', name: 'Ben' }]);
  serve({ '/v1/models': () => Response.json({ data: [{ id: 'kokoro' }] }) });
  assert.deepEqual((await V.speaks.voices()).map(v => v.id), ['kokoro']);
  serve({});
  assert.deepEqual((await V.speaks.voices()).map(v => v.id), ['default']);
});

test('a busy server is asked again, and its sound reaches the speaker at the speaker’s rate', async () => {
  const pcm = Buffer.alloc(1600 * 2, 1);
  const calls = serve({ '/v1/audio/speech': (init, all) => all.length < 2 ? new Response('busy', { status: 429, headers: { 'retry-after': '0' } }) : new Response(wav(pcm, 16000), { headers: { 'content-type': 'audio/x-wav' } }) });
  const out = await read(await V.speaks.stream('Hello there', 'someone-else’s-voice'));
  assert.equal(out.length / 2, 1600 * SPEECH_RATE / 16000);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body, { model: 'chatterbox-turbo', input: 'Hello there', voice: 'default', response_format: 'wav' });
  assert.equal(V.retryAfterDelayMs(new Response('', { headers: { 'retry-after': '2' } }), 0), 2000);
  assert.equal(V.retryAfterDelayMs(new Response(''), 5), 1000);
});

test('what goes wrong is said in words for the person', async () => {
  serve({ '/v1/audio/speech': () => Response.json({ detail: 'voice not found' }, { status: 400 }) });
  await assert.rejects(V.speaks.speak('hi'), /Speaking failed: voice not found/);
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(V.speaks.speak('hi'), /could not reach the speech server at http:\/\/127\.0\.0\.1:8004\. Check that it is running/);
  serve({ '/v1/audio/speech': () => new Response('ID3 not a wav', { headers: { 'content-type': 'audio/mpeg' } }) });
  assert.equal((await V.speaks.speak('hi')).mimeType, 'audio/mpeg');
  await assert.rejects(V.speaks.stream('hi'), /did not send a WAV/);
});
