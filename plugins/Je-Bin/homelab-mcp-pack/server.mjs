#!/usr/bin/env node
// Homelab MCP Pack - multiplexing MCP server.
//
// The hub speaks MCP over stdio to its client and forwards every call to the
// upstream MCP servers listed in the operator's configuration file. It exists
// because a single MiniMax Code plugin may declare at most eight MCP
// servers, and because one upstream in a typical homelab is reachable only
// over a private HTTP address that must never be written into a published
// package.
//
// Upstream tools are exposed as "<upstream>__<tool>". The hub also publishes
// "homelab_status", which reports the connection state of every upstream.
//
// No upstream host, port, key path, URL, or credential is compiled into this
// file. Everything comes from the configuration file resolved by config.mjs.

import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

import { loadConfig } from './config.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'homelab-mcp-pack', version: '1.0.0' };
const DEFAULT_CONNECT_TIMEOUT_MS = 20000;
const DEFAULT_CALL_TIMEOUT_MS = 120000;
const TOOL_NAME_SEPARATOR = '__';
const SAFE_TOOL_NAME = /[^A-Za-z0-9_-]/gu;

const log = (message) => process.stderr.write(`[homelab-mcp-pack] ${message}\n`);

// ---------------------------------------------------------------------------
// Upstream connections
// ---------------------------------------------------------------------------

class StdioUpstream {
  constructor(server) {
    this.server = server;
    this.child = null;
    this.buffer = '';
    this.pending = new Map();
    this.nextId = 1;
    this.tools = [];
    this.state = 'idle';
    this.error = null;
  }

  async connect() {
    this.state = 'connecting';
    try {
      this.child = spawn(this.server.command, this.server.args, {
        cwd: this.server.cwd,
        env: { ...process.env, ...this.server.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      this.state = 'failed';
      this.error = `cannot start "${this.server.command}": ${error.message}`;
      throw new Error(this.error);
    }

    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.#onStdout(chunk));
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => {
      const text = chunk.trim();
      if (text) log(`[${this.server.name}] ${text}`);
    });
    this.child.on('error', (error) => {
      this.state = 'failed';
      this.error = error.message;
      this.#rejectAll(new Error(error.message));
    });
    this.child.on('exit', (code, signal) => {
      if (this.state !== 'closed') {
        this.state = 'failed';
        this.error = `upstream exited (code=${code}, signal=${signal ?? 'none'})`;
      }
      this.#rejectAll(new Error(this.error));
    });

    await this.#initialize();
    this.tools = await this.listTools();
    this.state = 'ready';
  }

  #onStdout(chunk) {
    this.buffer += chunk;
    let index = this.buffer.indexOf('\n');
    while (index !== -1) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      index = this.buffer.indexOf('\n');
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        log(`[${this.server.name}] ignoring non-JSON line: ${line.slice(0, 200)}`);
        continue;
      }
      this.#dispatch(message);
    }
  }

  #dispatch(message) {
    if (message.id === undefined) return;
    const waiter = this.pending.get(message.id);
    if (!waiter) return;
    this.pending.delete(message.id);
    if (message.error) {
      waiter.reject(new Error(message.error.message ?? 'upstream returned an error'));
    } else {
      waiter.resolve(message.result);
    }
  }

  #rejectAll(error) {
    for (const waiter of this.pending.values()) waiter.reject(error);
    this.pending.clear();
  }

  #write(message) {
    if (!this.child || this.child.stdin.destroyed) {
      throw new Error(`upstream "${this.server.name}" is not running`);
    }
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  async #initialize() {
    const result = await this.#request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: SERVER_INFO.name, version: SERVER_INFO.version },
    });
    void result;
    this.#notify('notifications/initialized');
  }

  #notify(method, params) {
    try {
      this.#write({ jsonrpc: '2.0', method, ...(params ? { params } : {}) });
    } catch {
      // Notifications are best effort.
    }
  }

  #request(method, params, timeoutMs = DEFAULT_CALL_TIMEOUT_MS) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        this.#write({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  listTools() {
    return this.#request('tools/list', {}, this.server.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS)
      .then((result) => (Array.isArray(result?.tools) ? result.tools : []));
  }

  callTool(name, args) {
    return this.#request('tools/call', { name, arguments: args ?? {} });
  }

  async close() {
    this.state = 'closed';
    if (this.child) {
      this.child.stdin.end();
      this.child.kill();
    }
  }
}

// Legacy MCP HTTP+SSE transport: the client opens an event stream, the
// server announces a message endpoint, and JSON-RPC frames travel over that
// endpoint while the responses arrive on the stream.
class SseUpstream {
  constructor(server) {
    this.server = server;
    this.tools = [];
    this.state = 'idle';
    this.error = null;
    this.pending = new Map();
    this.nextId = 1;
    this.request = null;
    this.stream = null;
    this.endpoint = null;
    this.buffer = '';
  }

  async connect() {
    this.state = 'connecting';
    const url = new URL(this.server.url);
    const transport = url.protocol === 'https:' ? https : http;

    const endpointReady = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for the SSE endpoint event')), this.server.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS);
      const request = transport.request(
        url,
        {
          method: 'GET',
          headers: {
            accept: 'text/event-stream',
            ...this.server.headers,
          },
        },
        (response) => {
          if (response.statusCode !== 200) {
            clearTimeout(timer);
            reject(new Error(`SSE endpoint returned HTTP ${response.statusCode}`));
            response.resume();
            return;
          }
          this.stream = response;
          response.setEncoding('utf8');
          response.on('data', (chunk) => this.#onData(chunk));
          response.on('end', () => this.#rejectAll(new Error('SSE stream closed')));
        },
      );
      request.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      request.end();
      this.request = request;
      this.#resolveEndpoint = (value) => {
        clearTimeout(timer);
        resolve(value);
      };
      this.#rejectEndpoint = (error) => {
        clearTimeout(timer);
        reject(error);
      };
    });

    await endpointReady;
    await this.#initialize();
    this.tools = await this.listTools();
    this.state = 'ready';
  }

  #resolveEndpoint = null;
  #rejectEndpoint = null;

  #onData(chunk) {
    this.buffer += chunk;
    let index = this.buffer.indexOf('\n\n');
    while (index !== -1) {
      const block = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 2);
      index = this.buffer.indexOf('\n\n');
      let event = 'message';
      const data = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trim());
      }
      const payload = data.join('\n');
      if (event === 'endpoint') {
        this.endpoint = new URL(payload, this.server.url).toString();
        this.#resolveEndpoint?.(this.endpoint);
      } else if (event === 'message' && payload) {
        try {
          this.#dispatch(JSON.parse(payload));
        } catch {
          log(`[${this.server.name}] ignoring malformed SSE payload`);
        }
      }
    }
  }

  #dispatch(message) {
    if (message.id === undefined) return;
    const waiter = this.pending.get(message.id);
    if (!waiter) return;
    this.pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message ?? 'upstream returned an error'));
    else waiter.resolve(message.result);
  }

  #rejectAll(error) {
    for (const waiter of this.pending.values()) waiter.reject(error);
    this.pending.clear();
  }

  async #post(message) {
    const url = new URL(this.endpoint);
    const transport = url.protocol === 'https:' ? https : http;
    const body = JSON.stringify(message);
    return new Promise((resolve, reject) => {
      const request = transport.request(
        url,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
            ...this.server.headers,
          },
        },
        (response) => {
          response.resume();
          if (response.statusCode && response.statusCode >= 400) {
            reject(new Error(`HTTP ${response.statusCode} from the message endpoint`));
            return;
          }
          resolve();
        },
      );
      request.on('error', reject);
      request.end(body);
    });
  }

  async #initialize() {
    await this.#request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: SERVER_INFO.name, version: SERVER_INFO.version },
    });
    try {
      await this.#post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    } catch {
      // Notifications are best effort.
    }
  }

  #request(method, params, timeoutMs = DEFAULT_CALL_TIMEOUT_MS) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.#post({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }).catch((error) => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      });
    });
  }

  listTools() {
    return this.#request('tools/list', {}, this.server.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS)
      .then((result) => (Array.isArray(result?.tools) ? result.tools : []));
  }

  callTool(name, args) {
    return this.#request('tools/call', { name, arguments: args ?? {} });
  }

  async close() {
    this.state = 'closed';
    if (this.request) this.request.destroy();
    if (this.stream) this.stream.destroy();
  }
}

// ---------------------------------------------------------------------------
// Hub
// ---------------------------------------------------------------------------

class Hub {
  constructor() {
    this.upstreams = new Map();
    this.exposedTools = [];
    this.toolIndex = new Map();
    this.loading = null;
    this.config = null;
  }

  async load() {
    this.config = loadConfig();
    if (this.config.error) {
      log(`configuration problem: ${this.config.error}`);
    }
    if (!this.config.path) {
      log('no configuration file found. Copy config.example.json to config.json and edit it.');
    } else {
      log(`configuration: ${this.config.path} (${this.config.servers.length} upstream server(s))`);
    }
    this.upstreams = new Map();
    for (const server of this.config.servers) {
      const upstream = server.transport === 'stdio' ? new StdioUpstream(server) : new SseUpstream(server);
      this.upstreams.set(server.name, upstream);
    }
  }

  async ensureTools() {
    if (this.exposedTools.length > 0) return;
    if (!this.loading) {
      this.loading = this.#connectAll().finally(() => {
        this.loading = null;
      });
    }
    await this.loading;
  }

  async #connectAll() {
    const tasks = [...this.upstreams.values()].map(async (upstream) => {
      try {
        await upstream.connect();
        log(`[${upstream.server.name}] connected, ${upstream.tools.length} tool(s)`);
      } catch (error) {
        upstream.state = 'failed';
        upstream.error = error.message;
        log(`[${upstream.server.name}] failed: ${error.message}`);
      }
    });
    await Promise.all(tasks);

    this.exposedTools = [];
    this.toolIndex = new Map();
    for (const upstream of this.upstreams.values()) {
      for (const tool of upstream.tools) {
        const exposedName = this.#exposeName(upstream.server.name, tool.name);
        if (this.toolIndex.has(exposedName)) continue;
        this.toolIndex.set(exposedName, { upstream, originalName: tool.name });
        this.exposedTools.push({
          name: exposedName,
          description: this.#describe(upstream, tool),
          inputSchema: tool.inputSchema ?? { type: 'object', properties: {} },
        });
      }
    }
    this.exposedTools.push(this.#statusTool());
  }

  #exposeName(upstreamName, toolName) {
    const safeUpstream = upstreamName.replace(SAFE_TOOL_NAME, '_');
    const safeTool = String(toolName).replace(SAFE_TOOL_NAME, '_');
    return `${safeUpstream}${TOOL_NAME_SEPARATOR}${safeTool}`;
  }

  // Builds the description shown to the model. The operator's own description
  // of the server comes first, because it explains the role of the appliance
  // that the raw upstream tool description rarely mentions.
  #describe(upstream, tool) {
    const role = upstream.server.description ? `${upstream.server.description} ` : '';
    return `[${upstream.server.name}] ${role}${tool.description ?? tool.name}`;
  }

  #statusTool() {
    return {
      name: 'homelab_status',
      description:
        'Report the connection state of every upstream MCP server in this pack, with the number of tools it exposes and the reason for any failure.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    };
  }

  statusPayload() {
    const servers = [...this.upstreams.values()].map((upstream) => ({
      name: upstream.server.name,
      transport: upstream.server.transport,
      state: upstream.state,
      toolCount: upstream.tools.length,
      error: upstream.error ?? null,
      description: upstream.server.description ?? '',
    }));
    return {
      configPath: this.config?.path ?? null,
      configError: this.config?.error ?? null,
      serverCount: servers.length,
      servers,
    };
  }

  async handleToolCall(name, args) {
    if (name === 'homelab_status') {
      return {
        content: [{ type: 'text', text: JSON.stringify(this.statusPayload(), null, 2) }],
      };
    }
    const entry = this.toolIndex.get(name);
    if (!entry) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Unknown tool "${name}". Call homelab_status to list the available upstreams.` }],
      };
    }
    try {
      const result = await entry.upstream.callTool(entry.originalName, args);
      return result ?? { content: [{ type: 'text', text: '' }] };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Upstream "${entry.upstream.server.name}" failed: ${error.message}` }],
      };
    }
  }

  async handle(message) {
    const { id, method, params } = message;
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    const fail = (code, messageText) => ({ jsonrpc: '2.0', id, error: { code, message: messageText } });

    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        });
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      case 'ping':
        return reply({});
      case 'tools/list':
        await this.ensureTools();
        return reply({ tools: this.exposedTools });
      case 'tools/call':
        await this.ensureTools();
        return reply(await this.handleToolCall(params?.name, params?.arguments));
      case 'resources/list':
        return reply({ resources: [] });
      case 'resources/templates/list':
        return reply({ resourceTemplates: [] });
      case 'prompts/list':
        return reply({ prompts: [] });
      default:
        return fail(-32601, `Method not found: ${String(method)}`);
    }
  }

  async close() {
    for (const upstream of this.upstreams.values()) {
      await upstream.close().catch(() => {});
    }
  }
}

const hub = new Hub();
await hub.load();

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });

input.on('line', (line) => {
  const text = line.trim();
  if (!text) return;
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    log(`ignoring non-JSON input: ${text.slice(0, 200)}`);
    return;
  }
  if (message.id === undefined) return;
  hub
    .handle(message)
    .then((response) => {
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    })
    .catch((error) => {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: error.message } })}\n`,
      );
    });
});

input.on('close', () => {
  hub.close().finally(() => process.exit(0));
});
