#!/usr/bin/env node

// MCP stdio front end for the Devin wiki tools.
//
// Two upstream endpoints are reachable from one Plugin:
//   - no DEEVIN_API_KEY: the public DeepWiki endpoint, read-only, public
//     repositories, no credentials.
//   - DEEVIN_API_KEY set: the Devin endpoint, which adds private
//     repositories, wiki generation and the organization-wide devin_* tools.
//
// The credential never lives in the package: it is read from the environment of
// the MiniMax Code process, exactly like every other hosted Plugin that needs a
// key. Nothing is written to disk and no request body is logged.

import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const PUBLIC_URL = 'https://mcp.deepwiki.com/mcp';
const DEVIN_URL = 'https://mcp.devin.ai/mcp';
const REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const SERVER_NAME = 'devin-wiki-mcp';
const SERVER_VERSION = '0.2.0';

/** Public mode without a key, Devin mode with one. */
export function selectTarget(env) {
  const key = (env.DEEVIN_API_KEY ?? '').trim();
  if (!key) return { url: PUBLIC_URL, headers: {}, mode: 'public' };
  const headers = { Authorization: `Bearer ${key}` };
  const org = (env.DEEVIN_ORG_ID ?? '').trim();
  if (org) headers['X-Org-Id'] = org;
  return { url: DEVIN_URL, headers, mode: 'devin' };
}

/** Extract the JSON-RPC message from a text/event-stream body. */
export function parseEventStream(text) {
  let found;
  for (const line of text.split(/\r?\n/u)) {
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const parsed = JSON.parse(payload);
      if (parsed && typeof parsed === 'object') found = parsed;
    } catch {
      // A partial or non-JSON data line is not a usable message.
    }
  }
  return found;
}

/** The minimal initialize result a tools-only server has to return. */
export function initializeResult(requestedVersion) {
  return {
    protocolVersion: typeof requestedVersion === 'string' && requestedVersion.length > 0
      ? requestedVersion
      : DEFAULT_PROTOCOL_VERSION,
    capabilities: { tools: {} },
    serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
  };
}

async function forward(target, message) {
  const response = await fetch(target.url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...target.headers,
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  const contentType = response.headers.get('content-type') ?? '';
  let payload;
  if (contentType.includes('text/event-stream')) {
    payload = parseEventStream(text);
  } else {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = undefined;
    }
  }
  if (!payload || typeof payload !== 'object') {
    return {
      jsonrpc: '2.0',
      id: message.id ?? null,
      error: {
        code: -32603,
        message: `Upstream MCP server returned HTTP ${response.status} without a JSON-RPC message.`,
      },
    };
  }
  return payload;
}

async function handle(message, env) {
  if (message.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: message.id ?? null,
      result: initializeResult(message.params?.protocolVersion),
    };
  }
  if (message.method === 'ping') {
    return { jsonrpc: '2.0', id: message.id ?? null, result: {} };
  }
  const target = selectTarget(env);
  try {
    return await forward(target, message);
  } catch (error) {
    return {
      jsonrpc: '2.0',
      id: message.id ?? null,
      error: {
        code: -32603,
        message: `Could not reach ${target.url}: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }
}

async function main() {
  const env = process.env;
  const input = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
  for await (const line of input) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) continue;
    if (typeof message.method !== 'string') continue;
    // Notifications carry no id and expect no response. This server issues no
    // server-initiated requests, so they are consumed locally and never
    // forwarded upstream.
    if (message.id === undefined || message.id === null) continue;
    const response = await handle(message, env);
    process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}

const invokedDirectly = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
