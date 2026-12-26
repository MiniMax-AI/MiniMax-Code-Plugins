#!/usr/bin/env node
// SessionStart Hook：按预算注入「压缩检查点 + 未提炼笔记 + 主题索引 + 用法说明」。
// 压缩后会话会以 source=compact 再触发一次，这里就是原版「压缩后重灌」的落点。
// 任何失败都静默退出（exit 0、无 stdout），绝不阻塞会话。

import { clip, tailClip } from '../../../server/text.mjs';

const TOTAL_BUDGET = 4000;
const CHECKPOINT_BUDGET = 1800;
const NOTES_BUDGET = 1200;
const TOPICS_BUDGET = 700;

const USAGE = [
  '【主题记忆库用法】',
  '- 细节不要凭印象：用 memory_search 检索、memory_read 读全文。',
  '- 本会话的关键事实、决定、约束用 memory_note 追加（append-only，不改写），session_id 填当前会话。',
  '- 沟通偏好、输出格式等跨项目偏好不要写进本库，交给 MCode 自带记忆。',
].join('\n');

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(data);
    };
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => {
      data += c;
      if (data.length > 1048576) finish();
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    const timer = setTimeout(finish, 3000);
    if (typeof timer.unref === 'function') timer.unref();
  });
}

function section(title, body, budget) {
  return '【' + title + '】\n' + clip(body, budget);
}

// PreCompact 写的首行是「trigger / 时间 / cwd」。检查点正文按时间正序存放，
// 超预算时保留这一行、正文取末尾（最新的消息）：按开头截断只会留下最旧的几条。
// trigger 允许含空格：宿主给多词 trigger，或控制字符被规整成空格之后，首行仍然是首行，
// 不能因为一个空格就把 trigger / 时间 / cwd 整行丢掉。
const CHECKPOINT_HEADER = /^压缩检查点 trigger=\S(?:.*\S)? 时间=\S+(?: cwd=.*)?$/;

function checkpointSection(cp) {
  const body = String(cp.body ?? '');
  const nl = body.indexOf('\n');
  const head = nl >= 0 && CHECKPOINT_HEADER.test(body.slice(0, nl)) ? body.slice(0, nl) + '\n' : '';
  const rest = head ? body.slice(nl + 1) : body;
  return (
    '【最近压缩检查点（' + (cp.trigger || 'unknown') + '）】\n' + head + tailClip(rest, CHECKPOINT_BUDGET - head.length)
  );
}

// 缺 node:sqlite 属于环境不满足，安静退出；其他失败留一行诊断，方便排查。
function diagnosticOf(err) {
  if (err && err.code === 'ERR_UNKNOWN_BUILTIN_MODULE') return null;
  return 'context-memory: ' + (err && err.message ? err.message : String(err)) + '\n';
}

// 先等输出写完再退出：直接 process.exit 可能把还在管道里的注入内容截成半截 JSON。
function exitAfterFlush(stream, text) {
  process.stdin.pause();
  const timer = setTimeout(() => process.exit(0), 1000);
  if (typeof timer.unref === 'function') timer.unref();
  stream.write(text, () => process.exit(0));
}

const raw = await readStdin();
let input = {};
try {
  input = JSON.parse(raw || '{}') || {};
} catch {
  input = {};
}
const source = typeof input.source === 'string' ? input.source : 'startup';
// 空串与纯空白按「没有会话标识」处理：存储层会拒绝空字符串，Hook 不能因此报错。
const sessionId = typeof input.session_id === 'string' && input.session_id.trim() ? input.session_id : null;

let out = '';
let failure = null;
try {
  // 动态导入：Node 版本没有 node:sqlite 时也必须安静退出，不能让 Hook 报错。
  const { openStore, checkpointLatest, notesForSession, countUndistilledForSession, topicsList } = await import(
    '../../../server/store.mjs'
  );
  const { db } = openStore();
  try {
    const parts = [];

    // 只认本会话自己的检查点，绝不把别的会话内容注入进来；没有 session_id 就不注入。
    const cp =
      sessionId && (source === 'compact' || source === 'resume')
        ? checkpointLatest(db, sessionId, { strict: true })
        : null;
    if (cp) {
      parts.push(checkpointSection(cp));
    }

    // 只注入本会话自己的笔记：别的会话的笔记、无 session_id 的笔记都不进来。
    const notes = notesForSession(db, sessionId, 8);
    if (notes.length) {
      // 最多注入 8 条，标题里要写清总数：只写注入条数会让人以为本会话只有这么多未提炼笔记。
      const total = countUndistilledForSession(db, sessionId);
      const label =
        total > notes.length
          ? '未提炼会话笔记（摘要，最新 ' + notes.length + ' 条，共 ' + total + ' 条，其余用 memory_notes 查看）'
          : '未提炼会话笔记（摘要，共 ' + total + ' 条）';
      // \s 不匹配 \u0085（NEL）：它在不少渲染器里同样断行，不规整就会把一条笔记撑成两行。
      const lines = notes.map((n) => '- [#' + n.id + '] ' + clip(n.body.replace(/[\s\u0085]+/g, ' '), 160));
      parts.push(section(label, lines.join('\n'), NOTES_BUDGET));
    }

    const topics = topicsList(db, {}).slice(0, 20);
    if (topics.length) {
      const lines = topics.map(
        (t) => '- ' + t.name + '（' + t.level + '，' + t.chars + '/' + t.limit + ' 字' + (t.over_limit ? '，已超限' : '') + '）',
      );
      parts.push(section('主题索引', lines.join('\n'), TOPICS_BUDGET));
    }

    // 库里还没有内容时也给出用法说明，否则模型不会知道要记笔记。
    out = USAGE;
    if (parts.length) {
      // 用法说明永远保留：正文超预算时只裁正文。
      const body = parts.join('\n\n');
      out = clip(body, TOTAL_BUDGET - USAGE.length - 3) + '\n\n' + USAGE;
    }
  } finally {
    try {
      db.close();
    } catch {
      // 关闭失败不影响注入结果
    }
  }
} catch (err) {
  out = '';
  failure = diagnosticOf(err);
}

if (out) {
  exitAfterFlush(
    process.stdout,
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: out,
      },
    }) + '\n',
  );
} else if (failure) {
  exitAfterFlush(process.stderr, failure);
} else {
  process.exit(0);
}
