// A stdio MCP server with no dependencies: a read-only lookup of the OpenCode Go plan usage.
// The API key is read on this machine and is never written to stdout or returned to the UI.
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const USAGE_URL = 'https://opencode.ai/zen/go/v1/usage';
const FETCH_TIMEOUT_MS = 12000;
const AUTH_ENTRIES = ['opencode-go', 'opencode'];

const TOOLS = [
  {
    name: 'get_usage',
    description:
      'Read the OpenCode Go plan usage percentages (rolling 5-hour, weekly, monthly) and their reset times, using the OpenCode API key stored on this machine. Read-only.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function packet(payload, isError) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    ...(isError ? { isError: true } : {}),
  };
}

function fail(code, message) {
  return packet({ ok: false, error: { code, message } }, true);
}

function authFilePaths() {
  const paths = [];
  const xdg = process.env.XDG_DATA_HOME;
  if (xdg) paths.push(join(xdg, 'opencode', 'auth.json'));
  paths.push(join(homedir(), '.local', 'share', 'opencode', 'auth.json'));
  return paths;
}

function extractKey(auth) {
  if (!auth || typeof auth !== 'object') return '';
  for (const name of AUTH_ENTRIES) {
    const entry = auth[name];
    if (typeof entry === 'string' && entry.trim()) return entry.trim();
    if (entry && typeof entry === 'object' && typeof entry.key === 'string' && entry.key.trim()) {
      return entry.key.trim();
    }
  }
  return '';
}

async function resolveApiKey() {
  for (const name of ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY']) {
    const value = process.env[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  for (const path of authFilePaths()) {
    let raw;
    try {
      raw = await readFile(path, 'utf8');
    } catch {
      continue;
    }
    let auth;
    try {
      auth = JSON.parse(raw);
    } catch {
      continue;
    }
    const key = extractKey(auth);
    if (key) return key;
  }
  return '';
}

function normalizeWindow(value) {
  if (!value || typeof value !== 'object') return undefined;
  const percent = Number(value.percent);
  if (!Number.isFinite(percent)) return undefined;
  return {
    status: typeof value.status === 'string' ? value.status : 'ok',
    percent: Math.round(Math.max(0, Math.min(100, percent)) * 100) / 100,
    resetsAt: typeof value.resetsAt === 'string' ? value.resetsAt : '',
  };
}

async function readUsage() {
  let key = '';
  try {
    key = await resolveApiKey();
  } catch {
    return fail('key_read_failed', '');
  }
  if (!key) {
    return fail(
      'missing_key',
      '~/.local/share/opencode/auth.json 或环境变量 OPENCODE_GO_API_KEY 中没有可用的 OpenCode Go API Key',
    );
  }
  let response;
  try {
    response = await fetch(USAGE_URL, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${key}`,
        accept: 'application/json',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error && typeof error === 'object' ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      return fail('network', '请求 opencode.ai 超时');
    }
    return fail('network', '无法连接 opencode.ai，请检查网络');
  }
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    raw = '';
  }
  let body;
  try {
    body = raw ? JSON.parse(raw) : undefined;
  } catch {
    body = undefined;
  }
  const apiError =
    body && typeof body === 'object' && body.error && typeof body.error === 'object' ? body.error : undefined;
  const apiCode = apiError && typeof apiError.code === 'string' ? apiError.code : '';
  if (!response.ok) {
    if (response.status === 401) {
      if (apiCode === 'api_key_expired') return fail('key_expired', '');
      return fail('invalid_key', 'HTTP 401');
    }
    if (response.status === 403) return fail('forbidden', 'HTTP 403');
    if (response.status === 429) return fail('rate_limited', 'HTTP 429');
    return fail('http_error', `HTTP ${response.status}`);
  }
  if (body === undefined) return fail('bad_response', '');
  const usage = body && typeof body === 'object' ? (body.usage ?? body) : undefined;
  const rolling = normalizeWindow(usage && usage.rolling);
  const weekly = normalizeWindow(usage && usage.weekly);
  const monthly = normalizeWindow(usage && usage.monthly);
  if (!rolling || !weekly || !monthly) {
    return fail('bad_response', '');
  }
  return packet({ ok: true, fetchedAt: Date.now(), usage: { rolling, weekly, monthly } }, false);
}

async function answer(method, params) {
  if (method === 'initialize') {
    return {
      protocolVersion: params && params.protocolVersion ? params.protocolVersion : '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'opencode-go-usage', version: '0.4.4' },
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call') {
    if (params && params.name === 'get_usage') return readUsage();
    return packet(
      { ok: false, error: { code: 'unknown_tool', message: `Unknown tool ${params && params.name}` } },
      true,
    );
  }
  return undefined;
}

async function handle(line) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = request;
  if (id === undefined) return;
  try {
    const result = await answer(method, params);
    const reply =
      result === undefined
        ? { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method ${method}` } }
        : { jsonrpc: '2.0', id, result };
    process.stdout.write(`${JSON.stringify(reply)}\n`);
  } catch {
    process.stdout.write(
      `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message: 'Internal error' } })}\n`,
    );
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  void handle(line);
});
