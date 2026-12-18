// A stdio MCP server with no dependencies: one JSON-RPC message per line on stdin and stdout.
// It reads the MiniMax Coding Plan / M Plan quota (5-hour window and weekly window) with the
// account's own API key. The key is never written to stdout, to a file or to the answer.
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ENDPOINTS = [
  'https://api.minimax.cn/v1/api/openplatform/coding_plan/remains',
  'https://www.minimax.cn/v1/api/openplatform/coding_plan/remains',
];
const CACHE_MS = 30_000;
const TOTAL_BUDGET_MS = 8_000;
const MIN_ATTEMPT_MS = 1_500;

const TOOLS = [
  {
    name: 'get_quota',
    description:
      'Query the MiniMax Coding Plan / M Plan quota: remaining percentage, status and reset time of the 5-hour window and the weekly window. The API key is read from MINIMAX_QUOTA_API_KEY or from the MiniMax Code config.yaml.',
    inputSchema: {
      type: 'object',
      properties: {
        force: { type: 'boolean', description: 'Skip the 30 second cache and query the upstream now.' },
      },
    },
  },
];

let cache = null;

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

function resolveKey() {
  for (const name of ['MINIMAX_QUOTA_API_KEY', 'MINIMAX_API_KEY', 'MINIMAX_CODING_API_KEY']) {
    const value = process.env[name];
    if (value && value.trim()) return { key: value.trim(), source: `env ${name}` };
  }
  const files = [];
  if (process.env.MINIMAX_QUOTA_KEY_FILE) files.push(process.env.MINIMAX_QUOTA_KEY_FILE);
  if (process.env.MCODE_CONFIG) files.push(process.env.MCODE_CONFIG);
  files.push(join(homedir(), '.minimax', 'config.yaml'), join(homedir(), '.minimax', 'config.yml'));
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const found = [...text.matchAll(/apiKey:\s*['"]?([^\s'"]+)/g)].map((match) => match[1]);
    const coding = found.find((value) => value.startsWith('sk-cp-'));
    const any = coding ?? found.find((value) => value.startsWith('sk-'));
    if (any) return { key: any, source: `MiniMax Code config ${file}` };
  }
  return null;
}

async function fetchOnce(url, key, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('the endpoint did not answer with JSON');
    }
    const code = json?.base_resp?.status_code;
    if (code !== undefined && code !== 0) {
      throw new Error(json?.base_resp?.status_msg || `endpoint error ${code}`);
    }
    if (!Array.isArray(json?.model_remains)) throw new Error('the answer has no model_remains');
    return json;
  } finally {
    clearTimeout(timer);
  }
}

function toWindow(startTime, endTime, remainsMs, totalCount, usageCount, status, remainingPercent) {
  return {
    startTime: num(startTime),
    endTime: num(endTime),
    remainsMs: num(remainsMs),
    totalCount: num(totalCount),
    usageCount: num(usageCount),
    status: num(status),
    remainingPercent:
      typeof remainingPercent === 'number' && Number.isFinite(remainingPercent)
        ? remainingPercent
        : -1,
  };
}

function describe(window) {
  if (window.status === 3) return 'unlimited';
  if (window.status === 2) return 'exhausted';
  if (window.remainingPercent < 0) return 'unknown';
  return `${Math.round(window.remainingPercent)}% left`;
}

function summarize(windows, now) {
  const main = windows.find((item) => item.model === 'general') ?? windows[0];
  if (!main) return 'The endpoint returned no quota window.';
  const left = (endTime) => {
    const ms = endTime - now;
    if (!endTime || ms <= 0) return 'reset';
    const minutes = Math.ceil(ms / 60000);
    if (minutes < 60) return `resets in about ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `resets in about ${hours} h ${minutes % 60} min`;
    return `resets in about ${Math.floor(hours / 24)} d ${hours % 24} h`;
  };
  const five = main.interval.status === 3 ? 'no 5-hour limit' : `5-hour window ${describe(main.interval)}`;
  const week = main.weekly.status === 3 ? 'weekly quota unlimited' : `weekly ${describe(main.weekly)}`;
  return `${five} (${left(main.interval.endTime)}); ${week} (${left(main.weekly.endTime)})`;
}

function normalize(json, source, keySource) {
  const now = Date.now();
  const windows = json.model_remains.map((item) => ({
    model: typeof item.model_name === 'string' ? item.model_name : 'unknown',
    interval: toWindow(
      item.start_time,
      item.end_time,
      item.remains_time,
      item.current_interval_total_count,
      item.current_interval_usage_count,
      item.current_interval_status,
      item.current_interval_remaining_percent,
    ),
    weekly: toWindow(
      item.weekly_start_time,
      item.weekly_end_time,
      item.weekly_remains_time,
      item.current_weekly_total_count,
      item.current_weekly_usage_count,
      item.current_weekly_status,
      item.current_weekly_remaining_percent,
    ),
  }));
  return { ok: true, fetchedAt: now, source, keySource, summary: summarize(windows, now), windows };
}

async function getQuota(args) {
  const force = args?.force === true;
  if (!force && cache && Date.now() - cache.fetchedAt < CACHE_MS) return { ...cache, cached: true };
  const resolved = resolveKey();
  if (!resolved) {
    throw new Error(
      'No MiniMax API key found. Set MINIMAX_QUOTA_API_KEY, or configure an apiKey in the MiniMax Code config.yaml.',
    );
  }
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let lastError;
  for (const url of ENDPOINTS) {
    const left = deadline - Date.now();
    if (left < MIN_ATTEMPT_MS) break;
    try {
      const payload = normalize(await fetchOnce(url, resolved.key, left), url, resolved.source);
      cache = payload;
      return payload;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`Quota query failed: ${lastError?.message ?? 'unknown error'}`);
}

function answer(method, params) {
  if (method === 'initialize') {
    return {
      protocolVersion: params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'quota', version: '0.1.0' },
    };
  }
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call' && params?.name === 'get_quota') {
    return getQuota(params.arguments ?? {}).then(
      (payload) => ({ content: [{ type: 'text', text: JSON.stringify(payload) }] }),
      (error) => ({
        content: [
          {
            type: 'text',
            text: JSON.stringify({ ok: false, error: error?.message ?? String(error) }),
          },
        ],
        isError: true,
      }),
    );
  }
  if (method === 'tools/call') {
    return { content: [{ type: 'text', text: `Unknown tool ${params?.name}` }], isError: true };
  }
  return undefined;
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const clean = line.replace(/^\uFEFF/, '').trim();
  if (!clean) return;
  const { id, method, params } = JSON.parse(clean);
  if (id === undefined) return; // a notification, such as notifications/initialized
  Promise.resolve(answer(method, params)).then((result) => {
    const reply =
      result === undefined
        ? { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method ${method}` } }
        : { jsonrpc: '2.0', id, result };
    process.stdout.write(`${JSON.stringify(reply)}\n`);
  });
});
