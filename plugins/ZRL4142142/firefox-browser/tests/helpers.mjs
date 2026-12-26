import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SERVER_DIR = path.join(ROOT, 'server');
export const EXTENSION_DIR = path.join(ROOT, 'extension');

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function makeTempEnv(prefix = 'mcode-fx-test-') {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const home = path.join(base, 'home');
  const data = path.join(base, 'data');
  await fs.mkdir(home, { recursive: true });
  await fs.mkdir(data, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    XDG_CACHE_HOME: path.join(home, '.cache'),
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
    MCODE_FIREFOX_HOME: data,
  };
  return {
    base,
    home,
    data,
    env,
    async cleanup() {
      await fs.rm(base, { recursive: true, force: true });
    },
  };
}

export async function waitFor(fn, { timeoutMs = 5000, intervalMs = 40, label = 'condition' } = {}) {
  const start = Date.now();
  let lastError = null;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      lastError = e;
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for ' + label + (lastError ? ': ' + lastError.message : ''));
    }
    await sleep(intervalMs);
  }
}

const IS_LE = os.endianness() === 'LE';

export function encodeNativeFrame(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  const header = Buffer.alloc(4);
  if (IS_LE) header.writeUInt32LE(body.length, 0);
  else header.writeUInt32BE(body.length, 0);
  return Buffer.concat([header, body]);
}

export class NativeReader {
  constructor(stream) {
    this.buf = Buffer.alloc(0);
    this.items = [];
    this.waiters = [];
    this.error = null;
    stream.on('data', (chunk) => this._onData(chunk));
    stream.on('error', (e) => {
      this.error = e;
      this._failWaiters(e);
    });
    stream.on('close', () => this._failWaiters(new Error('native stream closed')));
  }
  _failWaiters(err) {
    for (const w of this.waiters.splice(0)) {
      clearTimeout(w.timer);
      w.reject(err);
    }
  }
  _onData(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    while (this.buf.length >= 4) {
      const len = IS_LE ? this.buf.readUInt32LE(0) : this.buf.readUInt32BE(0);
      if (len > 128 * 1024 * 1024) throw new Error('native frame too large: ' + len);
      if (this.buf.length < 4 + len) break;
      const body = this.buf.subarray(4, 4 + len);
      this.buf = this.buf.subarray(4 + len);
      let msg;
      try {
        msg = JSON.parse(body.toString('utf8'));
      } catch {
        continue;
      }
      const w = this.waiters.shift();
      if (w) {
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        this.items.push(msg);
      }
    }
  }
  next(timeoutMs = 5000) {
    if (this.items.length) return Promise.resolve(this.items.shift());
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => {
      const w = { resolve, reject };
      w.timer = setTimeout(() => {
        const idx = this.waiters.indexOf(w);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error('Timed out waiting for native frame'));
      }, timeoutMs);
      this.waiters.push(w);
    });
  }
}

export function spawnHost(env) {
  const home = env.HOME ? path.resolve(env.HOME) : os.homedir();
  const launcher = path.join(env.MCODE_FIREFOX_HOME, 'host', 'run-native-host.sh');
  const child = spawn(launcher, [], {
    env: { ...env, HOME: home },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const frames = new NativeReader(child.stdout);
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { stderr += d; });
  return {
    child,
    frames,
    send(msg) {
      child.stdin.write(encodeNativeFrame(msg));
    },
    get stderr() {
      return stderr;
    },
    async stop() {
      try {
        child.stdin.end();
      } catch {}
      await waitExit(child, 800).catch(() => {
        try { child.kill('SIGTERM'); } catch {}
      });
    },
  };
}

export function waitExit(child, timeoutMs = 3000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      reject(new Error('Process did not exit within ' + timeoutMs + 'ms'));
    }, timeoutMs);
    const onExit = (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    };
    child.once('exit', onExit);
  });
}

export class McpClient {
  constructor(env, { extraArgs = [] } = {}) {
    this.child = spawn(process.execPath, [path.join(SERVER_DIR, 'mcp-server.mjs'), ...extraArgs], {
      env,
      cwd: ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.nextId = 1;
    this.pending = new Map();
    this.notifications = [];
    this.stdoutText = '';
    this.stderrText = '';
    this.exitInfo = null;
    this.child.stdout.setEncoding('utf8');
    let buf = '';
    this.child.stdout.on('data', (chunk) => {
      buf += chunk;
      this.stdoutText += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg && msg.id != null && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error('MCP error ' + msg.error.code + ': ' + msg.error.message));
          else p.resolve(msg.result);
        } else {
          this.notifications.push(msg);
        }
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (d) => { this.stderrText += d; });
    this.child.on('exit', (code, signal) => {
      this.exitInfo = { code, signal };
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('MCP server exited (code=' + code + ' signal=' + signal + ')'));
      }
      this.pending.clear();
    });
  }
  write(msg) {
    this.child.stdin.write(JSON.stringify(msg) + '\n');
  }
  request(method, params = undefined, timeoutMs = 15000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Timed out waiting for MCP response to ' + method));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
    });
  }
  notify(method, params = undefined) {
    this.write({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
  }
  async initialize(protocolVersion = '2025-06-18') {
    return this.request('initialize', {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
  }
  async callTool(name, args = {}, timeoutMs = 20000) {
    return this.request('tools/call', { name, arguments: args }, timeoutMs);
  }
  async close() {
    try {
      this.child.stdin.end();
    } catch {}
    try {
      await waitExit(this.child, 2500);
    } catch {
      try { this.child.kill('SIGTERM'); } catch {}
      await waitExit(this.child, 1000).catch(() => {});
      try { this.child.kill('SIGKILL'); } catch {}
    }
  }
}

export function parseZip(buf) {
  const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  let eocd = buf.lastIndexOf(eocdSig);
  if (eocd < 0) throw new Error('ZIP EOCD not found');
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize > eocd) throw new Error('invalid central directory bounds');
  const entries = [];
  let pos = cdOffset;
  for (let i = 0; i < total; i += 1) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('bad central directory header');
    const method = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('bad local header for ' + name);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(comp);
    else if (method === 8) data = zlib.inflateRawSync(comp);
    else throw new Error('unsupported ZIP method ' + method + ' for ' + name);
    if (data.length !== uncompSize) throw new Error('size mismatch for ' + name);
    entries.push({ name, data, method, crc, compSize, uncompSize });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function parseNativeLog(file) {
  try {
    return fsSync.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}
