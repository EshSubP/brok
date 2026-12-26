// JSON-RPC over a child process's stdio, one message per line. The agent CLIs Brok drives all speak it.
// requests: what the other side may ask of us, by method. events: its notifications, by method.
export const CLOSED = 'closed';

export function connect(child, { requests = {}, events = {} } = {}) {
  let next = 1, buf = '';
  const waiting = new Map();
  const send = msg => { try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n'); } catch {} };
  const answer = (id, fn, params) => Promise.resolve().then(() => fn(params))
    .then(result => send({ id, result }), () => send({ id, error: { code: -32603, message: 'Brok could not answer.' } }));
  function onLine(line) {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.id !== undefined && m.method) return requests[m.method] ? answer(m.id, requests[m.method], m.params || {}) : send({ id: m.id, error: { code: -32601, message: 'Brok does not handle this request.' } });
    if (m.id !== undefined) {
      const w = waiting.get(m.id); waiting.delete(m.id);
      if (w) m.error ? w.rej(new Error(m.error.data?.message || m.error.message || 'refused')) : w.res(m.result ?? {});
      return;
    }
    events[m.method]?.(m.params || {});
  }
  child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) onLine(line); } });
  // A CLI that has quit can no longer be written to (EPIPE). Its close, which follows, fails whatever was waiting.
  child.stdin.on('error', () => {});
  child.on('close', () => { for (const w of waiting.values()) w.rej(new Error(CLOSED)); waiting.clear(); });
  return {
    ask: (method, params) => new Promise((res, rej) => { const id = next++; waiting.set(id, { res, rej }); send({ id, method, params }); }),
    tell: (method, params) => send({ method, ...(params === undefined ? {} : { params }) }),
  };
}
