#!/usr/bin/env node
import { Bridge } from './lib/bridge.mjs';
import { createLogger } from './lib/logger.mjs';
import { registerNativeHost, hostFilePaths } from './lib/host-install.mjs';
import { buildXpi } from './lib/xpi.mjs';
import { buildSetupGuide, extensionInfo } from './lib/setup-guide.mjs';

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(`MiniMax Code Firefox 插件安装助手

用法：
  node server/setup.mjs              注册 Firefox Native Messaging 宿主并打印扩展安装步骤
  node server/setup.mjs --build      重新生成离线扩展包 dist/mcode-firefox-<version>.xpi 并注册宿主

环境变量：
  MCODE_FIREFOX_HOME                 覆盖本插件数据目录（默认：Linux ~/.local/share/mcode-firefox，macOS ~/Library/Application Support/mcode-firefox，Windows %LOCALAPPDATA%\\mcode-firefox）
  MCODE_FIREFOX_SKIP_HOST_REGISTRATION=1  让 MCP 服务跳过自动注册宿主（调试用）`);
  process.exit(0);
}

const paths = hostFilePaths(process.env);
const log = createLogger(paths.hostLogFile.replace(/native-host\.log$/, 'setup.log'));

if (argv.includes('--build')) {
  const built = buildXpi({ log });
  console.log(`已生成离线扩展包：${built.outFile}（v${built.version}，${built.files} 个文件，${built.bytes} 字节）`);
}

const bridge = new Bridge({ log });
try {
  await bridge.start();
} catch (e) {
  console.error(`无法启动本机桥接：${e?.message || e}`);
  process.exit(1);
}
const hostInfo = registerNativeHost({ env: process.env, port: bridge.port, token: bridge.token, log });
await bridge.close();

const ext = extensionInfo();
console.log('');
console.log('本机桥接准备情况：');
console.log(`- 数据目录：${paths.baseDir}`);
console.log(`- 宿主启动器：${paths.launcherPath}`);
console.log(`- 宿主清单：${paths.manifestFile}`);
console.log(`- 已注册位置：${hostInfo.registered.join('、') || '无'}`);
if (hostInfo.errors.length) console.log(`- 错误：${hostInfo.errors.join('；')}`);
console.log(`- 扩展入口：${ext.manifestPath}${ext.manifestExists ? '' : '（不存在）'}`);
if (ext.xpiPath) console.log(`- 离线安装包：${ext.xpiPath}`);
console.log('- 说明：真正的端口与令牌会在 MiniMax Code 启动 MCP 服务时重新写入启动器；此处注册的宿主路径保持不变。');
console.log('');
console.log(buildSetupGuide({ hostInfo, log }));
