import net from 'node:net';
import os from 'node:os';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

export class BridgeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
  }
}

function tokenEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  try {
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

/** Local loopback bridge between the MCP server and the Firefox native messaging host. */
export class Bridge extends EventEmitter {
  constructor({ log = () => {}, helloTimeoutMs = 2500 } = {}) {
    super();
    this.log = log;
    this.helloTimeoutMs = helloTimeoutMs;
    this.server = null;
    this.port = 0;
    this.token = crypto.randomBytes(32).toString('hex');
    this.hostSocket = null;
    this.connected = false;
    this.connectedAt = 0;
    this.hostInfo = null;
    this.extensionInfo = null;
    this.nextId = 1;
    this.pending = new Map();
    this.lastDisconnectAt = 0;
    this.lastDisconnectReason = '';
  }

  async start() {
    if (this.server) return;
    this.server = net.createServer((sock) => this._onSocket(sock));
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        this.server?.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        this.server?.off('error', onError);
        resolve();
      };
      this.server.once('error', onError);
      this.server.once('listening', onListening);
      this.server.listen(0, '127.0.0.1');
    });
    this.port = this.server.address().port;
    this.log(`bridge listening on 127.0.0.1:${this.port}`);
    this.emit('listening', this.port);
  }

  _onSocket(sock) {
    sock.setNoDelay(true);
    sock.setEncoding('utf8');
    let buffer = '';
    let authed = false;
    let closed = false;
    const helloTimer = setTimeout(() => {
      if (!authed) {
        this.log('bridge: closing unauthenticated socket');
        sock.destroy();
      }
    }, this.helloTimeoutMs);
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearTimeout(helloTimer);
    };
    sock.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (!authed) {
          if (msg?.type === 'host_hello' && tokenEquals(msg.token, this.token)) {
            authed = true;
            clearTimeout(helloTimer);
            this._attachHost(sock, msg);
          } else {
            this.log('bridge: rejected native host (bad token)');
            sock.destroy();
            return;
          }
          continue;
        }
        if (sock !== this.hostSocket) return;
        if (msg?.type === 'native') this._onNative(msg.msg);
      }
    });
    sock.on('error', (e) => {
      if (authed && sock === this.hostSocket) this.log(`bridge: host socket error ${e?.code || e?.message}`);
    });
    sock.on('close', () => {
      cleanup();
      if (authed && sock === this.hostSocket) this._detachHost('host socket closed');
    });
  }

  _attachHost(sock, hello) {
    if (this.hostSocket && this.hostSocket !== sock) {
      const old = this.hostSocket;
      this.hostSocket = null;
      try {
        old.destroy();
      } catch {}
      this._rejectAll('BROWSER_DISCONNECTED', 'A new bridge connection replaced the previous one.');
    }
    this.hostSocket = sock;
    this.connected = true;
    this.connectedAt = Date.now();
    this.extensionInfo = null;
    this.lastDisconnectReason = '';
    this.hostInfo = {
      pid: Number(hello.pid) || null,
      hostname: typeof hello.hostname === 'string' && hello.hostname ? hello.hostname : os.hostname(),
      hostVersion: typeof hello.version === 'string' ? hello.version : '',
    };
    this.log(`bridge: native host connected pid=${this.hostInfo.pid} host=${this.hostInfo.hostname}`);
    this._sendNative({
      type: 'hello',
      hostName: this.hostInfo.hostname || os.hostname(),
      hostVersion: this.hostInfo.hostVersion,
      pid: process.pid,
    });
    this.emit('connected');
  }

  _detachHost(reason) {
    if (!this.connected && !this.hostSocket) return;
    this.hostSocket = null;
    this.connected = false;
    this.extensionInfo = null;
    this.lastDisconnectAt = Date.now();
    this.lastDisconnectReason = reason || 'disconnected';
    this._rejectAll('BROWSER_DISCONNECTED', 'Firefox extension disconnected before replying.');
    this.log(`bridge: native host disconnected (${this.lastDisconnectReason})`);
    this.emit('disconnected');
  }

  _sendNative(msg) {
    if (!this.hostSocket || this.hostSocket.destroyed) return false;
    try {
      this.hostSocket.write(`${JSON.stringify({ type: 'native', msg })}\n`);
      return true;
    } catch (e) {
      this.log(`bridge: send failed ${e?.message || e}`);
      return false;
    }
  }

  _onNative(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ext_hello') {
      this.extensionInfo = {
        version: typeof msg.version === 'string' ? msg.version : '',
        userAgent: typeof msg.userAgent === 'string' ? msg.userAgent : '',
      };
      this.log(`bridge: extension hello v${this.extensionInfo.version || '?'}`);
      this.emit('extension_hello', this.extensionInfo);
      return;
    }
    if (msg.type === 'result') {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result || {});
      } else {
        entry.reject(
          new BridgeError(
            typeof msg.code === 'string' && msg.code ? msg.code : 'TOOL_ERROR',
            typeof msg.error === 'string' && msg.error ? msg.error : 'Firefox extension tool call failed',
          ),
        );
      }
    }
  }

  _rejectAll(code, message) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new BridgeError(code, message));
    }
    this.pending.clear();
  }

  isConnected() {
    return Boolean(this.connected && this.hostSocket && !this.hostSocket.destroyed);
  }

  waitForConnection(timeoutMs = 1200) {
    if (this.isConnected()) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.off('connected', onConnected);
        resolve(value);
      };
      const onConnected = () => finish(true);
      const timer = setTimeout(() => finish(this.isConnected()), Math.max(0, timeoutMs));
      this.on('connected', onConnected);
      if (this.isConnected()) finish(true);
    });
  }

  call(tool, args, { timeoutMs = 60000 } = {}) {
    if (!this.isConnected()) return Promise.reject(new BridgeError('NOT_CONNECTED', 'Firefox extension is not connected.'));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new BridgeError(
            'TOOL_TIMEOUT',
            `Firefox extension did not reply within ${Math.round(timeoutMs / 1000)}s. The page may be busy, blocked by a native dialog, or the tab closed.`,
          ),
        );
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, tool });
      const ok = this._sendNative({ type: 'call', id, tool, args: args || {} });
      if (!ok) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new BridgeError('BROWSER_DISCONNECTED', 'Bridge connection to Firefox closed before the call could be sent.'));
      }
    });
  }

  async close() {
    this._rejectAll('BROWSER_CLOSED', 'MiniMax Code bridge is shutting down.');
    const sock = this.hostSocket;
    this.hostSocket = null;
    this.connected = false;
    try {
      sock?.destroy();
    } catch {}
    const server = this.server;
    this.server = null;
    this.port = 0;
    if (server) {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        try {
          server.close(done);
        } catch {
          done();
        }
        setTimeout(done, 500).unref?.();
      });
    }
    this.emit('closed');
  }
}
