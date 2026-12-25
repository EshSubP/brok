import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as T from '../transcript.mjs';
import { route } from '../webapp.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
// A window on the event stream. full: the socket takes no more until drain() is called.
function window() {
  const req = new EventEmitter(), res = new EventEmitter(), events = [];
  req.url = '/brok/app/events';
  Object.assign(res, { full: false, writableLength: 0, writeHead() {}, destroy() { res.destroyed = true; },
    write(s) { const [, ev, data] = /^event: (.*)\ndata: (.*)\n\n$/s.exec(s); events.push([ev, JSON.parse(data)]); return !res.full; },
    drain() { res.full = false; res.emit('drain'); } });
  route(req, res, '/brok/app/events', {}, false);
  return { events, res, rows: () => events.filter(e => e[0] === 'rows').flatMap(e => e[1].rows), close: () => req.emit('close') };
}
let n = 0;
const chat = () => `events-${++n}`;
const stream = (id, words) => { const r = T.append(id, { kind: 'message', role: 'assistant', content: '', isStreaming: true }); for (const w of words) T.update(id, r, { content: r.body.content + w }); return r; };

test('a row that changes many times in a moment is sent once, as it last stood', async t => {
  const w = window(), id = chat(); t.after(w.close);
  const r = stream(id, Array(500).fill('word '));
  await wait(80);
  assert.equal(w.rows().length, 1);
  assert.equal(w.rows()[0].b.content, r.body.content);
  assert.equal(w.rows()[0].u, r.updatedSeq);
});

test('rows still owed go out before any other event', async t => {
  const w = window(), id = chat(); t.after(w.close);
  const r = stream(id, ['a', 'b']);
  T.setLive(id, false);
  const at = w.events.findIndex(e => e[0] === 'live');
  assert.ok(at > 0);
  assert.equal(w.events[at - 1][0], 'rows');
  assert.equal(w.events[at - 1][1].rows[0].b.content, r.body.content);
});

test('a window that stops reading is sent nothing more until it drains, then only the latest copy', async t => {
  const w = window(), id = chat(); t.after(w.close);
  const r = stream(id, ['first ']);
  await wait(80);
  w.res.full = true; T.update(id, r, { content: r.body.content + 'x' });
  await wait(80);
  const before = w.rows().length;
  for (let i = 0; i < 300; i++) T.update(id, r, { content: r.body.content + 'y' });
  await wait(120);
  assert.equal(w.rows().length, before);
  w.res.drain(); await wait(80);
  assert.equal(w.rows().length, before + 1);
  assert.equal(w.rows().at(-1).b.content, r.body.content);
});

test('a closed window stops hearing changes', async t => {
  const w = window(), id = chat(); t.after(w.close);
  w.close();
  stream(id, ['a']); await wait(80);
  assert.equal(w.rows().length, 0);
});
