// @ts-check
/**
 * frpc.toml 的行级读写。
 *
 * 表单只改已知字段；被改的键只重写它所在的那一行，其余内容（注释、未知字段、原有排版）原样保留。
 * 遇到多行值、无法识别的行这类表单无法安全处理的写法时，停止表单编辑、只给脱敏预览，避免把配置写坏。
 */

export const MASK = '••••••••';

const KV_RE = /^(\s*)([A-Za-z0-9_.\-]+)(\s*)=(\s*)(.*)$/;
const ARRAY_TABLE_RE = /^\s*\[\[([^\]]+)\]\]\s*(#.*)?$/;
const TABLE_RE = /^\s*\[([^\]]+)\]\s*(#.*)?$/;
const PROXY_TABLE = 'proxies';
const SENSITIVE_LEAF_RE = /(token|secret|password|passwd|credential)/i;

const KNOWN_ROOT_PATHS = ['serverAddr', 'serverPort', 'auth.method', 'auth.token', 'transport.tls.enable', 'log.level'];
const KNOWN_PROXY_PATHS = ['name', 'type', 'secretKey', 'localIP', 'localPort', 'transport.useEncryption', 'transport.useCompression'];

export const PROXY_TYPES = ['stcp', 'xtcp', 'sudp', 'tcp', 'udp', 'http', 'https', 'tcpmux'];
export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error'];
const SECRET_TYPES = new Set(['stcp', 'xtcp', 'sudp']);
const NAME_RE = /^[A-Za-z0-9._-]{1,64}$/;
const HOST_RE = /^[A-Za-z0-9._:-]{1,253}$/;

/**
 * 读一行的取值。只接受单行写法；多行字符串、多行数组返回原因，由调用方决定停用编辑。
 * @param {string} rest
 */
function scanValue(rest) {
  const text = String(rest);
  let i = 0;
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i += 1;
  if (i >= text.length) return { ok: false, reason: '缺少取值' };
  const start = i;
  const first = text[i];

  if (first === '"' || first === "'") {
    let closed = false;
    i += 1;
    while (i < text.length) {
      const ch = text[i];
      if (first === '"' && ch === '\\') { i += 2; continue; }
      if (ch === first) { closed = true; i += 1; break; }
      i += 1;
    }
    if (!closed) return { ok: false, reason: '字符串没有在同一行结束' };
    const token = text.slice(start, i);
    const trailing = text.slice(i).trim();
    if (trailing && !trailing.startsWith('#')) return { ok: false, reason: '取值后面有多余内容' };
    return { ok: true, type: 'string', token, value: unquote(token), trailing };
  }

  if (first === '`') return { ok: false, reason: '多行字符串暂不支持表单编辑' };

  if (first === '[' || first === '{') {
    const openChar = first;
    const closeChar = first === '[' ? ']' : '}';
    let depth = 0;
    let closed = false;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '"' || ch === "'") {
        const quote = ch;
        i += 1;
        let stringClosed = false;
        while (i < text.length) {
          if (quote === '"' && text[i] === '\\') { i += 2; continue; }
          if (text[i] === quote) { stringClosed = true; break; }
          i += 1;
        }
        if (!stringClosed) return { ok: false, reason: '字符串没有在同一行结束' };
        i += 1;
        continue;
      }
      if (ch === openChar) depth += 1;
      else if (ch === closeChar) {
        depth -= 1;
        if (depth === 0) { i += 1; closed = true; break; }
      }
      i += 1;
    }
    if (!closed) return { ok: false, reason: '多行数组或内联表暂不支持表单编辑' };
    const token = text.slice(start, i);
    const trailing = text.slice(i).trim();
    if (trailing && !trailing.startsWith('#')) return { ok: false, reason: '取值后面有多余内容' };
    return { ok: true, type: openChar === '[' ? 'array' : 'inline-table', token, value: null, trailing };
  }

  while (i < text.length && !/[\s#]/.test(text[i])) i += 1;
  const token = text.slice(start, i);
  const trailing = text.slice(i).trim();
  if (trailing && !trailing.startsWith('#')) return { ok: false, reason: '取值后面有多余内容' };
  if (token === 'true' || token === 'false') return { ok: true, type: 'boolean', token, value: token === 'true', trailing };
  if (/^[+-]?\d+$/.test(token)) return { ok: true, type: 'integer', token, value: Number(token), trailing };
  if (/^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?$/.test(token)) return { ok: true, type: 'float', token, value: Number(token), trailing };
  return { ok: true, type: 'raw', token, value: null, trailing };
}

function unquote(token) {
  const quote = token[0];
  const body = token.slice(1, -1);
  if (quote === "'") return body;
  return body.replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[btnfr"\\])/g, (match, esc) => {
    switch (esc[0]) {
      case 'b': return '\b';
      case 't': return '\t';
      case 'n': return '\n';
      case 'f': return '\f';
      case 'r': return '\r';
      case '"': return '"';
      case '\\': return '\\';
      case 'u': return String.fromCharCode(parseInt(esc.slice(1), 16));
      case 'U': return String.fromCodePoint(parseInt(esc.slice(1), 16));
      default: return match;
    }
  });
}

function quoteString(value) {
  let out = '"';
  for (const ch of String(value)) {
    const code = ch.codePointAt(0) || 0;
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20 || code === 0x7f) out += '\\u' + code.toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

/** @param {string|number|boolean} value */
function formatValue(value) {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('数值超出可写范围');
    return String(value);
  }
  return quoteString(value);
}

/**
 * @param {any} line
 * @param {string|number|boolean} value
 */
function renderKv(line, value) {
  const text = (line.indent || '') + line.key + ' = ' + formatValue(value);
  return line.value && line.value.trailing ? text + ' ' + line.value.trailing : text;
}

/**
 * 把配置文本解析成带索引的行结构。
 * @param {string} text
 */
export function parseDocument(text) {
  const raws = String(text).replace(/\r\n/g, '\n').split('\n');
  /** @type {any[]} */
  const lines = [];
  /** @type {{line: number, reason: string}[]} */
  const problems = [];
  /** @type {{index: number, headerLine: number, endLine: number}[]} */
  const proxies = [];
  let scope = 'root';
  let table = '';
  /** @type {{index: number, headerLine: number, endLine: number} | null} */
  let proxy = null;

  for (let index = 0; index < raws.length; index += 1) {
    const raw = raws[index];
    const trimmed = raw.trim();
    /** @type {any} */
    const line = {
      index, raw, kind: 'other', indent: '', key: '', relPath: '', scope, table,
      value: null, problem: null, tableName: null, isArrayTable: false, opensScope: null, opensTable: null,
    };

    if (trimmed === '') {
      line.kind = 'blank';
    } else if (trimmed.startsWith('#')) {
      line.kind = 'comment';
    } else {
      const arrayMatch = ARRAY_TABLE_RE.exec(raw);
      const tableMatch = arrayMatch ? null : TABLE_RE.exec(raw);
      if (arrayMatch || tableMatch) {
        const name = String(arrayMatch ? arrayMatch[1] : tableMatch[1]).trim();
        line.kind = 'header';
        line.tableName = name;
        line.isArrayTable = Boolean(arrayMatch);
        const isNewProxy = line.isArrayTable && name === PROXY_TABLE;
        const isProxySub = Boolean(proxy) && name.startsWith(PROXY_TABLE + '.');
        if (!isProxySub && proxy) proxy.endLine = index - 1;
        if (isNewProxy) {
          proxy = { index: proxies.length, headerLine: index, endLine: raws.length - 1 };
          proxies.push(proxy);
          scope = proxy.index;
          table = '';
        } else if (isProxySub) {
          table = name;
        } else {
          proxy = null;
          scope = 'root';
          table = name;
        }
        line.opensScope = scope;
        line.opensTable = table;
      } else {
        const kv = KV_RE.exec(raw);
        if (kv) {
          line.kind = 'kv';
          line.indent = kv[1];
          line.key = kv[2];
          line.relPath = table
            ? (scope === 'root' ? table + '.' + kv[2] : table.slice(PROXY_TABLE.length + 1) + '.' + kv[2])
            : kv[2];
          const scanned = scanValue(kv[5]);
          if (scanned.ok) line.value = scanned;
          else {
            line.problem = scanned.reason;
            problems.push({ line: index + 1, reason: scanned.reason });
          }
        } else {
          line.problem = '无法识别的行';
          problems.push({ line: index + 1, reason: '无法识别的行' });
        }
      }
    }

    line.scope = scope;
    line.table = table;
    lines.push(line);
  }

  /** @type {{scope: string|number, table: string, start: number, end: number}[]} */
  const regions = [];
  let start = 0;
  let regionScope = 'root';
  let regionTable = '';
  for (const line of lines) {
    if (line.kind !== 'header') continue;
    regions.push({ scope: regionScope, table: regionTable, start, end: line.index - 1 });
    start = line.index + 1;
    regionScope = line.opensScope;
    regionTable = line.opensTable;
  }
  regions.push({ scope: regionScope, table: regionTable, start, end: lines.length - 1 });

  return { lines, regions, proxies, problems, text: raws.join('\n') };
}

/**
 * 在某个作用域里找一个点分路径：先按整键找，再按「表 + 剩余键」找。
 * @param {any} doc
 * @param {string|number} scope
 * @param {string} path
 */
function lookup(doc, scope, path) {
  const parts = path.split('.');
  for (let i = 0; i < parts.length; i += 1) {
    const tablePart = parts.slice(0, i).join('.');
    const keyPart = parts.slice(i).join('.');
    const wantTable = scope === 'root' ? tablePart : (tablePart ? PROXY_TABLE + '.' + tablePart : '');
    const region = doc.regions.find((r) => r.scope === scope && r.table === wantTable);
    if (!region) continue;
    for (let idx = region.start; idx <= region.end; idx += 1) {
      const line = doc.lines[idx];
      if (line && line.kind === 'kv' && line.key === keyPart) return line;
    }
  }
  return null;
}

function otherKeys(doc, scope, known) {
  const out = [];
  for (const line of doc.lines) {
    if (line.kind !== 'kv' || line.scope !== scope) continue;
    if (!known.includes(line.relPath)) out.push(line.relPath);
  }
  return [...new Set(out)];
}

/** @param {any} doc */
export function readModel(doc) {
  const asString = (line) => (line && line.value && line.value.type === 'string' ? line.value.value : '');
  const asNumber = (line) => (line && line.value && (line.value.type === 'integer' || line.value.type === 'float') ? line.value.value : null);
  const asBoolean = (line) => (line && line.value && line.value.type === 'boolean' ? line.value.value : null);
  const root = (path) => lookup(doc, 'root', path);

  return {
    serverAddr: asString(root('serverAddr')),
    serverPort: asNumber(root('serverPort')),
    authMethod: asString(root('auth.method')),
    authToken: asString(root('auth.token')),
    tlsEnable: asBoolean(root('transport.tls.enable')),
    logLevel: asString(root('log.level')),
    missingRoot: KNOWN_ROOT_PATHS.filter((path) => !root(path)),
    otherRootKeys: otherKeys(doc, 'root', KNOWN_ROOT_PATHS),
    proxies: doc.proxies.map((proxy) => {
      const at = (path) => lookup(doc, proxy.index, path);
      const name = asString(at('name'));
      return {
        scope: proxy.index,
        originalName: name,
        name,
        type: asString(at('type')),
        secretKey: asString(at('secretKey')),
        localIP: asString(at('localIP')),
        localPort: asNumber(at('localPort')),
        useEncryption: asBoolean(at('transport.useEncryption')),
        useCompression: asBoolean(at('transport.useCompression')),
        otherKeys: otherKeys(doc, proxy.index, KNOWN_PROXY_PATHS),
      };
    }),
  };
}

function sameValue(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  return a === b;
}

// 与 applyChanges 的开关规则一致：配置里没写过的开关，表单里的「关」不算改动。
function flagChanged(nextValue, currentValue) {
  if (typeof nextValue !== 'boolean') return false;
  if (nextValue === currentValue) return false;
  if (currentValue === null && nextValue === false) return false;
  return true;
}

/**
 * 把表单里的一条隧道对回配置里的那一条。
 * 有名字就按名字认领；配置里这条隧道本身缺 name 时，按 scope 或位置认领，
 * 这样它仍然是「原位改写」，不会整块删掉重建、丢掉未知字段和注释。
 * @param {any} current
 * @param {any} item
 * @param {number} index
 * @param {Set<any>} used 已经认领过的 scope
 */
function matchProxy(current, item, index, used) {
  const named = typeof item.originalName === 'string' && item.originalName;
  if (named) {
    const hit = current.proxies.find((proxy) => proxy.originalName === named && !used.has(proxy.scope));
    return hit || null;
  }
  if (Number.isInteger(item.scope)) {
    const hit = current.proxies.find((proxy) => proxy.scope === item.scope && proxy.originalName === '' && !used.has(proxy.scope));
    return hit || null;
  }
  const candidate = current.proxies[index];
  if (candidate && candidate.originalName === '' && !used.has(candidate.scope)) return candidate;
  return null;
}

/**
 * 把表单结果写回文档，只动被改的键。
 * @param {any} doc parseDocument 的结果
 * @param {any} current readModel(doc) 的结果
 * @param {any} next 已与 current 合并过密钥的完整模型
 */
export function applyChanges(doc, current, next) {
  const out = doc.lines.map((line) => line.raw);
  const remove = new Set();
  /** @type {Map<number, string[]>} */
  const before = new Map();
  /** @type {string[]} */
  const append = [];
  /** @type {string[]} */
  const changed = [];

  const insertAt = (index, texts) => {
    const list = before.get(index) || [];
    list.push(...texts);
    before.set(index, list);
  };

  const update = (scope, path, value, currentValue) => {
    if (value === undefined || value === null || value === '') return;
    if (sameValue(value, currentValue)) return;
    const line = lookup(doc, scope, path);
    if (line) {
      out[line.index] = renderKv(line, value);
    } else {
      const region = doc.regions.find((r) => r.scope === scope && r.table === '') || doc.regions[doc.regions.length - 1];
      insertAt(region.end + 1, [path + ' = ' + formatValue(value)]);
    }
    changed.push(path);
  };

  // 没写过的开关不补 false，避免给配置添噪音。
  const updateFlag = (scope, path, value, currentValue) => {
    if (typeof value !== 'boolean') return;
    if (value === currentValue) return;
    if (currentValue === null && value === false) return;
    update(scope, path, value, currentValue);
  };

  update('root', 'serverAddr', next.serverAddr, current.serverAddr);
  update('root', 'serverPort', next.serverPort, current.serverPort);
  update('root', 'auth.method', next.authMethod, current.authMethod);
  update('root', 'auth.token', next.authToken, current.authToken);
  updateFlag('root', 'transport.tls.enable', next.tlsEnable, current.tlsEnable);
  update('root', 'log.level', next.logLevel, current.logLevel);

  const used = new Set();
  for (const [index, item] of next.proxies.entries()) {
    const existing = matchProxy(current, item, index, used);
    if (existing) {
      used.add(existing.scope);
      const scope = existing.scope;
      update(scope, 'name', item.name, existing.name);
      update(scope, 'type', item.type, existing.type);
      update(scope, 'secretKey', item.secretKey, existing.secretKey);
      update(scope, 'localIP', item.localIP, existing.localIP);
      update(scope, 'localPort', item.localPort, existing.localPort);
      updateFlag(scope, 'transport.useEncryption', item.useEncryption, existing.useEncryption);
      updateFlag(scope, 'transport.useCompression', item.useCompression, existing.useCompression);
    } else {
      const block = ['[[proxies]]', 'name = ' + formatValue(item.name), 'type = ' + formatValue(item.type)];
      if (item.secretKey) block.push('secretKey = ' + formatValue(item.secretKey));
      if (item.localIP) block.push('localIP = ' + formatValue(item.localIP));
      if (item.localPort !== null && item.localPort !== undefined) block.push('localPort = ' + formatValue(item.localPort));
      if (item.useEncryption === true) block.push('transport.useEncryption = true');
      if (item.useCompression === true) block.push('transport.useCompression = true');
      append.push(...block);
    }
  }

  for (const proxy of current.proxies) {
    if (used.has(proxy.scope)) continue;
    const meta = doc.proxies[proxy.scope];
    if (!meta) continue;
    for (let i = meta.headerLine; i <= meta.endLine; i += 1) remove.add(i);
    changed.push('proxies.' + proxy.originalName);
  }

  const result = [];
  for (let i = 0; i < out.length; i += 1) {
    const extra = before.get(i);
    if (extra) result.push(...extra);
    if (!remove.has(i)) result.push(out[i]);
  }
  const tail = before.get(out.length);
  if (tail) result.push(...tail);
  if (append.length) {
    while (result.length && result[result.length - 1].trim() === '') result.pop();
    if (result.length) result.push('');
    result.push(...append);
  }

  let text = result.join('\n');
  if (!text.endsWith('\n')) text += '\n';
  return { text, changed };
}

/** 脱敏后的全文，密钥类取值换成固定占位。 */
export function maskText(doc) {
  return doc.lines.map((line) => {
    if (line.kind !== 'kv' || !line.value || line.value.type !== 'string') return line.raw;
    const leaf = String(line.key).split('.').pop() || '';
    if (!SENSITIVE_LEAF_RE.test(leaf)) return line.raw;
    return renderKv(line, MASK);
  }).join('\n');
}

/** @param {any} doc */
export function maskModel(model) {
  return {
    ...model,
    authToken: model.authToken ? MASK : '',
    authTokenSet: Boolean(model.authToken),
    proxies: model.proxies.map((proxy) => ({
      ...proxy,
      secretKey: proxy.secretKey ? MASK : '',
      secretKeySet: Boolean(proxy.secretKey),
    })),
  };
}

/**
 * 取一个密钥的明文，只在用户明确要求显示时调用。
 * @param {any} doc
 * @param {string} field 'authToken' 或 'proxy:<隧道名>'
 */
export function revealSecret(doc, field) {
  if (field === 'authToken') {
    const line = lookup(doc, 'root', 'auth.token');
    return line && line.value && line.value.type === 'string' ? line.value.value : '';
  }
  if (typeof field === 'string' && field.startsWith('proxy:')) {
    const name = field.slice('proxy:'.length);
    const meta = doc.proxies.find((proxy) => {
      const line = lookup(doc, proxy.index, 'name');
      return Boolean(line && line.value && line.value.value === name);
    });
    if (!meta) return null;
    const line = lookup(doc, meta.index, 'secretKey');
    return line && line.value && line.value.type === 'string' ? line.value.value : '';
  }
  return null;
}

const fmt = (value) => (value === null || value === undefined || value === '' ? '（未设置）' : String(value));
const boolText = (value) => (value === null || value === undefined ? '（未设置）' : value ? '开' : '关');

/**
 * 逐条说明将要发生的改动；risk 为 cloud 的条目需要同步改云端，否则隧道会断。
 * @param {any} current
 * @param {any} next
 */
export function describeChanges(current, next) {
  /** @type {{text: string, risk: 'local'|'cloud'}[]} */
  const items = [];
  const add = (text, risk = 'local') => items.push({ text, risk });

  if (!sameValue(next.serverAddr, current.serverAddr)) add('服务端地址 ' + fmt(current.serverAddr) + ' → ' + fmt(next.serverAddr), 'cloud');
  if (!sameValue(next.serverPort, current.serverPort)) add('服务端端口 ' + fmt(current.serverPort) + ' → ' + fmt(next.serverPort), 'cloud');
  if (!sameValue(next.authMethod, current.authMethod)) add('鉴权方式 ' + fmt(current.authMethod) + ' → ' + fmt(next.authMethod), 'cloud');
  if (!sameValue(next.authToken, current.authToken)) add('服务端鉴权 Token 已更新', 'cloud');
  if (flagChanged(next.tlsEnable, current.tlsEnable)) add('TLS ' + boolText(current.tlsEnable) + ' → ' + boolText(next.tlsEnable), 'cloud');
  if (!sameValue(next.logLevel, current.logLevel)) add('日志级别 ' + fmt(current.logLevel) + ' → ' + fmt(next.logLevel));

  const kept = new Set();
  for (const [index, item] of next.proxies.entries()) {
    const old = matchProxy(current, item, index, kept);
    if (!old) {
      add('新增隧道 ' + fmt(item.name) + '（' + fmt(item.type) + '，本地 ' + fmt(item.localIP) + ':' + fmt(item.localPort) + '）', 'cloud');
      continue;
    }
    kept.add(old.scope);
    const parts = [];
    let cloud = false;
    if (!sameValue(item.name, old.name)) { parts.push('名称 ' + old.name + ' → ' + item.name); cloud = true; }
    if (!sameValue(item.type, old.type)) { parts.push('类型 ' + fmt(old.type) + ' → ' + fmt(item.type)); cloud = true; }
    if (!sameValue(item.secretKey, old.secretKey)) { parts.push('隧道密钥已更新'); cloud = true; }
    if (!sameValue(item.localIP, old.localIP)) parts.push('本地地址 ' + fmt(old.localIP) + ' → ' + fmt(item.localIP));
    if (!sameValue(item.localPort, old.localPort)) parts.push('本地端口 ' + fmt(old.localPort) + ' → ' + fmt(item.localPort));
    if (flagChanged(item.useEncryption, old.useEncryption)) parts.push('隧道加密 ' + boolText(old.useEncryption) + ' → ' + boolText(item.useEncryption));
    if (flagChanged(item.useCompression, old.useCompression)) parts.push('隧道压缩 ' + boolText(old.useCompression) + ' → ' + boolText(item.useCompression));
    if (parts.length) add('隧道 ' + old.name + '：' + parts.join('；'), cloud ? 'cloud' : 'local');
  }
  for (const old of current.proxies) {
    if (!kept.has(old.scope)) add('删除隧道 ' + (old.originalName || '（未命名）'), 'cloud');
  }
  return items;
}

/** @param {any} model */
export function validateModel(model) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];

  if (!model.serverAddr || !HOST_RE.test(model.serverAddr)) errors.push('服务端地址不能为空，且不能包含空格或引号');
  if (!Number.isInteger(model.serverPort) || model.serverPort < 1 || model.serverPort > 65535) errors.push('服务端端口必须是 1–65535 的整数');
  if (!['token', 'oidc'].includes(model.authMethod)) errors.push('鉴权方式目前只支持 token 或 oidc');
  if (model.authMethod === 'token' && !model.authToken) errors.push('Token 鉴权必须填写 auth.token');
  if (model.authMethod === 'oidc') warnings.push('切换到 oidc 前请确认配置里已经有 auth.oidc 相关字段，本应用不会替你补齐');
  // 配置里没写 transport.tls.enable 是合法的（frpc 走自己的默认值），只有类型不对才算错。
  if (model.tlsEnable !== null && model.tlsEnable !== undefined && typeof model.tlsEnable !== 'boolean') {
    errors.push('TLS 开关只能是开或关');
  }
  if (model.logLevel && !LOG_LEVELS.includes(model.logLevel)) errors.push('日志级别只能是 trace、debug、info、warn 或 error');

  const names = new Set();
  model.proxies.forEach((proxy, index) => {
    const label = proxy.name ? '隧道 ' + proxy.name : '第 ' + (index + 1) + ' 条隧道';
    if (!NAME_RE.test(proxy.name || '')) errors.push(label + '：名称只能包含字母、数字、点、下划线和连字符，最长 64 个字符');
    else if (names.has(proxy.name)) errors.push('隧道名称重复：' + proxy.name);
    else names.add(proxy.name);
    if (!PROXY_TYPES.includes(proxy.type)) errors.push(label + '：类型不支持（可选 ' + PROXY_TYPES.join('、') + '）');
    if (SECRET_TYPES.has(proxy.type) && !proxy.secretKey) errors.push(label + '：' + proxy.type + ' 类型必须填写隧道密钥 secretKey');
    if (!proxy.localIP || !HOST_RE.test(proxy.localIP)) errors.push(label + '：本地地址不能为空，且不能包含空格或引号');
    if (!Number.isInteger(proxy.localPort) || proxy.localPort < 1 || proxy.localPort > 65535) errors.push(label + '：本地端口必须是 1–65535 的整数');
  });
  if (!model.proxies.length) warnings.push('当前没有任何隧道，frpc 启动后不会转发任何流量');

  return { errors, warnings };
}

/** 表单/脚本提交的配置不合法。status 供 HTTP 层映射成响应码。 */
export class ConfigError extends Error {
  /** @param {string} message @param {string} [code] */
  constructor(message, code = 'invalid_argument') {
    super(message);
    this.name = 'ConfigError';
    this.code = code;
    this.status = 400;
  }
}

/**
 * 表单结果与当前配置合并：密钥留空或仍是占位符就沿用原值。
 * Mini App 的保存接口和 Skill 的改动预览共用这一份，
 * 保证「预览看到的」和「真正保存的」是同一套语义。
 * @param {any} current
 * @param {any} body
 */
export function mergeChanges(current, body) {
  if (!body || typeof body !== 'object') throw new ConfigError('缺少要保存的配置');
  const textOr = (value, fallback) => (typeof value === 'string' ? value.trim() : fallback);
  const secret = (value, fallback) => {
    const next = typeof value === 'string' ? value.trim() : '';
    return !next || next === MASK ? fallback : next;
  };
  const boolOr = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
  const portOr = (value, fallback) => {
    if (value === undefined || value === null || value === '') return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
  };

  const submitted = Array.isArray(body.proxies) ? body.proxies : null;
  if (!submitted) throw new ConfigError('缺少隧道列表');

  const seen = new Set();
  const claimed = new Set();
  const proxies = submitted.map((item, index) => {
    if (!item || typeof item !== 'object') throw new ConfigError('隧道条目格式不正确');
    const originalName = typeof item.originalName === 'string' && item.originalName ? item.originalName : null;
    if (originalName && seen.has(originalName)) throw new ConfigError('隧道条目重复：' + originalName);
    if (originalName) seen.add(originalName);
    const old = matchProxy(current, item, index, claimed);
    if (old) claimed.add(old.scope);
    return {
      // 没名字的隧道保留空串，applyChanges 靠它走「原位改写」而不是整块重建。
      originalName: old ? old.originalName : null,
      scope: old ? old.scope : null,
      name: textOr(item.name, ''),
      type: textOr(item.type, old ? old.type : 'stcp'),
      secretKey: secret(item.secretKey, old ? old.secretKey : ''),
      localIP: textOr(item.localIP, ''),
      localPort: portOr(item.localPort, old ? old.localPort : null),
      // 配置里没写过的开关保持「没写过」，表单不碰就不写。
      useEncryption: boolOr(item.useEncryption, old ? old.useEncryption : true),
      useCompression: boolOr(item.useCompression, old ? old.useCompression : false),
    };
  });

  return {
    serverAddr: textOr(body.serverAddr, current.serverAddr),
    serverPort: portOr(body.serverPort, current.serverPort),
    authMethod: textOr(body.authMethod, current.authMethod),
    authToken: secret(body.authToken, current.authToken),
    tlsEnable: boolOr(body.tlsEnable, current.tlsEnable),
    logLevel: textOr(body.logLevel, current.logLevel),
    proxies,
  };
}
