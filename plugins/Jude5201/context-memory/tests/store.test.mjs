import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test as nodeTest } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ROOT, SKIP, STORE_URL, envFor, listTree, makeTest, spawnNode, stripNodeWarnings, tempDirs, withEnv } from './helpers.mjs';

const store = SKIP ? null : await import('../server/store.mjs');
const test = makeTest(nodeTest, SKIP);

function open(dirs) {
  return withEnv(dirs, () => store.openStore());
}

test('笔记写入后可用 trigram 与包含匹配检索到', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    const first = store.noteAdd(db, { text: '接口 MB1527 的返回字段不要改', topic: '接口', sessionId: 's1' });
    store.noteAdd(db, { text: '打包前先跑 npm run check' });
    assert.equal(first.id, 1);
    const hits = store.search(db, { query: '返回字段' });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].kind, 'note');
    assert.equal(hits[0].id, first.id);
    assert.equal(store.search(db, { query: 'MB' }).length, 1);
    assert.equal(store.search(db, { query: 'npm run' }).length, 1);
    assert.deepEqual(store.search(db, { query: '不存在' }), []);
    assert.equal(store.search(db, { query: '返回字段', kind: 'topic' }).length, 0);
    assert.equal(store.readItem(db, { kind: 'note', id: first.id }).topic, '接口');
  } finally {
    db.close();
  }
});

test('检索对引号、通配符、标点、NUL 与 emoji 都安全', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    store.noteAdd(db, { text: '带引号 "quoted" 与 100% 通配 _ 下划线' });
    store.noteAdd(db, { text: 'emoji 😀😀 end' });
    store.noteAdd(db, { text: '😀abc' });
    assert.equal(store.search(db, { query: '"quoted"' }).length, 1);
    assert.equal(store.search(db, { query: '100%' }).length, 1);
    assert.equal(store.search(db, { query: '_' }).length, 1);
    assert.equal(store.search(db, { query: '"""' }).length, 0);
    // 两个 emoji 只有 2 个码点但 UTF-16 长度是 4，必须走包含匹配。
    assert.equal(store.search(db, { query: '😀😀' }).length, 1);
    assert.equal(store.search(db, { query: '😀a' }).length, 1);
    // 含 NUL 的检索词会让 LIKE 在 NUL 处截断并返回错误命中（'abc\u0000zzz' 会命中 'abc'），直接拒绝。
    assert.throws(() => store.search(db, { query: 'a\u0000b' }), /query 不能包含 NUL/);
    assert.throws(() => store.search(db, { query: '   ' }), /query 不能为空/);
  } finally {
    db.close();
  }
});

test('输入校验：类型、长度、枚举与 id', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    assert.throws(() => store.noteAdd(db, { text: '   ' }), /text 不能为空/);
    assert.throws(() => store.noteAdd(db, { text: 123 }), /text 必须是字符串/);
    assert.throws(() => store.noteAdd(db, { text: 'x'.repeat(200001) }), /不能超过 200000/);
    assert.throws(() => store.noteAdd(db, { text: 'ok', topic: 5 }), /topic 必须是字符串/);
    assert.throws(() => store.checkpointAdd(db, { body: '' }), /body 不能为空/);
    assert.throws(() => store.search(db, { query: 'abc', limit: 2.5 }), /limit 必须是 1-50 的整数/);
    assert.throws(() => store.search(db, { query: 'abc', limit: 0 }), /limit 必须是 1-50 的整数/);
    assert.throws(() => store.search(db, { query: 'abc', limit: 51 }), /limit 必须是 1-50 的整数/);
    assert.throws(() => store.search(db, { query: 'abc', limit: -1 }), /limit 必须是 1-50 的整数/);
    assert.throws(() => store.search(db, { query: 'abc', kind: 'other' }), /kind 必须是/);
    assert.throws(() => store.readItem(db, { kind: 'note', id: true }), /必须是正整数/);
    assert.throws(() => store.readItem(db, { kind: 'note', id: [1] }), /必须是正整数/);
    assert.throws(() => store.readItem(db, { kind: 'note' }), /必须是正整数/);
    assert.throws(() => store.readItem(db, { kind: 'unknown' }), /kind 必须是/);
    // 原型属性不能当成合法层级。
    assert.throws(() => store.topicWrite(db, { name: 't', body: 'b', level: 'constructor' }), /level 必须是/);
    assert.throws(() => store.topicWrite(db, { name: 't', body: 'b', level: 'toString' }), /level 必须是/);
    assert.throws(() => store.topicWrite(db, { name: 't', body: 'b', mode: 'Replace' }), /mode 必须是/);
    assert.throws(() => store.topicWrite(db, { name: 'x'.repeat(201), body: 'b' }), /name 不能超过 200/);
    // append 不做 CAS：带上 expect_updated_at 会被拒绝，而不是静默忽略。
    assert.throws(() => store.topicWrite(db, { name: 't', body: 'b', expectUpdatedAt: 'x' }), /expect_updated_at 只在 mode=replace/);
    // include_body 不做布尔转换：'false'、1、null 这类值都不能被当成 true。
    assert.throws(() => store.topicsList(db, { includeBody: 'yes' }), /include_body 必须是布尔值/);
    assert.throws(() => store.topicsList(db, { includeBody: 1 }), /include_body 必须是布尔值/);
    assert.throws(() => store.topicsList(db, { includeBody: null }), /include_body 必须是布尔值/);
    // 空串不等于没给：当成「不筛选」会把范围悄悄放大。
    assert.throws(() => store.noteAdd(db, { text: 'ok', topic: '' }), /topic 不能是空字符串/);
    assert.throws(() => store.notesUndistilled(db, { sessionId: '' }), /session_id 不能是空字符串/);
    assert.throws(() => store.notesForSession(db, ''), /session_id 不能是空字符串/);
    assert.throws(() => store.checkpointAdd(db, { body: 'x', sessionId: '  ' }), /session_id 不能是空字符串/);
    // NUL 会让 LIKE 在它之前停止匹配：含 NUL 的正文写得进去却查不全，直接拒绝。
    assert.throws(() => store.noteAdd(db, { text: 'a\u0000b' }), /text 不能包含 NUL/);
    assert.throws(() => store.checkpointAdd(db, { body: 'a\u0000b' }), /body 不能包含 NUL/);
    assert.throws(() => store.topicWrite(db, { name: 't', body: 'a\u0000b' }), /body 不能包含 NUL/);
    assert.throws(() => store.topicWrite(db, { name: 'a\u0000b', body: 'x' }), /name 不能包含 NUL/);
    assert.throws(() => store.checkpointAdd(db, { body: 'x', trigger: '  ' }), /trigger 不能为空/);
    assert.throws(() => store.checkpointAdd(db, { body: 'x', trigger: 'x'.repeat(201) }), /trigger 不能超过 200/);
    assert.throws(() => store.checkpointAdd(db, { body: 'x', trigger: 'a\nb' }), /trigger 不能包含控制字符/);
    assert.throws(() => store.checkpointAdd(db, { body: 'x', trigger: 'a\u2028b' }), /trigger 不能包含控制字符/);
    // 会话标识只在 checkpoint 分支用到，但空串在任何 kind 下都要拒绝。
    assert.throws(() => store.readItem(db, { kind: 'note', id: 1, sessionId: '' }), /session_id 不能是空字符串/);
    assert.throws(() => store.readItem(db, { kind: 'topic', name: 't', sessionId: '  ' }), /session_id 不能是空字符串/);
    assert.equal(store.topicsList(db, { includeBody: true }).length, 0);
    // 参数不合法与运行时失败要能分开：前者带 INVALID_PARAMS，后者不带。
    assert.throws(() => store.noteAdd(db, { text: 1 }), (e) => e.code === 'INVALID_PARAMS');
    assert.throws(() => store.readItem(db, { kind: 'note', id: 999 }), (e) => e.code !== 'INVALID_PARAMS');
    assert.equal(store.topicsList(db, {}).length, 0);
  } finally {
    db.close();
  }
});

test('主题写入：追加、整体替换与 CAS 冲突', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    const created = store.topicWrite(db, { name: '项目线', body: '第一行', level: 'project' });
    assert.equal(created.mode, 'append');
    const appended = store.topicWrite(db, { name: '项目线', body: '第二行' });
    assert.equal(appended.chars, '第一行\n第二行'.length);
    assert.ok(appended.updated_at > created.updated_at);
    const replaced = store.topicWrite(db, {
      name: '项目线',
      body: '整体替换',
      mode: 'replace',
      expectUpdatedAt: appended.updated_at,
    });
    assert.equal(replaced.chars, 4);
    assert.throws(
      () => store.topicWrite(db, { name: '项目线', body: 'x', mode: 'replace', expectUpdatedAt: appended.updated_at }),
      /CAS 冲突/,
    );
    assert.throws(() => store.topicWrite(db, { name: '不存在', body: 'x', mode: 'replace' }), /主题不存在/);
    assert.throws(() => store.topicWrite(db, { name: '子', body: 'x', parent: '没有这个父主题' }), /父主题不存在/);
    const topic = store.readItem(db, { kind: 'topic', name: '项目线' });
    assert.equal(topic.body, '整体替换');
    assert.equal(topic.limit, 9000);
    // 检索索引跟着正文走。
    assert.equal(store.search(db, { query: '整体替换', kind: 'topic' }).length, 1);
    assert.equal(store.search(db, { query: '第一行', kind: 'topic' }).length, 0);
  } finally {
    db.close();
  }
});

test('同一毫秒内的连续写入会让旧 CAS 令牌失效', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    const first = store.topicWrite(db, { name: 't', body: 'a' });
    let previous = first.updated_at;
    for (let i = 0; i < 50; i++) {
      const next = store.topicWrite(db, { name: 't', body: 'x' });
      assert.ok(next.updated_at > previous, 'updated_at 必须严格递增');
      previous = next.updated_at;
    }
    assert.throws(
      () => store.topicWrite(db, { name: 't', body: '覆盖', mode: 'replace', expectUpdatedAt: first.updated_at }),
      /CAS 冲突/,
    );
  } finally {
    db.close();
  }
});

test('promote：合并、去重、标记已提炼并拒绝重复与非法 id', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    const a = store.noteAdd(db, { text: '第一条  事实' });
    const b = store.noteAdd(db, { text: '第二条事实' });
    // c 不参与成功的提炼，专门用来验证失败的调用不会留下半写状态。
    const c = store.noteAdd(db, { text: '第三条事实' });
    // d 有多行，用来验证合并进主题时换行与缩进原样保留。
    const d = store.noteAdd(db, { text: '第四行\n  缩进的一行' });
    const result = store.promote(db, { noteIds: [a.id, b.id, a.id], topic: '主题', level: 'domain' });
    assert.deepEqual(result.note_ids, [a.id, b.id]);
    const topic = store.readItem(db, { kind: 'topic', name: '主题' });
    assert.equal(topic.body, '- 第一条  事实\n- 第二条事实');
    assert.equal(topic.level, 'domain');
    assert.equal(topic.limit, 9000);
    assert.equal(result.updated_at, topic.updated_at);
    assert.equal(store.readItem(db, { kind: 'note', id: a.id }).distilled, 1);
    assert.equal(store.readItem(db, { kind: 'note', id: b.id }).distilled, 1);
    assert.equal(store.readItem(db, { kind: 'note', id: b.id }).distilled_into, '主题');
    assert.deepEqual(store.notesUndistilled(db, { limit: 8 }).map((n) => n.id), [c.id, d.id]);
    assert.throws(() => store.promote(db, { noteIds: [a.id], topic: '主题' }), /已提炼过/);
    assert.throws(() => store.promote(db, { noteIds: [999], topic: '主题' }), /note 不存在/);
    assert.throws(() => store.promote(db, { noteIds: [c.id, 999], topic: '主题' }), /note 不存在/);
    assert.throws(() => store.promote(db, { noteIds: [c.id, 'abc'], topic: '主题' }), /必须是正整数/);
    assert.throws(() => store.promote(db, { noteIds: [c.id, true], topic: '主题' }), /必须是正整数/);
    assert.throws(() => store.promote(db, { noteIds: c.id, topic: '主题' }), /note_ids 必须是数组/);
    assert.throws(() => store.promote(db, { noteIds: [], topic: '主题' }), /note_ids 不能为空/);
    // 失败不留半写状态：主题正文不变，c 仍未提炼。
    assert.equal(store.readItem(db, { kind: 'topic', name: '主题' }).body, '- 第一条  事实\n- 第二条事实');
    assert.equal(store.readItem(db, { kind: 'note', id: c.id }).distilled, 0);
    assert.equal(store.readItem(db, { kind: 'note', id: c.id }).distilled_into, null);
    // c、d 之后仍能正常提炼进同一个主题。
    const second = store.promote(db, { noteIds: [c.id, d.id], topic: '主题' });
    assert.deepEqual(second.note_ids, [c.id, d.id]);
    assert.equal(
      store.readItem(db, { kind: 'topic', name: '主题' }).body,
      '- 第一条  事实\n- 第二条事实\n- 第三条事实\n- 第四行\n    缩进的一行',
    );
  } finally {
    db.close();
  }
});

test('检查点：会话内优先，无会话时按类别去重', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    store.checkpointAdd(db, { body: 'A 的检查点', trigger: 'auto', sessionId: 'A' });
    store.checkpointAdd(db, { body: 'B 的检查点', trigger: 'auto', sessionId: 'B' });
    assert.equal(store.checkpointLatest(db, 'A', { strict: true }).body, 'A 的检查点');
    assert.equal(store.checkpointLatest(db, 'C', { strict: true }), null);
    assert.equal(store.checkpointLatest(db, 'C').body, 'B 的检查点');
    assert.equal(store.readItem(db, { kind: 'checkpoint', sessionId: 'A' }).scope, 'session');
    // 会话标识带空白时按 trim 后的值比较：库里存的是 trim 过的值，拿原始值比会误报成 global。
    assert.equal(store.readItem(db, { kind: 'checkpoint', sessionId: ' A ' }).scope, 'session');
    assert.equal(store.readItem(db, { kind: 'checkpoint', sessionId: 'C' }).scope, 'global');
    // strict 表示只要本会话的：没有会话标识时不能退到全局最近一条。
    assert.equal(store.checkpointLatest(db, null, { strict: true }), null);
    assert.equal(store.readItem(db, { kind: 'checkpoint' }).scope, 'global');
    assert.equal(store.readItem(db, { kind: 'checkpoint', id: 1 }).scope, 'id');
    assert.equal(store.checkpointRecent(db, 'A', 'auto', 120).body, 'A 的检查点');
    assert.equal(store.checkpointRecent(db, 'A', 'manual', 120), null);
    assert.equal(store.checkpointRecent(db, 'C', 'auto', 120), null);
    assert.equal(store.checkpointRecent(db, null, 'auto', 120), null);
    store.checkpointAdd(db, { body: '无会话', trigger: 'auto' });
    assert.equal(store.checkpointRecent(db, null, 'auto', 120).body, '无会话');
    // 去重与写入在同一个事务里：已有近期同类别检查点时直接跳过，不重复写。
    const skipped = store.checkpointAddIfRecent(db, { body: '重复', trigger: 'auto', sessionId: 'A', withinSeconds: 120 });
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.id, 1);
    const fresh = store.checkpointAddIfRecent(db, { body: '手动补一条', trigger: 'manual', sessionId: 'A', withinSeconds: 120 });
    assert.equal(fresh.skipped, false);
    assert.equal(store.checkpointLatest(db, 'A', { strict: true }).body, '手动补一条');
    assert.throws(() => store.checkpointAddIfRecent(db, { body: '' }), /body 不能为空/);
    assert.throws(() => store.checkpointAddIfRecent(db, {}), /body 必须是字符串/);
  } finally {
    db.close();
  }
});

test('未提炼笔记：列表最旧在前，注入只取本会话', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    const a = store.noteAdd(db, { text: 'A1', sessionId: 'A' });
    const b = store.noteAdd(db, { text: 'B1', sessionId: 'B' });
    const c = store.noteAdd(db, { text: 'A2', sessionId: 'A' });
    const d = store.noteAdd(db, { text: '无会话' });
    assert.deepEqual(store.notesUndistilled(db).map((n) => n.id), [a.id, b.id, c.id, d.id]);
    assert.deepEqual(store.notesUndistilled(db, { limit: 2 }).map((n) => n.id), [a.id, b.id]);
    assert.deepEqual(store.notesUndistilled(db, { sessionId: 'A' }).map((n) => n.id), [a.id, c.id]);
    // 注入用：本会话最新在前，别的会话与无会话的笔记都不返回。
    assert.deepEqual(store.notesForSession(db, 'A').map((n) => n.id), [c.id, a.id]);
    assert.deepEqual(store.notesForSession(db, 'B').map((n) => n.id), [b.id]);
    assert.deepEqual(store.notesForSession(db, 'C'), []);
    assert.deepEqual(store.notesForSession(db, null), []);
    assert.equal(store.countUndistilledForSession(db, 'A'), 2);
    assert.equal(store.countUndistilledForSession(db, 'B'), 1);
    assert.equal(store.countUndistilledForSession(db, 'C'), 0);
    assert.equal(store.countUndistilledForSession(db, null), 0);
    store.promote(db, { noteIds: [c.id], topic: 't' });
    assert.deepEqual(store.notesForSession(db, 'A').map((n) => n.id), [a.id]);
    assert.deepEqual(store.notesForSession(db, 'A', 1).map((n) => n.id), [a.id]);
  } finally {
    db.close();
  }
});

test('检索片段以命中位置为中心', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    store.noteAdd(db, { text: '开头'.repeat(200) + '命中词在这里' + '结尾'.repeat(200) });
    const hits = store.search(db, { query: '命中词' });
    assert.equal(hits.length, 1);
    assert.ok(hits[0].snippet.includes('命中词'), hits[0].snippet);
    assert.ok(hits[0].snippet.length <= 302, '片段长度 ' + hits[0].snippet.length);
    // 短内容原样返回。
    store.noteAdd(db, { text: '短笔记' });
    assert.equal(store.search(db, { query: '短笔记' })[0].snippet, '短笔记');
  } finally {
    db.close();
  }
});

test('clip 不劈开代理对，且结果不超过上限', async () => {
  assert.equal(store.clip('abc', 5), 'abc');
  // 省略号算在上限里：调用方按预算累加时不会超。
  assert.equal(store.clip('abcdef', 3), 'ab…');
  assert.equal(store.clip('abcdef', 1), '…');
  assert.equal(store.clip('abcdef', 0), '');
  const text = 'a😀b';
  assert.equal(store.clip(text, 2), 'a…');
  assert.equal(store.clip(text, 3), 'a…');
  assert.equal(store.clip(text, 4), 'a😀b');
  for (const max of [0, 1, 2, 3, 4, 5]) assert.ok(store.clip(text, max).length <= max, 'max=' + max);
  // tailClip：取末尾、开头加一行省略标记、不从半行开始、结果不超过上限。
  const { tailClip } = await import('../server/text.mjs');
  const lines = '一二三四五\n六七八九十\n甲乙丙丁戊\n己庚辛壬癸';
  assert.equal(tailClip(lines, 40), lines);
  // 预算 18：标记占 12 个字符，末尾只放得下最后一行，开头那半行丢掉。
  const tail = tailClip(lines, 18);
  assert.equal(tail, '…（更早的内容已省略）\n己庚辛壬癸');
  assert.ok(tail.length <= 18);
  for (const max of [1, 5, 12, 13, 17, 18, 22]) assert.ok(tailClip(lines, max).length <= max, 'max=' + max);
});

test('没有 trigram 索引时退化为包含匹配', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    store.noteAdd(db, { text: '退化路径也要能查到这段文字' });
    db.exec('DROP TABLE memory_fts');
    db.exec('CREATE TABLE memory_fts (kind TEXT NOT NULL, ref_id TEXT NOT NULL, body TEXT NOT NULL)');
    db.prepare('INSERT INTO memory_fts (kind, ref_id, body) VALUES (?, ?, ?)').run('note', '1', '退化路径也要能查到这段文字');
    assert.equal(store.searchModeOf(db), 'like');
    assert.equal(store.search(db, { query: '退化路径' }).length, 1);
    assert.equal(store.search(db, { query: '查到' }).length, 1);
  } finally {
    db.close();
  }
});

test('数据目录：指针按真实路径判定，根目录内失效时报错，越界或相对路径回退', () => {
  const dirs = tempDirs();
  const fallback = path.join(dirs.home, 'plugin-data', 'context-memory');
  const pointer = path.join(fallback, 'dir.txt');
  const first = open(dirs);
  first.db.close();
  assert.equal(first.source, 'env');
  assert.equal(fs.readFileSync(pointer, 'utf8').trim(), dirs.data);

  const saved = { data: process.env.PLUGIN_DATA, home: process.env.MINIMAX_DATA_DIR };
  delete process.env.PLUGIN_DATA;
  process.env.MINIMAX_DATA_DIR = dirs.home;
  try {
    assert.deepEqual(store.resolveDataDir(), { dir: dirs.data, source: 'pointer' });
    // 数据根目录是符号链接、指针写的是真实路径时仍然认：只比字面路径会把它判成越界。
    if (process.platform !== 'win32') {
      const link = path.join(dirs.base, 'home-link');
      fs.symlinkSync(dirs.home, link, 'dir');
      process.env.MINIMAX_DATA_DIR = link;
      assert.deepEqual(store.resolveDataDir(), { dir: dirs.data, source: 'pointer' });
      process.env.MINIMAX_DATA_DIR = dirs.home;
    }
    // 指针在本数据根目录内却不可用：报错，不静默改用回退目录里的另一个库。
    fs.rmSync(dirs.data, { recursive: true, force: true });
    assert.throws(() => store.resolveDataDir(), /指针指向的目录不可用/);
    // 越界与相对路径：那是别的数据根目录，按本根目录的回退目录处理。
    const outside = path.join(dirs.base, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(pointer, outside + '\n');
    assert.deepEqual(store.resolveDataDir(), { dir: fallback, source: 'fallback' });
    fs.writeFileSync(pointer, 'relative/path\n');
    assert.deepEqual(store.resolveDataDir(), { dir: fallback, source: 'fallback' });
    // 环境变量不是绝对路径：报错，不静默忽略。
    process.env.PLUGIN_DATA = 'relative/data';
    assert.throws(() => store.resolveDataDir(), /PLUGIN_DATA 必须是绝对路径/);
    delete process.env.PLUGIN_DATA;
    process.env.MINIMAX_DATA_DIR = 'relative/root';
    assert.throws(() => store.resolveDataDir(), /MINIMAX_DATA_DIR 必须是绝对路径/);
    process.env.MINIMAX_DATA_DIR = dirs.home;
  } finally {
    if (saved.data === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = saved.data;
    if (saved.home === undefined) delete process.env.MINIMAX_DATA_DIR;
    else process.env.MINIMAX_DATA_DIR = saved.home;
  }

  // PLUGIN_DATA 在数据根目录之外：照用，但不改指针。
  const second = open({ home: dirs.home, data: path.join(dirs.base, 'outside') });
  second.db.close();
  assert.equal(second.source, 'env');
  assert.equal(fs.readFileSync(pointer, 'utf8').trim(), 'relative/path');
});

test('库文件与数据目录只给当前账户读写', { skip: process.platform === 'win32' ? 'Windows 没有 POSIX 权限位' : false }, () => {
  const dirs = tempDirs();
  const { db, dir, file } = open(dirs);
  try {
    store.noteAdd(db, { text: '权限用例' });
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
    assert.equal(fs.statSync(pointer).mode & 0o777, 0o600);
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = file + suffix;
      if (fs.existsSync(sidecar)) assert.equal(fs.statSync(sidecar).mode & 0o777, 0o600, suffix);
    }
  } finally {
    db.close();
  }
});

test('多个进程同时首次打开并写入同一个库都不丢数据', async () => {
  const dirs = tempDirs();
  const env = { ...process.env, MINIMAX_DATA_DIR: dirs.home, PLUGIN_DATA: dirs.data };
  const code = [
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'const { db } = store.openStore();',
    "for (let i = 0; i < 10; i++) {",
    "  store.noteAdd(db, { text: '并发笔记 ' + process.pid + ' ' + i });",
    "  store.topicWrite(db, { name: '并发主题', body: '第 ' + i + ' 行' });",
    '}',
    'db.close();',
  ].join('\n');
  const results = await Promise.all(
    Array.from({ length: 6 }, () => spawnNode(['--input-type=module', '-e', code], env)),
  );
  for (const r of results) assert.equal(r.code, 0, '子进程失败：' + r.stderr);
  const { db } = open(dirs);
  try {
    const meta = { dir: dirs.data, file: path.join(dirs.data, 'mem.db') };
    assert.equal(store.stats(db, meta).notes, 60);
    assert.equal(store.readItem(db, { kind: 'topic', name: '并发主题' }).body.split('\n').length, 60);
  } finally {
    db.close();
  }
});

test('已初始化的库上并发「先读后写」不会立刻失败', async () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  store.topicWrite(db, { name: '并发主题', body: '基线' });
  db.close();
  const env = { ...process.env, MINIMAX_DATA_DIR: dirs.home, PLUGIN_DATA: dirs.data };
  const code = [
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'const { db } = store.openStore();',
    "const big = 'x'.repeat(190000);",
    'for (let i = 0; i < 5; i++) {',
    "  store.topicWrite(db, { name: '并发主题', body: big + process.pid + i, mode: 'replace' });",
    '}',
    'db.close();',
  ].join('\n');
  const results = await Promise.all(
    Array.from({ length: 6 }, () => spawnNode(['--input-type=module', '-e', code], env)),
  );
  for (const r of results) assert.equal(r.code, 0, '子进程失败：' + r.stderr);
  const reopened = open(dirs);
  try {
    const topic = store.readItem(reopened.db, { kind: 'topic', name: '并发主题' });
    // 最后写入的进程决定尾部：190000 个 x 后面跟 pid 与序号，pid 长度各进程可能不同。
    assert.ok(topic.body.startsWith('x'.repeat(190000)), '正文前缀应当完整');
    assert.match(topic.body.slice(190000), /^\d+$/);
  } finally {
    reopened.db.close();
  }
});

test('指针值没变时不重写，也不留临时文件', () => {
  const dirs = tempDirs();
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  const first = open(dirs);
  first.db.close();
  const before = fs.statSync(pointer);
  withEnv(dirs, () => {
    assert.deepEqual(store.resolveDataDir(), { dir: dirs.data, source: 'env' });
    assert.deepEqual(store.resolveDataDir(), { dir: dirs.data, source: 'env' });
  });
  const after = fs.statSync(pointer);
  // 改名重写会换 inode 并刷新 mtime；值没变就不该动它。
  assert.equal(after.ino, before.ino, '指针被重写了');
  assert.equal(after.mtimeMs, before.mtimeMs, '指针被重写了');
  assert.deepEqual(
    fs.readdirSync(path.dirname(pointer)).filter((n) => n !== 'dir.txt'),
    [],
    '不该留下临时文件',
  );
  assert.equal(fs.statSync(pointer).mode & 0o777, 0o600);
});

test('并发读写指针时读不到空指针', async () => {
  const dirs = tempDirs();
  const a = dirs.data;
  const b = path.join(dirs.home, 'v2', 'plugin-data', 'hooks', 'context-memory-b');
  fs.mkdirSync(b, { recursive: true });
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  fs.mkdirSync(path.dirname(pointer), { recursive: true });
  fs.writeFileSync(pointer, a + '\n');
  const writerEnv = (data) => ({ ...process.env, MINIMAX_DATA_DIR: dirs.home, PLUGIN_DATA: data });
  const readerEnv = { ...process.env, MINIMAX_DATA_DIR: dirs.home };
  delete readerEnv.PLUGIN_DATA;
  delete readerEnv.MINIMAX_PLUGIN_DATA;
  // 两个写入者交替写不同值：指针一直在被改名替换，读进程任何一次都不该看到空指针或半截路径。
  const writer = [
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'for (let i = 0; i < 400; i++) store.resolveDataDir();',
  ].join('\n');
  const reader = [
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'let bad = 0;',
    'for (let i = 0; i < 4000; i++) {',
    '  const r = store.resolveDataDir();',
    '  if (r.source !== "pointer") bad++;',
    '}',
    'console.log(bad);',
  ].join('\n');
  const writers = [writerEnv(a), writerEnv(b), writerEnv(a)].map((env) =>
    spawnNode(['--input-type=module', '-e', writer], env),
  );
  const readers = [readerEnv, readerEnv, readerEnv].map((env) =>
    spawnNode(['--input-type=module', '-e', reader], env),
  );
  const results = await Promise.all([...writers, ...readers]);
  for (const r of results.slice(0, 3)) assert.equal(r.code, 0, '写入进程失败：' + r.stderr);
  for (const r of results.slice(3)) {
    assert.equal(r.code, 0, '读取进程失败：' + r.stderr);
    assert.equal(Number(r.stdout.trim()), 0, '读到了空指针或半截指针：' + r.stdout + r.stderr);
  }
  const pointed = fs.readFileSync(pointer, 'utf8').trim();
  assert.ok(pointed === a || pointed === b, '指针内容不完整：' + pointed);
});

test('PLUGIN_DATA 指向普通文件时报错，且不留下悬空指针', () => {
  const dirs = tempDirs();
  const file = path.join(dirs.base, 'not-a-dir');
  fs.writeFileSync(file, 'x');
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  assert.throws(
    () => withEnv({ home: dirs.home, data: file }, () => store.resolveDataDir()),
    /PLUGIN_DATA 指向的路径不能作为数据目录/,
  );
  assert.equal(fs.existsSync(pointer), false, '不能留下指向不可用路径的指针');
});

test('符号链接指向根目录之外时不写指针', { skip: process.platform === 'win32' ? '需要符号链接' : false }, () => {
  const dirs = tempDirs();
  const outside = path.join(dirs.base, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  const evil = path.join(dirs.home, 'evil');
  fs.symlinkSync(outside, evil, 'dir');
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  // 字面路径在根目录内，真实路径在根目录外：只能按真实路径判定。
  assert.deepEqual(withEnv({ home: dirs.home, data: evil }, () => store.resolveDataDir()), {
    dir: evil,
    source: 'env',
  });
  assert.equal(fs.existsSync(pointer), false, '指向根目录外的符号链接不能写进指针');
  // 指针里写着这样一个路径时按越界处理，不能让别的进程跟着跑出去。
  fs.mkdirSync(path.dirname(pointer), { recursive: true });
  fs.writeFileSync(pointer, evil + '\n');
  const saved = { data: process.env.PLUGIN_DATA, alt: process.env.MINIMAX_PLUGIN_DATA, home: process.env.MINIMAX_DATA_DIR };
  delete process.env.PLUGIN_DATA;
  delete process.env.MINIMAX_PLUGIN_DATA;
  process.env.MINIMAX_DATA_DIR = dirs.home;
  try {
    const resolved = store.resolveDataDir();
    assert.notEqual(resolved.dir, evil);
    assert.notEqual(resolved.source, 'pointer');
  } finally {
    if (saved.data === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = saved.data;
    if (saved.alt === undefined) delete process.env.MINIMAX_PLUGIN_DATA;
    else process.env.MINIMAX_PLUGIN_DATA = saved.alt;
    if (saved.home === undefined) delete process.env.MINIMAX_DATA_DIR;
    else process.env.MINIMAX_DATA_DIR = saved.home;
  }
});

test('没有指针时优先用宿主约定目录，回退目录已有库时不换并提示一次', () => {
  const dirs = tempDirs();
  const fallback = path.join(dirs.home, 'plugin-data', 'context-memory');
  const saved = { data: process.env.PLUGIN_DATA, alt: process.env.MINIMAX_PLUGIN_DATA, home: process.env.MINIMAX_DATA_DIR };
  delete process.env.PLUGIN_DATA;
  delete process.env.MINIMAX_PLUGIN_DATA;
  process.env.MINIMAX_DATA_DIR = dirs.home;
  try {
    // 约定目录已存在、回退目录里还没有库：直接用约定目录，免得第一批笔记落进另一个库。
    assert.deepEqual(store.resolveDataDir(), { dir: dirs.data, source: 'convention' });
    // 回退目录里一旦有了库就不再换库：不能替调用方猜哪个库是对的。
    fs.mkdirSync(fallback, { recursive: true });
    fs.writeFileSync(path.join(fallback, 'mem.db'), '');
    fs.writeFileSync(path.join(dirs.data, 'mem.db'), '');
    const lines = [];
    const original = process.stderr.write;
    process.stderr.write = (chunk) => {
      lines.push(String(chunk));
      return true;
    };
    try {
      assert.deepEqual(store.resolveDataDir(), { dir: fallback, source: 'fallback' });
    } finally {
      process.stderr.write = original;
    }
    assert.match(lines.join(''), /里都有库/);
  } finally {
    if (saved.data === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = saved.data;
    if (saved.alt === undefined) delete process.env.MINIMAX_PLUGIN_DATA;
    else process.env.MINIMAX_PLUGIN_DATA = saved.alt;
    if (saved.home === undefined) delete process.env.MINIMAX_DATA_DIR;
    else process.env.MINIMAX_DATA_DIR = saved.home;
  }
});

test('指针写不进去时留一行诊断而不是静默吞掉', { skip: process.getuid && process.getuid() === 0 ? 'root 不受目录权限限制' : false }, async () => {
  const dirs = tempDirs();
  const pluginData = path.join(dirs.home, 'plugin-data');
  fs.mkdirSync(pluginData, { recursive: true });
  // 只读目录：回退目录建不出来，指针也就写不进去。
  fs.chmodSync(pluginData, 0o500);
  const env = { ...process.env, MINIMAX_DATA_DIR: dirs.home, PLUGIN_DATA: dirs.data };
  const code = [
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'console.log(JSON.stringify(store.resolveDataDir()));',
  ].join('\n');
  const r = await spawnNode(['--input-type=module', '-e', code], env);
  fs.chmodSync(pluginData, 0o700);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /"source":"env"/);
  assert.match(r.stderr, /写数据目录指针失败/);
});

test('并发触发压缩时去重判断与写入在同一事务里', async () => {
  const dirs = tempDirs();
  const env = { ...process.env, MINIMAX_DATA_DIR: dirs.home, PLUGIN_DATA: dirs.data };
  // 启动屏障：六个进程各自先开好库，再一起等到同一个时刻进入写入，窗口才真正重叠。
  const startAt = Date.now() + 1500;
  const code = [
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'const { db } = store.openStore();',
    'const startAt = Number(process.argv[1]);',
    'while (Date.now() < startAt) {}',
    "store.checkpointAddIfRecent(db, { body: '并发 ' + process.pid, trigger: 'auto', sessionId: 's1', withinSeconds: 120 });",
    'db.close();',
  ].join('\n');
  const results = await Promise.all(
    Array.from({ length: 6 }, () => spawnNode(['--input-type=module', '-e', code, String(startAt)], env)),
  );
  for (const r of results) assert.equal(r.code, 0, '子进程失败：' + r.stderr);
  const { db } = open(dirs);
  try {
    const rows = db.prepare('SELECT * FROM checkpoints').all();
    assert.equal(rows.length, 1, '应当只写一条，实际 ' + rows.length);
    assert.equal(rows[0].session_id, 's1');
  } finally {
    db.close();
  }
});

test('指针存在但读不了时报错，不静默换库', { skip: process.getuid && process.getuid() === 0 ? 'root 不受文件权限限制' : false }, () => {
  const dirs = tempDirs();
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  fs.mkdirSync(path.dirname(pointer), { recursive: true });
  fs.writeFileSync(pointer, dirs.data + '\n');
  fs.chmodSync(pointer, 0o000);
  const saved = { data: process.env.PLUGIN_DATA, alt: process.env.MINIMAX_PLUGIN_DATA, home: process.env.MINIMAX_DATA_DIR };
  delete process.env.PLUGIN_DATA;
  delete process.env.MINIMAX_PLUGIN_DATA;
  process.env.MINIMAX_DATA_DIR = dirs.home;
  try {
    // 只有「没有指针文件」才算没有指针：读不了就报错，不能改用约定目录或回退目录里的另一个库。
    assert.throws(() => store.resolveDataDir(), /指针无法读取/);
  } finally {
    fs.chmodSync(pointer, 0o600);
    if (saved.data === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = saved.data;
    if (saved.alt === undefined) delete process.env.MINIMAX_PLUGIN_DATA;
    else process.env.MINIMAX_PLUGIN_DATA = saved.alt;
    if (saved.home === undefined) delete process.env.MINIMAX_DATA_DIR;
    else process.env.MINIMAX_DATA_DIR = saved.home;
  }
});

test('创建时就是私有权限（把 chmod 置空后仍然成立）', { skip: process.platform === 'win32' ? 'Windows 没有 POSIX 权限位' : false }, async () => {
  const dirs = tempDirs();
  // 数据目录故意不预先创建：只有「我们创建的」目录才能验证创建时的权限位，
  // 宿主已经建好的目录只能靠后面的 chmod 收紧。
  const data = path.join(dirs.home, 'v2', 'plugin-data', 'hooks', 'context-memory-new');
  const fallback = path.join(dirs.home, 'plugin-data', 'context-memory');
  const pointer = path.join(fallback, 'dir.txt');
  const env = { ...process.env, MINIMAX_DATA_DIR: dirs.home, PLUGIN_DATA: data };
  const code = [
    "import fs from 'node:fs';",
    '// 把 chmod 置空：只靠创建时的权限位，后面的收紧不再生效。',
    'fs.chmodSync = () => {};',
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'const { db, dir, file } = store.openStore();',
    "store.noteAdd(db, { text: '权限用例' });",
    'db.close();',
    'const mode = (p) => (fs.statSync(p).mode & 0o777).toString(8);',
    'const out = { dir: mode(dir), fallback: mode(' + JSON.stringify(fallback) + '), db: mode(file), pointer: mode(' + JSON.stringify(pointer) + ') };',
    "for (const suffix of ['-wal', '-shm']) {",
    '  try {',
    '    out[suffix] = mode(file + suffix);',
    '  } catch {',
    '    // 最后一个连接关闭后 -wal / -shm 可能已经消失',
    '  }',
    '}',
    'console.log(JSON.stringify(out));',
  ].join('\n');
  const r = await spawnNode(['--input-type=module', '-e', code], env);
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim());
  assert.equal(out.dir, '700');
  assert.equal(out.fallback, '700');
  assert.equal(out.db, '600');
  assert.equal(out.pointer, '600');
  for (const suffix of ['-wal', '-shm']) {
    if (out[suffix] !== undefined) assert.equal(out[suffix], '600', suffix);
  }
});
test('主题名拒绝控制字符，CAS 令牌拒绝空串与空白', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    // 主题名会出现在注入的主题索引里：换行会把一行拆成两行。
    assert.throws(() => store.topicWrite(db, { name: 'bad\nname', body: 'x' }), /name 不能包含控制字符/);
    assert.throws(() => store.topicWrite(db, { name: 'tab\tname', body: 'x' }), /name 不能包含控制字符/);
    assert.throws(() => store.topicWrite(db, { name: 'line\u2028sep', body: 'x' }), /name 不能包含控制字符/);
    assert.throws(() => store.promote(db, { noteIds: [1], topic: 'a\nb' }), /topic 不能包含控制字符/);
    assert.throws(() => store.topicWrite(db, { name: 'bad\nname', body: 'x' }), (e) => e.code === 'INVALID_PARAMS');
    const created = store.topicWrite(db, { name: 't', body: '原正文' });
    // 空令牌不能让 replace 变成无条件覆盖。
    for (const token of ['', '   ']) {
      assert.throws(
        () => store.topicWrite(db, { name: 't', body: '覆盖', mode: 'replace', expectUpdatedAt: token }),
        /expect_updated_at 不能是空字符串/,
      );
    }
    assert.throws(
      () => store.topicWrite(db, { name: 't', body: '覆盖', mode: 'replace', expectUpdatedAt: 'x\u0000y' }),
      /expect_updated_at 不能包含 NUL/,
    );
    assert.throws(() => store.topicWrite(db, { name: 't', body: '追加', expectUpdatedAt: '' }), /expect_updated_at 不能是空字符串/);
    assert.equal(store.readItem(db, { kind: 'topic', name: 't' }).body, '原正文');
    // 合法令牌照常校验。
    const replaced = store.topicWrite(db, { name: 't', body: '新正文', mode: 'replace', expectUpdatedAt: created.updated_at });
    assert.equal(replaced.chars, 3);
    // 读 topic 必须给 name 或 id：两者都不给是参数缺失，回 -32602。
    assert.throws(
      () => store.readItem(db, { kind: 'topic' }),
      (e) => e.code === 'INVALID_PARAMS' && /必须给 name 或 id/.test(e.message),
    );
  } finally {
    db.close();
  }
});

test('已有主题的 level 与 parent 必须与现状一致，不能静默忽略', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    store.topicWrite(db, { name: '域', body: 'x', level: 'domain' });
    store.topicWrite(db, { name: '子', body: 'x', level: 'project', parent: '域' });
    store.topicWrite(db, { name: '孤', body: 'x' });
    // 类型与空串在入口就拒绝，哪怕这个主题已经存在、用不上这个参数。
    for (const bad of ['', '   ', 123, true]) {
      assert.throws(
        () => store.topicWrite(db, { name: '子', body: 'y', parent: bad }),
        (e) => e.code === 'INVALID_PARAMS',
        'parent=' + JSON.stringify(bad),
      );
    }
    // 不存在的父主题照常报错；与现状不一致的父主题、层级也要拒绝（运行时失败，不是参数错误）。
    assert.throws(
      () => store.topicWrite(db, { name: '子', body: 'y', parent: '没有这个父主题' }),
      (e) => e.code !== 'INVALID_PARAMS' && /父主题不存在/.test(e.message),
    );
    assert.throws(() => store.topicWrite(db, { name: '子', body: 'y', parent: '孤' }), /父主题不同/);
    assert.throws(() => store.topicWrite(db, { name: '孤', body: 'y', parent: '域' }), /父主题不同/);
    assert.throws(() => store.topicWrite(db, { name: '子', body: 'y', level: 'domain' }), /层级不同/);
    assert.throws(() => store.topicWrite(db, { name: '子', body: 'y', mode: 'replace', level: 'detail' }), /层级不同/);
    assert.equal(store.readItem(db, { kind: 'topic', name: '子' }).body, 'x');
    // 与现状一致时照常写入。
    const ok = store.topicWrite(db, { name: '子', body: 'y', level: 'project', parent: '域' });
    assert.equal(ok.mode, 'append');
    assert.equal(store.readItem(db, { kind: 'topic', name: '子' }).body, 'x\ny');
    // promote 默认不带层级：往已有 domain 主题里提炼不再冲突。
    const note = store.noteAdd(db, { text: '一条笔记' });
    const promoted = store.promote(db, { noteIds: [note.id], topic: '域' });
    assert.equal(promoted.topic, '域');
    assert.equal(store.readItem(db, { kind: 'topic', name: '域' }).level, 'domain');
    assert.throws(() => store.promote(db, { noteIds: [note.id], topic: '域' }), /已提炼过/);
  } finally {
    db.close();
  }
});

test('只读打开不建目录、不建库、不写指针，库里没有内容时按空库回答', () => {
  const dirs = tempDirs();
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  const before = listTree(dirs.home);
  assert.deepEqual(withEnv(dirs, () => store.resolveDataDir({ probe: true })), { dir: dirs.data, source: 'env' });
  const ro = withEnv(dirs, () => store.openStore({ readOnly: true }));
  try {
    assert.equal(ro.empty, true);
    assert.equal(ro.searchMode, 'none');
    assert.deepEqual(store.search(ro.db, { query: '任何内容' }), []);
    assert.deepEqual(store.notesUndistilled(ro.db), []);
    assert.deepEqual(store.topicsList(ro.db, { includeBody: true }), []);
    assert.throws(() => store.readItem(ro.db, { kind: 'note', id: 1 }), /note 不存在/);
    assert.throws(() => store.readItem(ro.db, { kind: 'topic', name: 'x' }), /topic 不存在/);
    assert.throws(() => store.readItem(ro.db, { kind: 'checkpoint' }), /没有可用的 checkpoint/);
    const stats = store.stats(ro.db, ro);
    assert.equal(stats.search_mode, 'none');
    assert.equal(stats.notes, 0);
    assert.equal(stats.db_bytes, 0);
  } finally {
    ro.db.close();
  }
  assert.deepEqual(listTree(dirs.home), before, '只读打开不能留下任何文件');
  assert.equal(fs.existsSync(pointer), false);
  // 库文件在但还没初始化（0 字节）：同样按空库处理，且不能在只读连接上建表。
  fs.writeFileSync(path.join(dirs.data, 'mem.db'), '');
  const zero = withEnv(dirs, () => store.openStore({ readOnly: true }));
  assert.equal(zero.empty, true);
  zero.db.close();
  assert.equal(fs.statSync(path.join(dirs.data, 'mem.db')).size, 0);
  // 写工具建库之后，只读打开读到同一个库。
  const rw = open(dirs);
  store.noteAdd(rw.db, { text: '写进去的笔记' });
  rw.db.close();
  const again = withEnv(dirs, () => store.openStore({ readOnly: true }));
  try {
    assert.equal(again.empty, false);
    assert.equal(store.search(again.db, { query: '写进去' }).length, 1);
    assert.equal(store.stats(again.db, again).search_mode, 'fts5-trigram');
  } finally {
    again.db.close();
  }
});

test('只读打开读不了的库时报错，不悄悄换成空库', () => {
  const dirs = tempDirs();
  fs.writeFileSync(path.join(dirs.data, 'mem.db'), '这不是 SQLite 文件'.repeat(200));
  assert.throws(() => withEnv(dirs, () => store.openStore({ readOnly: true })));
});

test('指针建立或改写时，另一个目录里已有库就留一行诊断', async () => {
  const dirs = tempDirs();
  // 约定目录还不存在：拿不到 PLUGIN_DATA 的进程先把内容写进了回退目录。
  fs.rmSync(dirs.data, { recursive: true, force: true });
  const fallback = path.join(dirs.home, 'plugin-data', 'context-memory');
  const other = path.join(dirs.home, 'v2', 'plugin-data', 'hooks', 'context-memory-b');
  const third = path.join(dirs.home, 'v2', 'plugin-data', 'hooks', 'context-memory-c');
  const noEnv = { ...process.env, MINIMAX_DATA_DIR: dirs.home };
  delete noEnv.PLUGIN_DATA;
  delete noEnv.MINIMAX_PLUGIN_DATA;
  const write = [
    'const store = await import(' + JSON.stringify(STORE_URL) + ');',
    'const { db, source } = store.openStore();',
    'store.noteAdd(db, { text: "先写进去" });',
    'db.close();',
    'console.log(source);',
  ].join('\n');
  const first = await spawnNode(['--input-type=module', '-e', write], noEnv);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.stdout.trim(), 'fallback');
  const open = 'const store = await import(' + JSON.stringify(STORE_URL) + ');\nstore.openStore().db.close();';
  const switchTo = (data) =>
    spawnNode(['--input-type=module', '-e', open], { ...process.env, MINIMAX_DATA_DIR: dirs.home, PLUGIN_DATA: data });
  const switched = await switchTo(other);
  assert.equal(switched.code, 0, switched.stderr);
  assert.match(switched.stderr, /里已经有库/);
  assert.ok(switched.stderr.includes(fallback), switched.stderr);
  // 指针值没变：不重写，也不重复提示。
  const again = await switchTo(other);
  assert.equal(again.code, 0, again.stderr);
  assert.equal(stripNodeWarnings(again.stderr), '');
  // 指针改到第三个目录：新的进程、新的模块状态，再提示一次。
  const changed = await switchTo(third);
  assert.equal(changed.code, 0, changed.stderr);
  assert.match(changed.stderr, /里已经有库/);
});

test('全文索引不可用时留一行诊断并退化为包含匹配', async () => {
  const dirs = tempDirs();
  const pkg = path.join(dirs.base, 'no-fts', 'server');
  fs.mkdirSync(pkg, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'server', 'text.mjs'), path.join(pkg, 'text.mjs'));
  const src = fs.readFileSync(path.join(ROOT, 'server', 'store.mjs'), 'utf8');
  const broken = src.replace("tokenize='trigram'", "tokenize='no_such_tokenizer'");
  assert.notEqual(broken, src, '没有找到 trigram 分词器声明');
  fs.writeFileSync(path.join(pkg, 'store.mjs'), broken);
  const code = [
    'const store = await import(' + JSON.stringify(pathToFileURL(path.join(pkg, 'store.mjs')).href) + ');',
    'const { db, searchMode } = store.openStore();',
    'store.noteAdd(db, { text: "退化路径也要能查到这段文字" });',
    'console.log(searchMode, store.search(db, { query: "退化路径" }).length);',
    'db.close();',
  ].join('\n');
  const r = await spawnNode(['--input-type=module', '-e', code], envFor(dirs));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'like 1');
  assert.match(r.stderr, /全文索引不可用/);
});

test('名字以 .. 开头的目录在数据根目录内：指针照写，别的进程不换库', () => {
  const dirs = tempDirs();
  const data = path.join(dirs.home, '..foo');
  const pointer = path.join(dirs.home, 'plugin-data', 'context-memory', 'dir.txt');
  const first = open({ home: dirs.home, data });
  first.db.close();
  assert.equal(first.source, 'env');
  assert.equal(fs.readFileSync(pointer, 'utf8').trim(), data, '根目录内的 ..foo 应当写进指针');
  // 拿不到 PLUGIN_DATA 的进程按指针解析到同一个目录，不能静默换成另一个库。
  const saved = { data: process.env.PLUGIN_DATA, alt: process.env.MINIMAX_PLUGIN_DATA, home: process.env.MINIMAX_DATA_DIR };
  delete process.env.PLUGIN_DATA;
  delete process.env.MINIMAX_PLUGIN_DATA;
  process.env.MINIMAX_DATA_DIR = dirs.home;
  try {
    assert.deepEqual(store.resolveDataDir(), { dir: data, source: 'pointer' });
  } finally {
    if (saved.data === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = saved.data;
    if (saved.alt === undefined) delete process.env.MINIMAX_PLUGIN_DATA;
    else process.env.MINIMAX_PLUGIN_DATA = saved.alt;
    if (saved.home === undefined) delete process.env.MINIMAX_DATA_DIR;
    else process.env.MINIMAX_DATA_DIR = saved.home;
  }
});

test('tailClip 保留以换行结尾的正文，前面没被截掉时不丢第一行', async () => {
  const { tailClip } = await import('../server/text.mjs');
  // 正文以换行结尾、最后一行又超预算：不能只剩一行省略标记。
  const oneLine = 'x'.repeat(3000) + '\n';
  const kept = tailClip(oneLine, 1800);
  assert.ok(kept.includes('x'.repeat(100)), '正文被整段丢掉了：' + kept.slice(0, 40));
  assert.ok(kept.length <= 1800);
  // 前面那行被截掉、最后一行完整：保留最后一行，被截掉的不回来。
  const mixed = tailClip('A'.repeat(2000) + '\n' + 'B'.repeat(5000) + '\n', 1800);
  assert.ok(mixed.includes('B'.repeat(100)), '最新的那一行要保留');
  assert.ok(!mixed.includes('A'), '被截掉的那行不该回来');
  assert.ok(mixed.length <= 1800);
  // 只是末尾有一堆换行：前面没被截掉，第一行不能丢。
  assert.equal(tailClip('甲\n乙' + '\n'.repeat(3000), 1800), '…（更早的内容已省略）\n甲\n乙');
  // 短文本原样返回，末尾换行不动。
  assert.equal(tailClip('甲\n乙\n', 40), '甲\n乙\n');
});

test('memory_read 与当前 kind 无关的参数也按参数错误拒绝', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    const note = store.noteAdd(db, { text: '一条笔记' });
    store.topicWrite(db, { name: '主题', body: '正文' });
    // 文档写的是「类型不对、可选参数传空字符串回 -32602」：不能只在用到该参数的分支里成立。
    for (const params of [
      { kind: 'note', id: note.id, name: '' },
      { kind: 'note', id: note.id, name: 123 },
      { kind: 'note', id: note.id, name: 'a\nb' },
      { kind: 'checkpoint', name: 123 },
      { kind: 'topic', name: '主题', id: 'abc' },
      { kind: 'topic', name: '主题', id: true },
    ]) {
      assert.throws(() => store.readItem(db, params), (e) => e.code === 'INVALID_PARAMS', JSON.stringify(params));
    }
    // 合法的无关参数不影响读取。
    assert.equal(store.readItem(db, { kind: 'note', id: note.id, name: '无关' }).body, '一条笔记');
    assert.equal(store.readItem(db, { kind: 'topic', name: '主题', id: note.id + 100 }).body, '正文');
  } finally {
    db.close();
  }
});

test('主题名一类的可选参数拒绝控制字符', () => {
  const dirs = tempDirs();
  const { db } = open(dirs);
  try {
    store.topicWrite(db, { name: '父', body: 'x' });
    const isInvalid = (e) => e.code === 'INVALID_PARAMS' && /控制字符/.test(e.message);
    assert.throws(() => store.noteAdd(db, { text: 'x', topic: 'a\nb' }), isInvalid);
    assert.throws(() => store.topicsList(db, { name: 'a\tb' }), isInvalid);
    assert.throws(() => store.topicWrite(db, { name: '子', body: 'y', parent: '父\n名' }), isInvalid);
    assert.throws(() => store.readItem(db, { kind: 'topic', name: 'a\tb' }), isInvalid);
    // Unicode 行分隔符在不少渲染器里同样断行：只挡 ASCII 控制字符会漏掉伪造的一行。
    for (const sep of ['\u0085', '\u2028', '\u2029']) {
      assert.throws(() => store.noteAdd(db, { text: 'x', topic: 'a' + sep + 'b' }), isInvalid);
      assert.throws(() => store.topicsList(db, { name: 'a' + sep + 'b' }), isInvalid);
      assert.throws(() => store.topicWrite(db, { name: '子', body: 'y', parent: '父' + sep + '名' }), isInvalid);
      assert.throws(() => store.readItem(db, { kind: 'topic', name: 'a' + sep + 'b' }), isInvalid);
    }
    // 正常的标签照常写入。
    assert.ok(store.noteAdd(db, { text: 'x', topic: '接口' }).id > 0);
  } finally {
    db.close();
  }
});
