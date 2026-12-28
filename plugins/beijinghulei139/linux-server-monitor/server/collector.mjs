#!/usr/bin/env node
// 7x24 collector daemon: samples every enabled server on a fixed interval, writes SQLite.
// Started by the Windows Scheduled Task (install-task.ps1) or by the MCP server's
// start_collector tool. Single instance enforced through a lock file.
import fs from 'node:fs';
import { appendLog, ensureDataDir, lockPath } from './lib/paths.mjs';
import {
  openDb,
  getSettings,
  listServers,
  insertSample,
  pruneSamples,
  metaSet,
  metaGet,
  heartbeat,
} from './lib/db.mjs';
import { collectServer } from './lib/collect.mjs';

const HEARTBEAT_MS = 15000;
const CONCURRENCY = 4;

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function acquireLock() {
  ensureDataDir();
  const file = lockPath();
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: Date.now() }), { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  try {
    const info = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (pidAlive(Number(info.pid)) && Number(info.pid) !== process.pid) return false;
  } catch {
    // unreadable or partial lock: treat as stale
  }
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: Date.now() }), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function releaseLock() {
  try {
    const info = JSON.parse(fs.readFileSync(lockPath(), 'utf8'));
    if (Number(info.pid) === process.pid) fs.unlinkSync(lockPath());
  } catch {
    // ignore
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

async function runPool(items, limit, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function tick(db) {
  const servers = listServers(db, true).filter((s) => s.enabled);
  const settings = getSettings(db);
  let okCount = 0;
  let failCount = 0;
  await runPool(servers, CONCURRENCY, async (s) => {
    const result = await collectServer(s);
    const ts = Date.now();
    try {
      insertSample(db, s.id, { ...result, ts });
    } catch (err) {
      appendLog(`写入样本失败 server=${s.id}: ${err?.message || err}`);
    }
    if (result.ok) okCount += 1;
    else {
      failCount += 1;
      appendLog(`采集失败 [${s.alias}] ${s.host}:${s.port} -> ${result.error}`);
    }
  });
  metaSet(db, 'collector_last_tick', Date.now());
  try {
    pruneSamples(db, settings.retentionDays);
  } catch (err) {
    appendLog(`清理旧样本失败: ${err?.message || err}`);
  }
  appendLog(`本轮采集完成: 共 ${servers.length} 台, 成功 ${okCount}, 失败 ${failCount}`);
}

function nextBoundary(now, intervalMs) {
  return Math.ceil((now + 1500) / intervalMs) * intervalMs;
}

async function main() {
  if (!acquireLock()) {
    appendLog('已有采集器实例在运行，本进程退出');
    process.exit(0);
  }
  const db = openDb();
  appendLog(`采集器启动 pid=${process.pid} node=${process.version}`);
  heartbeat(db);

  let stopping = false;
  const stop = (sig) => {
    if (stopping) return;
    stopping = true;
    appendLog(`收到 ${sig}，退出`);
    try {
      releaseLock();
    } catch {
      // ignore
    }
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('exit', () => releaseLock());

  // Heartbeat keeps the UI's "collector online" indicator truthful.
  setInterval(() => {
    try {
      heartbeat(db);
    } catch (err) {
      appendLog(`心跳写入失败: ${err?.message || err}`);
    }
  }, HEARTBEAT_MS);

  // Restart safety: if the collector was down for a while, take one sample right away.
  const lastTick = Number(metaGet(db, 'collector_last_tick') || 0);
  const bootInterval = getSettings(db).intervalSec * 1000;
  if (!lastTick || Date.now() - lastTick >= bootInterval * 0.9) {
    try {
      await tick(db);
    } catch (err) {
      appendLog(`启动时采集出错: ${err?.message || err}`);
    }
  }

  while (!stopping) {
    const intervalMs = Math.max(30, getSettings(db).intervalSec) * 1000;
    const wait = nextBoundary(Date.now(), intervalMs) - Date.now();
    appendLog(`下一轮采集在 ${new Date(Date.now() + wait).toISOString()}`);
    await sleep(wait);
    if (stopping) break;
    try {
      await tick(db);
    } catch (err) {
      appendLog(`采集轮次出错: ${err?.message || err}`);
    }
  }
}

main().catch((err) => {
  appendLog(`采集器崩溃: ${err?.stack || err}`);
  releaseLock();
  process.exit(1);
});
