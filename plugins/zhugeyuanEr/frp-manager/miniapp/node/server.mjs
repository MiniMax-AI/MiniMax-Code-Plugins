// @ts-check
/**
 * 本机 FRP 管理 Mini App — Node 入口。
 *
 * 只做路由注册和启动监听；配置、服务状态、日志都在请求里按需读。
 * 密钥只在 Node 里读写：页面默认拿到脱敏值，明文要单独请求。
 *
 * 多实例：一个实例 = 一个 frp 服务端在本机的对应物（自己的 LaunchAgent、
 * frpc.toml、日志和备份目录）。所有接口都按 instance 寻址。
 */
import { createServer } from 'node:http';
import { access, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ConfigError, LOG_LEVELS, PROXY_TYPES, applyChanges, describeChanges, maskModel, maskText,
  mergeChanges, parseDocument, readModel, revealSecret, validateModel,
} from './frp-config.mjs';
import {
  DEFAULT_PUBLIC_URL, ServiceError, checkConnectivity, getStatus, probeService, readLogs, resolveTargets,
  restartService, setAutostart, startService, stopService, verifyConfigText,
} from './frp-service.mjs';
import {
  addInstance, discoverFrpcPlists, instanceFromFound, readRegistry, removeInstance, safeId,
  targetsForInstance, writeRegistry,
} from './frp-instances.mjs';

const MAX_BODY = 64 * 1024;
const MAX_BACKUPS = 30;
const ASSETS = new Map([
  ['/dashboard', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
]);

class HttpError extends Error {
  /** @param {number} status @param {string} code @param {string} message @param {any} [extra] */
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function sendJson(response, status, body) {
  if (response.destroyed || response.writableEnded) return;
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

async function readJson(request) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'body_too_large', '请求内容过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json', '请求不是合法的 JSON');
  }
}

const stamp = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
  '-',
  String(date.getHours()).padStart(2, '0'),
  String(date.getMinutes()).padStart(2, '0'),
  String(date.getSeconds()).padStart(2, '0'),
].join('');

function normalizeUrl(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return '';
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new HttpError(400, 'invalid_argument', '公网入口需要是完整的 http 或 https 地址');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new HttpError(400, 'invalid_argument', '公网入口只支持 http 或 https');
  return url.toString();
}

/**
 * @param {any} context
 * @returns {Promise<{dispose: () => Promise<void>}>}
 */
export async function start(context) {
  const clientRoot = join(context.pluginRoot, 'miniapp', 'client');
  const dataDir = context.dataDir;
  const legacySettingsFile = join(dataDir, 'settings.json');

  let registry = await readRegistry(dataDir);

  /** 每个实例自己的数据目录：备份、设置、校验临时文件都分开放。 */
  function instanceDir(id) {
    return join(dataDir, 'instances', safeId(id, 'instance'));
  }

  /** 手动登记的 frpc 路径会被服务端执行（--version、verify），所以必须真的存在且可执行。 */
  async function assertExecutable(path) {
    let info;
    try {
      info = await stat(path);
    } catch {
      throw new HttpError(400, 'invalid_argument', '找不到这个 frpc 可执行文件：' + path);
    }
    if (!info.isFile()) throw new HttpError(400, 'invalid_argument', '这不是一个普通文件：' + path);
    try {
      await access(path, constants.X_OK);
    } catch {
      throw new HttpError(400, 'invalid_argument', '这个文件没有可执行权限：' + path);
    }
  }

  /** 手动登记的配置文件必须是已经存在的文件：表单只能改现有配置，不会替你新建一份。 */
  async function assertExistingFile(path, what) {
    let info;
    try {
      info = await stat(path);
    } catch {
      throw new HttpError(400, 'invalid_argument', what + '不存在：' + path);
    }
    if (!info.isFile()) throw new HttpError(400, 'invalid_argument', what + '不是普通文件：' + path);
  }

  async function assertLogDir(path) {
    const dir = dirname(path);
    let info;
    try {
      info = await stat(dir);
    } catch {
      throw new HttpError(400, 'invalid_argument', '日志所在目录不存在：' + dir);
    }
    if (!info.isDirectory()) throw new HttpError(400, 'invalid_argument', '日志所在位置不是目录：' + dir);
  }

  async function backupDirFor(id) {
    const dir = join(instanceDir(id), 'backups');
    await mkdir(dir, { recursive: true });
    return dir;
  }

  async function tmpDirFor(id) {
    const dir = join(instanceDir(id), 'tmp');
    await mkdir(dir, { recursive: true });
    return dir;
  }

  async function readSettingsFor(id) {
    const file = join(instanceDir(id), 'settings.json');
    let stored = null;
    try {
      stored = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      stored = null;
    }
    if (!stored || typeof stored.publicUrl !== 'string') {
      // 旧版本只有一份全局设置，迁到第一个实例上。
      let legacy = null;
      try {
        legacy = JSON.parse(await readFile(legacySettingsFile, 'utf8'));
      } catch {
        legacy = null;
      }
      return { publicUrl: typeof legacy?.publicUrl === 'string' ? legacy.publicUrl : DEFAULT_PUBLIC_URL };
    }
    return { publicUrl: stored.publicUrl };
  }

  async function writeSettingsFor(id, settings) {
    const dir = instanceDir(id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'settings.json'), JSON.stringify(settings, null, 2), { mode: 0o600 });
  }

  async function saveRegistry() {
    await writeRegistry(dataDir, registry);
  }

  /** 取实例；不指定就用当前实例。 */
  function pickInstance(id) {
    const wanted = typeof id === 'string' && id ? id : registry.activeId;
    const found = registry.instances.find((item) => item.id === wanted);
    if (!found) throw new HttpError(404, 'instance_not_found', '没有这个实例：' + wanted);
    return found;
  }

  async function targetsFor(instance) {
    return targetsForInstance(instance, process.env);
  }

  async function loadConfig(targets) {
    /** @type {string} */
    let text;
    try {
      text = await readFile(targets.configPath, 'utf8');
    } catch {
      return {
        exists: false, path: targets.configPath, size: 0, mtime: /** @type {string|null} */ (null),
        editable: false, problems: /** @type {any[]} */ ([]), model: null, raw: '',
        error: '配置文件不存在或无法读取',
        doc: null, text: '', rawModel: null,
      };
    }
    const info = await stat(targets.configPath);
    const doc = parseDocument(text);
    const rawModel = readModel(doc);
    return {
      exists: true, path: targets.configPath, size: info.size, mtime: info.mtime.toISOString(),
      editable: doc.problems.length === 0, problems: doc.problems, model: maskModel(rawModel),
      raw: maskText(doc), error: /** @type {string|null} */ (null), doc, text, rawModel,
    };
  }

  function publicConfig(info) {
    return {
      exists: info.exists, path: info.path, size: info.size, mtime: info.mtime,
      editable: info.editable, problems: info.problems, model: info.model, raw: info.raw, error: info.error,
    };
  }

  /** @param {string} dir */
  async function listBackups(dir) {
    /** @type {string[]} */
    let names = [];
    try {
      names = (await readdir(dir)).filter((name) => /^frpc\.[A-Za-z0-9._-]+\.toml$/.test(name));
    } catch {
      return [];
    }
    const items = (await Promise.all(names.map(async (file) => {
      try {
        const info = await stat(join(dir, file));
        if (!info.isFile()) return null;
        return { id: file.slice('frpc.'.length, -'.toml'.length), file, size: info.size, mtime: info.mtime.toISOString() };
      } catch {
        // 读不到的条目当作不存在，别让一个坏文件把整份状态查询打成 500。
        return null;
      }
    }))).filter((item) => item !== null);
    items.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
    return items;
  }

  /**
   * @param {string} dir
   * @param {string} text
   * @param {string} reason
   */
  async function createBackup(dir, text, reason) {
    const now = new Date();
    await mkdir(dir, { recursive: true });
    // 同一秒内连着存两次，文件名会撞；撞了就顺延编号，绝不覆盖掉上一份备份。
    let id = stamp(now) + '-' + reason;
    let file = 'frpc.' + id + '.toml';
    for (let n = 2; n < 100; n += 1) {
      try {
        await stat(join(dir, file));
      } catch {
        break;
      }
      id = stamp(now) + '-' + reason + '-' + n;
      file = 'frpc.' + id + '.toml';
    }
    await writeFile(join(dir, file), text, { mode: 0o600 });
    const items = await listBackups(dir);
    for (const item of items.slice(MAX_BACKUPS)) await rm(join(dir, item.file), { force: true });
    return { id, file, size: Buffer.byteLength(text), mtime: now.toISOString(), reason };
  }

  /**
   * @param {string} path
   * @param {string} text
   */
  async function writeConfig(path, text) {
    let real;
    try {
      real = await realpath(path);
    } catch {
      throw new HttpError(409, 'config_missing', '配置文件不存在，无法写入');
    }
    const info = await stat(real);
    const tmp = real + '.frp-manager.tmp';
    try {
      await writeFile(tmp, text, { mode: info.mode & 0o777 });
      await rename(tmp, real);
    } catch (error) {
      // 写失败时别在 frp 目录里留下半截临时文件。
      await rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  }

  /**
   * 每个实例一行概要，用于顶部的实例切换器和实例列表。
   * @param {any} instance
   */
  async function instanceSummary(instance) {
    const targets = await targetsFor(instance);
    const probe = await probeService(targets);
    return {
      id: instance.id,
      name: instance.name,
      label: instance.label,
      configPath: targets.configPath,
      plistPath: targets.plistPath,
      plistFound: targets.plistFound,
      state: probe.state,
      loaded: probe.loaded,
      pid: probe.pid,
      active: instance.id === registry.activeId,
    };
  }

  async function listInstanceSummaries() {
    return Promise.all(registry.instances.map(instanceSummary));
  }

  /**
   * @param {any} instance
   * @param {string} [instanceId]
   */
  async function buildState(instance, instanceId) {
    const targets = await targetsFor(instance);
    const info = await loadConfig(targets);
    const [service, backups, settings, instances] = await Promise.all([
      getStatus(targets, { configMtime: info.mtime }),
      listBackups(await backupDirFor(instance.id)),
      readSettingsFor(instance.id),
      listInstanceSummaries(),
    ]);
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      instance: { id: instance.id, name: instance.name, label: instance.label },
      instances,
      activeInstance: registry.activeId,
      targets: {
        label: targets.label, domain: targets.domain, plistPath: targets.plistPath,
        configPath: targets.configPath, binaryPath: targets.binaryPath, logPath: targets.logPath,
        plistFound: targets.plistFound, plistError: targets.plistError,
        runAtLoad: targets.runAtLoad, keepAlive: targets.keepAlive,
      },
      service,
      config: publicConfig(info),
      backups,
      settings,
      options: { proxyTypes: PROXY_TYPES, logLevels: LOG_LEVELS },
      host: { pluginId: context.pluginId },
    };
  }

  async function requireEditableConfig(targets) {
    const info = await loadConfig(targets);
    if (!info.exists) throw new HttpError(404, 'config_missing', '配置文件不存在或无法读取');
    if (!info.editable) {
      throw new HttpError(409, 'config_not_editable', '配置里有表单无法安全处理的写法，已停用表单编辑', { problems: info.problems });
    }
    return info;
  }

  /** @param {any} request @param {any} response */
  async function handle(request, response) {
    const url = new URL(request.url || '/', 'http://miniapp.local');
    const route = url.pathname;
    const method = request.method || 'GET';

    if (method === 'GET' && route === '/') {
      response.writeHead(302, { location: '/dashboard', 'cache-control': 'no-store' });
      response.end();
      return;
    }

    if (method === 'GET' && ASSETS.has(route)) {
      const [name, type] = ASSETS.get(route);
      const content = await readFile(join(clientRoot, name));
      response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      response.end(content);
      return;
    }

    if (method === 'GET' && route === '/api/instances') {
      const known = new Set(registry.instances.map((item) => item.plistPath).filter(Boolean));
      const found = await discoverFrpcPlists();
      const discovered = found
        .filter((item) => !known.has(item.plistPath))
        .map((item, index) => ({ ...item, id: instanceFromFound(item, index).id }));
      sendJson(response, 200, { ok: true, activeId: registry.activeId, instances: await listInstanceSummaries(), discovered });
      return;
    }

    if (method === 'POST' && route === '/api/instances') {
      const body = await readJson(request);
      const action = String(body.action || '');
      if (action === 'add') {
        const plistPath = String(body.plistPath || '').trim();
        let entry = null;
        if (plistPath) {
          const found = (await discoverFrpcPlists()).find((item) => item.plistPath === plistPath);
          if (!found) throw new HttpError(400, 'invalid_argument', '这个 plist 没有跑 frpc，或读不了');
          entry = instanceFromFound(found, registry.instances.length);
        } else {
          const label = String(body.label || '').trim();
          const configPath = String(body.configPath || '').trim();
          if (!label || !configPath) throw new HttpError(400, 'invalid_argument', '手动添加需要服务标签和配置文件路径');
          await assertExistingFile(configPath, '配置文件');
          // frpc 可执行文件默认沿用已有实例的；用户显式给了就必须真的存在且可执行。
          const inheritedBinary = registry.instances.find((item) => item.binaryPath)?.binaryPath || '';
          const wantedBinary = String(body.binaryPath || '').trim();
          const binaryPath = wantedBinary || inheritedBinary;
          if (wantedBinary) await assertExecutable(wantedBinary);
          const logPath = String(body.logPath || '').trim();
          if (logPath) await assertLogDir(logPath);
          entry = {
            id: '',
            name: String(body.name || label).trim(),
            label,
            plistPath: '',
            configPath,
            binaryPath,
            logPath,
          };
        }
        if (body.name) entry.name = String(body.name).trim() || entry.name;
        try {
          addInstance(registry, entry);
        } catch (error) {
          throw new HttpError(400, 'invalid_argument', String(error && error.message ? error.message : error));
        }
        await saveRegistry();
        context.logger.info('frp.instance.added', { id: entry.id });
      } else if (action === 'remove') {
        const id = String(body.id || '').trim();
        try {
          removeInstance(registry, id);
        } catch (error) {
          throw new HttpError(400, 'invalid_argument', String(error && error.message ? error.message : error));
        }
        await saveRegistry();
        context.logger.info('frp.instance.removed', { id });
      } else if (action === 'activate') {
        const id = String(body.id || '').trim();
        if (!registry.instances.some((item) => item.id === id)) throw new HttpError(404, 'instance_not_found', '没有这个实例：' + id);
        registry.activeId = id;
        await saveRegistry();
        context.logger.info('frp.instance.activated', { id });
      } else {
        throw new HttpError(400, 'invalid_argument', '没有这个实例操作：' + action);
      }
      const instance = pickInstance();
      sendJson(response, 200, { ok: true, state: await buildState(instance) });
      return;
    }

    const requestedId = url.searchParams.get('instance') || '';

    if (method === 'GET' && route === '/api/state') {
      const instance = pickInstance(requestedId);
      sendJson(response, 200, await buildState(instance));
      return;
    }

    if (method === 'GET' && route === '/api/config/raw') {
      const instance = pickInstance(requestedId);
      const targets = await targetsFor(instance);
      const info = await loadConfig(targets);
      if (!info.exists) throw new HttpError(404, 'config_missing', '配置文件不存在或无法读取');
      sendJson(response, 200, { ok: true, path: info.path, masked: url.searchParams.get('reveal') !== '1', text: url.searchParams.get('reveal') === '1' ? info.text : info.raw });
      return;
    }

    if (method === 'GET' && route === '/api/config/secret') {
      const instance = pickInstance(requestedId);
      const targets = await targetsFor(instance);
      const field = url.searchParams.get('field') || '';
      const info = await loadConfig(targets);
      if (!info.exists || !info.doc) throw new HttpError(404, 'config_missing', '配置文件不存在或无法读取');
      const value = revealSecret(info.doc, field);
      if (value === null) throw new HttpError(404, 'not_found', '没有这个密钥');
      sendJson(response, 200, { ok: true, field, value });
      return;
    }

    if (method === 'POST' && route === '/api/config/validate') {
      const body = await readJson(request);
      const instance = pickInstance(body.instance || requestedId);
      const targets = await targetsFor(instance);
      const info = await requireEditableConfig(targets);
      const next = mergeChanges(info.rawModel, body.changes || body);
      const { errors, warnings } = validateModel(next);
      const changes = describeChanges(info.rawModel, next);
      let verify = null;
      let preview = null;
      if (!errors.length) {
        const applied = applyChanges(info.doc, info.rawModel, next);
        preview = maskText(parseDocument(applied.text));
        verify = await verifyConfigText(targets, applied.text, await tmpDirFor(instance.id));
      }
      sendJson(response, 200, { ok: errors.length === 0 && Boolean(verify && verify.ok), errors, warnings, changes, verify, preview });
      return;
    }

    if (method === 'POST' && route === '/api/config/save') {
      const body = await readJson(request);
      const instance = pickInstance(body.instance || requestedId);
      const targets = await targetsFor(instance);
      const info = await requireEditableConfig(targets);
      const next = mergeChanges(info.rawModel, body.changes || body);
      const { errors, warnings } = validateModel(next);
      if (errors.length) throw new HttpError(400, 'invalid_config', errors[0], { errors, warnings });
      const wantsRestart = body.restart === true;
      if (wantsRestart && body.confirm !== 'restart') throw new HttpError(400, 'confirm_required', '保存并重启需要二次确认');

      const applied = applyChanges(info.doc, info.rawModel, next);
      const changes = describeChanges(info.rawModel, next);
      if (applied.text === info.text) {
        sendJson(response, 200, { ok: true, unchanged: true, message: '配置没有变化，未写入', changes, warnings, state: await buildState(instance) });
        return;
      }

      const verify = await verifyConfigText(targets, applied.text, await tmpDirFor(instance.id));
      if (!verify.ok) throw new HttpError(400, 'verify_failed', 'frpc 校验没有通过，配置未写入', { verify, errors: [verify.message] });

      const backup = await createBackup(await backupDirFor(instance.id), info.text, 'before-save');
      await writeConfig(targets.configPath, applied.text);
      context.logger.info('frp.config.saved', { instance: instance.id, backup: backup.id, changed: applied.changed.length });

      let restart = null;
      if (wantsRestart) {
        restart = await restartService(targets);
        context.logger.info('frp.service.restarted', { instance: instance.id, ok: restart.ok });
      }
      sendJson(response, 200, { ok: true, backup, changes, warnings, verify, restart, state: await buildState(instance) });
      return;
    }

    if (method === 'POST' && route === '/api/backups/restore') {
      const body = await readJson(request);
      if (body.confirm !== 'restore') throw new HttpError(400, 'confirm_required', '恢复备份需要二次确认');
      const instance = pickInstance(body.instance || requestedId);
      const targets = await targetsFor(instance);
      const id = typeof body.id === 'string' ? body.id : '';
      if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new HttpError(400, 'invalid_argument', '备份编号不合法');
      const backupDir = await backupDirFor(instance.id);
      /** @type {string} */
      let text;
      try {
        text = await readFile(join(backupDir, 'frpc.' + id + '.toml'), 'utf8');
      } catch {
        throw new HttpError(404, 'not_found', '找不到这个备份');
      }
      const verify = await verifyConfigText(targets, text, await tmpDirFor(instance.id));
      if (!verify.ok) throw new HttpError(400, 'verify_failed', '备份内容没有通过 frpc 校验，未恢复', { verify });
      const info = await loadConfig(targets);
      const backup = info.exists ? await createBackup(backupDir, info.text, 'before-restore') : null;
      await writeConfig(targets.configPath, text);
      context.logger.info('frp.config.restored', { instance: instance.id, id });
      sendJson(response, 200, { ok: true, backup, verify, state: await buildState(instance) });
      return;
    }

    if (method === 'POST' && route.startsWith('/api/service/')) {
      const action = route.slice('/api/service/'.length);
      const body = await readJson(request);
      const instance = pickInstance(body.instance || requestedId);
      const targets = await targetsFor(instance);
      /** @type {any} */
      let result;
      if (action === 'start') {
        result = await startService(targets);
      } else if (action === 'stop') {
        if (body.confirm !== 'stop') throw new HttpError(400, 'confirm_required', '停止服务需要二次确认');
        result = await stopService(targets);
      } else if (action === 'restart') {
        if (body.confirm !== 'restart') throw new HttpError(400, 'confirm_required', '重启服务需要二次确认');
        result = await restartService(targets);
      } else if (action === 'autostart') {
        const enabled = body.enabled === true;
        if (!enabled && body.confirm !== 'disable') throw new HttpError(400, 'confirm_required', '关闭登录自启需要二次确认');
        result = await setAutostart(targets, enabled);
      } else {
        throw new HttpError(404, 'not_found', '没有这个服务操作：' + action);
      }
      context.logger.info('frp.service.action', { instance: instance.id, action, ok: result.ok, noop: Boolean(result.noop) });
      sendJson(response, 200, {
        ok: result.ok, noop: Boolean(result.noop), message: result.message,
        commands: result.commands, state: await buildState(instance),
      });
      return;
    }

    if (method === 'GET' && route === '/api/logs') {
      const instance = pickInstance(requestedId);
      const targets = await targetsFor(instance);
      const lines = Number(url.searchParams.get('lines')) || 200;
      const info = await readLogs(targets, lines);
      sendJson(response, 200, { ok: true, ...info });
      return;
    }

    if (method === 'POST' && route === '/api/check') {
      const body = await readJson(request);
      const instance = pickInstance(body.instance || requestedId);
      const targets = await targetsFor(instance);
      const info = await loadConfig(targets);
      if (!info.exists || !info.rawModel) throw new HttpError(404, 'config_missing', '配置文件不存在或无法读取');
      const settings = await readSettingsFor(instance.id);
      const publicUrl = body.publicUrl === undefined ? settings.publicUrl : normalizeUrl(body.publicUrl);
      const results = await checkConnectivity(info.rawModel, publicUrl);
      context.logger.info('frp.connectivity.checked', { instance: instance.id, proxies: results.proxies.length });
      sendJson(response, 200, { ok: true, checkedAt: new Date().toISOString(), results });
      return;
    }

    if (method === 'POST' && route === '/api/settings') {
      const body = await readJson(request);
      const instance = pickInstance(body.instance || requestedId);
      const settings = { publicUrl: normalizeUrl(body.publicUrl) };
      await writeSettingsFor(instance.id, settings);
      sendJson(response, 200, { ok: true, settings });
      return;
    }

    throw new HttpError(404, 'not_found', '没有这个路径：' + route);
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (error instanceof ServiceError) {
        sendJson(response, error.status, { ok: false, code: 'service_unavailable', error: error.message });
        return;
      }
      const known = error instanceof HttpError || error instanceof ConfigError;
      if (!known) context.logger.error('frp.request.failed', { code: (error && error.code) || 'internal_error' });
      sendJson(response, known ? error.status : 500, known
        ? { ok: false, code: error.code, error: error.message, ...(error.extra || {}) }
        : { ok: false, code: 'internal_error', error: '服务内部错误，请重试' });
    });
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(context.listen.port, context.listen.host, () => {
      server.off('error', onError);
      resolve(undefined);
    });
  });
  context.logger.info('miniapp.runtime.listening', { instances: registry.instances.length, active: registry.activeId });

  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    context.signal.removeEventListener('abort', onAbort);
    await new Promise((resolve) => server.close(() => resolve(undefined)));
  };
  const onAbort = () => { void dispose(); };
  context.signal.addEventListener('abort', onAbort, { once: true });
  if (context.signal.aborted) await dispose();

  return { dispose };
}
