import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { EXTENSION_ID, NATIVE_HOST_NAME } from './constants.mjs';
import { SERVER_DIR, dataDir, firefoxNativeHostDirs } from './paths.mjs';

export function hostFilePaths(env = process.env) {
  const base = dataDir(env);
  const hostDir = path.join(base, 'host');
  const logDir = path.join(base, 'logs');
  return {
    baseDir: base,
    hostDir,
    logDir,
    hostScriptPath: path.join(hostDir, 'native-host.mjs'),
    launcherPath: path.join(hostDir, process.platform === 'win32' ? 'run-native-host.cmd' : 'run-native-host.sh'),
    manifestFile: path.join(hostDir, `${NATIVE_HOST_NAME}.json`),
    hostLogFile: path.join(logDir, 'native-host.log'),
  };
}

function writeFileIfChanged(file, content, mode = 0o600) {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  try {
    if (fs.readFileSync(file).equals(data)) {
      try {
        fs.chmodSync(file, mode);
      } catch {}
      return false;
    }
  } catch {}
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, data, { mode });
  try {
    fs.chmodSync(file, mode);
  } catch {}
  return true;
}

function shQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function cmdSet(name, value) {
  return `set "${name}=${String(value).replace(/%/g, '%%')}"`;
}

/**
 * Copy the native host, write its launcher with the current bridge port/token,
 * and register the host manifest with Firefox for the current user.
 */
export function registerNativeHost({
  env = process.env,
  serverDir = SERVER_DIR,
  platform = process.platform,
  port,
  token,
  nodePath = process.execPath,
  log = () => {},
} = {}) {
  const files = hostFilePaths(env);
  const result = {
    ok: false,
    platform,
    ...files,
    registered: [],
    manifestPaths: [],
    errors: [],
  };
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || typeof token !== 'string' || !token) {
    result.errors.push('invalid bridge port/token');
    return result;
  }
  try {
    fs.mkdirSync(files.hostDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(files.logDir, { recursive: true, mode: 0o700 });
    const srcHost = path.join(serverDir, 'native-host.mjs');
    if (path.resolve(srcHost) !== path.resolve(files.hostScriptPath)) {
      writeFileIfChanged(files.hostScriptPath, fs.readFileSync(srcHost), 0o600);
    }
    let realNode = nodePath;
    try {
      realNode = fs.realpathSync(nodePath);
    } catch {}
    const envLines = {
      MCODE_FIREFOX_BRIDGE_PORT: String(port),
      MCODE_FIREFOX_BRIDGE_TOKEN: token,
      MCODE_FIREFOX_HOST_LOG: files.hostLogFile,
    };
    if (platform === 'win32') {
      const lines = [
        '@echo off',
        ...Object.entries(envLines).map(([k, v]) => cmdSet(k, v)),
        `"${realNode}" "${files.hostScriptPath}"`,
      ];
      writeFileIfChanged(files.launcherPath, `${lines.join('\r\n')}\r\n`, 0o700);
    } else {
      const exports = [
        'export ELECTRON_RUN_AS_NODE=1',
        ...Object.entries(envLines).map(([k, v]) => `export ${k}=${shQuote(v)}`),
      ];
      writeFileIfChanged(
        files.launcherPath,
        `#!/bin/sh\n${exports.join('\n')}\nexec ${shQuote(realNode)} ${shQuote(files.hostScriptPath)}\n`,
        0o700,
      );
    }
    const manifest = {
      name: NATIVE_HOST_NAME,
      description: 'MiniMax Code Firefox browser bridge',
      path: files.launcherPath,
      type: 'stdio',
      allowed_extensions: [EXTENSION_ID],
    };
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    writeFileIfChanged(files.manifestFile, manifestText, 0o600);
    result.manifestPaths.push(files.manifestFile);
    if (platform === 'win32') {
      const key = `HKCU\\Software\\Mozilla\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`;
      try {
        execFileSync('reg.exe', ['add', key, '/ve', '/t', 'REG_SZ', '/d', files.manifestFile, '/f'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        result.registered.push(`registry:${key}`);
      } catch (e) {
        result.errors.push(`registry write failed: ${e?.message || e}`);
      }
    } else {
      for (const dir of firefoxNativeHostDirs(env)) {
        try {
          const file = path.join(dir, `${NATIVE_HOST_NAME}.json`);
          writeFileIfChanged(file, manifestText, 0o600);
          result.registered.push(dir);
          result.manifestPaths.push(file);
        } catch (e) {
          result.errors.push(`${dir}: ${e?.message || e}`);
        }
      }
    }
    result.ok = result.errors.length === 0 && result.registered.length > 0;
    log(`native host registration ${result.ok ? 'ok' : 'failed'}: ${result.registered.join(', ') || result.errors.join('; ')}`);
    return result;
  } catch (e) {
    result.errors.push(e?.message || String(e));
    log(`native host registration error: ${e?.message || e}`);
    return result;
  }
}
