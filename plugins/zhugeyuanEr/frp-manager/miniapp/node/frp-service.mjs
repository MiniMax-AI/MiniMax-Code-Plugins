// @ts-check
/**
 * frp 服务与连通性：读 LaunchAgent、启停重启、校验配置、读日志、做连通性自检。
 *
 * 所有命令都用 execFile 传固定参数，不经过 shell；页面不能传路径或命令，只能选动作。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import net from 'node:net';

const execFileAsync = promisify(execFile);

/** 公网入口地址：默认留空，由用户在面板里填，或用 FRP_MANAGER_PUBLIC_URL 指定。 */
export const DEFAULT_PUBLIC_URL = process.env.FRP_MANAGER_PUBLIC_URL || '';
const MAX_LOG_BYTES = 512 * 1024;
const ANSI_RE = /\u001b\[[0-9;]*m/g;
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
/** @type {Map<string, {at: number, value: string, error: string | null}>} */
const versionCache = new Map();

export class ServiceError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 409) {
    super(message);
    this.name = 'ServiceError';
    this.status = status;
  }
}

async function run(command, args, { timeout = 10000 } = {}) {
  const display = [command, ...args].map((part) => (/[\s"']/.test(part) ? JSON.stringify(part) : part)).join(' ');
  try {
    const { stdout, stderr } = await execFileAsync(command, args, { timeout, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
    return { code: 0, stdout: String(stdout || ''), stderr: String(stderr || ''), command: display, timedOut: false };
  } catch (error) {
    return {
      code: typeof error.code === 'number' ? error.code : 1,
      // 字符串形式的 code 是 errno（例如 ENOENT / EACCES），调用方靠它给出人话。
      errno: typeof error.code === 'string' ? error.code : null,
      stdout: String(error.stdout || ''),
      stderr: String(error.stderr || error.message || ''),
      command: display,
      timedOut: Boolean(error.killed),
    };
  }
}

function pick(text, re) {
  const match = re.exec(text);
  return match ? match[1].trim() : null;
}

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseLstart(text) {
  const match = /^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/.exec(String(text).trim());
  if (!match) return null;
  const month = MONTHS[match[1]];
  if (month === undefined) return null;
  return new Date(Number(match[6]), month, Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5]));
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = Math.floor(seconds % 60);
  if (days) return days + ' 天 ' + hours + ' 小时';
  if (hours) return hours + ' 小时 ' + minutes + ' 分';
  if (minutes) return minutes + ' 分 ' + rest + ' 秒';
  return rest + ' 秒';
}

/**
 * 读一份 plist，返回解析后的 JSON；读不到就抛错。
 * @param {string} path
 */
export async function readPlistJson(path) {
  const result = await run('plutil', ['-convert', 'json', '-o', '-', path], { timeout: 5000 });
  if (result.code !== 0) throw new Error(result.stderr.trim() || 'plutil 读取失败');
  return JSON.parse(result.stdout);
}

/**
 * 从 LaunchAgent 读出服务标签、frpc 可执行文件、配置和日志路径。
 * overrides 里的值优先，其次是环境变量（仅调试用），最后才从 plist 推导。
 * useEnv 为 false 时完全不读环境变量，多实例场景下避免互相串味。
 * @param {NodeJS.ProcessEnv} [env]
 * @param {any} [overrides]
 * @param {boolean} [useEnv]
 */
export async function resolveTargets(env = process.env, overrides = {}, useEnv = true) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
  const pick = (value, key) => {
    if (value) return String(value);
    return useEnv ? String(env[key] || '') : '';
  };
  const targets = {
    domain: String(overrides.domain || '') || 'gui/' + uid,
    uid,
    plistPath: useEnv
      ? (pick(overrides.plistPath, 'FRP_MANAGER_PLIST') || join(homedir(), 'Library/LaunchAgents/local.multica.frpc.plist'))
      : String(overrides.plistPath || ''),
    label: pick(overrides.label, 'FRP_MANAGER_LABEL'),
    binaryPath: pick(overrides.binaryPath, 'FRP_MANAGER_BINARY'),
    configPath: pick(overrides.configPath, 'FRP_MANAGER_CONFIG'),
    logPath: pick(overrides.logPath, 'FRP_MANAGER_LOG'),
    runAtLoad: /** @type {boolean|null} */ (null),
    keepAlive: /** @type {boolean|null} */ (null),
    plistFound: false,
    /** @type {string|null} */
    plistError: null,
  };

  if (targets.plistPath) {
    try {
      const plist = await readPlistJson(targets.plistPath);
      targets.plistFound = true;
      if (!targets.label && plist.Label) targets.label = String(plist.Label);
      const args = Array.isArray(plist.ProgramArguments) ? plist.ProgramArguments.map(String) : [];
      if (!targets.binaryPath && args[0]) targets.binaryPath = args[0];
      if (!targets.configPath) {
        const at = args.indexOf('-c');
        if (at >= 0 && args[at + 1]) targets.configPath = args[at + 1];
      }
      if (!targets.logPath) targets.logPath = String(plist.StandardOutPath || plist.StandardErrorPath || '');
      targets.runAtLoad = plist.RunAtLoad === true;
      targets.keepAlive = plist.KeepAlive === true || (Boolean(plist.KeepAlive) && typeof plist.KeepAlive === 'object');
    } catch (error) {
      targets.plistError = String(error && error.message ? error.message : error);
    }
  }

  if (!targets.configPath && useEnv) targets.configPath = join(homedir(), 'Library/Application Support/Multica Local/frp/frpc.toml');
  if (targets.configPath) {
    if (!targets.logPath) targets.logPath = join(dirname(targets.configPath), 'frpc.log');
    if (!targets.binaryPath) targets.binaryPath = join(dirname(targets.configPath), 'frpc');
  }
  if (!targets.label) targets.label = useEnv ? 'local.multica.frpc' : '';
  return targets;
}

/**
 * 轻量探测：只看 launchd 里这个作业在不在、跑没跑，不读版本也不查自启。
 * 给实例列表用，避免为了一个列表把每个实例都跑一遍完整体检。
 * @param {any} targets
 */
export async function probeService(targets) {
  const out = { loaded: false, state: 'unloaded', pid: /** @type {number|null} */ (null), error: /** @type {string|null} */ (null) };
  if (!targets.label) return out;
  const print = await run('launchctl', ['print', targets.domain + '/' + targets.label], { timeout: 8000 });
  if (print.code !== 0) return out;
  out.loaded = true;
  out.state = pick(print.stdout, /^\s*state = (.+)$/m) || 'unknown';
  const pid = Number(pick(print.stdout, /^\s*pid = (\d+)$/m));
  out.pid = Number.isInteger(pid) && pid > 0 ? pid : null;
  return out;
}

/**
 * @param {any} targets
 * @param {{configMtime?: string|null}} [options]
 */
export async function getStatus(targets, { configMtime = null } = {}) {
  const status = {
    loaded: false,
    state: 'unloaded',
    pid: /** @type {number|null} */ (null),
    runs: /** @type {number|null} */ (null),
    lastExitCode: /** @type {string|null} */ (null),
    startedAt: /** @type {string|null} */ (null),
    uptimeSeconds: /** @type {number|null} */ (null),
    uptimeText: '',
    version: '',
    versionError: /** @type {string|null} */ (null),
    autostart: { configured: Boolean(targets.plistFound), runAtLoad: targets.runAtLoad, disabled: false, known: /** @type {boolean|null} */ (null) },
    configPendingRestart: /** @type {boolean|null} */ (null),
    error: /** @type {string|null} */ (null),
  };

  // 服务标签为空时不能拼出 `gui/<uid>/` 这种半截目标：
  // launchctl print 会把整个域的清单当成这个服务的状态，报成「已加载」。
  if (!targets.label) {
    status.error = '这个实例没有 launchd 服务标签，无法查询或管理服务';
    return status;
  }

  const print = await run('launchctl', ['print', targets.domain + '/' + targets.label], { timeout: 8000 });
  if (print.code === 0) {
    status.loaded = true;
    status.state = pick(print.stdout, /^\s*state = (.+)$/m) || 'unknown';
    const pid = Number(pick(print.stdout, /^\s*pid = (\d+)$/m));
    status.pid = Number.isInteger(pid) && pid > 0 ? pid : null;
    const runs = Number(pick(print.stdout, /^\s*runs = (\d+)$/m));
    status.runs = Number.isInteger(runs) ? runs : null;
    status.lastExitCode = pick(print.stdout, /^\s*last exit code = (.+)$/m);
  } else if (!targets.plistFound) {
    status.error = '没有找到 LaunchAgent 配置文件，无法管理服务';
  }

  if (status.pid) {
    const ps = await run('ps', ['-p', String(status.pid), '-o', 'lstart='], { timeout: 5000 });
    const started = parseLstart(ps.stdout);
    if (started) {
      status.startedAt = started.toISOString();
      status.uptimeSeconds = Math.max(0, Math.round((Date.now() - started.getTime()) / 1000));
      status.uptimeText = formatDuration(status.uptimeSeconds);
    }
  }

  if (!targets.binaryPath) {
    status.versionError = '这个实例没有 frpc 可执行文件路径';
  } else {
    const cached = versionCache.get(targets.binaryPath);
    if (cached && Date.now() - cached.at < 60000) {
      status.version = cached.value;
      status.versionError = cached.error;
    } else {
      const version = await run(targets.binaryPath, ['--version'], { timeout: 8000 });
      const value = version.code === 0 ? version.stdout.trim() : '';
      const error = version.code === 0
        ? null
        : (version.errno === 'ENOENT'
          ? '找不到 frpc 可执行文件：' + targets.binaryPath
          : (version.stderr.trim() || '无法读取 frpc 版本'));
      versionCache.set(targets.binaryPath, { at: Date.now(), value, error });
      status.version = value;
      status.versionError = error;
    }
  }

  const disabled = await run('launchctl', ['print-disabled', targets.domain], { timeout: 8000 });
  if (disabled.code === 0) {
    const match = new RegExp('"' + escapeRe(targets.label) + '"\\s*=>\\s*(enabled|disabled)').exec(disabled.stdout);
    status.autostart.known = Boolean(match);
    status.autostart.disabled = Boolean(match && match[1] === 'disabled');
  }

  if (configMtime && status.startedAt) {
    status.configPendingRestart = new Date(configMtime).getTime() > new Date(status.startedAt).getTime() + 1000;
  }
  return status;
}

function requirePlist(targets) {
  if (!targets.plistFound) throw new ServiceError('没有找到 LaunchAgent 配置文件，无法管理服务');
  // 标签为空时 bootout/bootstrap 的目标会退化成整个域（gui/<uid>/），会波及域里其他服务，
  // 所以宁可拒绝，也不能拿半截目标去动 launchd。
  if (!targets.label) throw new ServiceError('这个实例没有 launchd 服务标签，为避免误伤其他服务，已拒绝操作');
}

function publicCommands(commands) {
  return commands.map((item) => ({
    command: item.command,
    code: item.code,
    output: (item.stdout + item.stderr).trim().slice(0, 4000),
  }));
}

function failureMessage(commands) {
  const failed = commands.find((item) => item.code !== 0);
  if (!failed) return '操作失败';
  const detail = (failed.stdout + failed.stderr).trim();
  return '命令执行失败：' + (failed.timedOut ? '超时' : detail || '退出码 ' + failed.code);
}

function assertNotDisabled(status) {
  if (status.autostart.disabled) {
    throw new ServiceError('这个服务在 launchd 里被停用了（关闭了登录自启），launchd 会拒绝加载它。请先打开「登录时自动启动」，再启动或重启。');
  }
}

/**
 * 让服务重新加载并运行：已加载就先卸载，再从 LaunchAgent 加载。
 * 用 kickstart 重启会被 launchd 的重启节流卡住十几秒（本机 frp 配了 15 秒），卸载再加载不受节流限制，中断更短。
 * @param {any} targets @param {any[]} commands @param {any} before
 */
async function reload(targets, commands, before) {
  if (before.loaded) {
    const out = await run('launchctl', ['bootout', targets.domain + '/' + targets.label], { timeout: 20000 });
    commands.push(out);
    if (out.code !== 0) return false;
  }
  const boot = await run('launchctl', ['bootstrap', targets.domain, targets.plistPath], { timeout: 20000 });
  commands.push(boot);
  return boot.code === 0;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * 加载之后 launchd 会先报 xpcproxy 再转成 running，这里等它稳定下来再判断结果。
 * @param {any} targets
 */
async function waitForRunning(targets) {
  let status = await getStatus(targets);
  for (let attempt = 0; attempt < 12 && !(status.loaded && status.state === 'running'); attempt += 1) {
    await sleep(250);
    status = await getStatus(targets);
  }
  return status;
}

function runningResult(commands, status, okMessage) {
  const allOk = commands.every((item) => item.code === 0);
  if (allOk && status.loaded && status.state === 'running') {
    return { ok: true, noop: false, message: okMessage, commands: publicCommands(commands), status };
  }
  return {
    ok: false,
    noop: false,
    message: allOk ? '命令已执行，但服务没有进入运行状态' : failureMessage(commands),
    commands: publicCommands(commands),
    status,
  };
}

export async function startService(targets) {
  requirePlist(targets);
  const before = await getStatus(targets);
  if (before.loaded && before.state === 'running') {
    return { ok: true, noop: true, message: '服务已在运行', commands: [], status: before };
  }
  assertNotDisabled(before);
  const commands = [];
  const reloaded = await reload(targets, commands, before);
  return runningResult(commands, reloaded ? await waitForRunning(targets) : await getStatus(targets), '服务已启动');
}

export async function stopService(targets) {
  requirePlist(targets);
  const before = await getStatus(targets);
  if (!before.loaded) {
    return { ok: true, noop: true, message: '服务没有加载，无需停止', commands: [], status: before };
  }
  const commands = [await run('launchctl', ['bootout', targets.domain + '/' + targets.label])];
  const ok = commands.every((item) => item.code === 0);
  const after = ok
    ? (targets.runAtLoad === false
      ? '服务已停止；这个 LaunchAgent 没有 RunAtLoad，登录时不会自动启动，需要手动启动'
      : '服务已停止，下次登录 macOS 时会自动启动')
    : failureMessage(commands);
  return { ok, noop: false, message: after, commands: publicCommands(commands), status: await getStatus(targets) };
}

export async function restartService(targets) {
  requirePlist(targets);
  const before = await getStatus(targets);
  assertNotDisabled(before);
  const commands = [];
  const reloaded = await reload(targets, commands, before);
  return runningResult(commands, reloaded ? await waitForRunning(targets) : await getStatus(targets), '服务已重启');
}

/** @param {any} targets @param {boolean} enabled */
export async function setAutostart(targets, enabled) {
  requirePlist(targets);
  const commands = [await run('launchctl', [enabled ? 'enable' : 'disable', targets.domain + '/' + targets.label])];
  const ok = commands.every((item) => item.code === 0);
  // launchd 的 enable/disable 只管「这个作业允不允许加载」，登录时会不会自动启动要看 plist 的 RunAtLoad。
  // 没有 RunAtLoad 时不能说「已恢复登录时自动启动」，那是不成立的承诺。
  const noRunAtLoad = targets.runAtLoad === false;
  let message;
  if (!ok) message = failureMessage(commands);
  else if (!enabled) message = noRunAtLoad ? '已在 launchd 里停用这个作业（它本来就没有 RunAtLoad，登录时不会自动启动）' : '已关闭登录时自动启动';
  else message = noRunAtLoad ? '已在 launchd 里恢复这个作业，但它的 LaunchAgent 没有 RunAtLoad，登录时仍不会自动启动' : '已恢复登录时自动启动';
  return {
    ok,
    noop: false,
    message,
    commands: publicCommands(commands),
    status: await getStatus(targets),
  };
}

/**
 * 用 frpc verify 校验一份配置文本，不碰正式配置文件。
 * @param {any} targets @param {string} text @param {string} tmpDir
 */
export async function verifyConfigText(targets, text, tmpDir) {
  if (!targets.binaryPath) return { ok: false, message: '找不到 frpc 可执行文件，无法校验配置' };
  try {
    const info = await stat(targets.binaryPath);
    if (!info.isFile()) return { ok: false, message: 'frpc 可执行文件路径不是普通文件：' + targets.binaryPath };
    await access(targets.binaryPath, constants.X_OK);
  } catch {
    return { ok: false, message: '找不到可执行的 frpc：' + targets.binaryPath };
  }
  await mkdir(tmpDir, { recursive: true });
  const tmp = join(tmpDir, 'verify-' + process.pid + '-' + Date.now() + '.toml');
  await writeFile(tmp, text, { mode: 0o600 });
  try {
    const result = await run(targets.binaryPath, ['verify', '-c', tmp], { timeout: 15000 });
    const output = (result.stdout + result.stderr).trim().split(tmp).join('frpc.toml');
    return { ok: result.code === 0, message: output || (result.code === 0 ? '配置校验通过' : '配置校验失败') };
  } finally {
    await rm(tmp, { force: true });
  }
}

/** @param {any} targets @param {number} [lines] */
export async function readLogs(targets, lines = 200) {
  const info = {
    path: targets.logPath,
    exists: false,
    lines: /** @type {string[]} */ ([]),
    truncated: false,
    size: 0,
    mtime: /** @type {string|null} */ (null),
    error: /** @type {string|null} */ (null),
  };
  let info0;
  try {
    info0 = await stat(targets.logPath);
  } catch {
    return info;
  }
  info.exists = true;
  info.size = info0.size;
  info.mtime = info0.mtime.toISOString();
  const start = Math.max(0, info0.size - MAX_LOG_BYTES);
  info.truncated = start > 0;
  const length = Math.min(info0.size, MAX_LOG_BYTES);
  const buffer = Buffer.alloc(length);
  if (length > 0) {
    const handle = await open(targets.logPath, 'r');
    try {
      await handle.read(buffer, 0, length, start);
    } finally {
      await handle.close();
    }
  }
  const all = buffer.toString('utf8').replace(ANSI_RE, '').split('\n');
  if (all.length && all[all.length - 1] === '') all.pop();
  const want = Math.max(1, Math.min(Number(lines) || 200, 2000));
  info.lines = all.slice(-want);
  return info;
}

function connectOnce(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (ok, error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, ms: Date.now() - started, error: ok ? null : error });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true, null));
    socket.once('timeout', () => finish(false, '连接超时'));
    socket.once('error', (error) => finish(false, error && error.code ? error.code : '连接失败'));
  });
}

async function probeUrl(url) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { 'user-agent': 'frp-manager-miniapp' } });
    try { await response.body?.cancel(); } catch { /* 响应体不需要读 */ }
    return { ok: response.status >= 200 && response.status < 400, status: response.status, ms: Date.now() - started, error: null };
  } catch (error) {
    const reason = error && error.name === 'AbortError' ? '请求超时' : (error && error.cause && error.cause.code) || (error && error.message) || '请求失败';
    return { ok: false, status: null, ms: Date.now() - started, error: String(reason) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 连通性自检：本地端口是否在监听、frps 是否连得上、公网入口是否正常。
 * @param {any} model @param {string} publicUrl
 */
export async function checkConnectivity(model, publicUrl) {
  const results = {
    frps: /** @type {any} */ (null),
    proxies: model.proxies.map((proxy) => ({ name: proxy.name, target: proxy.localIP + ':' + proxy.localPort, ok: /** @type {boolean|null} */ (null), ms: 0, error: /** @type {string|null} */ (null) })),
    public: /** @type {any} */ (null),
  };
  const tasks = [];
  if (model.serverAddr && Number.isInteger(model.serverPort)) {
    tasks.push(connectOnce(model.serverAddr, model.serverPort, 3000).then((result) => {
      results.frps = { target: model.serverAddr + ':' + model.serverPort, ...result };
    }));
  }
  model.proxies.forEach((proxy, index) => {
    if (!proxy.localIP || !Number.isInteger(proxy.localPort)) return;
    tasks.push(connectOnce(proxy.localIP, proxy.localPort, 1500).then((result) => {
      results.proxies[index] = { name: proxy.name, target: proxy.localIP + ':' + proxy.localPort, ...result };
    }));
  });
  if (publicUrl) {
    tasks.push(probeUrl(publicUrl).then((result) => { results.public = { url: publicUrl, ...result }; }));
  }
  await Promise.all(tasks);
  return results;
}
