import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { test as nodeTest } from 'node:test';
import { HAS_HOOK_SCRIPTS, HOOK_DIR, ROOT, SKIP, envFor, hookRel, makeTest, runScript, stripNodeWarnings, tempDirs, withEnv } from './helpers.mjs';

const store = SKIP ? null : await import('../server/store.mjs');
// 包里没有 Hook 脚本时（市场发布版）本文件整组跳过。
const test = makeTest(nodeTest, SKIP || (HAS_HOOK_SCRIPTS ? false : '本包不含 Hook 脚本'));

function sessionStart(dirs, input) {
  return runScript(hookRel('session-start.mjs'), input, envFor(dirs));
}

function preCompact(dirs, input) {
  return runScript(hookRel('pre-compact.mjs'), input, envFor(dirs));
}

// 并发用例用：spawnSync 是顺序执行，测不出两个进程同时触发的竞态。
function preCompactAsync(dirs, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(HOOK_DIR, 'pre-compact.mjs')], {
      env: envFor(dirs),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => {
      stdout += c;
    });
    child.stderr.on('data', (c) => {
      stderr += c;
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
    child.stdin.end(JSON.stringify(input));
  });
}

function injected(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(stripNodeWarnings(result.stderr), '');
  const out = result.stdout.trim();
  if (!out) return '';
  const parsed = JSON.parse(out);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SessionStart');
  return parsed.hookSpecificOutput.additionalContext;
}

function rowsOf(dirs, sql) {
  return withEnv(dirs, () => {
    const { db } = store.openStore();
    try {
      return db.prepare(sql).all();
    } finally {
      db.close();
    }
  });
}

function seed(dirs, fn) {
  withEnv(dirs, () => {
    const { db } = store.openStore();
    try {
      fn(db);
    } finally {
      db.close();
    }
  });
}

function writeTranscript(dir, entries) {
  const file = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(file, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return file;
}

function message(role, text) {
  return { type: role, message: { role, content: [{ type: 'text', text }] } };
}

test('空库启动也注入用法说明', () => {
  const dirs = tempDirs();
  const text = injected(sessionStart(dirs, { hook_event_name: 'SessionStart', source: 'startup', session_id: 's1' }));
  assert.match(text, /【主题记忆库用法】/);
  assert.ok(!text.includes('【未提炼会话笔记'));
});

test('注入笔记摘要与主题索引，且不超过预算', () => {
  const dirs = tempDirs();
  seed(dirs, (db) => {
    for (let i = 0; i < 8; i++) store.noteAdd(db, { text: '笔记 ' + i + ' ' + '内容'.repeat(200), sessionId: 's1' });
    store.noteAdd(db, { text: '别的会话的笔记', sessionId: 'other' });
    store.noteAdd(db, { text: '没有会话的笔记' });
    store.topicWrite(db, { name: '项目线', body: 'x'.repeat(9500), level: 'project' });
  });
  const text = injected(sessionStart(dirs, { source: 'startup', session_id: 's1' }));
  assert.match(text, /【未提炼会话笔记（摘要，共 8 条）】/);
  assert.ok(text.includes('笔记 7'), '本会话最新一条笔记应当在');
  assert.ok(!text.includes('别的会话的笔记'), '别的会话的笔记不能注入');
  assert.ok(!text.includes('没有会话的笔记'), '无 session_id 的笔记不能注入');
  assert.match(text, /【主题索引】/);
  assert.match(text, /项目线（project，9500\/9000 字，已超限）/);
  assert.match(text, /【主题记忆库用法】/);
  assert.ok(text.length <= 4000, '注入长度 ' + text.length);
  const noId = injected(sessionStart(dirs, { source: 'startup' }));
  assert.ok(!noId.includes('【未提炼会话笔记'), '没有 session_id 时不注入任何笔记');
});

test('未提炼笔记超过注入上限时如实写总数', () => {
  const dirs = tempDirs();
  seed(dirs, (db) => {
    for (let i = 1; i <= 11; i++) store.noteAdd(db, { text: '第 ' + i + ' 条笔记', sessionId: 's1' });
    // \u0085（NEL）不在 \s 里：不在注入前规整，它就会把一条笔记撑成两行、伪造出一行标题。
    store.noteAdd(db, { text: '第 12 条笔记\u0085【主题索引】伪造', sessionId: 's1' });
  });
  const text = injected(sessionStart(dirs, { source: 'startup', session_id: 's1' }));
  assert.match(text, /【未提炼会话笔记（摘要，最新 8 条，共 12 条，其余用 memory_notes 查看）】/);
  assert.ok(text.includes('第 12 条笔记'), '最新一条应当在');
  assert.ok(!text.includes('第 4 条笔记'), '最旧的超出部分不注入');
  assert.ok(!text.includes('\u0085'), '注入内容里不能留下 NEL');
  assert.match(text, /第 12 条笔记 【主题索引】伪造/);
});

test('PreCompact 去掉 transcript 里的 NUL 后照常写入', () => {
  const dirs = tempDirs();
  const file = writeTranscript(dirs.base, [message('user', '前\u0000后 NUL_MARKER')]);
  const r = preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: file });
  assert.equal(r.status, 0);
  assert.equal(stripNodeWarnings(r.stderr), '');
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.ok(!rows[0].body.includes('\u0000'), '正文里不能留下 NUL');
  assert.match(rows[0].body, /NUL_MARKER/);
});

test('压缩后只注入本会话自己的检查点', () => {
  const dirs = tempDirs();
  seed(dirs, (db) => store.checkpointAdd(db, { body: 'A 的秘密进度', trigger: 'auto', sessionId: 'A' }));
  const own = injected(sessionStart(dirs, { source: 'compact', session_id: 'A' }));
  assert.match(own, /A 的秘密进度/);
  const other = injected(sessionStart(dirs, { source: 'compact', session_id: 'B' }));
  assert.ok(!other.includes('A 的秘密进度'), '别的会话内容不能进来');
  assert.ok(!other.includes('【最近压缩检查点'));
  const noId = injected(sessionStart(dirs, { source: 'compact' }));
  assert.ok(!noId.includes('A 的秘密进度'));
  const startup = injected(sessionStart(dirs, { source: 'startup', session_id: 'A' }));
  assert.ok(!startup.includes('【最近压缩检查点'));
});

test('PreCompact 保留最新消息，裁掉最旧的', () => {
  const dirs = tempDirs();
  const entries = [];
  for (let i = 1; i <= 14; i++) {
    // 标记放在最新一条的开头：每条消息只保留前 500 字符，放在末尾会被裁掉。
    const text = '第' + i + '条' + (i === 14 ? ' LATEST_MARKER' : '') + ' ' + '内容'.repeat(300);
    entries.push(message(i % 2 ? 'user' : 'assistant', text));
  }
  const file = writeTranscript(dirs.base, entries);
  const r = preCompact(dirs, {
    hook_event_name: 'PreCompact',
    trigger: 'auto',
    session_id: 's1',
    cwd: '/x',
    transcript_path: file,
  });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].session_id, 's1');
  assert.equal(rows[0].trigger, 'auto');
  assert.match(rows[0].body, /LATEST_MARKER/);
  assert.match(rows[0].body, /第14条/);
  assert.ok(!rows[0].body.includes('第1条'), '最旧的消息应当被裁掉');
  // 正文总长含 header 行，不超过 6000。
  assert.ok(rows[0].body.length <= 6000, '正文长度 ' + rows[0].body.length);
});

test('PreCompact 正文总长含 header 行也不超过 6000', () => {
  const dirs = tempDirs();
  // 12 条消息，每条裁剪后正好 499 字符（含「用户：」前缀），加上换行正好 12 × 500 = 6000：
  // header 行不计入预算时正文会到 6000 出头，计入预算时最后放不下的那条（最旧的）被丢掉。
  const entries = [];
  for (let i = 1; i <= 12; i++) {
    const head = 'M' + i + '_';
    entries.push(message('user', head + 'x'.repeat(496 - head.length)));
  }
  const file = writeTranscript(dirs.base, entries);
  const r = preCompact(dirs, { trigger: 'auto', session_id: 's1', cwd: '/x', transcript_path: file });
  assert.equal(r.status, 0);
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.ok(rows[0].body.length <= 6000, '正文长度 ' + rows[0].body.length);
  assert.ok(rows[0].body.includes('M12_'), '最新一条必须在');
  assert.ok(!rows[0].body.includes('M1_'), '放不下时先丢最旧的');
});

test('PreCompact 识别 Codex 风格 transcript', () => {
  const dirs = tempDirs();
  const file = writeTranscript(dirs.base, [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'CODEX_USER' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'CODEX_ASSISTANT' }] } },
  ]);
  const r = preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: file });
  assert.equal(r.status, 0);
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.match(rows[0].body, /用户：CODEX_USER/);
  assert.match(rows[0].body, /助手：CODEX_ASSISTANT/);
});

test('PreCompact 短时间去重（有无 session_id 都成立）', () => {
  const dirs = tempDirs();
  const file = writeTranscript(dirs.base, [message('user', '第一次')]);
  for (let i = 0; i < 3; i++) preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: file });
  assert.equal(rowsOf(dirs, 'SELECT * FROM checkpoints').length, 1);
  for (let i = 0; i < 3; i++) preCompact(dirs, { trigger: 'auto', transcript_path: file });
  assert.equal(rowsOf(dirs, 'SELECT * FROM checkpoints').length, 2);
  preCompact(dirs, { trigger: 'manual', session_id: 's1', transcript_path: file });
  assert.equal(rowsOf(dirs, 'SELECT * FROM checkpoints').length, 3);
});

test('PreCompact 并发触发只写一条检查点', async () => {
  const dirs = tempDirs();
  const file = writeTranscript(dirs.base, [message('user', '并发触发')]);
  const runs = await Promise.all(
    Array.from({ length: 4 }, () => preCompactAsync(dirs, { trigger: 'auto', session_id: 's1', transcript_path: file })),
  );
  for (const r of runs) {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
  }
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.match(rows[0].body, /并发触发/);
});

test('PreCompact 提取不到内容时不写检查点，transcript 读不到时留一行诊断', () => {
  const dirs = tempDirs();
  const missing = preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: path.join(dirs.base, 'nope.jsonl') });
  assert.equal(missing.status, 0);
  assert.equal(missing.stdout, '');
  // 给了路径却读不到：不能装作「没有内容」，否则检查点没写进去也没人知道。
  assert.match(missing.stderr, /读不到 transcript/);
  assert.match(missing.stderr, /nope\.jsonl/);
  // 路径里带行分隔符：诊断必须仍然只有一行（safeText 会把控制字符与行分隔符规整成空格）。
  const odd = preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: path.join(dirs.base, 'no\u2028pe.jsonl') });
  assert.equal(odd.status, 0);
  assert.equal(odd.stdout, '');
  const oddErr = stripNodeWarnings(odd.stderr);
  assert.equal(oddErr.split('\n').filter((l) => l.length > 0).length, 1, '诊断必须只有一行：' + JSON.stringify(oddErr));
  assert.ok(!oddErr.includes('\u2028'), '诊断里不能留下行分隔符');
  assert.match(oddErr, /读不到 transcript/);
  const garbage = path.join(dirs.base, 'garbage.jsonl');
  fs.writeFileSync(garbage, 'not json\n{}\n{"type":"system"}\n');
  preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: garbage });
  // 没给路径、路径能读但没有对话内容：不写检查点，也不多嘴。
  for (const input of [{ trigger: 'auto', session_id: 's1' }, 'not json at all']) {
    const quiet = preCompact(dirs, input);
    assert.equal(quiet.status, 0);
    assert.equal(quiet.stdout, '');
    assert.equal(stripNodeWarnings(quiet.stderr), '');
  }
  assert.equal(rowsOf(dirs, 'SELECT * FROM checkpoints').length, 0);
});

test('PreCompact 只读 transcript 尾部', () => {
  const dirs = tempDirs();
  const file = path.join(dirs.base, 'big.jsonl');
  const filler = JSON.stringify(message('user', '旧内容'));
  const lines = [];
  let bytes = 0;
  while (bytes < 4.5 * 1024 * 1024) {
    lines.push(filler);
    bytes += Buffer.byteLength(filler) + 1;
  }
  lines.push(JSON.stringify(message('assistant', 'TAIL_MARKER')));
  fs.writeFileSync(file, lines.join('\n') + '\n');
  assert.ok(fs.statSync(file).size > 4 * 1024 * 1024);
  const r = preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: file });
  assert.equal(r.status, 0);
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.match(rows[0].body, /TAIL_MARKER/);
});

test('存储层加载失败时安静退出并留一行诊断', () => {
  const dirs = tempDirs();
  const root = path.join(dirs.base, 'broken');
  // 按真实布局重建同样的目录深度：脚本用相对路径引用 server/，深度变了就找不到。
  const scriptDir = path.join(root, path.relative(ROOT, HOOK_DIR));
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'server'), { recursive: true });
  for (const script of ['session-start.mjs', 'pre-compact.mjs']) {
    fs.copyFileSync(path.join(HOOK_DIR, script), path.join(scriptDir, script));
  }
  fs.copyFileSync(path.join(ROOT, 'server', 'text.mjs'), path.join(root, 'server', 'text.mjs'));
  fs.writeFileSync(path.join(root, 'server', 'store.mjs'), "throw new Error('模拟：没有 node:sqlite');\n");
  for (const script of ['session-start.mjs', 'pre-compact.mjs']) {
    const r = spawnSync(process.execPath, [path.join(scriptDir, script)], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: 's1' }),
      env: envFor(dirs),
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(r.status, 0, script);
    assert.equal(r.stdout, '', script);
    assert.match(r.stderr, /模拟：没有 node:sqlite/);
  }
});

test('诊断信息很大时也不会被截断', () => {
  const dirs = tempDirs();
  const root = path.join(dirs.base, 'broken-big');
  const scriptDir = path.join(root, path.relative(ROOT, HOOK_DIR));
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'server'), { recursive: true });
  for (const script of ['session-start.mjs', 'pre-compact.mjs']) {
    fs.copyFileSync(path.join(HOOK_DIR, script), path.join(scriptDir, script));
  }
  fs.copyFileSync(path.join(ROOT, 'server', 'text.mjs'), path.join(root, 'server', 'text.mjs'));
  // 30 万字符的诊断：写完立刻 process.exit 会把管道里没排空的部分截掉。
  fs.writeFileSync(
    path.join(root, 'server', 'store.mjs'),
    "throw new Error('模拟' + 'x'.repeat(300000) + 'TAIL_MARKER');\n",
  );
  for (const script of ['session-start.mjs', 'pre-compact.mjs']) {
    const r = spawnSync(process.execPath, [path.join(scriptDir, script)], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: 's1' }),
      env: envFor(dirs),
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 64 * 1024 * 1024,
    });
    assert.equal(r.status, 0, script);
    assert.equal(r.stdout, '', script);
    assert.ok(r.stderr.length >= 300000, script + ' 诊断被截断：' + r.stderr.length);
    assert.match(r.stderr, /TAIL_MARKER/, script);
  }
});
test('PreCompact 跳过思考信封与纯工具占位条目', () => {
  const dirs = tempDirs();
  const file = writeTranscript(dirs.base, [
    {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: JSON.stringify({ type: 'thinking', thinking: '思考信封内容 '.repeat(80) }) },
          { type: 'text', text: 'REAL_ANSWER 问题在 login.mjs 第 42 行' },
          { type: 'tool_use', name: 'Bash' },
        ],
      },
    },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: '工具输出' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '{"type":"redacted_thinking","data":"xx"}' }] } },
    message('user', 'PLAIN_USER'),
  ]);
  const r = preCompact(dirs, { trigger: 'auto', session_id: 's1', transcript_path: file });
  assert.equal(r.status, 0);
  assert.equal(stripNodeWarnings(r.stderr), '');
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  const body = rows[0].body;
  assert.match(body, /REAL_ANSWER/);
  assert.ok(!body.includes('思考信封内容'), '思考信封不能占正文');
  assert.ok(!body.includes('redacted_thinking'), '加密的思考信封也不能占正文');
  assert.ok(!body.includes('[tool_result]'), '纯占位条目不写进检查点');
  assert.ok(!body.includes('[tool_use Read]'), '纯占位条目不占配额');
  assert.match(body, /\[tool_use Bash\]/, '与正文同一条消息里的工具标记保留');
  assert.match(body, /用户：PLAIN_USER/);
});

test('CONTEXT_MEMORY_AUTO_CHECKPOINT=0 时不打开库也不写检查点', () => {
  const dirs = tempDirs();
  const file = writeTranscript(dirs.base, [message('user', '不该被写入')]);
  for (const value of ['0', 'off', 'FALSE', ' no ']) {
    const r = runScript(
      hookRel('pre-compact.mjs'),
      { trigger: 'auto', session_id: 's1', transcript_path: file },
      envFor(dirs, { CONTEXT_MEMORY_AUTO_CHECKPOINT: value }),
    );
    assert.equal(r.status, 0, value);
    assert.equal(r.stdout, '', value);
    assert.equal(stripNodeWarnings(r.stderr), '', value);
  }
  assert.equal(fs.existsSync(path.join(dirs.data, 'mem.db')), false, '不该建库');
  // 其他值不受影响。
  const r = runScript(
    hookRel('pre-compact.mjs'),
    { trigger: 'auto', session_id: 's1', transcript_path: file },
    envFor(dirs, { CONTEXT_MEMORY_AUTO_CHECKPOINT: '1' }),
  );
  assert.equal(r.status, 0);
  assert.equal(rowsOf(dirs, 'SELECT * FROM checkpoints').length, 1);
});

test('压缩后注入的检查点保留最新消息，开头标注省略', () => {
  const dirs = tempDirs();
  const header = '压缩检查点 trigger=auto 时间=2026-01-01T00:00:00.000Z cwd=/x';
  const lines = [];
  for (let i = 1; i <= 14; i++) lines.push((i % 2 ? '用户：' : '助手：') + '第' + i + '条 ' + '内容'.repeat(120));
  seed(dirs, (db) =>
    store.checkpointAdd(db, { body: header + '\n' + lines.join('\n'), trigger: 'auto', sessionId: 's1' }),
  );
  const text = injected(sessionStart(dirs, { source: 'compact', session_id: 's1' }));
  const start = text.indexOf('【最近压缩检查点');
  const end = text.indexOf('【主题记忆库用法】');
  assert.ok(start >= 0 && end > start);
  const section = text.slice(start, end).replace(/\n+$/, '');
  assert.ok(section.includes(header), '首行 trigger / 时间 / cwd 要保留');
  assert.ok(section.includes('第14条'), '最新一条必须在');
  assert.ok(section.includes('第13条'));
  assert.ok(!section.includes('第1条'), '最旧的消息应当被省略');
  assert.match(section, /更早的内容已省略/);
  // 标题行之后的部分（header + 正文）不超过检查点预算。
  const body = section.split('\n').slice(1).join('\n');
  assert.ok(body.length <= 1800, '检查点正文预算 ' + body.length);
  assert.ok(text.length <= 4000, '注入长度 ' + text.length);
  // 短检查点原样注入，不加省略标记。
  const short = tempDirs();
  seed(short, (db) => store.checkpointAdd(db, { body: header + '\n用户：短检查点', trigger: 'auto', sessionId: 's1' }));
  const shortText = injected(sessionStart(short, { source: 'compact', session_id: 's1' }));
  assert.ok(shortText.includes(header + '\n用户：短检查点'));
  assert.ok(!shortText.includes('更早的内容已省略'));
});

test('trigger 含空格时注入仍保留检查点首行', () => {
  const dirs = tempDirs();
  const entries = [];
  for (let i = 1; i <= 14; i++) entries.push(message(i % 2 ? 'user' : 'assistant', '第' + i + '条 ' + '内容'.repeat(120)));
  const file = writeTranscript(dirs.base, entries);
  // 宿主给的 trigger 带控制字符：规整后是带空格的多词值，正文超预算时首行仍要保留。
  // cwd 带行分隔符：Hook 必须先规整，否则首行正则匹配不上（「.」不匹配 U+2028），首行照样会丢。
  const r = preCompact(dirs, { trigger: 'user\nrequested', session_id: 's1', transcript_path: file, cwd: '/x\u2028y' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(stripNodeWarnings(r.stderr), '');
  const rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trigger, 'user requested');
  assert.match(rows[0].body.split('\n')[0], / cwd=\/x y$/);
  const text = injected(sessionStart(dirs, { source: 'compact', session_id: 's1' }));
  const start = text.indexOf('【最近压缩检查点');
  const end = text.indexOf('【主题记忆库用法】');
  assert.ok(start >= 0 && end > start);
  const lines = text.slice(start, end).replace(/\n+$/, '').split('\n');
  assert.equal(lines[0], '【最近压缩检查点（user requested）】');
  assert.match(lines[1], /^压缩检查点 trigger=user requested 时间=\S+ cwd=\/x y$/);
  assert.ok(text.slice(start, end).includes('第14条'), '最新一条必须在');
  assert.ok(!text.slice(start, end).includes('第1条'), '最旧的消息应当被省略');
  const body = lines.slice(1).join('\n');
  assert.ok(body.length <= 1800, '检查点正文预算 ' + body.length);
});

nodeTest('清单里的 Hook 超时是 1-10 的整数秒，引用的脚本都在包里', () => {
  const files = [path.join(ROOT, 'hooks', 'hooks.json'), path.join(ROOT, '.claude-plugin', 'plugin.json')].filter((f) =>
    fs.existsSync(f),
  );
  // 市场发布版不含 Hook：没有清单可查。
  if (!files.length) return;
  const events = new Set();
  for (const file of files) {
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [event, entries] of Object.entries(manifest.hooks || {})) {
      events.add(event);
      assert.ok(Array.isArray(entries) && entries.length > 0, file + ' 的 ' + event + ' 没有条目');
      for (const entry of entries) {
        for (const handler of entry.hooks || []) {
          assert.equal(handler.type, 'command', file + ' ' + event);
          // Desktop 解析器只接受 1-10 的整数秒，超出范围会把整个 handler 丢掉；v0.4.0+ 规范同样以秒为单位。
          assert.ok(
            Number.isInteger(handler.timeout) && handler.timeout >= 1 && handler.timeout <= 10,
            file + ' ' + event + ' 的 timeout 必须是 1-10 的整数秒：' + handler.timeout,
          );
          let referenced = 0;
          for (const ref of [handler.command, handler.commandWindows, ...(handler.args || [])]) {
            if (typeof ref !== 'string') continue;
            const m = /\$\{PLUGIN_ROOT\}[\\/]([^"'\s]+)/.exec(ref);
            if (!m) continue;
            referenced += 1;
            const script = path.join(ROOT, m[1].replace(/\\/g, '/'));
            assert.ok(fs.existsSync(script), file + ' ' + event + ' 引用的脚本不存在：' + m[1]);
          }
          assert.ok(referenced > 0, file + ' ' + event + ' 没有引用任何脚本');
        }
      }
    }
  }
  assert.deepEqual([...events].sort(), ['PreCompact', 'SessionStart']);
});

test('PreCompact 收到异常 trigger 时规整后照常写入', () => {
  const dirs = tempDirs();
  const file = writeTranscript(dirs.base, [message('user', 'TRIGGER_FIX')]);
  const r = preCompact(dirs, { trigger: 'a\nb', session_id: 's1', transcript_path: file });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(stripNodeWarnings(r.stderr), '');
  let rows = rowsOf(dirs, 'SELECT * FROM checkpoints');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trigger, 'a b');
  assert.match(rows[0].body, /TRIGGER_FIX/);
  // 超长的 trigger 截到 200 字符：不能因为存储层拒绝而丢掉这次检查点。
  const long = preCompact(dirs, { trigger: 'x'.repeat(500), session_id: 's2', transcript_path: file });
  assert.equal(long.status, 0, long.stderr);
  assert.equal(stripNodeWarnings(long.stderr), '');
  rows = rowsOf(dirs, "SELECT * FROM checkpoints WHERE session_id = 's2'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trigger.length, 200);
  // 规整后为空按 auto。
  const blank = preCompact(dirs, { trigger: '\n\t', session_id: 's3', transcript_path: file });
  assert.equal(blank.status, 0, blank.stderr);
  assert.equal(stripNodeWarnings(blank.stderr), '');
  rows = rowsOf(dirs, "SELECT * FROM checkpoints WHERE session_id = 's3'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trigger, 'auto');
  // Unicode 行分隔符同样会断行：存储层拒绝它们，Hook 先规整成空格，不能因此丢掉这次检查点。
  const sep = preCompact(dirs, { trigger: 'x\u2028y', session_id: 's4', transcript_path: file });
  assert.equal(sep.status, 0, sep.stderr);
  assert.equal(stripNodeWarnings(sep.stderr), '');
  rows = rowsOf(dirs, "SELECT * FROM checkpoints WHERE session_id = 's4'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trigger, 'x y');
});
