// 测试夹具：每个用例用独立的临时数据根目录，绝不碰真实数据目录。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STORE_URL = pathToFileURL(path.join(ROOT, 'server', 'store.mjs')).href;

// Hook 脚本有两种布局：本地插件放在包根的 scripts/，社区仓库按 mcode 0.4.0+ 规范放在
// io.minimax.mcode/hooks/scripts/。两种布局共用同一批用例。
// 市场发布版只含 MCP 与 Skill，不含 Hook 脚本：相关用例整组跳过，而不是失败。
const HOOK_CANDIDATES = [
  path.join(ROOT, 'scripts'),
  path.join(ROOT, 'io.minimax.mcode', 'hooks', 'scripts'),
];
export const HOOK_DIR = HOOK_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, 'session-start.mjs'))) || null;
export const HAS_HOOK_SCRIPTS = HOOK_DIR !== null;

// 相对包根的 Hook 脚本路径，供 runScript 使用。
export function hookRel(name) {
  return path.relative(ROOT, path.join(HOOK_DIR, name));
}

let sqliteAvailable = true;
try {
  await import('node:sqlite');
} catch {
  sqliteAvailable = false;
}
// 没有 node:sqlite 的环境整组跳过，而不是失败。
export const SKIP = sqliteAvailable ? false : '需要 Node.js 内置的 node:sqlite';

export function makeTest(base, skip) {
  return (name, optionsOrFn, maybeFn) => {
    const options = typeof optionsOrFn === 'function' ? {} : optionsOrFn;
    const fn = typeof optionsOrFn === 'function' ? optionsOrFn : maybeFn;
    // 环境缺 node:sqlite 时整组跳过；否则保留用例自己声明的 skip。
    return base(name, skip ? { ...options, skip } : options, fn);
  };
}

const created = [];
// 进程退出时清掉本文件创建的临时目录，避免在系统临时目录里堆积。
process.on('exit', () => {
  for (const dir of created.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // 清理失败不影响测试结果
    }
  }
});

// Node 22 加载 node:sqlite 会在 stderr 打印 ExperimentalWarning（Node 26 已是候选版本，不再打印）。
// 那是运行时提示而不是插件自己的诊断：去掉这些行之后仍然要求 stderr 为空。
export function stripNodeWarnings(text) {
  return String(text ?? '')
    .split('\n')
    .filter((line) => !/^\(node:\d+\) /.test(line) && !/^\(Use `node --trace-warnings/.test(line))
    .join('\n');
}

export function tempDirs() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'context-memory-test-'));
  created.push(base);
  const home = path.join(base, 'home');
  const data = path.join(home, 'v2', 'plugin-data', 'hooks', 'context-memory');
  fs.mkdirSync(data, { recursive: true });
  return { base, home, data };
}

// 目录树里所有条目（含目录）的相对路径，按字典序：用来证明「什么都没创建」。
export function listTree(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + entry.name : entry.name;
      out.push(r);
      if (entry.isDirectory()) walk(path.join(dir, entry.name), r);
    }
  };
  if (fs.existsSync(root)) walk(root, '');
  return out.sort();
}

export function envFor({ home, data }, extra = {}) {
  return { ...process.env, MINIMAX_DATA_DIR: home, PLUGIN_DATA: data, ...extra };
}

// 在当前进程里临时切换数据目录，结束后恢复原值。
export function withEnv({ home, data }, fn) {
  const saved = {
    PLUGIN_DATA: process.env.PLUGIN_DATA,
    MINIMAX_PLUGIN_DATA: process.env.MINIMAX_PLUGIN_DATA,
    MINIMAX_DATA_DIR: process.env.MINIMAX_DATA_DIR,
    MAVIS_DATA_DIR: process.env.MAVIS_DATA_DIR,
  };
  process.env.MINIMAX_DATA_DIR = home;
  process.env.PLUGIN_DATA = data;
  delete process.env.MINIMAX_PLUGIN_DATA;
  delete process.env.MAVIS_DATA_DIR;
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

export function runScript(relative, input, env) {
  return spawnSync(process.execPath, [path.join(ROOT, relative)], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    env,
    encoding: 'utf8',
    timeout: 30000,
  });
}

export function spawnNode(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => {
      stdout += c;
    });
    child.stderr.on('data', (c) => {
      stderr += c;
    });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
