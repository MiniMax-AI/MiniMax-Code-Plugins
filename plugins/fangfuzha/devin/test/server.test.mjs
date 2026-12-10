import assert from 'node:assert/strict';
import test from 'node:test';

import {
  initializeResult,
  parseEventStream,
  selectTarget,
} from '../server.mjs';

test('no key selects the public read-only endpoint', () => {
  const target = selectTarget({});
  assert.equal(target.mode, 'public');
  assert.equal(target.url, 'https://mcp.deepwiki.com/mcp');
  assert.deepEqual(target.headers, {});
});

test('a key selects the Devin endpoint and is sent as a bearer header', () => {
  const target = selectTarget({ DEEVIN_API_KEY: 'secret-key' });
  assert.equal(target.mode, 'devin');
  assert.equal(target.url, 'https://mcp.devin.ai/mcp');
  assert.equal(target.headers.Authorization, 'Bearer secret-key');
  assert.equal(target.headers['X-Org-Id'], undefined);
});

test('an organization id becomes the X-Org-Id header', () => {
  const target = selectTarget({ DEEVIN_API_KEY: 'secret-key', DEEVIN_ORG_ID: '42' });
  assert.equal(target.headers['X-Org-Id'], '42');
});

test('a blank key is treated as no key', () => {
  assert.equal(selectTarget({ DEEVIN_API_KEY: '   ' }).mode, 'public');
});

test('the last JSON message of an event stream is extracted', () => {
  const body = [
    'event: message',
    'data: {"jsonrpc":"2.0","id":1,"result":{"first":true}}',
    '',
    'event: message',
    'data: {"jsonrpc":"2.0","id":2,"result":{"second":true}}',
    '',
  ].join('\n');
  assert.deepEqual(parseEventStream(body), {
    jsonrpc: '2.0',
    id: 2,
    result: { second: true },
  });
});

test('a non-JSON data line is skipped', () => {
  const body = 'data: not json\ndata: {"jsonrpc":"2.0","id":3,"result":{}}\n';
  assert.equal(parseEventStream(body).id, 3);
});

test('an event stream without a message yields undefined', () => {
  assert.equal(parseEventStream('event: ping\n\n'), undefined);
});

test('initialize answers with the requested protocol version and tools capability', () => {
  const result = initializeResult('2025-06-18');
  assert.equal(result.protocolVersion, '2025-06-18');
  assert.deepEqual(result.capabilities, { tools: {} });
  assert.equal(result.serverInfo.name, 'devin-wiki-mcp');
});

test('initialize falls back to a default protocol version', () => {
  assert.equal(initializeResult(undefined).protocolVersion, '2024-11-05');
});
