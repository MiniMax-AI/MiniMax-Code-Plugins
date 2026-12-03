import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PARSER_SCHEMA_VERSION = 'repomap-ast-v3';

let sqliteModulePromise = null;
async function loadNodeSqlite() {
  if (!sqliteModulePromise) {
    sqliteModulePromise = import('node:sqlite').catch(() => null);
  }
  return sqliteModulePromise;
}

export class ParseCache {
  constructor(options = {}) {
    this.memory = new Map();
    this.db = null;
    this.stmtGet = null;
    this.stmtPut = null;
    this.enabled = options.enabled !== false;
    this.cacheDir = options.cacheDir || process.env.PLUGIN_DATA || path.join(os.tmpdir(), 'mcode-repomap-cache');
  }

  async init() {
    if (!this.enabled || this.db) return;
    const sqlite = await loadNodeSqlite();
    if (!sqlite?.DatabaseSync) return;
    try {
      mkdirSync(this.cacheDir, { recursive: true });
      const dbPath = path.join(this.cacheDir, 'ast-index-v1.sqlite');
      const db = new sqlite.DatabaseSync(dbPath);
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS file_ast_cache (
          cache_key TEXT PRIMARY KEY,
          mtime_ms INTEGER NOT NULL,
          size INTEGER NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
      this.db = db;
      this.stmtGet = db.prepare(
        'SELECT mtime_ms, size, payload_json FROM file_ast_cache WHERE cache_key = ?',
      );
      this.stmtPut = db.prepare(`
        INSERT INTO file_ast_cache (cache_key, mtime_ms, size, payload_json, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          mtime_ms = excluded.mtime_ms,
          size = excluded.size,
          payload_json = excluded.payload_json,
          updated_at = excluded.updated_at
      `);
    } catch {
      this.db = null;
    }
  }

  makeKey(repoRoot, relPath) {
    const repoHash = createHash('sha1').update(repoRoot).digest('hex').slice(0, 12);
    return `${PARSER_SCHEMA_VERSION}:${repoHash}:${relPath}`;
  }

  get(repoRoot, fileMeta) {
    const key = this.makeKey(repoRoot, fileMeta.relPath);
    const mem = this.memory.get(key);
    if (mem && mem.mtimeMs === fileMeta.mtimeMs && mem.size === fileMeta.size) {
      return mem.parsed;
    }
    if (this.stmtGet) {
      try {
        const row = this.stmtGet.get(key);
        if (row && row.mtime_ms === fileMeta.mtimeMs && row.size === fileMeta.size) {
          const parsed = JSON.parse(row.payload_json);
          this.memory.set(key, { mtimeMs: fileMeta.mtimeMs, size: fileMeta.size, parsed });
          return parsed;
        }
      } catch {
        // Fallback cleanly on cache corruption
      }
    }
    return null;
  }

  set(repoRoot, fileMeta, parsed) {
    const key = this.makeKey(repoRoot, fileMeta.relPath);
    this.memory.set(key, { mtimeMs: fileMeta.mtimeMs, size: fileMeta.size, parsed });
    if (this.stmtPut) {
      try {
        this.stmtPut.run(
          key,
          fileMeta.mtimeMs,
          fileMeta.size,
          JSON.stringify(parsed),
          Date.now(),
        );
      } catch {
        // Ignore SQLite write contention
      }
    }
  }

  close() {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close error
      }
      this.db = null;
    }
  }
}
