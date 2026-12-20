import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_ROOT = path.resolve(__dirname, '..');
const HOME = os.homedir();
const TARGET_PLUGINS_DIR = process.env.MINIMAX_PLUGINS_DIR || path.join(HOME, '.minimax', 'plugins');
const TARGET_DIR = path.join(TARGET_PLUGINS_DIR, 'mcode-repowiki');
const LEGACY_REPOMAP_DIR = path.join(TARGET_PLUGINS_DIR, 'mcode-repomap');

const DEPLOY_ITEMS = [
  'package.json',
  'plugin.json',
  'mcp.json',
  '.claude-plugin',
  'icon.png',
  'icon-dark.png',
  'LICENSE',
  'README.md',
  'README.zh-CN.md',
  'server',
  'skills',
];

mkdirSync(TARGET_PLUGINS_DIR, { recursive: true });

if (existsSync(LEGACY_REPOMAP_DIR)) {
  rmSync(LEGACY_REPOMAP_DIR, { recursive: true, force: true });
}

if (existsSync(TARGET_DIR)) {
  rmSync(TARGET_DIR, { recursive: true, force: true });
}
mkdirSync(TARGET_DIR, { recursive: true });

for (const item of DEPLOY_ITEMS) {
  const src = path.join(SOURCE_ROOT, item);
  if (!existsSync(src)) continue;
  cpSync(src, path.join(TARGET_DIR, item), { recursive: true });
}

const isWindows = process.platform === 'win32';
const localBin = path.join(HOME, '.local', 'bin');
const cliTarget = path.join(TARGET_DIR, 'server', 'cli.mjs');
mkdirSync(localBin, { recursive: true });
let launcherPath;

if (isWindows) {
  // A .cmd launcher; Windows runs it from cmd.exe and PowerShell alike.
  launcherPath = path.join(localBin, 'repowiki.cmd');
  writeFileSync(launcherPath, ['@echo off', `node "${cliTarget}" %*`, ''].join('\r\n'));
} else {
  for (const exe of [path.join(TARGET_DIR, 'server', 'cli.mjs'), path.join(TARGET_DIR, 'server', 'main.mjs')]) {
    try {
      chmodSync(exe, 0o755);
    } catch {
      // Non-fatal
    }
  }

  const localNode = path.join(localBin, 'node');
  const mcodeBundledNode = path.join(HOME, '.minimax-code', 'runtime', 'node', 'bin', 'node');
  if (!existsSync(localNode) && existsSync(mcodeBundledNode)) {
    try {
      symlinkSync(mcodeBundledNode, localNode);
    } catch {
      // Non-fatal
    }
  }

  launcherPath = path.join(localBin, 'repowiki');
  const launcherScript = [
    '#!/bin/sh',
    'set -e',
    'if command -v node >/dev/null 2>&1; then',
    '  NODE_BIN="$(command -v node)"',
    'elif [ -x "$HOME/.local/bin/node" ]; then',
    '  NODE_BIN="$HOME/.local/bin/node"',
    'elif [ -x "$HOME/.minimax-code/runtime/node/bin/node" ]; then',
    '  NODE_BIN="$HOME/.minimax-code/runtime/node/bin/node"',
    'else',
    '  echo "repowiki: Node.js (>=22.5) not found" >&2',
    '  exit 1',
    'fi',
    `exec "$NODE_BIN" "${cliTarget}" "$@"`,
    '',
  ].join('\n');
  rmSync(launcherPath, { force: true });
  writeFileSync(launcherPath, launcherScript, { mode: 0o755 });
}

// Re-enable the plugin so MiniMax Code picks up the new files. The installer puts `mcode` in
// ~/.minimax-code/bin; an npm install (the usual way on Windows) puts it on PATH.
const bundledMcode = path.join(HOME, '.minimax-code', 'bin', isWindows ? 'mcode.cmd' : 'mcode');
const mcode = existsSync(bundledMcode) ? bundledMcode : 'mcode';
const runMcode = (...args) =>
  spawnSync(isWindows ? `"${mcode}" ${args.join(' ')}` : mcode, isWindows ? [] : args, { stdio: 'ignore', shell: isWindows });
runMcode('plugin', 'disable', 'mcode-repowiki@local');
const enabled = runMcode('plugin', 'enable', 'mcode-repowiki@local').status === 0;

const onPath = (process.env.PATH || '')
  .split(path.delimiter)
  .some((dir) => dir && path.resolve(dir).toLowerCase() === localBin.toLowerCase());
console.log(`Installed the plugin: ${TARGET_DIR}`);
console.log(enabled ? 'Enabled it in MiniMax Code (mcode-repowiki@local).' : 'MiniMax Code not found: run `mcode plugin enable mcode-repowiki@local` yourself.');
console.log(`Installed the repowiki command: ${launcherPath}`);
if (!onPath) console.log(`${localBin} is not on your PATH; add it, or run \`node "${cliTarget}"\` instead.`);
