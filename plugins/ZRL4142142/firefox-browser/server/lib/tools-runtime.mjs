import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { BridgeError } from './bridge.mjs';
import { TOOLS } from './tool-definitions.mjs';
import { buildSetupGuide } from './setup-guide.mjs';
import { MCP_SERVER_VERSION } from './constants.mjs';

const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));
const CHUNK_B64 = 384 * 1024; // ~393 KB per native message; native host -> extension limit is 1 MB
const MAX_FILES = 10;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 48 * 1024 * 1024;

class ArgError extends Error {}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const textResult = (text, extra = {}) => ({ content: [{ type: 'text', text }], ...extra });
const errorResult = (text, extra = {}) => ({ content: [{ type: 'text', text }], isError: true, ...extra });

function wrapText(result, name = '') {
  const text = String(result?.text ?? '');
  const out = { content: [{ type: 'text', text }] };
  if (result?.meta && typeof result.meta === 'object' && !Array.isArray(result.meta)) out.structuredContent = result.meta;
  return out;
}

const MIME_BY_EXT = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.zip': 'application/zip',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function mimeFor(file) {
  return MIME_BY_EXT[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/** Validate and sanitize incoming MCP tool arguments; unknown properties are dropped. */
export function normalizeArgs(name, raw) {
  if (raw !== undefined && raw !== null && !isObject(raw)) throw new ArgError('arguments must be an object');
  const input = raw || {};
  const args = {};
  const isPresent = (key) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined && input[key] !== null;

  const putInt = (key, { required = false, min, max } = {}) => {
    let v = input[key];
    if (!isPresent(key) || v === '') {
      if (required) throw new ArgError(`"${key}" is required`);
      return;
    }
    if (typeof v === 'boolean') throw new ArgError(`"${key}" must be an integer`);
    const n = Number(v);
    if (!Number.isFinite(n) || !Number.isInteger(n)) throw new ArgError(`"${key}" must be an integer`);
    if (min !== undefined && n < min) throw new ArgError(`"${key}" must be >= ${min}`);
    if (max !== undefined && n > max) throw new ArgError(`"${key}" must be <= ${max}`);
    args[key] = n;
  };
  const putNum = (key, { min, max } = {}) => {
    const v = input[key];
    if (!isPresent(key) || v === '') return;
    if (typeof v === 'boolean') throw new ArgError(`"${key}" must be a number`);
    const n = Number(v);
    if (!Number.isFinite(n)) throw new ArgError(`"${key}" must be a number`);
    if (min !== undefined && n < min) throw new ArgError(`"${key}" must be >= ${min}`);
    if (max !== undefined && n > max) throw new ArgError(`"${key}" must be <= ${max}`);
    args[key] = n;
  };
  const putStr = (key, { required = false, nonEmpty = false, max = 20000, allowEmpty = false } = {}) => {
    const v = input[key];
    if (v === undefined || v === null || (v === '' && !required && !allowEmpty)) {
      if (required) throw new ArgError(`"${key}" is required`);
      return;
    }
    if (typeof v !== 'string') throw new ArgError(`"${key}" must be a string`);
    if (v === '' && !allowEmpty) throw new ArgError(`"${key}" must not be empty`);
    if (nonEmpty && !v.trim()) throw new ArgError(`"${key}" must not be empty`);
    if (v.length > max) throw new ArgError(`"${key}" is too long (max ${max} characters)`);
    args[key] = v;
  };
  const putBool = (key) => {
    const v = input[key];
    if (v === undefined || v === null || v === '') return;
    if (typeof v === 'boolean') {
      args[key] = v;
      return;
    }
    if (v === 'true' || v === 'false') {
      args[key] = v === 'true';
      return;
    }
    throw new ArgError(`"${key}" must be a boolean`);
  };
  const putEnum = (key, values, { required = false } = {}) => {
    const v = input[key];
    if (v === undefined || v === null || v === '') {
      if (required) throw new ArgError(`"${key}" is required`);
      return;
    }
    if (typeof v !== 'string' || !values.includes(v)) throw new ArgError(`"${key}" must be one of: ${values.join(', ')}`);
    args[key] = v;
  };
  const putTask = () => putStr('task', { nonEmpty: true, max: 120 });
  const putGroupId = () => putInt('groupId', { min: 1, max: 2147483647 });
  const putRef = (required = false) => putStr('ref', { required, nonEmpty: true, max: 64 });

  switch (name) {
    case 'group_status':
      putTask();
      putGroupId();
      putBool('autoCreate');
      putBool('all');
      break;
    case 'tab_open':
      putStr('url', { nonEmpty: true, max: 8000 });
      putTask();
      putGroupId();
      break;
    case 'tab_close':
      putInt('tabId', { min: 0, max: 2147483647 });
      putGroupId();
      putTask();
      break;
    case 'group_done':
      putBool('keep');
      putGroupId();
      putTask();
      break;
    case 'tab_adopt':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putTask();
      putGroupId();
      break;
    case 'goto':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putStr('url', { required: true, nonEmpty: true, max: 8000 });
      putInt('timeoutMs', { min: 1000, max: 110000 });
      break;
    case 'snapshot':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putEnum('filter', ['interactive', 'all']);
      putInt('maxChars', { min: 1000, max: 60000 });
      break;
    case 'locate':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putStr('query', { required: true, nonEmpty: true, max: 500 });
      putInt('limit', { min: 1, max: 50 });
      break;
    case 'click':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putRef(false);
      putNum('x', { min: -100000, max: 100000 });
      putNum('y', { min: -100000, max: 100000 });
      putEnum('button', ['left', 'right', 'middle']);
      putBool('double');
      putBool('force');
      if (!args.ref && (args.x === undefined || args.y === undefined)) throw new ArgError('provide ref, or both x and y');
      break;
    case 'hover':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putRef(false);
      putNum('x', { min: -100000, max: 100000 });
      putNum('y', { min: -100000, max: 100000 });
      if (!args.ref && (args.x === undefined || args.y === undefined)) throw new ArgError('provide ref, or both x and y');
      break;
    case 'type':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putStr('text', { required: true, allowEmpty: true, max: 200000 });
      putRef(false);
      putBool('clear');
      putBool('submit');
      break;
    case 'fill_form': {
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      if (!Array.isArray(input.fields)) throw new ArgError('"fields" is required and must be an array');
      if (input.fields.length < 1 || input.fields.length > 50) throw new ArgError('"fields" must contain between 1 and 50 items');
      args.fields = input.fields.map((f, i) => {
        if (!isObject(f)) throw new ArgError(`fields[${i}] must be an object`);
        if (typeof f.ref !== 'string' || !f.ref.trim()) throw new ArgError(`fields[${i}].ref must be a non-empty string`);
        if (f.ref.length > 64) throw new ArgError(`fields[${i}].ref is too long`);
        const t = typeof f.value;
        if (t !== 'string' && t !== 'number' && t !== 'boolean') throw new ArgError(`fields[${i}].value must be a string, number or boolean`);
        if (t === 'number' && !Number.isFinite(f.value)) throw new ArgError(`fields[${i}].value must be a finite number`);
        return { ref: f.ref.trim(), value: f.value };
      });
      putEnum('mode', ['type', 'set']);
      break;
    }
    case 'press_key':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putStr('keys', { required: true, nonEmpty: true, max: 200 });
      break;
    case 'scroll':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putRef(false);
      putEnum('direction', ['up', 'down', 'left', 'right']);
      putNum('amount', { min: 0.1, max: 100 });
      break;
    case 'read_text':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putInt('maxChars', { min: 1000, max: 60000 });
      putStr('find', { nonEmpty: true, max: 1000 });
      putInt('context', { min: 20, max: 400 });
      break;
    case 'screenshot':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      break;
    case 'wait_for':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putStr('text', { nonEmpty: true, max: 2000 });
      putStr('selector', { nonEmpty: true, max: 2000 });
      putBool('gone');
      putInt('timeoutMs', { min: 500, max: 110000 });
      if (args.text === undefined && args.selector === undefined) throw new ArgError('provide text, selector, or both');
      break;
    case 'attach_files': {
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putRef(true);
      if (!Array.isArray(input.paths) || input.paths.length < 1) throw new ArgError('"paths" is required and must be a non-empty array');
      if (input.paths.length > MAX_FILES) throw new ArgError(`"paths" supports at most ${MAX_FILES} files`);
      args.paths = input.paths.map((p, i) => {
        if (typeof p !== 'string' || !p.trim()) throw new ArgError(`paths[${i}] must be a non-empty string`);
        if (p.length > 4096) throw new ArgError(`paths[${i}] is too long`);
        return p;
      });
      break;
    }
    case 'need_human':
      putInt('tabId', { required: true, min: 0, max: 2147483647 });
      putStr('reason', { max: 500 });
      putEnum('kind', ['login', 'register', 'captcha', 'verify', 'other']);
      putInt('waitSec', { min: 0, max: 100 });
      break;
    case 'version':
      break;
    default:
      throw new ArgError(`unknown tool "${name}"`);
  }
  return args;
}

function toolTimeoutMs(name, args) {
  switch (name) {
    case 'need_human':
      return Math.min(100, Math.max(0, Number(args.waitSec) || 0)) * 1000 + 25000;
    case 'goto':
    case 'wait_for':
      return Math.min(120000, 20000 + (Number(args.timeoutMs) || 30000));
    case 'tab_open':
      return 60000;
    case 'attach_files':
      return 180000;
    case 'click':
    case 'type':
    case 'press_key':
    case 'fill_form':
      return 45000;
    case 'screenshot':
      return 30000;
    default:
      return 25000;
  }
}

export function createToolRuntime({ bridge, ensureHost, log = () => {} }) {
  async function freshHostInfo() {
    try {
      return await ensureHost();
    } catch (e) {
      log.warn(`ensureHost failed: ${e?.message || e}`);
      return { ok: false, errors: [e?.message || String(e)], manifestPaths: [] };
    }
  }

  async function requireConnection() {
    const ok = await bridge.waitForConnection(1200);
    if (ok) return { ok: true };
    const hostInfo = await freshHostInfo();
    return { ok: false, result: textResult(buildSetupGuide({ hostInfo, log })) };
  }

  function handleBridgeError(name, e) {
    if (e instanceof BridgeError && (e.code === 'NOT_CONNECTED' || e.code === 'BROWSER_DISCONNECTED' || e.code === 'BROWSER_CLOSED')) {
      return errorResult(
        `Firefox 扩展在调用 ${name} 时断开连接了（${e.message}）。\n请确认 Firefox 仍然打开、工具栏图标为绿色 ON，然后重试或调用 group_status；仍显示 OFF 时让用户点扩展图标里的「重新连接」。`,
      );
    }
    if (e instanceof BridgeError && e.code === 'TOOL_TIMEOUT') return errorResult(e.message);
    return errorResult(`Tool ${name} failed: ${e?.message || String(e)}`);
  }

  function formatRemoteResult(name, result) {
    if (result?.image?.data) {
      const content = [{ type: 'image', data: String(result.image.data), mimeType: result.image.mimeType || 'image/png' }];
      if (result.text) content.push({ type: 'text', text: String(result.text) });
      const out = { content };
      if (result.meta && typeof result.meta === 'object' && !Array.isArray(result.meta)) out.structuredContent = result.meta;
      return out;
    }
    return wrapText(result, name);
  }

  async function versionTool() {
    const parts = [`firefox-browser MCP server v${MCP_SERVER_VERSION}`];
    if (!bridge.isConnected()) {
      parts.push('Firefox extension: not connected');
    } else {
      try {
        const r = await bridge.call('version', {}, { timeoutMs: 5000 });
        if (r?.text) parts.push(String(r.text));
      } catch (e) {
        parts.push(`Firefox extension: version call failed (${e.message})`);
      }
    }
    return textResult(parts.join(' · '));
  }

  async function attachFilesTool(args) {
    const conn = await requireConnection();
    if (!conn.ok) return conn.result;
    const files = [];
    let total = 0;
    for (const p of args.paths) {
      if (!path.isAbsolute(p)) return errorResult(`attach_files: path must be absolute: ${p}`);
      let st;
      try {
        st = await fs.promises.stat(p);
      } catch (e) {
        return errorResult(`attach_files: cannot read ${p}: ${e.message}`);
      }
      if (!st.isFile()) return errorResult(`attach_files: not a regular file: ${p}`);
      if (st.size > MAX_FILE_BYTES) {
        return errorResult(`attach_files: ${path.basename(p)} is ${st.size} bytes; the limit is 32 MiB per file.`);
      }
      total += st.size;
      if (total > MAX_TOTAL_BYTES) return errorResult('attach_files: total file size exceeds the 48 MiB limit.');
      let data;
      try {
        data = await fs.promises.readFile(p);
      } catch (e) {
        return errorResult(`attach_files: cannot read ${p}: ${e.message}`);
      }
      files.push({
        name: path.basename(p),
        type: mimeFor(p),
        size: data.length,
        lastModified: Math.round(st.mtimeMs) || Date.now(),
        data,
      });
    }
    const uploadId = crypto.randomUUID();
    try {
      const prep = await bridge.call(
        'attach_prepare',
        { uploadId, tabId: args.tabId, ref: args.ref, files: files.map(({ data, ...meta }) => meta) },
        { timeoutMs: 20000 },
      );
      if (files.length > 1 && prep?.multiple === false) {
        return errorResult(`attach_files: ${args.ref} is a single-file input; provide one path.`);
      }
      for (let fi = 0; fi < files.length; fi += 1) {
        const b64 = files[fi].data.toString('base64');
        let ci = 0;
        for (let pos = 0; pos < b64.length; pos += CHUNK_B64, ci += 1) {
          await bridge.call(
            'attach_chunk',
            { uploadId, fileIndex: fi, chunkIndex: ci, data: b64.slice(pos, pos + CHUNK_B64) },
            { timeoutMs: 30000 },
          );
        }
      }
      const result = await bridge.call('attach_commit', { uploadId }, { timeoutMs: 120000 });
      return formatRemoteResult('attach_files', result);
    } catch (e) {
      try {
        await bridge.call('attach_abort', { uploadId }, { timeoutMs: 5000 });
      } catch {}
      return handleBridgeError('attach_files', e);
    }
  }

  async function callTool(name, rawArgs) {
    if (typeof name !== 'string' || !TOOL_NAMES.has(name)) return errorResult(`Unknown tool: ${String(name)}`);
    let args;
    try {
      args = normalizeArgs(name, rawArgs);
    } catch (e) {
      if (e instanceof ArgError) return errorResult(`Invalid arguments for ${name}: ${e.message}`);
      throw e;
    }
    if (name === 'version') return versionTool();
    if (name === 'attach_files') return attachFilesTool(args);
    const conn = await requireConnection();
    if (!conn.ok) return conn.result;
    try {
      const result = await bridge.call(name, args, { timeoutMs: toolTimeoutMs(name, args) });
      return formatRemoteResult(name, result);
    } catch (e) {
      return handleBridgeError(name, e);
    }
  }

  return { callTool, toolNames: TOOL_NAMES };
}
