import fs from 'node:fs';
import path from 'node:path';
import { EXTENSION_DIR, DIST_DIR, xpiFileName } from './paths.mjs';

export function extensionInfo() {
  const manifestPath = path.join(EXTENSION_DIR, 'manifest.json');
  let version = '';
  try {
    version = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).version || '';
  } catch {}
  const xpiName = version ? xpiFileName(version) : '';
  const xpiPath = xpiName ? path.join(DIST_DIR, xpiName) : '';
  return {
    manifestPath,
    manifestExists: fs.existsSync(manifestPath),
    xpiPath: xpiPath && fs.existsSync(xpiPath) ? xpiPath : '',
    version,
  };
}

export function buildSetupGuide({ hostInfo, log = () => {} } = {}) {
  const ext = extensionInfo();
  const lines = [];
  lines.push('🧩 NEEDS_HUMAN (load_extension)');
  lines.push('');
  lines.push('Firefox 扩展还没有连接到 MiniMax Code 的本机桥接。');
  if (hostInfo?.ok) {
    lines.push(`桥接状态：本机 Native Messaging 宿主已注册（${hostInfo.manifestPaths.join('、')}）。`);
  } else {
    const errs = Array.isArray(hostInfo?.errors) && hostInfo.errors.length ? hostInfo.errors.join('；') : '尚不可用';
    lines.push(`桥接状态：本机 Native Messaging 宿主注册未完成：${errs}。`);
    if (hostInfo?.launcherPath) lines.push(`启动器：${hostInfo.launcherPath}`);
  }
  lines.push('');
  lines.push('请让用户在 Firefox 里完成以下步骤：');
  lines.push(`1. 打开 Firefox，在地址栏打开 about:debugging#/runtime/this-firefox，点「临时载入附加组件…」，选择这个文件：${ext.manifestPath}`);
  if (ext.xpiPath) {
    lines.push(`   （也可安装离线包：${ext.xpiPath}。Firefox Developer Edition / Nightly / ESR 可在 about:config 把 xpinstall.signatures.required 设为 false 后安装，重启 Firefox 后仍然保留；Release 版需要 AMO 签名。用 about:debugging 临时载入的扩展在 Firefox 关闭后失效，下次重新载入即可。）`);
  } else {
    lines.push('   （用 about:debugging 临时载入的扩展在 Firefox 关闭后失效，下次重新载入即可；Developer Edition / Nightly / ESR 也可在关闭签名要求后安装签名/未签名 XPI 永久保留。）');
  }
  lines.push('2. 载入后点工具栏上的 MiniMax Code 图标，确认显示绿色 ON（已连接）。');
  lines.push('3. 如果显示 OFF：确认 MiniMax Code 客户端和本插件保持启用，再点弹窗里的「重新连接」。');
  lines.push('4. 用户完成后回复“好了”，再调用 group_status(task="…") 继续。');
  lines.push('');
  lines.push('不要打开内置浏览器或改用其他方式假装完成；等用户确认后再继续。');
  log(`setup guide issued: hostOk=${Boolean(hostInfo?.ok)} manifest=${ext.manifestExists}`);
  return lines.join('\n');
}
