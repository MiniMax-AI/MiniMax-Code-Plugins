import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { test as nodeTest } from 'node:test';
import { ROOT, SKIP, envFor, listTree, makeTest, stripNodeWarnings, tempDirs } from './helpers.mjs';

const test = makeTest(nodeTest, SKIP);

function matches(key, msg) {
  if (key === 'batch') return Array.isArray(msg);
  if (key === 'null-id') return !Array.isArray(msg) && (msg.id === null || msg.id === undefined);
  return !Array.isArray(msg) && msg.id === key;
}

function startServer(script, env) {
  const child = spawn(process.execPath, [script], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const waiters = [];
  const queue = [];
  let buf = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      // 一条响应要么交给正在等它的 next()，要么留在队列里等下一次 next()，不能两边都留。
      const hit = waiters.findIndex((w) => matches(w.key, msg));
      if (hit >= 0) {
        const [waiter] = waiters.splice(hit, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  const next = (key, timeoutMs = 15000) =>
    new Promise((resolve, reject) => {
      const hit = queue.findIndex((m) => matches(key, m));
      if (hit >= 0) {
        resolve(queue.splice(hit, 1)[0]);
        return;
      }
      const waiter = { key, resolve };
      waiter.timer = setTimeout(() => {
        const i = waiters.indexOf(waiter);
        if (i >= 0) waiters.splice(i, 1);
        reject(new Error('等待响应超时：' + key + '，stderr=' + stderr));
      }, timeoutMs);
      waiters.push(waiter);
    });

  let nextId = 1;
  const write = (obj) => child.stdin.write(JSON.stringify(obj) + '\n');
  const raw = (text) => child.stdin.write(text + '\n');
  // 不带换行：模拟宿主最后一条请求没写换行就关闭管道。
  const rawText = (text) => child.stdin.write(text);
  const request = async (method, params) => {
    const id = nextId++;
    write({ jsonrpc: '2.0', id, method, params });
    return next(id);
  };
  const notify = (method, params) => write({ jsonrpc: '2.0', method, params });
  const call = async (name, args) => {
    const response = await request('tools/call', { name, arguments: args });
    // 参数不合法时是协议错误（没有 result），运行时失败才是带 isError 的工具结果。
    if (response.error) {
      return { isError: true, code: response.error.code, text: response.error.message, payload: null };
    }
    const text = response.result.content[0].text;
    const isError = Boolean(response.result.isError);
    return { isError, code: null, text, payload: isError ? null : JSON.parse(text) };
  };
  let closePromise = null;
  const close = () => {
    if (!closePromise) {
      closePromise = new Promise((resolve) => {
        child.on('close', (code) => resolve(code));
        child.stdin.end();
      });
    }
    return closePromise;
  };
  return { request, notify, raw, rawText, next, call, close, queue, getStderr: () => stderr };
}

function server(dirs) {
  return startServer(path.join(ROOT, 'server', 'mcp.mjs'), envFor(dirs));
}

test('握手、工具清单与通知', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    const init = await s.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    });
    assert.equal(init.result.protocolVersion, '2024-11-05');
    assert.equal(init.result.serverInfo.name, 'context-memory');
    // 版本号必须与清单一致：只改清单不改 SERVER_INFO（或反过来）时这里会失败。
    const manifestFile = ['.minimax-plugin/plugin.json', 'plugin.json', '.claude-plugin/plugin.json']
      .map((p) => path.join(ROOT, p))
      .find((p) => fs.existsSync(p));
    if (manifestFile) {
      const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
      assert.equal(init.result.serverInfo.version, manifest.version, '服务器版本号与清单不一致：' + manifestFile);
    } else {
      assert.equal(init.result.serverInfo.version, '0.3.0');
    }
    const unknown = await s.request('initialize', { protocolVersion: '2099-01-01' });
    assert.equal(unknown.result.protocolVersion, '2025-06-18');
    s.notify('notifications/initialized', {});
    const list = await s.request('tools/list', {});
    const names = list.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'memory_checkpoint',
      'memory_doctor',
      'memory_note',
      'memory_notes',
      'memory_promote',
      'memory_read',
      'memory_search',
      'memory_topic_write',
      'memory_topics',
    ]);
    for (const tool of list.result.tools) assert.equal(tool.inputSchema.type, 'object');
    const ping = await s.request('ping', {});
    assert.deepEqual(ping.result, {});
    // 通知不该产生任何响应。
    assert.equal(s.queue.length, 0);
    assert.equal(stripNodeWarnings(s.getStderr()), '');
  } finally {
    await s.close();
  }
});

test('笔记、检索、读取与提炼的完整链路', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    const note = await s.call('memory_note', { text: '接口 MB1527 的返回字段不要改', topic: '接口', session_id: 's1' });
    assert.equal(note.isError, false);
    assert.equal(note.payload.id, 1);
    const listed = await s.call('memory_notes', {});
    assert.equal(listed.payload.length, 1);
    assert.equal(listed.payload[0].id, 1);
    assert.equal(listed.payload[0].session_id, 's1');
    assert.equal(listed.payload[0].topic, '接口');
    assert.ok(listed.payload[0].preview.includes('MB1527'));
    const found = await s.call('memory_search', { query: '返回字段', kind: 'note' });
    assert.equal(found.payload.length, 1);
    assert.equal(found.payload[0].id, 1);
    const read = await s.call('memory_read', { kind: 'note', id: 1 });
    assert.equal(read.payload.body, '接口 MB1527 的返回字段不要改');
    assert.equal(read.payload.session_id, 's1');
    const promoted = await s.call('memory_promote', { note_ids: [1], topic: '接口约束', level: 'project' });
    assert.deepEqual(promoted.payload.note_ids, [1]);
    const left = await s.call('memory_notes', {});
    assert.equal(left.payload.length, 0);
    const again = await s.call('memory_promote', { note_ids: [1], topic: '接口约束' });
    assert.equal(again.isError, true);
    assert.match(again.text, /已提炼过/);
    const topics = await s.call('memory_topics', { name: '接口约束', include_body: true });
    assert.equal(topics.payload[0].body, '- 接口 MB1527 的返回字段不要改');
    const doctor = await s.call('memory_doctor', {});
    assert.equal(doctor.payload.data_dir_source, 'env');
    assert.equal(doctor.payload.notes, 1);
    assert.equal(doctor.payload.notes_undistilled, 0);
    assert.ok(['fts5-trigram', 'like'].includes(doctor.payload.search_mode));
    assert.equal(typeof doctor.payload.db_total_bytes, 'number');
  } finally {
    await s.close();
  }
});

test('检查点按会话优先，来源用 scope 标明', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    await s.call('memory_checkpoint', { body: 'A 的检查点', trigger: 'auto', session_id: 'A' });
    await s.call('memory_checkpoint', { body: 'B 的检查点', trigger: 'auto', session_id: 'B' });
    const own = await s.call('memory_read', { kind: 'checkpoint', session_id: 'A' });
    assert.equal(own.payload.scope, 'session');
    assert.equal(own.payload.body, 'A 的检查点');
    const other = await s.call('memory_read', { kind: 'checkpoint', session_id: 'C' });
    assert.equal(other.payload.scope, 'global');
    assert.equal(other.payload.body, 'B 的检查点');
    const byId = await s.call('memory_read', { kind: 'checkpoint', id: 1 });
    assert.equal(byId.payload.scope, 'id');
  } finally {
    await s.close();
  }
});

test('参数不合法回 -32602，运行时失败回工具错误，服务器继续可用', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    const invalid = [
      ['memory_note', { text: '  ' }, /text 不能为空/],
      ['memory_note', {}, /text 必须是字符串/],
      ['memory_note', { text: 5 }, /text 必须是字符串/],
      ['memory_search', { query: '' }, /query 不能为空/],
      ['memory_search', { query: 'abc', limit: 2.5 }, /limit 必须是 1-50 的整数/],
      ['memory_search', { query: 'abc', limit: 0 }, /limit 必须是 1-50 的整数/],
      ['memory_search', { query: 'abc', limit: 51 }, /limit 必须是 1-50 的整数/],
      ['memory_topic_write', { name: 't', body: 'b', level: 'constructor' }, /level 必须是/],
      ['memory_topic_write', { name: 't', body: 'b', mode: 'Replace' }, /mode 必须是/],
      ['memory_topic_write', { name: 't', body: 'b', expect_updated_at: 'x' }, /expect_updated_at 只在 mode=replace/],
      ['memory_promote', { note_ids: [true], topic: 't' }, /必须是正整数/],
      ['memory_read', { kind: 'note', id: true }, /必须是正整数/],
      ['memory_read', { kind: 'unknown' }, /kind 必须是/],
      ['memory_read', { kind: 'topic' }, /必须给 name 或 id/],
      ['memory_topic_write', { name: 't', body: 'b', expect_updated_at: '' }, /expect_updated_at 不能是空字符串/],
      ['memory_topic_write', { name: 't', body: 'b', parent: '' }, /parent 不能是空字符串/],
      ['memory_topic_write', { name: 't', body: 'b', parent: 123 }, /parent 必须是字符串/],
      ['memory_topic_write', { name: 'a\nb', body: 'b' }, /name 不能包含控制字符/],
      ['memory_topics', { include_body: 'yes' }, /include_body 必须是布尔值/],
      ['memory_topics', { include_body: null }, /include_body 必须是布尔值/],
      ['memory_notes', { session_id: '' }, /session_id 不能是空字符串/],
      ['memory_note', { text: 'a\u0000b' }, /text 不能包含 NUL/],
      ['memory_checkpoint', { body: 'x', trigger: '  ' }, /trigger 不能为空/],
      ['memory_checkpoint', { body: 'x', trigger: 'a\nb' }, /trigger 不能包含控制字符/],
      ['memory_search', { query: 'a\u0000b' }, /query 不能包含 NUL/],
      ['memory_read', { kind: 'note', id: 1, session_id: '' }, /session_id 不能是空字符串/],
      ['memory_note', { text: 'x', junk: 1 }, /未知参数：junk/],
      ['memory_doctor', { junk: 1 }, /未知参数：junk/],
      ['memory_unknown', {}, /未知工具/],
    ];
    for (const [name, args, pattern] of invalid) {
      const r = await s.call(name, args);
      assert.equal(r.code, -32602, name + ' 应当回协议错误');
      assert.match(r.text, pattern);
    }
    // 运行时失败：参数合法，但库里没有这条 / 已经被提炼过。
    const missing = await s.call('memory_read', { kind: 'note', id: 999 });
    assert.equal(missing.isError, true);
    assert.equal(missing.code, null);
    assert.match(missing.text, /note 不存在/);
    const note = await s.call('memory_note', { text: '已提炼的笔记' });
    await s.call('memory_promote', { note_ids: [note.payload.id], topic: 't' });
    const again = await s.call('memory_promote', { note_ids: [note.payload.id], topic: 't' });
    assert.equal(again.isError, true);
    assert.equal(again.code, null);
    assert.match(again.text, /已提炼过/);
    // 缺工具名、arguments 不是对象：同样是协议错误。
    const noName = await s.request('tools/call', {});
    assert.equal(noName.error.code, -32602);
    const badArgs = await s.request('tools/call', { name: 'memory_note', arguments: 'x' });
    assert.equal(badArgs.error.code, -32602);
    const ping = await s.request('ping', {});
    assert.deepEqual(ping.result, {});
    assert.equal(stripNodeWarnings(s.getStderr()), '');
  } finally {
    await s.close();
  }
});

test('协议边界：null 行、无法解析的行、批量请求与缺 method', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    s.raw('null');
    const invalid = await s.next('null-id');
    assert.equal(invalid.error.code, -32600);
    s.raw('{not json');
    const parseError = await s.next('null-id');
    assert.equal(parseError.error.code, -32700);
    s.raw(
      JSON.stringify([
        { jsonrpc: '2.0', id: 10, method: 'ping' },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 11, method: 'ping' },
      ]),
    );
    const batch = await s.next('batch');
    assert.deepEqual(batch.map((m) => m.id), [10, 11]);
    s.raw(JSON.stringify({ jsonrpc: '2.0', id: 12 }));
    const missing = await s.next(12);
    assert.equal(missing.error.code, -32600);
    // 空批量请求整体无效：回一条错误，而不是静默不回包。
    s.raw('[]');
    const empty = await s.next('null-id');
    assert.equal(empty.error.code, -32600);
    // id 类型不对：按无法确定 id 处理。
    s.raw(JSON.stringify({ jsonrpc: '2.0', id: { bad: true }, method: 'ping' }));
    const badId = await s.next('null-id');
    assert.equal(badId.error.code, -32600);
    // id 为 null 仍是请求（不是通知），必须回一条 id 为 null 的响应。
    s.raw(JSON.stringify({ jsonrpc: '2.0', id: null, method: 'ping' }));
    const nullId = await s.next('null-id');
    assert.equal(nullId.id, null);
    assert.deepEqual(nullId.result, {});
    s.raw(JSON.stringify({ jsonrpc: '2.0', id: null }));
    const nullNoMethod = await s.next('null-id');
    assert.equal(nullNoMethod.error.code, -32600);
    // 没有 id 字段的才是通知：不回包。
    s.raw(JSON.stringify({ jsonrpc: '2.0' }));
    s.raw(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    const ping = await s.request('ping', {});
    assert.deepEqual(ping.result, {});
    assert.equal(s.queue.length, 0);
  } finally {
    await s.close();
  }
});

test('最后一条请求没有换行时也会处理', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    s.rawText(JSON.stringify({ jsonrpc: '2.0', id: 77, method: 'ping' }));
    const closed = s.close();
    const response = await s.next(77);
    assert.deepEqual(response.result, {});
    assert.equal(await closed, 0);
  } finally {
    await s.close();
  }
});

test('发完请求就关闭 stdin 时大响应不会被截断', async () => {
  const dirs = tempDirs();
  const env = envFor(dirs);
  const writer = server(dirs);
  const big = '长'.repeat(150000);
  const note = await writer.call('memory_note', { text: big });
  await writer.close();
  assert.equal(note.isError, false);

  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'server', 'mcp.mjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'memory_read', arguments: { kind: 'note', id: note.payload.id } },
      }) + '\n',
    );
    child.stdin.end();
  });
  assert.equal(result.code, 0);
  const line = result.out.trim();
  assert.ok(line.endsWith('}'), '响应必须是完整的 JSON 行，实际长度 ' + result.out.length);
  const response = JSON.parse(line);
  const payload = JSON.parse(response.result.content[0].text);
  assert.equal(payload.body.length, big.length);
});

test('数据目录切换失败后旧库仍然可用', async () => {
  const dirs = tempDirs();
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  fs.mkdirSync(path.dirname(pointer), { recursive: true });
  fs.writeFileSync(pointer, dirs.data + '\n');
  const env = { ...process.env, MINIMAX_DATA_DIR: dirs.home };
  delete env.PLUGIN_DATA;
  delete env.MINIMAX_PLUGIN_DATA;
  const s = startServer(path.join(ROOT, 'server', 'mcp.mjs'), env);
  try {
    const note = await s.call('memory_note', { text: '切换前写入' });
    assert.equal(note.isError, false);
    // 目标目录里 mem.db 是个目录：能通过指针校验，但打不开。
    const broken = path.join(dirs.home, 'broken');
    fs.mkdirSync(path.join(broken, 'mem.db'), { recursive: true });
    fs.writeFileSync(pointer, broken + '\n');
    const failed = await s.call('memory_doctor', {});
    assert.equal(failed.isError, true);
    fs.writeFileSync(pointer, dirs.data + '\n');
    const search = await s.call('memory_search', { query: '切换前写入' });
    assert.equal(search.isError, false);
    assert.equal(search.payload.length, 1);
  } finally {
    await s.close();
  }
});

nodeTest('存储层不可用时仍能握手并给出明确原因', async () => {
  const dirs = tempDirs();
  const pkg = path.join(dirs.base, 'broken-pkg', 'server');
  fs.mkdirSync(pkg, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'server', 'mcp.mjs'), path.join(pkg, 'mcp.mjs'));
  fs.writeFileSync(path.join(pkg, 'store.mjs'), "throw new Error('模拟：没有 node:sqlite');\n");
  const s = startServer(path.join(pkg, 'mcp.mjs'), envFor(dirs));
  try {
    const init = await s.request('initialize', { protocolVersion: '2024-11-05' });
    assert.equal(init.result.serverInfo.name, 'context-memory');
    const list = await s.request('tools/list', {});
    assert.equal(list.result.tools.length, 9);
    const note = await s.call('memory_note', { text: 'x' });
    assert.equal(note.isError, true);
    assert.match(note.text, /node:sqlite/);
    assert.match(s.getStderr(), /存储层不可用/);
  } finally {
    await s.close();
  }
});
test('只读工具不建目录、不建库、不写指针，库里没有内容时按空库回答', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    const search = await s.call('memory_search', { query: '任何内容' });
    assert.equal(search.isError, false);
    assert.deepEqual(search.payload, []);
    const notes = await s.call('memory_notes', {});
    assert.deepEqual(notes.payload, []);
    const topics = await s.call('memory_topics', { include_body: true });
    assert.deepEqual(topics.payload, []);
    const read = await s.call('memory_read', { kind: 'note', id: 1 });
    assert.equal(read.isError, true);
    assert.match(read.text, /note 不存在/);
    const topic = await s.call('memory_read', { kind: 'topic', name: 'x' });
    assert.equal(topic.isError, true);
    const checkpoint = await s.call('memory_read', { kind: 'checkpoint' });
    assert.equal(checkpoint.isError, true);
    const doctor = await s.call('memory_doctor', {});
    assert.equal(doctor.isError, false);
    assert.equal(doctor.payload.search_mode, 'none');
    assert.equal(doctor.payload.notes, 0);
    assert.equal(doctor.payload.db_bytes, 0);
    // 参数校验照常，不需要先有库。
    const bad = await s.call('memory_search', { query: 'abc', limit: 0 });
    assert.equal(bad.code, -32602);
    assert.deepEqual(
      listTree(dirs.home),
      ['v2', 'v2/plugin-data', 'v2/plugin-data/hooks', 'v2/plugin-data/hooks/context-memory'],
      '只读工具不能留下任何文件',
    );
    assert.equal(stripNodeWarnings(s.getStderr()), '');
    // 写工具建库之后，只读工具读到同一个库：缓存的空库必须失效。
    const note = await s.call('memory_note', { text: '第一条笔记' });
    assert.equal(note.isError, false);
    const found = await s.call('memory_search', { query: '第一条' });
    assert.equal(found.payload.length, 1);
    const listed = await s.call('memory_notes', {});
    assert.equal(listed.payload.length, 1);
    const doctor2 = await s.call('memory_doctor', {});
    assert.equal(doctor2.payload.notes, 1);
    assert.ok(['fts5-trigram', 'like'].includes(doctor2.payload.search_mode));
  } finally {
    await s.close();
  }
});

test('已有主题传入不一致的 level 或 parent 时整条拒绝', async () => {
  const dirs = tempDirs();
  const s = server(dirs);
  try {
    await s.call('memory_topic_write', { name: '域', body: 'x', level: 'domain' });
    await s.call('memory_topic_write', { name: '子', body: 'x', parent: '域' });
    const badLevel = await s.call('memory_topic_write', { name: '子', body: 'y', level: 'detail' });
    assert.equal(badLevel.isError, true);
    assert.equal(badLevel.code, null);
    assert.match(badLevel.text, /层级不同/);
    const badParent = await s.call('memory_topic_write', { name: '子', body: 'y', parent: '别的' });
    assert.equal(badParent.isError, true);
    assert.match(badParent.text, /父主题不存在/);
    // 类型与空串仍是协议错误，哪怕主题已经存在。
    const empty = await s.call('memory_topic_write', { name: '子', body: 'y', parent: '' });
    assert.equal(empty.code, -32602);
    const wrongType = await s.call('memory_topic_write', { name: '子', body: 'y', level: 1 });
    assert.equal(wrongType.code, -32602);
    // 与现状一致时照常写入。
    const ok = await s.call('memory_topic_write', { name: '子', body: 'y', parent: '域', level: 'project' });
    assert.equal(ok.isError, false);
    const topics = await s.call('memory_topics', { name: '子', include_body: true });
    assert.equal(topics.payload[0].body, 'x\ny');
    // promote 不传层级：往已有 domain 主题里提炼不再冲突。
    const note = await s.call('memory_note', { text: '一条笔记' });
    const promoted = await s.call('memory_promote', { note_ids: [note.payload.id], topic: '域' });
    assert.equal(promoted.isError, false);
    assert.equal(stripNodeWarnings(s.getStderr()), '');
  } finally {
    await s.close();
  }
});
