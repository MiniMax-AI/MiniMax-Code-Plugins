// @ts-check
/**
 * 采集本机 frp 状态与配置改动预览，输出一段 JSON 到 stdout。
 *
 * 只读：不写 frpc.toml，不启停 frpc，不动 LaunchAgent。
 * 改动预览会跑一次 frpc verify，但校验对象是临时副本。
 * 密钥不进输出：鉴权 Token 与隧道密钥只给「是否已配置」的布尔值。
 *
 * 一个实例 = 一个 frp 服务端在本机的对应物（自己的 plist、frpc.toml、日志）。
 * frpc 一份配置只能连一个 frps，所以多服务端在本机就是多实例。
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  applyChanges, describeChanges, maskModel, mergeChanges, parseDocument, readModel, validateModel,
} from '../../../miniapp/node/frp-config.mjs';
import {
  DEFAULT_PUBLIC_URL, checkConnectivity, getStatus, probeService, readLogs, resolveTargets, verifyConfigText,
} from '../../../miniapp/node/frp-service.mjs';
import { readRegistry, safeId, targetsForInstance } from '../../../miniapp/node/frp-instances.mjs';

/** 插件数据目录：Mini App 的注册表、备份和设置都在这里。 */
function dataDir() {
  return process.env.FRP_MANAGER_DATA_DIR
    || join(homedir(), '.minimax/v2/plugin-data/liveboards/frp-manager');
}

/**
 * 某个实例的备份目录。Mini App 按实例分目录存备份，互不干扰。
 * @param {string} id
 */
function backupDirFor(id) {
  return join(dataDir(), 'instances', safeId(id, 'instance'), 'backups');
}

/** @param {string} dir */
async function listBackups(dir) {
  /** @type {any[]} */
  const items = [];
  /** @type {string[]} */
  let names = [];
  try {
    names = (await readdir(dir)).filter((name) => /^frpc\.[A-Za-z0-9._-]+\.toml$/.test(name));
  } catch {
    return { count: 0, latest: null, items: [] };
  }
  for (const name of names) {
    try {
      const info = await stat(join(dir, name));
      if (!info.isFile()) continue;
      items.push({ id: name.slice('frpc.'.length, -'.toml'.length), size: info.size, mtime: info.mtime.toISOString() });
    } catch {
      // 读不到的条目跳过，不让一份坏备份把整份快照打断。
    }
  }
  items.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
  return { count: items.length, latest: items[0] || null, items: items.slice(0, 5) };
}

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {Record<string, string|boolean>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') { out.check = true; continue; }
    if (arg === '--changes') { out.changes = argv[i + 1] || ''; i += 1; continue; }
    if (arg === '--instance') { out.instance = argv[i + 1] || ''; i += 1; continue; }
    if (arg === '--public-url') { out.publicUrl = argv[i + 1] || ''; i += 1; continue; }
    if (arg === '--config') { out.config = argv[i + 1] || ''; i += 1; continue; }
    if (arg === '--backups-dir') { out.backupsDir = argv[i + 1] || ''; i += 1; continue; }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const registry = await readRegistry(dataDir());

/** 每个实例一行概要。 */
async function summary(instance) {
  const targets = await targetsForInstance(instance, process.env);
  const probe = await probeService(targets);
  return {
    id: instance.id,
    name: instance.name,
    label: instance.label,
    configPath: targets.configPath,
    state: probe.state,
    loaded: probe.loaded,
    pid: probe.pid,
    active: instance.id === registry.activeId,
  };
}

/** 读某个实例的配置。 */
async function loadConfig(targets) {
  let text = '';
  let exists = false;
  let mtime = null;
  try {
    text = await readFile(targets.configPath, 'utf8');
    exists = true;
    const info = await stat(targets.configPath);
    mtime = info.mtime.toISOString();
  } catch {
    return { exists: false, editable: false, problems: [], model: null, raw: null, doc: null, mtime: null };
  }
  const doc = parseDocument(text);
  const raw = readModel(doc);
  return {
    exists,
    editable: doc.problems.length === 0,
    problems: doc.problems,
    model: maskModel(raw),
    raw,
    doc,
    text,
    mtime,
  };
}

/** @param {any} model */
function tunnelList(model) {
  if (!model) return [];
  return model.proxies.map((proxy) => ({
    name: proxy.name,
    type: proxy.type,
    localIP: proxy.localIP,
    localPort: proxy.localPort,
    useEncryption: proxy.useEncryption,
    secretKeySet: proxy.secretKeySet === true,
  }));
}

/** @param {any} model */
function configSummary(model) {
  if (!model) return null;
  return {
    serverAddr: model.serverAddr,
    serverPort: model.serverPort,
    authMethod: model.authMethod,
    authTokenSet: model.authTokenSet === true,
    tlsEnable: model.tlsEnable,
    logLevel: model.logLevel,
  };
}

const instances = await Promise.all(registry.instances.map(summary));

// 选中的实例：默认当前实例，也可用 --instance 指定。
const wanted = String(args.instance || registry.activeId);
const instance = registry.instances.find((item) => item.id === wanted) || registry.instances[0];
if (!instance) {
  console.error(JSON.stringify({ ok: false, error: '注册表里没有任何实例' }));
  process.exit(1);
}

const targets = await targetsForInstance(instance, process.env);
if (args.config) targets.configPath = String(args.config);
const info = await loadConfig(targets);
const service = await getStatus(targets, { configMtime: info.mtime });

const result = {
  generatedAt: new Date().toISOString(),
  instance: { id: instance.id, name: instance.name, label: instance.label },
  instances,
  activeInstance: registry.activeId,
  service: {
    loaded: service.loaded,
    state: service.state,
    pid: service.pid,
    uptimeText: service.uptimeText,
    version: service.version,
    autostart: {
      configured: service.autostart.configured,
      runAtLoad: service.autostart.runAtLoad,
      disabled: service.autostart.disabled,
    },
    configPendingRestart: service.configPendingRestart,
    error: service.error,
  },
  config: {
    exists: info.exists,
    editable: info.editable,
    problems: info.problems,
    mtime: info.mtime,
    summary: configSummary(info.model),
  },
  tunnels: tunnelList(info.model),
  connectivity: null,
  backups: await listBackups(args.backupsDir ? String(args.backupsDir) : backupDirFor(instance.id)),
};

if (args.check) {
  const publicUrl = args.publicUrl ? String(args.publicUrl) : DEFAULT_PUBLIC_URL;
  const checked = await checkConnectivity(info.raw || { serverAddr: '', serverPort: 0, proxies: [] }, publicUrl);
  result.connectivity = {
    checkedAt: new Date().toISOString(),
    frps: checked.frps,
    proxies: checked.proxies,
    public: checked.public,
  };
}

if (args.changes !== undefined) {
  let body;
  try {
    body = JSON.parse(String(args.changes));
  } catch {
    console.error(JSON.stringify({ ok: false, error: '--changes 需要一段合法 JSON' }));
    process.exit(1);
  }
  if (!info.raw) {
    console.error(JSON.stringify({ ok: false, error: '配置文件不存在或无法读取' }));
    process.exit(1);
  }
  try {
    const next = mergeChanges(info.raw, body);
    const { errors, warnings } = validateModel(next);
    const changes = describeChanges(info.raw, next);
    let verify = null;
    if (!errors.length) {
      const applied = applyChanges(info.doc, info.raw, next);
      verify = await verifyConfigText(targets, applied.text, join(dataDir(), 'instances', safeId(instance.id, 'instance'), 'tmp'));
    }
    result.review = { changes, errors, warnings, verify, saved: false };
  } catch (error) {
    result.review = { changes: [], errors: [String(error && error.message ? error.message : error)], warnings: [], verify: null, saved: false };
  }
}

console.log(JSON.stringify(result, null, 2));
