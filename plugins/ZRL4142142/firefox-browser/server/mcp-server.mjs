#!/usr/bin/env node
import { Bridge } from './lib/bridge.mjs';
import { createLogger } from './lib/logger.mjs';
import { createToolRuntime } from './lib/tools-runtime.mjs';
import { registerNativeHost, hostFilePaths } from './lib/host-install.mjs';
import { TOOLS } from './lib/tool-definitions.mjs';
import {
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MCP_PROTOCOL_VERSIONS,
  DEFAULT_MCP_PROTOCOL_VERSION,
} from './lib/constants.mjs';

const env = process.env;
const paths = hostFilePaths(env);
const log = createLogger(paths.hostLogFile.replace(/native-host\.log$/, 'bridge.log'));
const skipRegistration = env.MCODE_FIREFOX_SKIP_HOST_REGISTRATION === '1';

let bridge;
try {
  bridge = new Bridge({ log });
  await bridge.start();
} catch (e) {
  log.error('bridge failed to start', e);
  process.exit(1);
}

function ensureHost() {
  if (skipRegistration) {
    return {
      ok: false,
      errors: ['host registration skipped (MCODE_FIREFOX_SKIP_HOST_REGISTRATION=1)'],
      manifestPaths: [],
      registered: [],
    };
  }
  return registerNativeHost({ env, port: bridge.port, token: bridge.token, log });
}

const hostInfo = ensureHost();
log(`server started pid=${process.pid} bridgePort=${bridge.port} hostOk=${hostInfo.ok} hostRegistered=${hostInfo.registered.join(',') || '-'}`);
const runtime = createToolRuntime({ bridge, ensureHost, log });

const INSTRUCTIONS =
  "Controls the user's own Firefox through the MiniMax Code Firefox extension. START with group_status(task=\"2-6 word task name\") and follow the firefox-browser skill. Never type or ask for passwords or verification codes: call need_human for login/captcha/2FA and tell the user. Confirm with the user before irreversible actions (submit, publish, pay, delete, send). Call group_done when the browser part of the task is finished.";

function send(msg) {
  try {
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  } catch (e) {
    log.error('stdout write failed', e);
  }
}

function rpcError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  if (typeof method !== 'string') {
    if (!isNotification) rpcError(id, -32600, 'Invalid Request');
    return;
  }
  if (method.startsWith('notifications/')) return;

  if (method === 'initialize') {
    const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_MCP_PROTOCOL_VERSION;
    log(`initialize protocol=${requested || '-'} -> ${protocolVersion} client=${params?.clientInfo?.name || '?'}`);
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: MCP_SERVER_NAME, title: 'MiniMax Code Firefox Browser', version: MCP_SERVER_VERSION },
        instructions: INSTRUCTIONS,
      },
    });
    return;
  }
  if (method === 'ping') {
    if (!isNotification) send({ jsonrpc: '2.0', id, result: {} });
    return;
  }
  if (method === 'tools/list') {
    if (!isNotification) send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }
  if (method === 'tools/call') {
    const name = params?.name;
    if (typeof name !== 'string' || !name) {
      if (!isNotification) rpcError(id, -32602, 'Invalid params: tool name is required');
      return;
    }
    const started = Date.now();
    let result;
    try {
      result = await runtime.callTool(name, params?.arguments);
    } catch (e) {
      log.error(`tool ${name} crashed`, e);
      result = { content: [{ type: 'text', text: `Internal error in ${name}: ${e?.message || e}` }], isError: true };
    }
    log(`tool ${name} ${result?.isError ? 'ERROR' : 'ok'} ${Date.now() - started}ms`);
    if (!isNotification) send({ jsonrpc: '2.0', id, result });
    return;
  }
  if (method === 'resources/list') {
    if (!isNotification) send({ jsonrpc: '2.0', id, result: { resources: [] } });
    return;
  }
  if (method === 'prompts/list') {
    if (!isNotification) send({ jsonrpc: '2.0', id, result: { prompts: [] } });
    return;
  }
  if (!isNotification) rpcError(id, -32601, `Method not found: ${method}`);
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      log.warn('bad JSON line on stdin');
      rpcError(null, -32700, 'Parse error');
      continue;
    }
    void handleMessage(msg);
  }
});

let shuttingDown = false;
async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`shutting down (${code})`);
  try {
    await bridge.close();
  } catch {}
  process.exit(code);
}
process.stdin.on('end', () => void shutdown(0));
process.stdin.on('close', () => void shutdown(0));
process.stdin.on('error', () => void shutdown(0));
process.stdout.on('error', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));
process.on('SIGINT', () => void shutdown(0));
process.on('uncaughtException', (e) => log.error('uncaughtException', e));
process.on('unhandledRejection', (e) => log.error('unhandledRejection', e));
