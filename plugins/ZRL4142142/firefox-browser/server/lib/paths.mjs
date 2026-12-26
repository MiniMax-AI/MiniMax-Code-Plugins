import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLUGIN_VERSION } from './constants.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_DIR = path.resolve(HERE, '..');
export const PLUGIN_ROOT = path.resolve(SERVER_DIR, '..');
export const EXTENSION_DIR = path.join(PLUGIN_ROOT, 'extension');
export const DIST_DIR = path.join(PLUGIN_ROOT, 'dist');
export const IS_WIN = process.platform === 'win32';
export const IS_MAC = process.platform === 'darwin';

export function dataDir(env = process.env) {
  if (env.MCODE_FIREFOX_HOME && String(env.MCODE_FIREFOX_HOME).trim()) return path.resolve(env.MCODE_FIREFOX_HOME);
  const home = env.HOME ? path.resolve(env.HOME) : os.homedir();
  if (IS_WIN) return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'mcode-firefox');
  if (IS_MAC) return path.join(home, 'Library', 'Application Support', 'mcode-firefox');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'mcode-firefox');
}

export function firefoxNativeHostDirs(env = process.env) {
  if (IS_WIN) return [];
  const home = env.HOME ? path.resolve(env.HOME) : os.homedir();
  if (IS_MAC) return [path.join(home, 'Library', 'Application Support', 'Mozilla', 'NativeMessagingHosts')];
  const dirs = [path.join(home, '.mozilla', 'native-messaging-hosts')];
  const snap = path.join(home, 'snap', 'firefox', 'common');
  if (fs.existsSync(snap)) {
    const snapDir = path.join(snap, '.mozilla', 'native-messaging-hosts');
    if (!dirs.includes(snapDir)) dirs.push(snapDir);
  }
  return dirs;
}

export function xpiFileName(version = PLUGIN_VERSION) {
  return `mcode-firefox-${version}.xpi`;
}

export const XPI_PATH = path.join(DIST_DIR, xpiFileName());
