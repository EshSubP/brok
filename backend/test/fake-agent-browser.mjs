// Stands in for agent-browser's MCP server in tests: it lists three tools, and a call answers with the arguments it
// was given, as text and again as structuredContent, the way the real one does.
import readline from 'node:readline';
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
const tool = (name, properties, required = []) => ({ name, description: name, inputSchema: { type: 'object', properties, required } });
readline.createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } } });
  else if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: { tools: [
    tool('agent_browser_open', { url: { type: 'string' }, session: { type: 'string' }, headed: { type: 'boolean' } }, ['url', 'session']),
    tool('agent_browser_snapshot', { session: { type: 'string' }, depth: { type: 'integer' } }),
    tool('agent_browser_flow_run', { name: { type: 'string' } }),
  ] } });
  else if (m.method === 'tools/call') send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: `${m.params.name} ${JSON.stringify(m.params.arguments)}` }], structuredContent: { response: { tool: m.params.name, big: 'x'.repeat(500) } } } });
  else if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} });
});
