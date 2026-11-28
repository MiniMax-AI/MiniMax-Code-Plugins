#!/usr/bin/env node
// Minimal mock upstream MCP server used by the package self-test.
// It speaks the same stdio JSON-RPC protocol as the real upstreams and
// exposes two tools so the multiplexer can be exercised without any
// network access or credential.

const input = require('node:readline').createInterface({ input: process.stdin, crlfDelay: Infinity });

input.on('line', (line) => {
  const text = line.trim();
  if (!text) return;
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    return;
  }
  if (message.id === undefined) return;

  if (message.method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id: message.id,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'mock-upstream', version: '1.0.0' },
      },
    });
    return;
  }
  if (message.method === 'tools/list') {
    send({
      jsonrpc: '2.0',
      id: message.id,
      result: {
        tools: [
          {
            name: 'mock_echo',
            description: 'Echo the given text.',
            inputSchema: {
              type: 'object',
              properties: { text: { type: 'string' } },
              required: ['text'],
            },
          },
          {
            name: 'mock_ping',
            description: 'Return pong.',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      },
    });
    return;
  }
  if (message.method === 'tools/call') {
    const args = message.params?.arguments ?? {};
    if (message.params?.name === 'mock_echo') {
      send({
        jsonrpc: '2.0',
        id: message.id,
        result: { content: [{ type: 'text', text: `echo:${args.text ?? ''}` }] },
      });
      return;
    }
    send({
      jsonrpc: '2.0',
      id: message.id,
      result: { content: [{ type: 'text', text: 'pong' }] },
    });
    return;
  }
  send({
    jsonrpc: '2.0',
    id: message.id,
    error: { code: -32601, message: `Method not found: ${String(message.method)}` },
  });
});

function send(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}
