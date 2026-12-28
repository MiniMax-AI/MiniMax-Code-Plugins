import { Client } from '../ssh-bundle.mjs';

const AUTH_HINTS = [
  [/All configured authentication methods failed/i, '认证失败：账号或密码错误，或 sshd 未开启密码登录'],
  [/Cannot parse privateKey|privateKey/i, '私钥格式错误'],
  [/Timed out while waiting for handshake|handshake/i, 'SSH 握手超时'],
  [/ECONNREFUSED/i, '连接被拒绝：端口未开放或 sshd 未运行'],
  [/EHOSTUNREACH|ENETUNREACH/i, '主机不可达'],
  [/ENOTFOUND|EAI_AGAIN/i, '主机名无法解析'],
  [/ETIMEDOUT/i, '连接超时'],
];

export function friendlySshError(err) {
  const raw = String(err?.message || err || '未知错误');
  for (const [re, hint] of AUTH_HINTS) {
    if (re.test(raw)) return hint;
  }
  return raw;
}

/**
 * Run one command on a Linux host over SSH with the given credentials.
 * Resolves { code, stdout, stderr }; rejects with a friendly Error on transport failure.
 */
export function runRemote(params, command, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const readyTimeout = opts.readyTimeout ?? 5000;
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let done = false;
    let cmdTimer = null;

    const finish = (fn, value) => {
      if (done) return;
      done = true;
      if (cmdTimer) clearTimeout(cmdTimer);
      try {
        conn.end();
      } catch {
        // ignore
      }
      fn(value);
    };

    conn.on('ready', () => {
      cmdTimer = setTimeout(() => finish(reject, new Error('远程命令超时')), timeoutMs);
      conn.exec(command, (err, stream) => {
        if (err) {
          finish(reject, new Error(friendlySshError(err)));
          return;
        }
        let stdout = '';
        let stderr = '';
        stream.on('data', (chunk) => {
          stdout += chunk.toString('utf8');
        });
        stream.stderr.on('data', (chunk) => {
          stderr += chunk.toString('utf8');
        });
        stream.on('close', (code) => {
          finish(resolve, { code: code ?? 0, stdout, stderr });
        });
      });
    });

    conn.on('error', (err) => finish(reject, new Error(friendlySshError(err))));
    conn.on('timeout', () => finish(reject, new Error('连接超时')));
    conn.on('close', () => finish(reject, new Error('连接在返回结果前断开')));

    try {
      conn.connect({
        host: params.host,
        port: Number(params.port) || 22,
        username: params.username,
        password: params.password,
        readyTimeout,
        tryKeyboard: false,
        keepaliveInterval: 0,
      });
    } catch (err) {
      finish(reject, new Error(friendlySshError(err)));
    }
  });
}
