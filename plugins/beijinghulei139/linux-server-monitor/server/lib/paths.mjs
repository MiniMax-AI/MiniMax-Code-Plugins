import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Every process (the MCP server started by MiniMax Code and the 7x24 collector
// started by Windows Task Scheduler) must resolve the same directory on its own.
export function dataDir() {
  if (process.env.LSM_DATA_DIR) return process.env.LSM_DATA_DIR;
  if (process.platform === 'win32') {
    const base = process.env.ProgramData || 'C:\\ProgramData';
    return path.join(base, 'MiniMaxLinuxMonitor');
  }
  return path.join(os.homedir(), '.minimax-linux-monitor');
}

export function dbPath() {
  return path.join(dataDir(), 'monitor.db');
}

export function lockPath() {
  return path.join(dataDir(), 'collector.lock');
}

export function logPath() {
  return path.join(dataDir(), 'collector.log');
}

export function ensureDataDir() {
  fs.mkdirSync(dataDir(), { recursive: true });
  return dataDir();
}

export function appendLog(line) {
  try {
    ensureDataDir();
    const text = `[${new Date().toISOString()}] ${line}\n`;
    fs.appendFileSync(logPath(), text, 'utf8');
  } catch {
    // Logging must never take the collector down.
  }
}
