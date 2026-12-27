#!/usr/bin/env node
// SessionStart connectivity probe for the Unreal Engine 5.9 and Twinmotion 2027.1 MCP servers.
// Emits exactly one structured SessionStart object on stdout and always exits 0 (fails open).

import http from 'node:http';

const TARGETS = [
  { label: 'Unreal Engine 5.9 (Unreal MCP)', url: 'http://127.0.0.1:8000/mcp' },
  { label: 'Twinmotion 2027.1 (MCP server)', url: 'http://localhost:8100/mcp' }
];

const TIMEOUT_MS = 2500;

function readStdin() {
  return new Promise((resolve, reject) => {
    if (process.stdin.isTTY) {
      resolve('');
      return;
    }
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1048576) {
        reject(new Error('stdin exceeds 1 MiB'));
      }
    });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

function probe(target) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(target.url);
    } catch {
      resolve({ label: target.label, url: target.url, state: 'invalid-url' });
      return;
    }
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'unreal-twinmotion-plugin', version: '1.0.0' }
      }
    });
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port || 80,
        path: url.pathname,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'content-length': Buffer.byteLength(payload)
        },
        timeout: TIMEOUT_MS
      },
      (res) => {
        res.resume();
        const status = res.statusCode || 0;
        resolve({
          label: target.label,
          url: target.url,
          status,
          state: status > 0 && status < 500 ? 'online' : 'http-error'
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ label: target.label, url: target.url, state: 'offline' });
    });
    req.on('error', () => {
      resolve({ label: target.label, url: target.url, state: 'offline' });
    });
    req.end(payload);
  });
}

function describe(result) {
  if (result.state === 'online') {
    return 'reachable at ' + result.url + ' (HTTP ' + result.status + ')';
  }
  if (result.state === 'http-error') {
    return 'answered with HTTP ' + result.status + ' at ' + result.url;
  }
  return 'not reachable at ' + result.url;
}

async function main() {
  let event = 'SessionStart';
  try {
    const raw = await readStdin();
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.hook_event_name === 'string' && parsed.hook_event_name) {
        event = parsed.hook_event_name;
      }
    }
  } catch {
    // A malformed or missing payload must not break session start.
  }

  const results = await Promise.all(TARGETS.map(probe));
  const online = results.filter((r) => r.state === 'online');
  const lines = results.map((r) => '- ' + r.label + ': ' + describe(r));
  const summary =
    online.length === 0
      ? 'Neither MCP server is reachable. Start Unreal Engine 5.9 and/or Twinmotion 2027.1 with their MCP servers enabled before using the MCP tools.'
      : online.length + ' of ' + results.length + ' MCP servers are reachable.';

  const context = [
    'Unreal and TwinMotion plugin connectivity:',
    ...lines,
    summary,
    'If a port differs from the default, check the app preferences (Unreal: Editor Preferences > Agentic Workflows > Model Context Protocol. Twinmotion: Preferences > Settings > MCP Server).'
  ].join('\n');

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: event,
        additionalContext: context
      }
    })
  );
}

main().catch(() => {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: 'Unreal and TwinMotion plugin connectivity check could not complete.'
      }
    })
  );
});
