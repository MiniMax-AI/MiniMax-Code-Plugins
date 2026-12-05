// @ts-check
/**
 * frpc 实例注册表：一个实例 = 一个 frp 服务端在本机的对应物。
 *
 * 每个实例有自己的 LaunchAgent plist、frpc.toml、日志和备份目录；
 * frpc 一份配置只能连一个 frps，所以「多服务端」在本机就是「多实例」。
 * 注册表存在插件数据目录的 instances.json 里，备份按实例分目录，互不串味。
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readPlistJson, resolveTargets } from './frp-service.mjs';

export const REGISTRY_VERSION = 1;
export const REGISTRY_FILE = 'instances.json';
export const MAX_INSTANCES = 20;

/** 实例 id 会拼进数据目录路径，只允许小写字母数字和 . _ -，最长 64 个字符。 */
export const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** 实例 id：小写字母数字加 . _ -，符合插件命名规则。 */
export function instanceId(label) {
  const raw = String(label || '').trim().toLowerCase();
  const slug = raw
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+/g, '-')
    .replace(/-+$/, '')
    .slice(0, 64)
    .replace(/-+$/, '');
  return slug || 'instance';
}

/**
 * 注册表里的 id 不可信（可能被手改过），不合规就退回 fallback。
 * @param {any} value
 * @param {string} fallback
 */
export function safeId(value, fallback) {
  const text = String(value || '');
  return ID_RE.test(text) ? text : fallback;
}

/** @param {any} entry @param {number} index */
function normalizeInstance(entry, index) {
  const label = String(entry?.label || '').trim();
  return {
    id: safeId(entry?.id, instanceId(label || 'instance-' + (index + 1))),
    name: String(entry?.name || label || '实例 ' + (index + 1)),
    label,
    plistPath: String(entry?.plistPath || ''),
    configPath: String(entry?.configPath || ''),
    binaryPath: String(entry?.binaryPath || ''),
    logPath: String(entry?.logPath || ''),
    addedAt: String(entry?.addedAt || ''),
  };
}

/**
 * 读注册表；文件不存在时用环境变量/默认 plist 生成第一个实例。
 * @param {string} dataDir
 * @param {NodeJS.ProcessEnv} [env]
 */
export async function readRegistry(dataDir, env = process.env) {
  const file = join(dataDir, REGISTRY_FILE);
  /** @type {any} */
  let stored = null;
  try {
    stored = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    stored = null;
  }
  if (stored && Array.isArray(stored.instances) && stored.instances.length) {
    const instances = stored.instances.map(normalizeInstance);
    const activeId = instances.some((item) => item.id === stored.activeId) ? stored.activeId : instances[0].id;
    return { version: REGISTRY_VERSION, activeId, instances };
  }
  const defaults = await resolveTargets(env);
  const first = normalizeInstance({
    id: instanceId(defaults.label),
    name: '默认实例',
    label: defaults.label,
    plistPath: defaults.plistPath,
    configPath: defaults.configPath,
    binaryPath: defaults.binaryPath,
    logPath: defaults.logPath,
  }, 0);
  return { version: REGISTRY_VERSION, activeId: first.id, instances: [first] };
}

/**
 * 写注册表。
 * @param {string} dataDir
 * @param {any} registry
 */
export async function writeRegistry(dataDir, registry) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, REGISTRY_FILE), JSON.stringify(registry, null, 2), { mode: 0o600 });
}

/**
 * 扫描 LaunchAgents 目录里所有跑 frpc 的作业。
 * 只读：读 plist 才知道 ProgramArguments，不执行里面的任何东西。
 * @param {string} [dir]
 */
export async function discoverFrpcPlists(dir = join(homedir(), 'Library/LaunchAgents')) {
  /** @type {any[]} */
  const found = [];
  /** @type {string[]} */
  let names = [];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.plist'));
  } catch {
    return found;
  }
  for (const name of names) {
    const plistPath = join(dir, name);
    try {
      const plist = await readPlistJson(plistPath);
      const args = Array.isArray(plist.ProgramArguments) ? plist.ProgramArguments.map(String) : [];
      const binary = args[0] || '';
      if (!/frpc/i.test(binary)) continue;
      const at = args.indexOf('-c');
      const label = String(plist.Label || '');
      // 没有 Label 的 plist 不是能管理的 launchd 作业：拼不出 launchctl 目标，跳过。
      if (!label) continue;
      found.push({
        plistPath,
        label,
        binaryPath: binary,
        configPath: at >= 0 && args[at + 1] ? args[at + 1] : '',
        logPath: String(plist.StandardOutPath || plist.StandardErrorPath || ''),
        runAtLoad: plist.RunAtLoad === true,
      });
    } catch {
      // 读不了的 plist 当作不是 frpc 实例，跳过。
    }
  }
  found.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  return found;
}

/**
 * 把一个发现到的 plist 变成可注册的实例条目。
 * @param {any} found
 * @param {number} index
 */
export function instanceFromFound(found, index) {
  return normalizeInstance({
    id: instanceId(found.label || 'instance-' + (index + 1)),
    name: found.label || '实例 ' + (index + 1),
    label: found.label,
    plistPath: found.plistPath,
    configPath: found.configPath,
    binaryPath: found.binaryPath,
    logPath: found.logPath,
  }, index);
}

/**
 * 注册一个实例。已存在同 id 的就替换（允许用户改名字）。
 * @param {any} registry
 * @param {any} entry
 */
export function addInstance(registry, entry) {
  const instance = normalizeInstance(entry, registry.instances.length);
  const index = registry.instances.findIndex((item) => item.id === instance.id);
  if (index >= 0) {
    const existing = registry.instances[index];
    // 同 id 就替换只适合「改名」：指向别的配置时静默替换会让一个实例悄悄换掉被管理的服务。
    const sameTarget = (!instance.plistPath || instance.plistPath === existing.plistPath)
      && (!instance.configPath || instance.configPath === existing.configPath);
    if (!sameTarget) {
      throw new Error('已经有一个叫「' + existing.name + '」的实例指向别的配置（'
        + (existing.configPath || existing.plistPath) + '）。请换一个服务标签，或先把那个实例移除。');
    }
    // 新条目里留空的字段沿用原来的，否则「只改个名字」会把 LaunchAgent 和日志路径清掉。
    registry.instances[index] = {
      ...existing,
      ...instance,
      plistPath: instance.plistPath || existing.plistPath,
      configPath: instance.configPath || existing.configPath,
      binaryPath: instance.binaryPath || existing.binaryPath,
      logPath: instance.logPath || existing.logPath,
    };
  } else {
    if (registry.instances.length >= MAX_INSTANCES) throw new Error('实例数量已达上限（' + MAX_INSTANCES + ' 个）');
    registry.instances.push(instance);
  }
  registry.activeId = instance.id;
  return registry;
}

/**
 * 移除一个实例。至少要留一个。
 * @param {any} registry
 * @param {string} id
 */
export function removeInstance(registry, id) {
  const index = registry.instances.findIndex((item) => item.id === id);
  if (index < 0) throw new Error('没有这个实例');
  if (registry.instances.length <= 1) throw new Error('至少要保留一个实例');
  registry.instances.splice(index, 1);
  if (!registry.instances.some((item) => item.id === registry.activeId)) registry.activeId = registry.instances[0].id;
  return registry;
}

/**
 * 某个实例的启动目标。已注册的实例用注册表里的路径，不读环境变量。
 * @param {any} instance
 * @param {NodeJS.ProcessEnv} [env]
 */
export async function targetsForInstance(instance, env = process.env) {
  // 只有「既没有 plist 也没有配置路径」的实例才允许回落到环境变量，
  // 已登记的实例一律按注册表里的路径解析，避免多实例互相串味。
  const isEnvDefault = !instance.plistPath && !instance.configPath;
  const targets = await resolveTargets(env, {
    label: instance.label,
    plistPath: instance.plistPath,
    configPath: instance.configPath,
    binaryPath: instance.binaryPath,
    logPath: instance.logPath,
  }, isEnvDefault);
  return targets;
}
