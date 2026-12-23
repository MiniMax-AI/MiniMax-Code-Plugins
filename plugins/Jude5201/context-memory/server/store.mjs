// 主题记忆存储层：只用 Node 自带 node:sqlite，不引入任何第三方依赖。
// 状态只写入数据目录（PLUGIN_DATA 或回退目录），插件包本身保持只读。

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clip, snippetAround } from './text.mjs';

export { clip };

// 参数本身不合法（类型、长度、枚举、取值范围）：MCP 层据此回 -32602，
// 与「库里没有这条」「CAS 冲突」「锁冲突」这类运行时失败区分开。
export const INVALID_PARAMS = 'INVALID_PARAMS';

export function invalidParams(message) {
  const err = new Error(message);
  err.code = INVALID_PARAMS;
  return err;
}

const invalid = invalidParams;

export const PLUGIN_NAME = 'context-memory';

// 容量上限（字符）。域/项目线会被注入切片，明细只按需读。
export const LIMITS = Object.freeze({ domain: 9000, project: 9000, detail: 40000 });
const LEVELS = new Set(Object.keys(LIMITS));
const KINDS = new Set(['note', 'topic', 'checkpoint']);
const MODES = new Set(['append', 'replace']);

// 单次写入的硬上限，防止一次误调用把库撑爆。
const MAX_NAME_CHARS = 200;
const MAX_BODY_CHARS = 200000;

// 打开与事务的忙重试：只重试「立刻失败」的冲突（锁升级/切换 WAL），
// 已经等满 busy_timeout 的不再重试，避免 Hook 被拖到超时。
const OPEN_ATTEMPTS = 10;
const TX_ATTEMPTS = 3;
const RETRY_MS = 100;
const IMMEDIATE_MS = 1000;

const TABLES_SQL = `
CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  parent_id INTEGER,
  level TEXT NOT NULL DEFAULT 'project',
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT,
  topic TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  distilled INTEGER NOT NULL DEFAULT 0,
  distilled_into TEXT
);
CREATE TABLE IF NOT EXISTS checkpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT,
  trigger TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  op TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
`;

// 首选：FTS5 + trigram，中文也能按 3 字符片段检索。
const FTS_SQL =
  "CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(kind UNINDEXED, ref_id UNINDEXED, body, tokenize='trigram');";
// 退路：SQLite 没有 FTS5 或 trigram 时用普通表，检索走包含匹配。
const PLAIN_INDEX_SQL =
  'CREATE TABLE IF NOT EXISTS memory_fts (kind TEXT NOT NULL, ref_id TEXT NOT NULL, body TEXT NOT NULL);';

export function nowIso() {
  return new Date().toISOString();
}

function isBusy(err) {
  if (err && err.errcode === 5) return true;
  const message = err && typeof err.message === 'string' ? err.message : '';
  return /database is locked|database table is locked/i.test(message);
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// 回退数据根目录：跟随宿主的环境变量（多 profile 时不落到默认目录），否则用 ~/.minimax。
function baseDataRoot() {
  const name = process.env.MINIMAX_DATA_DIR ? 'MINIMAX_DATA_DIR' : 'MAVIS_DATA_DIR';
  const fromEnv = process.env[name];
  if (fromEnv) {
    // 相对路径没法稳定解析到同一个目录；静默忽略会让各进程落到不同的库。
    if (!path.isAbsolute(fromEnv)) throw new Error(name + ' 必须是绝对路径：' + fromEnv);
    return fromEnv;
  }
  return path.join(os.homedir(), '.minimax');
}

function isWithin(root, target) {
  const rel = path.relative(root, target);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false;
  // 只有恰好是 .. 或以 .. 加分隔符开头才算越界：名字以 .. 开头的目录（如 ..foo）在根目录内，
  // 把它判成越界会让指针里的这个目录在别的进程里静默换成另一个库。
  return rel !== '..' && !rel.startsWith('..' + path.sep);
}

// 解析成真实路径。目标本身还不存在（首次运行）时，对最近的已存在祖先做 realpath 再拼回剩余部分。
function realOrSelf(target) {
  const absolute = path.resolve(target);
  const rest = [];
  let current = absolute;
  for (;;) {
    try {
      const real = fs.realpathSync(current);
      return rest.length ? path.join(real, ...rest.reverse()) : real;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return absolute;
      rest.push(path.basename(current));
      current = parent;
    }
  }
}

// 只比真实路径。数据根目录本身可能是符号链接（~/.minimax 指向另一卷），指针里写的也可能是真实路径，
// 只比字面路径会把同一个目录判成越界；而 <base>/evil 这种指向根目录外的符号链接，字面比较又会把它误判成在根目录内。
function insideRoot(base, target) {
  return isWithin(realOrSelf(base), realOrSelf(target));
}

function messageOf(err) {
  return err && err.message ? err.message : String(err);
}

// 宿主给 Hook 的数据目录约定在 <base>/v2/plugin-data/hooks/<插件名>。
function conventionDir(base) {
  return path.join(base, 'v2', 'plugin-data', 'hooks', PLUGIN_NAME);
}

let pointerWarned = false;
let splitWarned = false;

// 没有可用指针时的回退。回退目录里还没有库、而宿主约定目录已经存在时，直接用约定目录：
// 拿不到 PLUGIN_DATA 的进程（如 MCP 服务器）先启动时，第一批笔记否则会落进另一个库。
// 回退目录里已经有库就绝不换——不能替调用方猜哪个库是对的；两个库都在时只提示一次。
function fallbackDir(base, fallback) {
  const convention = conventionDir(base);
  let conventionUsable = false;
  try {
    conventionUsable = fs.statSync(convention).isDirectory();
  } catch {
    conventionUsable = false;
  }
  if (!conventionUsable) return { dir: fallback, source: 'fallback' };
  if (!fs.existsSync(path.join(fallback, 'mem.db'))) return { dir: convention, source: 'convention' };
  if (!splitWarned && fs.existsSync(path.join(convention, 'mem.db'))) {
    splitWarned = true;
    process.stderr.write(
      'context-memory: 回退目录 ' + fallback + ' 与约定目录 ' + convention + ' 里都有库，当前使用回退目录。\n',
    );
  }
  return { dir: fallback, source: 'fallback' };
}

// 笔记与检查点属于会话内容：目录 0700、库文件 0600，不给同机其他账户读。
// SQLite 会沿用主库文件的权限创建 -wal / -shm。
function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // 目录不属于当前账户或文件系统不支持时跳过，不影响使用
  }
}

function ensurePrivateFile(file) {
  try {
    // 'a' 不截断已有文件，只在缺失时按 0600 创建，避免「先建后收紧」的权限窗口。
    fs.closeSync(fs.openSync(file, 'a', 0o600));
  } catch {
    // 创建失败交给 SQLite 报错
  }
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // 同上
  }
}

// 写入方用：读不到就当成「值不同」，照常重写。
function readPointerQuiet(pointer) {
  try {
    return fs.readFileSync(pointer, 'utf8').trim();
  } catch {
    return '';
  }
}

// 读取方用：只有「没有指针文件」才算没有指针。权限或 IO 错误说明指针存在却读不了，
// 当成没有指针会静默改用另一个库，笔记看起来像丢了。
function readPointer(pointer) {
  try {
    return fs.readFileSync(pointer, 'utf8').trim();
  } catch (err) {
    if (err && err.code === 'ENOENT') return '';
    throw new Error(
      '数据目录指针无法读取：' + pointer + '（' + messageOf(err) + '）。请检查该文件的权限；删除它会改用回退目录。',
    );
  }
}

function writePointer(pointer, value) {
  // 值没变就不重写：带 PLUGIN_DATA 的进程每次调用都会走到这里，反复改名会让正在读指针的进程
  // 撞上「临时文件被另一个写入者截断」的窗口，读到空指针后静默改用回退目录里的另一个库。
  if (readPointerQuiet(pointer) === value) {
    try {
      fs.chmodSync(pointer, 0o600);
    } catch {
      // 指针不属于当前账户时收紧不了权限，不影响读取
    }
    return false;
  }
  // 临时文件名带 pid 与随机后缀：并发写入者各写各的文件，不会互相截断；改名是原子的，
  // 读者要么看到旧指针，要么看到完整的新指针。
  const tmp = pointer + '.' + process.pid + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
  try {
    fs.writeFileSync(tmp, value + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, pointer);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // 临时文件可能已经不在了
    }
    throw err;
  }
  try {
    fs.chmodSync(pointer, 0o600);
  } catch {
    // 同上
  }
  return true;
}

let switchWarned = false;

// 指针被创建或改写的这一刻，别的进程可能已经把内容写进了另一个目录（回退目录或宿主约定目录）：
// 拿不到 PLUGIN_DATA 的进程先启动时就会这样。指针一换，那些内容就不再出现在当前库里，
// 必须当场留一行诊断，而不是让「笔记不见了」静默发生。
function warnOnSwitch(base, fallback, target) {
  if (switchWarned) return;
  const targetReal = realOrSelf(target);
  const others = [fallback, conventionDir(base)].filter(
    (dir) => realOrSelf(dir) !== targetReal && fs.existsSync(path.join(dir, 'mem.db')),
  );
  if (!others.length) return;
  switchWarned = true;
  process.stderr.write(
    'context-memory: 数据目录改为 ' +
      target +
      '，但 ' +
      others.join('、') +
      ' 里已经有库；那里的笔记、主题与检查点不会出现在当前库里。\n',
  );
}

// 数据目录解析顺序：宿主注入的 PLUGIN_DATA > 指针文件 > 回退目录。
// 拿到 PLUGIN_DATA 的进程会把路径写进指针文件，保证 Hook 与 MCP 服务器指向同一个库。
// probe=true 只解析、不落盘（不建目录、不写指针），给只读工具用。
export function resolveDataDir({ probe = false } = {}) {
  const fromEnv = process.env.PLUGIN_DATA || process.env.MINIMAX_PLUGIN_DATA;
  const base = baseDataRoot();
  const fallback = path.join(base, 'plugin-data', PLUGIN_NAME);
  const pointer = path.join(fallback, 'dir.txt');
  if (fromEnv) {
    if (!path.isAbsolute(fromEnv)) throw new Error('PLUGIN_DATA 必须是绝对路径：' + fromEnv);
    if (probe) return { dir: fromEnv, source: 'env' };
    // 先确认目标目录真的能用，再写指针：先写指针、之后才发现目录建不出来，会给拿不到 PLUGIN_DATA 的
    // 进程留下一个永久报错的悬空指针。
    try {
      ensurePrivateDir(fromEnv);
    } catch (err) {
      throw new Error('PLUGIN_DATA 指向的路径不能作为数据目录：' + fromEnv + '（' + messageOf(err) + '）');
    }
    // 只把数据根目录内的路径写进指针：指针是给拿不到 PLUGIN_DATA 的进程（如 MCP 服务器）用的，
    // 指向根目录之外既没有意义，也不该让别的进程跟着跑出去。
    if (insideRoot(base, fromEnv)) {
      let switched = false;
      try {
        ensurePrivateDir(fallback);
        switched = writePointer(pointer, fromEnv);
      } catch (err) {
        // 指针写不进去不影响本次使用，但别的进程可能落到另一个库，必须留一行诊断而不是静默吞掉。
        if (!pointerWarned) {
          pointerWarned = true;
          process.stderr.write(
            'context-memory: 写数据目录指针失败（' + pointer + '）：' + messageOf(err) + '。本次仍使用 PLUGIN_DATA。\n',
          );
        }
      }
      if (switched) warnOnSwitch(base, fallback, fromEnv);
    }
    return { dir: fromEnv, source: 'env' };
  }
  const pointed = readPointer(pointer);
  if (!pointed) return fallbackDir(base, fallback);
  // 指针指向别的数据根目录（例如另一套 profile）或不是绝对路径：那不是本进程的库，按本根目录的回退目录处理。
  if (!path.isAbsolute(pointed) || !insideRoot(base, pointed)) return fallbackDir(base, fallback);
  // 指针在本数据根目录内却不可用（目录被删、卷没挂载）：宁可报错，也不能静默改用回退目录里的另一个库——
  // 否则新笔记会写进一个和 Hook 不共用的库，等原来的目录回来时看起来像丢了。
  let usable = false;
  try {
    usable = fs.statSync(pointed).isDirectory();
  } catch {
    usable = false;
  }
  if (!usable) {
    throw new Error(
      '数据目录指针指向的目录不可用：' +
        pointed +
        '（指针文件 ' +
        pointer +
        '）。请确认该卷已挂载；若这个目录已不再使用，删除指针文件后会自动改用回退目录。',
    );
  }
  return { dir: pointed, source: 'pointer' };
}

export function searchModeOf(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'memory_fts'").get();
  const sql = row && typeof row.sql === 'string' ? row.sql : '';
  return /virtual table/i.test(sql) && /trigram/i.test(sql) ? 'fts5-trigram' : 'like';
}

function ensureSearchIndex(db) {
  const existing = db.prepare("SELECT name FROM sqlite_master WHERE name = 'memory_fts'").get();
  if (!existing) {
    try {
      db.exec(FTS_SQL);
    } catch (err) {
      // 锁冲突交给外层重试，不能误判成「没有全文索引」。
      if (isBusy(err)) throw err;
      // 退路是普通表 + 包含匹配：功能不受影响，但检索方式变了，必须留一行诊断而不是静默降级。
      process.stderr.write('context-memory: 全文索引不可用，检索退化为包含匹配（' + messageOf(err) + '）\n');
      db.exec(PLAIN_INDEX_SQL);
    }
  }
  return searchModeOf(db);
}

// 两个进程同时第一次打开新库时，切换 WAL 拿不到独占锁会立刻失败；
// 失败就关掉连接重来，最多重试到 OPEN_ATTEMPTS。
function openWithRetry(file) {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    let db = null;
    try {
      db = new DatabaseSync(file);
      // busy_timeout 必须先于 journal_mode：切 WAL 要拿独占锁，被占用时会立刻失败。
      db.exec('PRAGMA busy_timeout=3000;');
      db.exec('PRAGMA journal_mode=WAL;');
      db.exec(TABLES_SQL);
      const searchMode = ensureSearchIndex(db);
      return { db, searchMode };
    } catch (err) {
      if (db) {
        try {
          db.close();
        } catch {
          // 半初始化的连接直接丢弃
        }
      }
      if (isBusy(err) && attempt < OPEN_ATTEMPTS && Date.now() - started < IMMEDIATE_MS) {
        sleepSync(RETRY_MS);
        continue;
      }
      throw err;
    }
  }
}

const REQUIRED_TABLES = ['notes', 'topics', 'checkpoints', 'memory_fts'];

// 只读连接：库文件不在或还没初始化过就返回 null，让调用方按空库处理；
// 读不了（权限、损坏、不是 SQLite 文件）直接报错，不能悄悄换一个库或一个空库顶替。
function openReadOnly(file) {
  if (!fs.existsSync(file)) return null;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=3000;');
    const row = db
      .prepare(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('notes', 'topics', 'checkpoints', 'memory_fts')",
      )
      .get();
    if (Number(row.n) < REQUIRED_TABLES.length) {
      db.close();
      return null;
    }
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {
      // 关闭失败不影响原始错误
    }
    throw err;
  }
}

// readOnly=true 给只读工具用：只解析数据目录，不建目录、不建库、不写指针。
// 库里还没有内容时用一个内存空库顶替，读取函数照常工作（返回空结果或「不存在」），磁盘上什么都不留下。
export function openStore({ readOnly = false } = {}) {
  const { dir, source } = resolveDataDir({ probe: readOnly });
  const file = path.join(dir, 'mem.db');
  if (readOnly) {
    const db = openReadOnly(file);
    if (db) return { db, dir, file, source, searchMode: searchModeOf(db), empty: false };
    const memory = new DatabaseSync(':memory:');
    memory.exec(TABLES_SQL);
    ensureSearchIndex(memory);
    return { db: memory, dir, file, source, searchMode: 'none', empty: true };
  }
  ensurePrivateDir(dir);
  ensurePrivateFile(file);
  const { db, searchMode } = openWithRetry(file);
  return { db, dir, file, source, searchMode };
}

function audit(db, op, target, detail) {
  db.prepare('INSERT INTO audit (op, target, detail, created_at) VALUES (?, ?, ?, ?)').run(
    op,
    target ?? null,
    detail ?? null,
    nowIso(),
  );
}

function ftsReplace(db, kind, refId, body) {
  db.prepare('DELETE FROM memory_fts WHERE kind = ? AND ref_id = ?').run(kind, String(refId));
  db.prepare('INSERT INTO memory_fts (kind, ref_id, body) VALUES (?, ?, ?)').run(kind, String(refId), body);
}

function inTransaction(db, fn) {
  // 只重试「立刻失败」的冲突（锁升级、切换 WAL）：已经等满 busy_timeout（3 秒）的冲突不再重试，
  // 否则 PreCompact 会拖到接近 Hook 超时——压缩前宁可少写一条检查点，也不拖慢压缩。
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    try {
      // IMMEDIATE：事务一开始就拿写锁，冲突时由 busy_timeout 等待。
      // 默认的 DEFERRED 在「读升级为写」遇到冲突时会立刻失败，等待时间不生效。
      db.exec('BEGIN IMMEDIATE');
    } catch (err) {
      if (isBusy(err) && attempt < TX_ATTEMPTS && Date.now() - started < IMMEDIATE_MS) {
        sleepSync(RETRY_MS);
        continue;
      }
      throw err;
    }
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // 回滚失败时保留原始错误
      }
      if (isBusy(err) && attempt < TX_ATTEMPTS && Date.now() - started < IMMEDIATE_MS) {
        sleepSync(RETRY_MS);
        continue;
      }
      throw err;
    }
  }
}

function limitOf(level) {
  return LEVELS.has(level) ? LIMITS[level] : LIMITS.project;
}

// 同一主题的 updated_at 必须严格递增：否则同一毫秒内的两次写入会让旧 CAS 令牌仍然有效。
function nextStamp(previous) {
  const now = Date.now();
  const prev = previous ? Date.parse(previous) : NaN;
  const next = Number.isFinite(prev) && prev >= now ? prev + 1 : now;
  return new Date(next).toISOString();
}

function requireString(value, label) {
  if (typeof value !== 'string') throw invalid(label + ' 必须是字符串');
  return value;
}

// NUL 会让 SQLite 的 LIKE 在它之前就停止匹配：含 NUL 的正文写得进去，之后却只能用全文索引查到一部分。
function rejectNul(text, label) {
  if (text.includes('\u0000')) throw invalid(label + ' 不能包含 NUL 字符');
  return text;
}

function optionalString(value, label) {
  if (value === null || value === undefined) return null;
  const text = requireString(value, label).trim();
  // 给了空串不等于没给：当成「不筛选」会把范围悄悄放大（session_id:"" 会返回所有会话的笔记）。
  if (!text) throw invalid(label + ' 不能是空字符串');
  rejectNul(text, label);
  if (text.length > MAX_NAME_CHARS) throw invalid(label + ' 不能超过 ' + MAX_NAME_CHARS + ' 个字符');
  return text;
}

// 主题名一类的可选参数：先按 optionalString 的规则校验，再拒绝控制字符
// （主题名会出现在注入的主题索引里，换行会把一行拆成两行）。
// \u0085、\u2028、\u2029 在不少终端与渲染器里同样断行，只挡 ASCII 控制字符挡不住伪造的一行。
function optionalLabel(value, label) {
  const text = optionalString(value, label);
  if (text && /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(text)) throw invalid(label + ' 不能包含控制字符');
  return text;
}

// 只认数字或纯数字字符串；布尔、数组、对象一律拒绝，不做隐式转换。
function toId(value, label) {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^[1-9]\d*$/.test(value)
        ? Number(value)
        : NaN;
  if (!Number.isSafeInteger(n) || n <= 0) throw invalid(label + ' 必须是正整数');
  return n;
}

function toLimit(value, label = 'limit') {
  if (value === null || value === undefined) return 8;
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  // 超出范围直接拒绝，不静默收紧：写了 100 却拿到 50 条，调用方会以为库里只有这么多。
  if (!Number.isInteger(n) || n < 1 || n > 50) throw invalid(label + ' 必须是 1-50 的整数');
  return n;
}

function checkedName(value, label) {
  const name = requireString(value, label).trim();
  if (!name) throw invalid(label + ' 不能为空');
  rejectNul(name, label);
  // 主题名会出现在注入的主题索引里：换行等控制字符会把一行拆成两行；
  // \u0085、\u2028、\u2029 在不少终端与渲染器里同样断行。
  if (/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(name)) throw invalid(label + ' 不能包含控制字符');
  if (name.length > MAX_NAME_CHARS) throw invalid(label + ' 不能超过 ' + MAX_NAME_CHARS + ' 个字符');
  return name;
}

function checkedBody(value, label) {
  const text = requireString(value, label);
  if (!text.trim()) throw invalid(label + ' 不能为空');
  rejectNul(text, label);
  if (text.length > MAX_BODY_CHARS) throw invalid(label + ' 不能超过 ' + MAX_BODY_CHARS + ' 个字符');
  return text;
}

export function noteAdd(db, { text, topic = null, sessionId = null }) {
  const body = requireString(text, 'text').trim();
  if (!body) throw invalid('text 不能为空');
  rejectNul(body, 'text');
  if (body.length > MAX_BODY_CHARS) throw invalid('text 不能超过 ' + MAX_BODY_CHARS + ' 个字符');
  const topicLabel = optionalLabel(topic, 'topic');
  const session = optionalString(sessionId, 'session_id');
  return inTransaction(db, () => {
    const ts = nowIso();
    const info = db
      .prepare('INSERT INTO notes (session_id, topic, body, created_at) VALUES (?, ?, ?, ?)')
      .run(session, topicLabel, body, ts);
    const id = Number(info.lastInsertRowid);
    ftsReplace(db, 'note', id, body);
    audit(db, 'note_add', 'note:' + id, body.length + ' chars');
    return { id, created_at: ts, chars: body.length };
  });
}

// 未提炼笔记列表：最旧在前，方便「整理记忆」按时间顺序处理。
export function notesUndistilled(db, { limit = 20, sessionId = null } = {}) {
  const lim = toLimit(limit);
  const session = optionalString(sessionId, 'session_id');
  return session
    ? db
        .prepare(
          'SELECT id, session_id, topic, body, created_at FROM notes WHERE distilled = 0 AND session_id = ? ORDER BY id ASC LIMIT ?',
        )
        .all(session, lim)
    : db
        .prepare('SELECT id, session_id, topic, body, created_at FROM notes WHERE distilled = 0 ORDER BY id ASC LIMIT ?')
        .all(lim);
}

// 会话开始与压缩后注入用：只取本会话自己的未提炼笔记，最新在前。
// 没有 session_id 就不返回任何笔记——注入到会话里的内容不能来自别的会话，也不能来自无法归属的笔记。
export function notesForSession(db, sessionId, limit = 8) {
  const session = optionalString(sessionId, 'session_id');
  if (!session) return [];
  const lim = toLimit(limit);
  return db
    .prepare(
      'SELECT id, session_id, topic, body, created_at FROM notes WHERE distilled = 0 AND session_id = ? ORDER BY id DESC LIMIT ?',
    )
    .all(session, lim);
}

// 本会话未提炼笔记总数：注入时最多取 8 条，标题里的总数要如实，不能让人以为只有 8 条。
export function countUndistilledForSession(db, sessionId) {
  const session = optionalString(sessionId, 'session_id');
  if (!session) return 0;
  return Number(
    db.prepare('SELECT COUNT(*) AS n FROM notes WHERE distilled = 0 AND session_id = ?').get(session).n,
  );
}

// 不开事务的内部实现，供 checkpointAdd 与 checkpointAddIfRecent 在同一个事务里复用。
function insertCheckpoint(db, text, triggerText, session) {
  const ts = nowIso();
  const info = db
    .prepare('INSERT INTO checkpoints (session_id, trigger, body, created_at) VALUES (?, ?, ?, ?)')
    .run(session, triggerText, text, ts);
  const id = Number(info.lastInsertRowid);
  ftsReplace(db, 'checkpoint', id, text);
  audit(db, 'checkpoint_add', 'checkpoint:' + id, 'trigger=' + triggerText + ' ' + text.length + ' chars');
  return { id, created_at: ts, chars: text.length };
}

function checkedCheckpoint(params) {
  const { body, trigger = 'manual', sessionId = null } = params || {};
  const text = requireString(body, 'body').trim();
  if (!text) throw invalid('body 不能为空');
  rejectNul(text, 'body');
  if (text.length > MAX_BODY_CHARS) throw invalid('body 不能超过 ' + MAX_BODY_CHARS + ' 个字符');
  const triggerText =
    trigger === null || trigger === undefined ? 'manual' : requireString(trigger, 'trigger').trim();
  if (!triggerText) throw invalid('trigger 不能为空');
  rejectNul(triggerText, 'trigger');
  if (triggerText.length > MAX_NAME_CHARS) throw invalid('trigger 不能超过 ' + MAX_NAME_CHARS + ' 个字符');
  // trigger 会出现在注入标题里：换行等控制字符会把标题截成两段；
  // \u0085、\u2028、\u2029 在不少终端与渲染器里同样断行。
  if (/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(triggerText)) throw invalid('trigger 不能包含控制字符');
  const session = optionalString(sessionId, 'session_id');
  return { text, triggerText, session };
}

export function checkpointAdd(db, params) {
  const { text, triggerText, session } = checkedCheckpoint(params);
  return inTransaction(db, () => insertCheckpoint(db, text, triggerText, session));
}

// 去重判断与写入放在同一个写事务里：两个 Hook 进程同时触发压缩时只有一个能写入，
// 另一个看到刚写的那条就跳过。分开判断再写，两个进程会各写一条。
export function checkpointAddIfRecent(db, params) {
  const { text, triggerText, session } = checkedCheckpoint(params);
  const withinSeconds = params && params.withinSeconds;
  const window =
    typeof withinSeconds === 'number' && Number.isFinite(withinSeconds) && withinSeconds >= 0 ? withinSeconds : 120;
  return inTransaction(db, () => {
    const since = new Date(Date.now() - window * 1000).toISOString();
    const recent = session
      ? db
          .prepare(
            'SELECT id FROM checkpoints WHERE session_id = ? AND trigger = ? AND created_at >= ? ORDER BY id DESC LIMIT 1',
          )
          .get(session, triggerText, since)
      : db
          .prepare(
            'SELECT id FROM checkpoints WHERE session_id IS NULL AND trigger = ? AND created_at >= ? ORDER BY id DESC LIMIT 1',
          )
          .get(triggerText, since);
    if (recent) return { skipped: true, id: Number(recent.id) };
    return { skipped: false, ...insertCheckpoint(db, text, triggerText, session) };
  });
}

// strict=true 时只认本会话的检查点：注入到会话里的内容不能来自别的会话。
export function checkpointLatest(db, sessionId = null, { strict = false } = {}) {
  const session = optionalString(sessionId, 'session_id');
  if (session) {
    const row = db
      .prepare('SELECT * FROM checkpoints WHERE session_id = ? ORDER BY id DESC LIMIT 1')
      .get(session);
    if (row || strict) return row ?? null;
  } else if (strict) {
    // strict 表示「只要本会话的」：没有会话标识时本会话无从谈起，不能退到全局最近一条。
    return null;
  }
  return db.prepare('SELECT * FROM checkpoints ORDER BY id DESC LIMIT 1').get() ?? null;
}

// 同一会话短时间内重复触发压缩时避免写重复检查点；没有 session_id 时按「无会话」这一类去重。
export function checkpointRecent(db, sessionId, trigger, withinSeconds) {
  const session = optionalString(sessionId, 'session_id');
  const since = new Date(Date.now() - withinSeconds * 1000).toISOString();
  const row = session
    ? db
        .prepare('SELECT * FROM checkpoints WHERE session_id = ? AND trigger = ? AND created_at >= ? ORDER BY id DESC LIMIT 1')
        .get(session, trigger, since)
    : db
        .prepare('SELECT * FROM checkpoints WHERE session_id IS NULL AND trigger = ? AND created_at >= ? ORDER BY id DESC LIMIT 1')
        .get(trigger, since);
  return row ?? null;
}

export function search(db, { query, kind = 'all', limit = 8 }) {
  const q = requireString(query, 'query').trim();
  if (!q) throw invalid('query 不能为空');
  // 含 NUL 的检索词会让 LIKE 在 NUL 处截断，'abc\u0000zzz' 会命中 'abc'：宁可拒绝，也不返回错误命中。
  rejectNul(q, 'query');
  const lim = toLimit(limit);
  const kindText = kind === null || kind === undefined ? 'all' : requireString(kind, 'kind');
  if (kindText !== 'all' && !KINDS.has(kindText)) throw invalid('kind 必须是 all / note / topic / checkpoint');
  const kindFilter = kindText === 'all' ? null : kindText;
  let rows;
  // trigram 按 Unicode 字符数要求至少 3 个，JS 的 length 按 UTF-16 码元计数，emoji 会算错；
  // 更短的查询走包含匹配。
  if (searchModeOf(db) === 'fts5-trigram' && Array.from(q).length >= 3) {
    const phrase = '"' + q.replace(/"/g, '""') + '"';
    rows = kindFilter
      ? db
          .prepare('SELECT kind, ref_id, body FROM memory_fts WHERE memory_fts MATCH ? AND kind = ? ORDER BY rank LIMIT ?')
          .all(phrase, kindFilter, lim)
      : db
          .prepare('SELECT kind, ref_id, body FROM memory_fts WHERE memory_fts MATCH ? ORDER BY rank LIMIT ?')
          .all(phrase, lim);
  } else {
    const like = '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
    rows = kindFilter
      ? db
          .prepare("SELECT kind, ref_id, body FROM memory_fts WHERE body LIKE ? ESCAPE '\\' AND kind = ? LIMIT ?")
          .all(like, kindFilter, lim)
      : db
          .prepare("SELECT kind, ref_id, body FROM memory_fts WHERE body LIKE ? ESCAPE '\\' LIMIT ?")
          .all(like, lim);
  }
  return rows.map((r) => ({
    kind: r.kind,
    id: Number(r.ref_id),
    chars: r.body.length,
    snippet: snippetAround(r.body, q, 300),
  }));
}

export function readItem(db, { kind, id = null, name = null, sessionId = null }) {
  const k = requireString(kind, 'kind').trim();
  // 与当前 kind 无关的参数也在入口校验：文档写的是「类型不对、可选参数传空字符串回 -32602」，
  // 不能只在用到它的分支里成立（否则 { kind: 'note', name: '' } 会静默通过）。
  const session = optionalString(sessionId, 'session_id');
  const topicName = optionalLabel(name, 'name');
  const idGiven = id !== null && id !== undefined;
  const givenId = idGiven ? toId(id, 'id') : null;
  if (k === 'note') {
    // 不给 id 时保留原来的报错文案。
    const rowId = idGiven ? givenId : toId(id, 'note 的 id');
    const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(rowId);
    if (!row) throw new Error('note 不存在：' + rowId);
    return { kind: 'note', ...row };
  }
  if (k === 'checkpoint') {
    if (idGiven) {
      const row = db.prepare('SELECT * FROM checkpoints WHERE id = ?').get(givenId);
      if (!row) throw new Error('checkpoint 不存在：' + givenId);
      return { kind: 'checkpoint', scope: 'id', ...row };
    }
    const row = checkpointLatest(db, session);
    if (!row) throw new Error('没有可用的 checkpoint');
    // 用规整后的标识比较：库里存的是 trim 过的值，拿原始值比会把本会话的检查点误报成 global。
    const scope = session && row.session_id === session ? 'session' : 'global';
    return { kind: 'checkpoint', scope, ...row };
  }
  if (k === 'topic') {
    // 两者都不给时不能报「topic 不存在：null」：那是调用方参数缺失，回 -32602。
    if (!topicName && !idGiven) throw invalid('读取 topic 必须给 name 或 id');
    const row = topicName
      ? db.prepare('SELECT * FROM topics WHERE name = ?').get(topicName)
      : db.prepare('SELECT * FROM topics WHERE id = ?').get(givenId);
    if (!row) throw new Error('topic 不存在：' + (topicName ?? givenId));
    return { kind: 'topic', ...row, limit: limitOf(row.level) };
  }
  throw invalid('kind 必须是 note / checkpoint / topic');
}

export function topicsList(db, { name = null, includeBody = false } = {}) {
  const topicName = optionalLabel(name, 'name');
  // 不做布尔转换：'false'、1 这类值会被当成 true，调用方却以为没带正文。
  if (includeBody !== undefined && typeof includeBody !== 'boolean') {
    throw invalid('include_body 必须是布尔值');
  }
  const withBody = includeBody === true;
  const rows = topicName
    ? db.prepare('SELECT * FROM topics WHERE name = ?').all(topicName)
    : db.prepare("SELECT * FROM topics WHERE status = 'active' ORDER BY updated_at DESC").all();
  return rows.map((r) => {
    const limit = limitOf(r.level);
    const item = {
      id: r.id,
      name: r.name,
      level: r.level,
      parent_id: r.parent_id,
      chars: r.body.length,
      limit,
      over_limit: r.body.length > limit,
      updated_at: r.updated_at,
    };
    if (withBody) item.body = r.body;
    return item;
  });
}

export function topicWrite(db, params) {
  return inTransaction(db, () => applyTopicWrite(db, params));
}

// 已有主题的层级与父主题不能改：传了就要和现状一致，不一致直接拒绝，
// 免得调用方以为这次写入把它们改掉了（静默忽略比报错更难发现）。
function assertSameShape(db, existing, topicName, lvl, parentName) {
  if (parentName) {
    const p = db.prepare('SELECT id FROM topics WHERE name = ?').get(parentName);
    if (!p) throw new Error('父主题不存在：' + parentName);
    if (existing.parent_id !== p.id) {
      throw new Error('主题已存在且父主题不同：' + topicName + '；本工具不能修改已有主题的父主题。');
    }
  }
  if (lvl !== null && lvl !== existing.level) {
    throw new Error(
      '主题已存在且层级不同：' + topicName + '（现有 ' + existing.level + '，传入 ' + lvl + '）；本工具不能修改已有主题的层级。',
    );
  }
}

// 不开事务的内部实现，供 promote 在同一个事务里复用，避免嵌套事务。
function applyTopicWrite(db, { name, body, mode = 'append', expectUpdatedAt = null, level = null, parent = null }) {
  const topicName = checkedName(name, 'name');
  const text = checkedBody(body, 'body');
  const writeMode = mode === null || mode === undefined ? 'append' : requireString(mode, 'mode');
  if (!MODES.has(writeMode)) throw invalid('mode 必须是 append / replace');
  // 用 Set 判定，避免 constructor 这类原型属性被当成合法层级。
  if (level !== null && level !== undefined && !LEVELS.has(level)) {
    throw invalid('level 必须是 domain / project / detail');
  }
  const lvl = level === null || level === undefined ? null : level;
  // parent 在入口就校验类型：已有主题上传空串或错误类型同样回 -32602，不能因为用不上就静默忽略。
  const parentName = optionalLabel(parent, 'parent');
  // CAS 令牌给了就必须校验：空串也是「给了」，不能因为 falsy 就跳过校验，让 replace 变成无条件覆盖。
  const expect = expectUpdatedAt === null || expectUpdatedAt === undefined ? null : requireString(expectUpdatedAt, 'expect_updated_at');
  if (expect !== null && !expect.trim()) throw invalid('expect_updated_at 不能是空字符串');
  if (expect !== null) rejectNul(expect, 'expect_updated_at');
  // append 不做 CAS：收了又静默忽略，调用方会以为这次追加受保护。
  if (expect !== null && writeMode !== 'replace') throw invalid('expect_updated_at 只在 mode=replace 时可用');
  const existing = db.prepare('SELECT * FROM topics WHERE name = ?').get(topicName);
  const ts = nextStamp(existing ? existing.updated_at : null);
  if (existing) assertSameShape(db, existing, topicName, lvl, parentName);
  if (writeMode === 'replace') {
    if (!existing) throw new Error('主题不存在，无法 replace：' + topicName);
    if (expect !== null && existing.updated_at !== expect) {
      throw new Error('CAS 冲突：主题已被改动，当前 updated_at=' + existing.updated_at);
    }
    db.prepare('UPDATE topics SET body = ?, updated_at = ? WHERE id = ?').run(text, ts, existing.id);
    ftsReplace(db, 'topic', existing.id, text);
    audit(db, 'topic_replace', 'topic:' + existing.id, existing.body.length + ' -> ' + text.length + ' chars');
    return { id: existing.id, name: topicName, mode: writeMode, chars: text.length, updated_at: ts };
  }
  if (existing) {
    const next = existing.body ? existing.body + '\n' + text : text;
    db.prepare('UPDATE topics SET body = ?, updated_at = ? WHERE id = ?').run(next, ts, existing.id);
    ftsReplace(db, 'topic', existing.id, next);
    audit(db, 'topic_append', 'topic:' + existing.id, existing.body.length + ' -> ' + next.length + ' chars');
    return { id: existing.id, name: topicName, mode: writeMode, chars: next.length, updated_at: ts };
  }
  const newLevel = lvl ?? 'project';
  let parentId = null;
  if (parentName) {
    const p = db.prepare('SELECT id FROM topics WHERE name = ?').get(parentName);
    if (!p) throw new Error('父主题不存在：' + parentName);
    parentId = p.id;
  }
  const info = db
    .prepare('INSERT INTO topics (name, parent_id, level, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(topicName, parentId, newLevel, text, ts, ts);
  const id = Number(info.lastInsertRowid);
  ftsReplace(db, 'topic', id, text);
  audit(db, 'topic_create', 'topic:' + id, newLevel + ' ' + text.length + ' chars');
  return { id, name: topicName, mode: writeMode, chars: text.length, updated_at: ts };
}

// 把笔记提炼进主题：笔记保持 append-only 不改写，只标记 distilled 与去向。
export function promote(db, { noteIds, topic, level = null, parent = null }) {
  if (!Array.isArray(noteIds)) throw invalid('note_ids 必须是数组');
  const ids = [];
  for (const value of noteIds) {
    const id = toId(value, 'note_ids 的每一项');
    if (!ids.includes(id)) ids.push(id);
  }
  if (!ids.length) throw invalid('note_ids 不能为空');
  const topicName = checkedName(topic, 'topic');
  return inTransaction(db, () => {
    const rows = ids.map((id) => db.prepare('SELECT * FROM notes WHERE id = ?').get(id));
    const missing = ids.filter((id, i) => !rows[i]);
    if (missing.length) throw new Error('note 不存在：' + missing.join(', '));
    const already = rows.filter((r) => r.distilled === 1).map((r) => r.id);
    if (already.length) throw new Error('这些笔记已提炼过：' + already.join(', '));
    // 只在行首加列表符号：笔记里的换行和缩进原样保留，多行笔记不会被打成一行。
    const merged = rows.map((r) => '- ' + r.body.trim().replace(/\r\n?/g, '\n').replace(/\n/g, '\n  ')).join('\n');
    if (merged.length > MAX_BODY_CHARS) {
      throw new Error('合并后的正文超过 ' + MAX_BODY_CHARS + ' 个字符，请分批提炼');
    }
    const written = applyTopicWrite(db, { name: topicName, body: merged, mode: 'append', level, parent });
    const mark = db.prepare('UPDATE notes SET distilled = 1, distilled_into = ? WHERE id = ?');
    for (const id of ids) mark.run(topicName, id);
    audit(db, 'promote', 'topic:' + written.id, 'notes=' + ids.join(',') + ' -> ' + topicName);
    return { topic: topicName, note_ids: ids, chars: written.chars, updated_at: written.updated_at };
  });
}

function fileSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

export function stats(db, meta) {
  const count = (sql) => Number(db.prepare(sql).get().n);
  const over = topicsList(db, {}).filter((t) => t.over_limit);
  const mainBytes = fileSize(meta.file);
  const walBytes = fileSize(meta.file + '-wal');
  return {
    data_dir: meta.dir,
    data_dir_source: meta.source,
    db_file: meta.file,
    db_bytes: mainBytes,
    wal_bytes: walBytes,
    db_total_bytes: mainBytes + walBytes,
    search_mode: meta.searchMode ?? searchModeOf(db),
    notes: count('SELECT COUNT(*) AS n FROM notes'),
    notes_undistilled: count('SELECT COUNT(*) AS n FROM notes WHERE distilled = 0'),
    checkpoints: count('SELECT COUNT(*) AS n FROM checkpoints'),
    topics: count('SELECT COUNT(*) AS n FROM topics'),
    topics_over_limit: over.map((t) => ({ name: t.name, chars: t.chars, limit: t.limit })),
    node: process.version,
  };
}
