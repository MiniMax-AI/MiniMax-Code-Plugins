// Self-test for the Homelab MCP Pack multiplexer.
//
// It starts the hub with a configuration that points at a local mock
// upstream, then drives it over the MCP stdio protocol and asserts on the
// aggregated tool list, the tool routing, and the status tool.
//
// The mock upstream lives in fixtures/ and not under test/, because the Node
// test runner treats every file under a test directory as a test file and
// would otherwise wait forever for the mock's stdin.
//
// Run it directly with: node test/selftest.test.mjs

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(HERE, '..');
const MOCK = path.join(PACKAGE_ROOT, 'fixtures', 'mock-upstream.cjs');

let workdir;
let hub;
let buffer = '';
let nextId = 1;
const waiters = new Map();

before(async () => {
  workdir = await mkdtemp(path.join(os.tmpdir(), 'homelab-mcp-pack-selftest-'));
  const configPath = path.join(workdir, 'config.json');
  await writeFile(
    configPath,
    `${JSON.stringify(
      {
        mcpServers: {
          mock: {
            type: 'stdio',
            command: process.execPath,
            args: [MOCK],
            description: 'Mock upstream for the self-test.',
          },
          disabled: { type: 'stdio', command: 'true', args: [], enabled: false },
          broken: { type: 'stdio', command: '/nonexistent/definitely-not-here', args: [] },
        },
      },
      null,
      2,
    )}\n`,
  );

  hub = spawn(process.execPath, [path.join(PACKAGE_ROOT, 'server.mjs')], {
    env: { ...process.env, HOMELAB_MCP_CONFIG: configPath },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  hub.stdout.setEncoding('utf8');
  hub.stdout.on('data', (chunk) => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      const waiter = waiters.get(message.id);
      if (waiter) {
        waiters.delete(message.id);
        waiter(message);
      }
    }
  });

  hub.stderr.resume();
});

after(async () => {
  if (hub) {
    hub.stdin.end();
    hub.kill();
  }
  if (workdir) await rm(workdir, { recursive: true, force: true });
});

function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiters.delete(id);
      reject(new Error(`${method} timed out`));
    }, 30000);
    waiters.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
    hub.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`);
  });
}

describe('homelab-mcp-pack multiplexer', () => {
  it('reports the protocol version and its own identity on initialize', async () => {
    const response = await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'selftest', version: '1.0.0' },
    });
    assert.equal(response.result.protocolVersion, '2025-06-18');
    assert.equal(response.result.serverInfo.name, 'homelab-mcp-pack');
    assert.ok(response.result.capabilities.tools);
  });

  it('aggregates the upstream tools under a namespaced name', async () => {
    const response = await request('tools/list');
    const names = response.result.tools.map((tool) => tool.name);
    assert.ok(names.includes('mock__mock_echo'), `expected mock__mock_echo in ${names.join(', ')}`);
    assert.ok(names.includes('mock__mock_ping'));
    assert.ok(names.includes('homelab_status'));
  });

  it('keeps the operator description and the upstream schema on each tool', async () => {
    const response = await request('tools/list');
    const echo = response.result.tools.find((tool) => tool.name === 'mock__mock_echo');
    assert.match(echo.description, /Mock upstream for the self-test/u);
    assert.equal(echo.inputSchema.properties.text.type, 'string');
  });

  it('routes a tool call to the owning upstream', async () => {
    const response = await request('tools/call', {
      name: 'mock__mock_echo',
      arguments: { text: 'hello' },
    });
    assert.equal(response.result.content[0].text, 'echo:hello');
  });

  it('returns a readable error for an unknown tool instead of crashing', async () => {
    const response = await request('tools/call', { name: 'mock__does_not_exist', arguments: {} });
    assert.equal(response.result.isError, true);
    assert.match(response.result.content[0].text, /Unknown tool/u);
  });

  it('reports every configured server with its state in homelab_status', async () => {
    const response = await request('tools/call', { name: 'homelab_status', arguments: {} });
    const status = JSON.parse(response.result.content[0].text);
    assert.equal(status.serverCount, 2, 'the disabled entry must not be counted');
    const mock = status.servers.find((server) => server.name === 'mock');
    assert.equal(mock.state, 'ready');
    assert.equal(mock.toolCount, 2);
    const broken = status.servers.find((server) => server.name === 'broken');
    assert.equal(broken.state, 'failed');
    assert.ok(broken.error && broken.error.length > 0);
  });

  it('never writes a credential-shaped string to stdout', () => {
    assert.ok(!/Bearer\s+[A-Za-z0-9]/u.test(buffer), 'stdout must carry JSON-RPC only');
  });
});
