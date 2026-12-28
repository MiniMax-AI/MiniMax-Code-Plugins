#!/usr/bin/env node
// stdio MCP server for the MiniMax Code extension. Line-delimited JSON-RPC on
// stdin/stdout. It never samples on its own: the 7x24 collector daemon owns the
// schedule; this process only reads/writes the shared SQLite database and runs
// ad-hoc SSH actions on user gesture (test connection, sample now).
import { createInterface } from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dataDir, ensureDataDir, logPath, lockPath } from './lib/paths.mjs';
import {
  openDb,
  buildSnapshot,
  getServer,
  listServers,
  saveServer,
  deleteServer,
  setServerEnabled,
  setSettings,
  getSettings,
  insertSample,
  latestSample,
  latestPoints,
  metaGet,
  pruneSamples,
} from './lib/db.mjs';
import { collectServer, testConnection } from './lib/collect.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COLLECTOR_SCRIPT = path.join(HERE, 'collector.mjs');

let db = null;
function getDb() {
  if (!db) db = openDb();
  return db;
}

const TOOLS = [
  {
    name: 'snapshot',
    description: '完整面板快照：设置、采集器在线状态、每台服务器的遮蔽字段、最新值与最近 100 个采样点。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'reveal_field',
    description: '返回某台服务器单个敏感字段的明文（用户点击眼睛图标时调用）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number' },
        field: { type: 'string', enum: ['host', 'port', 'username', 'password'] },
      },
      required: ['id', 'field'],
    },
  },
  {
    name: 'save_server',
    description: '新增或修改一台服务器。修改时 password 留空表示保持原密码。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number' },
        alias: { type: 'string' },
        host: { type: 'string' },
        port: { type: 'number' },
        username: { type: 'string' },
        password: { type: 'string' },
        enabled: { type: 'boolean' },
        cpuThreshold: { type: 'number' },
        memThreshold: { type: 'number' },
        ioThreshold: { type: 'number' },
      },
    },
  },
  {
    name: 'delete_server',
    description: '删除一台服务器及其全部历史样本。',
    inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
  },
  {
    name: 'set_enabled',
    description: '启用或停用一台服务器的定时采集。',
    inputSchema: { type: 'object', properties: { id: { type: 'number' }, enabled: { type: 'boolean' } }, required: ['id', 'enabled'] },
  },
  {
    name: 'test_connection',
    description: '测试 SSH 连接。传 id 使用已保存凭据（password 可覆盖）；不传 id 用表单里的原始字段。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number' },
        host: { type: 'string' },
        port: { type: 'number' },
        username: { type: 'string' },
        password: { type: 'string' },
      },
    },
  },
  {
    name: 'sample_now',
    description: '立即采集一次并写入历史：传 ids 采集指定多台，传 id 采集一台，都不传则采集全部已启用服务器。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'number' }, ids: { type: 'array', items: { type: 'number' } } },
    },
  },
  {
    name: 'set_settings',
    description: '修改设置：主题 theme、历史保留天数 retentionDays、采样间隔秒数 intervalSec、明文自动遮蔽秒数 revealTimeoutSec。',
    inputSchema: {
      type: 'object',
      properties: {
        theme: { type: 'string' },
        retentionDays: { type: 'number' },
        intervalSec: { type: 'number' },
        revealTimeoutSec: { type: 'number' },
      },
    },
  },
  {
    name: 'start_collector',
    description: '若采集器未在运行，则以独立进程启动它（关闭 MiniMax Code 后仍继续采集）。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'collector_status',
    description: '采集器在线状态、最近心跳与日志末尾。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'clear_history',
    description: '清空一台或全部服务器的历史样本。',
    inputSchema: { type: 'object', properties: { id: { type: 'number' } } },
  },
  {
    name: 'export_csv',
    description: '把某台服务器的历史样本导出为 CSV，返回文件路径。',
    inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
  },
];

function collectorOnline(database, now = Date.now()) {
  const hb = Number(metaGet(database, 'collector_heartbeat') || 0);
  return hb > 0 && now - hb < 45000;
}

function spawnCollector() {
  const child = spawn(process.execPath, [COLLECTOR_SCRIPT], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env },
  });
  child.unref();
  return child.pid;
}

function logTail(lines = 8) {
  try {
    const text = fs.readFileSync(logPath(), 'utf8');
    return text.trim().split(/\r?\n/).slice(-lines);
  } catch {
    return [];
  }
}

function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function callTool(name, args = {}) {
  const database = getDb();
  switch (name) {
    case 'snapshot':
      return buildSnapshot(database);

    case 'reveal_field': {
      const s = getServer(database, args.id);
      if (!s) throw new Error('服务器不存在');
      const field = String(args.field || '');
      if (!['host', 'port', 'username', 'password'].includes(field)) throw new Error('不支持的字段');
      return { value: String(s[field] ?? '') };
    }

    case 'save_server':
      return saveServer(database, args);

    case 'delete_server':
      return deleteServer(database, args.id);

    case 'set_enabled':
      return setServerEnabled(database, args.id, !!args.enabled);

    case 'test_connection': {
      let params;
      if (args.id !== undefined && args.id !== null) {
        const s = getServer(database, args.id);
        if (!s) throw new Error('服务器不存在');
        params = {
          host: args.host && String(args.host).trim() ? String(args.host).trim() : s.host,
          port: args.port ? Number(args.port) : s.port,
          username: args.username && String(args.username).trim() ? String(args.username).trim() : s.username,
          password: typeof args.password === 'string' && args.password !== '' ? args.password : s.password,
        };
      } else {
        if (!args.host || !args.username) throw new Error('请填写主机与账号');
        params = {
          host: String(args.host).trim(),
          port: Number(args.port) || 22,
          username: String(args.username).trim(),
          password: typeof args.password === 'string' ? args.password : '',
        };
      }
      return testConnection(params);
    }

    case 'sample_now': {
      let targets;
      if (Array.isArray(args.ids) && args.ids.length > 0) {
        targets = args.ids.map((id) => getServer(database, id)).filter(Boolean);
      } else if (args.id !== undefined && args.id !== null) {
        targets = [getServer(database, args.id)].filter(Boolean);
      } else {
        targets = listServers(database, true).filter((s) => s.enabled);
      }
      if (targets.length === 0) throw new Error('没有可采集的服务器');
      const results = await Promise.all(
        targets.map(async (s) => {
          const result = await collectServer(s);
          const ts = Date.now();
          insertSample(database, s.id, { ...result, ts });
          return { id: s.id, alias: s.alias, ...result, ts };
        }),
      );
      return { results };
    }

    case 'set_settings':
      return { settings: setSettings(database, args) };

    case 'start_collector': {
      const already = collectorOnline(database);
      if (already) return { started: false, online: true, message: '采集器已在运行' };
      let pid = null;
      try {
        pid = spawnCollector();
      } catch (err) {
        throw new Error(`启动采集器失败：${err?.message || err}`);
      }
      return { started: true, online: false, pid, message: `已启动采集器进程 pid=${pid}，几秒后心跳生效` };
    }

    case 'collector_status': {
      const now = Date.now();
      const hb = Number(metaGet(database, 'collector_heartbeat') || 0);
      let lock = null;
      try {
        lock = JSON.parse(fs.readFileSync(lockPath(), 'utf8'));
      } catch {
        lock = null;
      }
      return {
        online: collectorOnline(database, now),
        lastHeartbeat: hb || null,
        lastTick: Number(metaGet(database, 'collector_last_tick') || 0) || null,
        lock,
        dataDir: dataDir(),
        logTail: logTail(10),
      };
    }

    case 'clear_history': {
      if (args.id !== undefined && args.id !== null) {
        const info = database.prepare('DELETE FROM samples WHERE server_id = ?').run(Number(args.id));
        return { cleared: Number(info.changes) };
      }
      const info = database.prepare('DELETE FROM samples').run();
      return { cleared: Number(info.changes) };
    }

    case 'export_csv': {
      const s = getServer(database, args.id);
      if (!s) throw new Error('服务器不存在');
      ensureDataDir();
      const dir = path.join(dataDir(), 'exports');
      fs.mkdirSync(dir, { recursive: true });
      const points = latestPoints(database, s.id, 100000);
      const lines = ['时间(ISO),时间戳(ms),cpu(%),mem(%),io(%),disks,ok'];
      for (const p of points) {
        const diskText = p.disks ? Object.entries(p.disks).map(([k, v]) => `${k}:${v}%`).join(' ') : '';
        lines.push(
          [new Date(p.ts).toISOString(), p.ts, csvEscape(p.cpu), csvEscape(p.mem), csvEscape(p.io), csvEscape(diskText), p.ok ? 1 : 0].join(','),
        );
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = path.join(dir, `server-${s.id}-${stamp}.csv`);
      fs.writeFileSync(file, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
      return { file, rows: points.length };
    }

    default:
      return undefined;
  }
}

function answer(method, params) {
  if (method === 'initialize') {
    return {
      protocolVersion: params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'linuxmonitor', version: '0.1.0' },
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS };
  return undefined;
}

async function handleToolCall(params) {
  const name = params?.name;
  const exists = TOOLS.some((t) => t.name === name);
  if (!exists) {
    return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `未知工具 ${name}` }) }], isError: true };
  }
  try {
    const result = await callTool(name, params?.arguments || {});
    return { content: [{ type: 'text', text: JSON.stringify(result ?? { ok: true }) }] };
  } catch (err) {
    return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: String(err?.message || err) }) }], isError: true };
  }
}

let chain = Promise.resolve();

createInterface({ input: process.stdin }).on('line', (raw) => {
  const line = raw.trim();
  if (!line) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = msg;
  if (id === undefined) return; // notification
  if (method === 'tools/call') {
    chain = chain
      .then(() => handleToolCall(params))
      .then((result) => {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
      })
      .catch((err) => {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message: String(err?.message || err) } })}\n`);
      });
    return;
  }
  const result = answer(method, params);
  const reply =
    result === undefined
      ? { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method ${method}` } }
      : { jsonrpc: '2.0', id, result };
  process.stdout.write(`${JSON.stringify(reply)}\n`);
});

process.on('exit', () => {
  try {
    db?.close();
  } catch {
    // ignore
  }
});
