import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION = '1.0.0';
export const SERVER_NAME = 'miniskydive';

export function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Single resolver shared by the MCP server and the background watcher. */
export function resolveDataDir() {
  const explicit = (process.env.SKYDIVE_DATA_DIR || '').trim();
  if (explicit) return path.resolve(expandHome(explicit));
  const pluginData = (process.env.PLUGIN_DATA || '').trim();
  if (pluginData) return path.resolve(expandHome(pluginData));
  const home = os.homedir();
  const mmRoot = path.join(home, '.minimax', 'v2', 'plugin-data');
  if (fs.existsSync(mmRoot)) return path.join(mmRoot, 'miniskydive');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'miniskydive');
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'miniskydive');
  return path.join(home, '.local', 'share', 'miniskydive');
}

let _dataDir = null;
export function dataDir() {
  if (!_dataDir) {
    _dataDir = resolveDataDir();
    fs.mkdirSync(_dataDir, { recursive: true });
  }
  return _dataDir;
}

export function pluginConfig() {
  try {
    const raw = fs.readFileSync(path.join(dataDir(), 'config.json'), 'utf8');
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}
