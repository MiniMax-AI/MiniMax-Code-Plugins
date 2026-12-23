#!/usr/bin/env node
// PreCompact Hook：上下文压缩前把 transcript 尾部机械提取成一条检查点写库。
// 不调模型、不阻塞：只做截断式提取；提取不到内容就不写库。
// 任何失败都 exit 0、不写 stdout（绝不阻塞压缩），诊断只写 stderr。

import fs from 'node:fs';
import { clip } from '../../../server/text.mjs';

const TAIL_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 14;
const ENTRY_CHARS = 500;
const BODY_CHARS = 6000;
const DEDUP_SECONDS = 120;

function messageOf(err) {
  return err && err.message ? err.message : String(err);
}

// 路径与错误信息会原样进诊断行：去掉控制字符并限长，避免把一行诊断撑成好几行。
function safeText(text) {
  return String(text).replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]/g, ' ').slice(0, 300);
}

// 少数 transcript 把思考内容包成 text 块里的 JSON 信封（{"type":"thinking",…}）：
// 它排在真实回复前面，而且常常比回复长，不跳过就会把同一条消息的正文整个挤掉。
function isThinkingEnvelope(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const type = typeof parsed.type === 'string' ? parsed.type : '';
  return (
    type === 'thinking' ||
    type === 'redacted_thinking' ||
    type === 'reasoning' ||
    typeof parsed.thinking === 'string'
  );
}

// 只有工具占位、没有一句正文的条目不占 14 条配额：它们对恢复上下文没有帮助。
const PLACEHOLDER_ONLY = /^(?:\[tool_result\]|\[tool_use [^\]]*\])(?: (?:\[tool_result\]|\[tool_use [^\]]*\]))*$/;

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

function readTail(file) {
  const stat = fs.statSync(file);
  if (stat.size <= TAIL_BYTES) return fs.readFileSync(file, 'utf8');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(TAIL_BYTES);
    fs.readSync(fd, buf, 0, TAIL_BYTES, stat.size - TAIL_BYTES);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const type = part.type;
    if ((type === 'text' || type === 'input_text' || type === 'output_text') && typeof part.text === 'string') {
      if (isThinkingEnvelope(part.text)) continue;
      parts.push(part.text);
    } else if (type === 'tool_use') {
      parts.push('[tool_use ' + (part.name || 'unknown') + ']');
    } else if (type === 'tool_result') {
      parts.push('[tool_result]');
    }
  }
  return parts.join(' ');
}

function roleAndContent(obj) {
  if (obj.type === 'user' || obj.type === 'assistant') {
    return { role: obj.type, content: obj.message ? obj.message.content : obj.content };
  }
  if (typeof obj.role === 'string') {
    return { role: obj.role, content: obj.content !== undefined ? obj.content : obj.message && obj.message.content };
  }
  if (obj.message && typeof obj.message.role === 'string') {
    return { role: obj.message.role, content: obj.message.content };
  }
  // Codex 风格的 response_item：正文在 payload 里。
  const payload = obj.payload && typeof obj.payload === 'object' ? obj.payload : null;
  if (payload && typeof payload.role === 'string') {
    return { role: payload.role, content: payload.content };
  }
  return null;
}

function extractEntries(raw) {
  const entries = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== 'object') continue;
    const found = roleAndContent(obj);
    if (!found || (found.role !== 'user' && found.role !== 'assistant')) continue;
    const text = textOf(found.content).replace(/\s+/g, ' ').trim();
    if (!text || PLACEHOLDER_ONLY.test(text)) continue;
    entries.push({ role: found.role, text });
  }
  return entries;
}

// 从最新一条往回取，放得下才要，最后按时间顺序输出：被裁掉的永远是最旧的消息。
function pickTail(entries, budget) {
  const picked = [];
  let used = 0;
  for (let i = entries.length - 1; i >= 0 && picked.length < MAX_ENTRIES; i--) {
    const e = entries[i];
    const line = (e.role === 'user' ? '用户：' : '助手：') + clip(e.text, ENTRY_CHARS);
    if (used + line.length + 1 > budget) break;
    picked.unshift(line);
    used += line.length + 1;
  }
  return picked.join('\n');
}

// 缺 node:sqlite 属于环境不满足，安静退出；其他失败留一行诊断，方便排查。
function diagnosticOf(err) {
  if (err && err.code === 'ERR_UNKNOWN_BUILTIN_MODULE') return null;
  return 'context-memory: ' + (err && err.message ? err.message : String(err)) + '\n';
}

// 先等诊断写完再退出：直接 process.exit 可能把还在管道里的那一行截断。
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
// 空串与纯空白按缺省处理：存储层会拒绝空字符串，Hook 不能因此报错。
// trigger 会写进检查点标题行：带控制字符或超长的值在存储层会被整条拒绝，等于白丢一次检查点，
// 所以像 cwd 一样先规整，规整后为空就按 auto。
const trigger =
  (typeof input.trigger === 'string' ? input.trigger : '')
    .replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]/g, ' ')
    .slice(0, 200)
    .trim() || 'auto';
const sessionId = typeof input.session_id === 'string' && input.session_id.trim() ? input.session_id : null;
// cwd 会写进检查点正文：去掉控制字符并限长，避免把标题或正文撑破预算。
const cwd = (typeof input.cwd === 'string' ? input.cwd : '').replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]/g, ' ').slice(0, 300);
const transcript = typeof input.transcript_path === 'string' ? input.transcript_path : '';

// 想关掉压缩前自动写入：把 CONTEXT_MEMORY_AUTO_CHECKPOINT 设成 0（off / false / no 同效）。
// 先把 stdin 读完再退出，免得宿主往管道里写时撞上 EPIPE。
if (/^(?:0|off|false|no)$/i.test(String(process.env.CONTEXT_MEMORY_AUTO_CHECKPOINT ?? '').trim())) {
  process.exit(0);
}

let failure = null;
const diagnostics = [];
try {
  const { openStore, checkpointAddIfRecent, checkpointRecent } = await import('../../../server/store.mjs');
  const { db } = openStore();
  try {
    // 先做一次便宜的判断，省掉读 transcript；真正的去重在写入事务里再做一次，
    // 两个 Hook 进程同时触发时也只会写一条。
    if (!checkpointRecent(db, sessionId, trigger, DEDUP_SECONDS)) {
      let entries = [];
      if (transcript) {
        try {
          entries = extractEntries(readTail(transcript));
        } catch (err) {
          // 给了 transcript 路径却读不到：不能装作「没有内容」，否则检查点没写进去也没人知道。
          diagnostics.push(
            'context-memory: 读不到 transcript ' +
              safeText(transcript) +
              '（' +
              safeText(messageOf(err)) +
              '），本次不写检查点\n',
          );
        }
      }
      // 提取不到任何消息就不写：空检查点只会盖掉上一条有用的。
      if (entries.length) {
        const header =
          '压缩检查点 trigger=' + trigger + ' 时间=' + new Date().toISOString() + (cwd ? ' cwd=' + cwd : '');
        checkpointAddIfRecent(db, {
          // 正文总长（含 header 行）不超过 BODY_CHARS：README 与用例都按这个上限写。
          // transcript 里可能混进 NUL：存储层会拒绝含 NUL 的正文，写之前先去掉。
          body: (header + '\n' + pickTail(entries, BODY_CHARS - header.length - 1)).replace(/\u0000/g, ''),
          trigger,
          sessionId,
          withinSeconds: DEDUP_SECONDS,
        });
      }
    }
  } finally {
    try {
      db.close();
    } catch {
      // 关闭失败不影响压缩流程
    }
  }
} catch (err) {
  failure = diagnosticOf(err);
}
const notes = diagnostics.join('');
if (failure || notes) {
  exitAfterFlush(process.stderr, (failure || '') + notes);
} else {
  process.exit(0);
}
