// @ts-check
/**
 * 本地调试用：伪造一个宿主 context，把 Mini App 的 Node 服务跑起来。
 * 正式使用时由 MiniMax Code 宿主拉起入口，不需要这个脚本。
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from '../miniapp/node/server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 4399);
const dataDir = process.env.FRP_MANAGER_DATA_DIR || join(root, '.local-data');
await mkdir(dataDir, { recursive: true });

const controller = new AbortController();
const logger = {
  info: (event, fields) => console.log('[info]', event, fields || ''),
  warn: (event, fields) => console.warn('[warn]', event, fields || ''),
  error: (event, fields) => console.error('[error]', event, fields || ''),
};

const lifecycle = await start({
  pluginId: 'frp-manager',
  pluginRoot: root,
  dataDir,
  listen: { host: '127.0.0.1', port },
  signal: controller.signal,
  logger,
  capabilities: { has: () => false },
});

console.log('本机 FRP 管理已启动：http://127.0.0.1:' + port + '/dashboard');
console.log('数据目录：' + dataDir);

const shutdown = async () => {
  controller.abort();
  await lifecycle.dispose();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
