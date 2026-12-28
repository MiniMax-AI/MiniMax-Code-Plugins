import { DatabaseSync } from 'node:sqlite';
import { ensureDataDir, dbPath } from './paths.mjs';
import { encryptSecret, decryptSecret } from './crypto.mjs';

export const DEFAULT_SETTINGS = {
  theme: 'stratosphere-blue',
  retentionDays: 30,
  intervalSec: 300,
  revealTimeoutSec: 15,
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS servers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alias TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL DEFAULT 22,
  username TEXT NOT NULL,
  password_enc TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  cpu_threshold REAL NOT NULL DEFAULT 85,
  mem_threshold REAL NOT NULL DEFAULT 85,
  io_threshold REAL NOT NULL DEFAULT 85,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  cpu REAL,
  mem REAL,
  swap REAL,
  io REAL,
  read_kbps REAL,
  write_kbps REAL,
  disks TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_samples_server_ts ON samples(server_id, ts);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

export function openDb() {
  ensureDataDir();
  const db = new DatabaseSync(dbPath());
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

function migrate(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(samples)').all().map((c) => c.name));
  if (!cols.has('disks')) {
    try {
      db.exec('ALTER TABLE samples ADD COLUMN disks TEXT');
    } catch {
      // another process added it first
    }
  }
}

export function metaGet(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function metaSet(db, key, value) {
  db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

export function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const raw = metaGet(db, `setting.${key}`);
    if (raw === null) continue;
    if (typeof DEFAULT_SETTINGS[key] === 'number') {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) out[key] = n;
    } else if (typeof raw === 'string' && raw) {
      out[key] = raw;
    }
  }
  return out;
}

export function setSettings(db, patch = {}) {
  const limits = { retentionDays: [1, 3650], intervalSec: [30, 86400], revealTimeoutSec: [3, 600] };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (patch[key] === undefined) continue;
    let value = patch[key];
    if (typeof DEFAULT_SETTINGS[key] === 'number') {
      value = Number(value);
      if (!Number.isFinite(value)) continue;
      const [lo, hi] = limits[key];
      value = Math.min(hi, Math.max(lo, Math.floor(value)));
    } else {
      value = String(value).slice(0, 40);
    }
    metaSet(db, `setting.${key}`, value);
  }
  return getSettings(db);
}

function clampThreshold(v, fallback = 85) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(1, Math.round(n * 10) / 10));
}

function rowToServer(row) {
  return {
    id: row.id,
    alias: row.alias,
    host: row.host,
    port: row.port,
    username: row.username,
    passwordEnc: row.password_enc,
    password: decryptSecret(row.password_enc),
    enabled: !!row.enabled,
    cpuThreshold: row.cpu_threshold,
    memThreshold: row.mem_threshold,
    ioThreshold: row.io_threshold,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listServers(db, includeSecrets = false) {
  const rows = db.prepare('SELECT * FROM servers ORDER BY id ASC').all();
  return rows.map((row) => {
    const s = rowToServer(row);
    if (!includeSecrets) delete s.password;
    delete s.passwordEnc;
    return s;
  });
}

export function getServer(db, id, includeSecrets = true) {
  const row = db.prepare('SELECT * FROM servers WHERE id = ?').get(Number(id));
  if (!row) return null;
  const s = rowToServer(row);
  if (!includeSecrets) delete s.password;
  delete s.passwordEnc;
  return s;
}

export function saveServer(db, input = {}) {
  const now = Date.now();
  const id = input.id === undefined || input.id === null || input.id === '' ? null : Number(input.id);
  const existing = id ? getServer(db, id) : null;
  if (id && !existing) throw new Error('服务器不存在');

  const clean = (v) => (typeof v === 'string' ? v.trim() : v);
  const alias = clean(input.alias) ?? existing?.alias ?? '';
  const host = clean(input.host) ?? existing?.host ?? '';
  const username = clean(input.username) ?? existing?.username ?? '';
  let port = input.port === undefined || input.port === '' ? existing?.port ?? 22 : Number(input.port);
  const passwordInput = typeof input.password === 'string' ? input.password : '';
  const enabled = input.enabled === undefined ? existing?.enabled ?? true : !!input.enabled;
  const cpuT = clampThreshold(input.cpuThreshold ?? existing?.cpuThreshold, 85);
  const memT = clampThreshold(input.memThreshold ?? existing?.memThreshold, 85);
  const ioT = clampThreshold(input.ioThreshold ?? existing?.ioThreshold, 85);

  if (!alias) throw new Error('请填写别名');
  if (!host) throw new Error('请填写 IP 或主机名');
  if (!/^[A-Za-z0-9._:\-\[\]]+$/.test(host)) throw new Error('主机名格式不正确');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口应为 1–65535 的整数');
  if (!username) throw new Error('请填写账号');
  if (!/^[A-Za-z0-9._@\\\-]+$/.test(username)) throw new Error('账号包含不支持的字符');

  if (existing) {
    // getServer() strips passwordEnc from its result, so read the stored cipher back for
    // the "password left blank keeps the old password" edit path.
    const storedRow = passwordInput === '' ? db.prepare('SELECT password_enc FROM servers WHERE id = ?').get(id) : null;
    const passwordEnc = passwordInput !== '' ? encryptSecret(passwordInput) : storedRow.password_enc;
    db.prepare(
      `UPDATE servers SET alias=?, host=?, port=?, username=?, password_enc=?, enabled=?, cpu_threshold=?, mem_threshold=?, io_threshold=?, updated_at=? WHERE id=?`,
    ).run(alias, host, port, username, passwordEnc, enabled ? 1 : 0, cpuT, memT, ioT, now, id);
    return { id, created: false };
  }

  if (!passwordInput) throw new Error('请填写密码');
  const info = db
    .prepare(
      `INSERT INTO servers(alias, host, port, username, password_enc, enabled, cpu_threshold, mem_threshold, io_threshold, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(alias, host, port, username, encryptSecret(passwordInput), enabled ? 1 : 0, cpuT, memT, ioT, now, now);
  return { id: Number(info.lastInsertRowid), created: true };
}

export function deleteServer(db, id) {
  db.prepare('DELETE FROM samples WHERE server_id = ?').run(Number(id));
  const info = db.prepare('DELETE FROM servers WHERE id = ?').run(Number(id));
  return { deleted: Number(info.changes) > 0 };
}

export function setServerEnabled(db, id, enabled) {
  const info = db.prepare('UPDATE servers SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, Date.now(), Number(id));
  if (Number(info.changes) === 0) throw new Error('服务器不存在');
  return { id: Number(id), enabled: !!enabled };
}

export function insertSample(db, serverId, sample) {
  const ts = sample.ts ?? Date.now();
  const disks =
    sample.disks && typeof sample.disks === 'object' && Object.keys(sample.disks).length > 0
      ? JSON.stringify(sample.disks)
      : null;
  db.prepare(
    `INSERT INTO samples(server_id, ts, ok, cpu, mem, swap, io, read_kbps, write_kbps, disks, error) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    Number(serverId),
    ts,
    sample.ok ? 1 : 0,
    sample.cpu ?? null,
    sample.mem ?? null,
    sample.swap ?? null,
    sample.io ?? null,
    sample.readKbps ?? null,
    sample.writeKbps ?? null,
    disks,
    sample.ok ? null : String(sample.error || '采集失败').slice(0, 200),
  );
  return ts;
}

export function pruneSamples(db, retentionDays) {
  const cutoff = Date.now() - retentionDays * 86400 * 1000;
  const info = db.prepare('DELETE FROM samples WHERE ts < ?').run(cutoff);
  return Number(info.changes);
}

export function latestPoints(db, serverId, limit = 100) {
  const rows = db.prepare('SELECT ts, cpu, mem, io, ok, disks FROM samples WHERE server_id = ? ORDER BY ts DESC LIMIT ?').all(Number(serverId), limit);
  return rows.reverse().map((r) => {
    let disks = null;
    try {
      disks = r.disks ? JSON.parse(r.disks) : null;
    } catch {
      disks = null;
    }
    return { ts: r.ts, cpu: r.cpu, mem: r.mem, io: r.io, ok: !!r.ok, disks };
  });
}

export function latestSample(db, serverId) {
  const r = db
    .prepare('SELECT ts, ok, cpu, mem, swap, io, read_kbps, write_kbps, disks, error FROM samples WHERE server_id = ? ORDER BY ts DESC LIMIT 1')
    .get(Number(serverId));
  if (!r) return null;
  let disks = null;
  try {
    disks = r.disks ? JSON.parse(r.disks) : null;
  } catch {
    disks = null;
  }
  return { ts: r.ts, ok: !!r.ok, cpu: r.cpu, mem: r.mem, swap: r.swap, io: r.io, readKbps: r.read_kbps, writeKbps: r.write_kbps, disks, error: r.error };
}

export function stars(value) {
  return '*'.repeat(String(value ?? '').length);
}

export function heartbeat(db, now = Date.now()) {
  metaSet(db, 'collector_heartbeat', now);
}

export function buildSnapshot(db, now = Date.now(), pointsLimit = 100) {
  const settings = getSettings(db);
  const hb = Number(metaGet(db, 'collector_heartbeat') || 0);
  const lastTick = Number(metaGet(db, 'collector_last_tick') || 0);
  const servers = listServers(db, true).map((s) => {
    const points = latestPoints(db, s.id, pointsLimit);
    const latest = points.length ? latestSample(db, s.id) : null;
    const staleAfter = Math.max(settings.intervalSec * 2.5, 300) * 1000 + 60000;
    const stale = !!latest && now - latest.ts > staleAfter;
    let status = 'ok';
    if (!s.enabled) status = 'disabled';
    else if (!latest) status = 'pending';
    else if (!latest.ok) status = 'error';
    else if (stale) status = 'stale';
    const alert = {
      cpu: !!latest && latest.ok && latest.cpu !== null && latest.cpu >= s.cpuThreshold,
      mem: !!latest && latest.ok && latest.mem !== null && latest.mem >= s.memThreshold,
      io: !!latest && latest.ok && latest.io !== null && latest.io >= s.ioThreshold,
    };
    if (status === 'ok' && (alert.cpu || alert.mem || alert.io)) status = 'alert';
    return {
      id: s.id,
      alias: s.alias,
      enabled: s.enabled,
      thresholds: { cpu: s.cpuThreshold, mem: s.memThreshold, io: s.ioThreshold },
      mask: { host: stars(s.host), port: stars(String(s.port)), username: stars(s.username), password: stars(s.password) },
      hasPassword: s.password.length > 0,
      status,
      stale,
      alert,
      latest,
      points,
    };
  });
  return {
    now,
    settings,
    collector: {
      online: hb > 0 && now - hb < 45000,
      lastHeartbeat: hb || null,
      lastTick: lastTick || null,
      intervalSec: settings.intervalSec,
    },
    servers,
  };
}
