#!/usr/bin/env node
// 主题记忆 MCP 服务器：stdio + 换行分隔 JSON-RPC，零依赖。
// stdout 只输出协议消息，诊断信息一律写 stderr。

const SERVER_INFO = { name: 'context-memory', version: '0.3.0' };
// 客户端请求的版本不在支持列表里时，回自己支持的最新版本（协议要求）。
const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DEFAULT_PROTOCOL = SUPPORTED_PROTOCOLS[0];

function messageOf(err) {
  return err && err.message ? err.message : String(err);
}

// 与 store.mjs 的约定一致：参数本身不合法时带这个 code，MCP 层回 -32602。
// 这里不引用 lib，因为存储层可能没加载上，握手仍然要能成功。
const INVALID_PARAMS = 'INVALID_PARAMS';

function invalidParams(message) {
  const err = new Error(message);
  err.code = INVALID_PARAMS;
  return err;
}

function isInvalidParams(err) {
  return Boolean(err) && err.code === INVALID_PARAMS;
}

// 动态导入：Node 版本没有 node:sqlite 时服务器仍能握手，工具调用返回明确原因。
let lib = null;
let libError = null;
try {
  lib = await import('./store.mjs');
} catch (err) {
  libError = err;
  process.stderr.write(
    'context-memory: 存储层不可用（需要 Node.js 22.13 及以上内置的 node:sqlite；22.5–22.12 需要 --experimental-sqlite）：' +
      messageOf(err) +
      '\n',
  );
}

const TOOLS = [
  {
    name: 'memory_note',
    description:
      '追加一条会话笔记（append-only，不会被改写）。用于记录关键事实、决定、约束、待办；不要写沟通偏好、输出格式这类跨项目偏好，那属于 MCode 自带记忆。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '笔记正文，一条只写一个事实或决定。' },
        topic: { type: 'string', description: '可选，归属主题名。' },
        session_id: {
          type: 'string',
          description:
            '可选，会话标识，建议填当前会话的 id：带 Hook 的版本只在会话开始与压缩后注入本会话的笔记，不带 session_id 的笔记不会被自动注入，只能用 memory_search、memory_notes、memory_read 找到。',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_notes',
    description: '列出未提炼的会话笔记（最旧在前），返回 id、会话、主题、字数、时间和摘要；全文用 memory_read 读。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: '返回条数，1-50，默认 20。' },
        session_id: { type: 'string', description: '只看某个会话的笔记；不传表示所有会话，传空字符串会被拒绝。' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_search',
    description: '按关键词检索笔记、主题和压缩检查点，返回片段与 id；细节用 memory_read 读全文。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索词；有全文索引时 3 个字符以上走全文索引，更短或没有索引时走包含匹配。' },
        kind: {
          type: 'string',
          enum: ['all', 'note', 'topic', 'checkpoint'],
          description: '限定类型，默认 all。',
        },
        limit: { type: 'integer', description: '返回条数，1-50，默认 8。' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_read',
    description:
      '读取一条笔记、一个主题或一个压缩检查点的全文。topic 必须给 name 或 id。checkpoint 不给 id 时取本会话最近一条，本会话没有时退回全局最近一条（scope 字段标明来源）。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['note', 'topic', 'checkpoint'], description: '要读取的类型。' },
        id: { type: 'integer', description: 'note / checkpoint / topic 的 id。' },
        name: { type: 'string', description: 'topic 用名称读取。' },
        session_id: { type: 'string', description: 'checkpoint 不给 id 时，优先取该会话最近一条。' },
      },
      required: ['kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_topics',
    description: '列出主题及其字数、容量上限和是否超限；默认不带正文。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '只看某个主题。' },
        include_body: { type: 'boolean', description: '是否返回正文，默认 false。' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_checkpoint',
    description: '手动写一条压缩检查点：进度、决定、未解决问题、下一步。',
    inputSchema: {
      type: 'object',
      properties: {
        body: { type: 'string', description: '检查点正文。' },
        trigger: { type: 'string', description: '触发来源，默认 manual。' },
        session_id: { type: 'string', description: '可选，会话标识。' },
      },
      required: ['body'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_topic_write',
    description:
      '写入主题正文。append 追加，replace 整体替换（可带 expect_updated_at 做 CAS 校验，冲突则整条拒绝）。level 与 parent 只在新建主题时生效；已有主题上传入的值必须与现状一致，否则整条拒绝。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '主题名。' },
        body: { type: 'string', description: '正文。' },
        mode: { type: 'string', enum: ['append', 'replace'], description: '默认 append。' },
        expect_updated_at: {
          type: 'string',
          description: 'replace 时的 CAS 期望值，来自 memory_topics；不能是空字符串；append 时传了会被拒绝。',
        },
        level: { type: 'string', enum: ['domain', 'project', 'detail'], description: '新建主题时的层级，默认 project；已有主题上传入的层级必须与现状一致。' },
        parent: { type: 'string', description: '新建主题时的父主题名；已有主题上传入的父主题必须与现状一致。' },
      },
      required: ['name', 'body'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_promote',
    description: '把若干条未提炼笔记并入一个主题，并标记这些笔记已提炼；笔记原文不改写。',
    inputSchema: {
      type: 'object',
      properties: {
        note_ids: { type: 'array', items: { type: 'integer' }, description: '要提炼的笔记 id。' },
        topic: { type: 'string', description: '目标主题名，不存在则新建。' },
        level: { type: 'string', enum: ['domain', 'project', 'detail'], description: '新建主题时的层级，默认 project；已有主题上传入的层级必须与现状一致。' },
        parent: { type: 'string', description: '新建主题时的父主题名；已有主题上传入的父主题必须与现状一致。' },
      },
      required: ['note_ids', 'topic'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_doctor',
    description:
      '自检：数据目录及其来源、库文件大小、检索方式（fts5-trigram / like；还没有库时为 none）、各表条数、最旧 5 条未提炼笔记的 id 与字数、超限主题清单、Node 版本。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

// 只读工具只解析数据目录，不建目录、不建库、不写指针；库里还没有内容时按空库回答。
const READ_ONLY_TOOLS = new Set(['memory_notes', 'memory_search', 'memory_read', 'memory_topics', 'memory_doctor']);

let store = null;
let readStore = null;
// 每次调用都重新解析数据目录：Hook 写入新指针后，无需重启服务器即可切到同一个库。
function getStore(readOnly) {
  if (!lib) {
    throw new Error(
      '存储层不可用：需要 Node.js 22.13 及以上内置的 node:sqlite（22.5–22.12 需要 --experimental-sqlite）。' +
        (libError ? ' ' + messageOf(libError) : ''),
    );
  }
  const { dir } = lib.resolveDataDir({ probe: readOnly });
  const current = readOnly ? readStore : store;
  // 只读连接缓存的若是「空库」就不能继续用：写工具随时可能刚把库建出来。
  if (current && current.dir === dir && !current.empty) return current;
  // 先开新连接，成功后再关旧连接：开失败时旧库仍然可用。
  const next = lib.openStore({ readOnly });
  if (current) {
    try {
      current.db.close();
    } catch {
      // 旧连接关闭失败不影响新连接
    }
  }
  if (next.dir !== dir) {
    process.stderr.write('context-memory: 数据目录已切换到 ' + next.dir + '（来源 ' + next.source + '）\n');
  }
  if (readOnly) readStore = next;
  else store = next;
  return next;
}

const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

function callTool(name, args) {
  // 未知工具与多余参数先拒绝，不必为了报错去开库。工具 schema 声明了 additionalProperties: false，
  // 多余参数静默忽略会让调用方以为它生效了。
  const tool = TOOLS_BY_NAME.get(name);
  if (!tool) throw invalidParams('未知工具：' + name);
  const a = args || {};
  const allowed = tool.inputSchema.properties;
  for (const key of Object.keys(a)) {
    if (!Object.prototype.hasOwnProperty.call(allowed, key)) throw invalidParams('未知参数：' + key);
  }
  const { db, dir, file, source, searchMode } = getStore(READ_ONLY_TOOLS.has(name));
  switch (name) {
    case 'memory_note':
      return lib.noteAdd(db, { text: a.text, topic: a.topic ?? null, sessionId: a.session_id ?? null });
    case 'memory_notes':
      return lib.notesUndistilled(db, { limit: a.limit ?? 20, sessionId: a.session_id ?? null }).map((n) => ({
        id: n.id,
        session_id: n.session_id,
        topic: n.topic,
        chars: n.body.length,
        created_at: n.created_at,
        preview: lib.clip(n.body, 160),
      }));
    case 'memory_search':
      return lib.search(db, { query: a.query, kind: a.kind ?? 'all', limit: a.limit ?? 8 });
    case 'memory_read':
      return lib.readItem(db, {
        kind: a.kind,
        id: a.id ?? null,
        name: a.name ?? null,
        sessionId: a.session_id ?? null,
      });
    case 'memory_topics':
      // 原样传给存储层校验：Boolean('yes') 会把非法值变成 true，调用方却以为没带正文。
      return lib.topicsList(db, { name: a.name ?? null, includeBody: a.include_body });
    case 'memory_checkpoint':
      return lib.checkpointAdd(db, { body: a.body, trigger: a.trigger ?? 'manual', sessionId: a.session_id ?? null });
    case 'memory_topic_write':
      return lib.topicWrite(db, {
        name: a.name,
        body: a.body,
        mode: a.mode ?? 'append',
        expectUpdatedAt: a.expect_updated_at ?? null,
        level: a.level ?? null,
        parent: a.parent ?? null,
      });
    case 'memory_promote':
      return lib.promote(db, {
        noteIds: a.note_ids,
        topic: a.topic,
        level: a.level ?? null,
        parent: a.parent ?? null,
      });
    case 'memory_doctor': {
      const s = lib.stats(db, { dir, file, source, searchMode });
      s.undistilled_preview = lib.notesUndistilled(db, { limit: 5 }).map((n) => ({ id: n.id, chars: n.body.length }));
      return s;
    }
    default:
      throw invalidParams('未知工具：' + name);
  }
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

// 返回一条响应对象；通知（没有 id）返回 null。
function handleOne(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: '无效的请求' } };
  }
  const { id, method, params } = msg;
  // JSON-RPC 2.0：没有 id 字段才是通知；id 写 null 仍是请求，必须回一条 id 为 null 的响应。
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && id !== undefined;
  // id 只能是字符串、数字或 null；类型不对时按无法确定 id 处理。
  if (hasId && id !== null && typeof id !== 'string' && typeof id !== 'number') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: '无效的请求：id 必须是字符串、数字或 null' } };
  }
  if (typeof method !== 'string') {
    return hasId ? { jsonrpc: '2.0', id, error: { code: -32600, message: '无效的请求：缺少 method' } } : null;
  }
  // 通知没有 id，不回包
  if (!hasId) return null;
  try {
    if (method === 'initialize') {
      const requested = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : null;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: requested && SUPPORTED_PROTOCOLS.includes(requested) ? requested : DEFAULT_PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      };
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }
    if (method === 'tools/call') {
      const p = params && typeof params === 'object' && !Array.isArray(params) ? params : null;
      const name = p ? p.name : undefined;
      if (typeof name !== 'string' || !name) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: '无效的参数：缺少工具名 name' } };
      }
      const args = p ? p.arguments : undefined;
      if (args !== undefined && (args === null || typeof args !== 'object' || Array.isArray(args))) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: '无效的参数：arguments 必须是对象' } };
      }
      try {
        const result = callTool(name, args);
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } };
      } catch (err) {
        // 参数本身不合法（类型、长度、枚举、取值范围、未知工具）回协议错误 -32602；
        // 运行时失败（库里没有这条、CAS 冲突、锁冲突）回工具错误，调用方能看到原因并决定是否重试。
        if (isInvalidParams(err)) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: messageOf(err) } };
        }
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: '调用失败：' + messageOf(err) }], isError: true },
        };
      }
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: '未实现的方法：' + method } };
  } catch (err) {
    return { jsonrpc: '2.0', id, error: { code: -32603, message: messageOf(err) } };
  }
}

function handle(msg) {
  if (Array.isArray(msg)) {
    // 空批量请求整体无效：回一条错误，而不是静默不回包。
    if (msg.length === 0) {
      send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: '无效的请求：批量请求不能为空' } });
      return;
    }
    // JSON-RPC 批量请求：逐条处理，响应按数组返回；全是通知时不回包。
    const out = [];
    for (const item of msg) {
      const response = handleOne(item);
      if (response) out.push(response);
    }
    if (out.length) send(out);
    return;
  }
  const response = handleOne(msg);
  if (response) send(response);
}

let buf = '';

function processLine(line) {
  if (!line) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    process.stderr.write('context-memory: 收到无法解析的消息\n');
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: '无法解析的消息' } });
    return;
  }
  handle(msg);
}

function drain(includeTail) {
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    processLine(line);
  }
  // 宿主最后一条请求可能没带换行：管道关闭前把它处理掉，否则会静默丢一条请求。
  if (includeTail && buf.trim()) {
    const line = buf.trim();
    buf = '';
    processLine(line);
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  drain(false);
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  for (const handle of [store, readStore]) {
    try {
      if (handle) handle.db.close();
    } catch {
      // 关闭失败不影响退出
    }
  }
  store = null;
  readStore = null;
  process.stdin.pause();
  // 不直接 process.exit：先把 stdout 排空，否则还在管道里的大响应会被截成半截 JSON。
  const timer = setTimeout(() => process.exit(0), 2000);
  if (typeof timer.unref === 'function') timer.unref();
  process.stdout.write('', () => process.exit(0));
}

process.stdin.on('end', () => {
  drain(true);
  shutdown();
});
process.stdin.on('error', shutdown);
// 宿主关闭管道后继续写会抛 EPIPE，直接安静退出。
process.stdout.on('error', shutdown);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, shutdown);
}
