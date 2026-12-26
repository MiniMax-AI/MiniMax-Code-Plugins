// Local stdio MCP server for the mcode-quota-bar extension.
// Reads OpenCode / Zhipu credentials from this machine and queries the official usage APIs.
// Keys are never logged or returned in the response.
import { createInterface } from 'node:readline';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const TIMEOUT_MS = 9000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 600;
const RETRY_AFTER_CAP_MS = 2000;
const RETRY_ELAPSED_LIMIT_MS = 15000;
const PROVIDER_CACHE_TTL_MS = 20 * 1000;
const OPENCODE_USAGE_URL = 'https://opencode.ai/zen/go/v1/usage';
const ZHIPU_BASES = { cn: 'https://open.bigmodel.cn', global: 'https://api.z.ai' };

const TEXT = {
  zh: {
    toolDescription: '查询本机 MiniMax Code 中已添加的自定义模型套餐（当前支持 OpenCode Go 与智谱 Coding Plan）的用量（已用百分比与重置时间）。凭据只在本机读取，不返回密钥。',
    langDescription: '界面语言：zh（默认）或 en',
    networkFailed: '网络请求失败：',
    invalidJson: '响应不是有效的 JSON',
    authHint: '（凭据被拒绝，请确认 key 是否正确、是否属于该平台）',
    opencodeMissing: '未找到 OpenCode Go 凭据。请先在 OpenCode 中登录 OpenCode Go（/connect），或设置环境变量 OPENCODE_GO_API_KEY，或在配置文件中填写 opencodeGoKey。',
    opencodeNoUsage: '用量响应中缺少 usage 字段',
    opencodeNoWindows: '用量响应中没有可识别的窗口（rolling / weekly / monthly）',
    opencodeFailed: 'OpenCode Go 用量查询失败',
    zhipuMissing: '未找到智谱 Coding Plan 凭据。请先在 OpenCode 中连接智谱（或在 Claude Code 中配置智谱），或设置环境变量 ZHIPU_API_KEY（国内）/ ZAI_API_KEY（国际），或在配置文件中填写 zhipuKey。',
    zhipuNoLimits: '响应中缺少 limits 字段',
    zhipuBadFormat: '响应格式无法识别',
    zhipuNoWindows: '响应中没有可识别的额度窗口（TOKENS_LIMIT / TIME_LIMIT）',
    zhipuFailed: '智谱用量查询失败',
    rolling: ['5 小时', '5h'],
    weekly: ['每周', '周'],
    monthly: ['每月', '月'],
    token: ['Token 额度', 'Token'],
    token5h: ['5 小时 Token', '5h'],
    tokenWeekly: ['每周 Token', '周'],
    tokenUnit: ['Token 额度（unit=', ', number=', '）'],
    mcp: ['MCP 月度额度', 'MCP'],
    platformCn: '国内',
    platformGlobal: '国际',
  },
  en: {
    toolDescription: 'Query usage (used percentages and reset times) for custom model plans added in MiniMax Code on this machine (currently OpenCode Go and Zhipu Coding Plan are supported). Credentials are read locally and never returned.',
    langDescription: 'Interface language: zh (default) or en',
    networkFailed: 'Network request failed: ',
    invalidJson: 'Response is not valid JSON',
    authHint: ' (credentials rejected; check the key and whether it belongs to this platform)',
    opencodeMissing: 'No OpenCode Go credentials found. Sign in to OpenCode Go in OpenCode (/connect), set the OPENCODE_GO_API_KEY environment variable, or add opencodeGoKey to the config file.',
    opencodeNoUsage: 'The usage response has no usage field',
    opencodeNoWindows: 'The usage response has no recognizable windows (rolling / weekly / monthly)',
    opencodeFailed: 'OpenCode Go usage query failed',
    zhipuMissing: 'No Zhipu Coding Plan credentials found. Connect Zhipu in OpenCode (or configure it in Claude Code), set ZHIPU_API_KEY (China) or ZAI_API_KEY (Global), or add zhipuKey to the config file.',
    zhipuNoLimits: 'The response has no limits field',
    zhipuBadFormat: 'Unrecognized response format',
    zhipuNoWindows: 'The response has no recognizable quota windows (TOKENS_LIMIT / TIME_LIMIT)',
    zhipuFailed: 'Zhipu usage query failed',
    rolling: ['5-hour', '5h'],
    weekly: ['Weekly', 'wk'],
    monthly: ['Monthly', 'mo'],
    token: ['Token quota', 'Token'],
    token5h: ['5-hour tokens', '5h'],
    tokenWeekly: ['Weekly tokens', 'wk'],
    tokenUnit: ['Token quota (unit=', ', number=', ')'],
    mcp: ['Monthly MCP quota', 'MCP'],
    platformCn: 'China',
    platformGlobal: 'Global',
  },
};

function agentConfigPath() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
    return join(appData, 'MiniMax Agent', 'minimax-agent-config.json');
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'MiniMax Agent', 'minimax-agent-config.json');
  }
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(base, 'MiniMax Agent', 'minimax-agent-config.json');
}

function toLang(value) {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!v) return null;
  return v.indexOf('zh') === 0 ? 'zh' : 'en';
}

function detectLanguage() {
  const configFile = nonEmptyString(process.env.MCODE_AGENT_CONFIG) || agentConfigPath();
  const cfg = readJsonFile(configFile);
  const fromConfig = cfg && cfg.config && typeof cfg.config === 'object' ? toLang(cfg.config.language) : null;
  if (fromConfig) return fromConfig;
  for (const name of ['MAVIS_ELECTRON_LOCALE', 'LANGUAGE', 'LC_ALL', 'LC_MESSAGES', 'LANG']) {
    const lang = toLang(process.env[name]);
    if (lang) return lang;
  }
  return toLang(Intl.DateTimeFormat().resolvedOptions().locale) || 'zh';
}

function text(lang) {
  return lang === 'en' ? TEXT.en : TEXT.zh;
}

const TOOLS = [
  {
    name: 'get_usage',
    description: 'Query quota usage for OpenCode Go / Zhipu Coding Plan added in MiniMax Code (local credentials only).',
    inputSchema: { type: 'object', properties: {} },
  },
];

function readJsonFile(file) {
  try {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function extractKey(entry) {
  if (typeof entry === 'string') return nonEmptyString(entry);
  if (!entry || typeof entry !== 'object') return null;
  for (const field of ['key', 'apiKey', 'api_key', 'token', 'accessToken', 'access_token', 'auth_token']) {
    const value = nonEmptyString(entry[field]);
    if (value) return value;
  }
  return null;
}

function opencodeAuthPaths() {
  const home = homedir();
  const paths = [join(home, '.local', 'share', 'opencode', 'auth.json')];
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    paths.push(join(local, 'opencode', 'auth.json'));
  }
  return paths;
}

function configFilePath() {
  if (process.env.MCODE_QUOTA_BAR_CONFIG) return process.env.MCODE_QUOTA_BAR_CONFIG;
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(base, 'mcode-quota-bar', 'config.json');
}

function readConfig() {
  const file = configFilePath();
  const data = readJsonFile(file);
  return { file, data: data && typeof data === 'object' && !Array.isArray(data) ? data : {} };
}

function readOpencodeAuth() {
  for (const file of opencodeAuthPaths()) {
    const data = readJsonFile(file);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  }
  return null;
}

function mcodeConfigPath() {
  if (process.env.MCODE_CONFIG) return process.env.MCODE_CONFIG;
  return join(homedir(), '.minimax', 'config.yaml');
}

function unquoteYaml(value) {
  const trimmed = String(value == null ? '' : value).trim();
  if (!trimmed) return '';
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).split("''").join("'");
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  const comment = trimmed.indexOf(' #');
  return comment >= 0 ? trimmed.slice(0, comment).trim() : trimmed;
}

function parseCustomProviders(text) {
  const lines = String(text).split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  const start = lines.findIndex((line) => line.trim() === 'custom_provider:' && !line.startsWith(' ') && !line.startsWith('\t'));
  if (start < 0) return [];
  const providers = [];
  let current = null;
  let inOptions = false;
  let providerIndent = null;
  let optionsIndent = null;
  for (let i = start + 1; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;
    if (indent === 0) break;
    if (providerIndent === null) providerIndent = indent;
    const colon = raw.indexOf(':');
    if (colon < 0) continue;
    const key = raw.slice(0, colon).trim();
    const value = raw.slice(colon + 1).trim();
    if (indent === providerIndent) {
      current = { id: key, name: '', baseURL: '', apiKey: '', api: '', enabled: true };
      providers.push(current);
      inOptions = false;
      optionsIndent = null;
      continue;
    }
    if (!current) continue;
    if (indent === providerIndent + 2) {
      if (key === 'options') {
        inOptions = value === '';
        optionsIndent = indent;
        continue;
      }
      inOptions = false;
      optionsIndent = null;
      if (key === 'name') current.name = unquoteYaml(value);
      else if (key === 'api') current.api = unquoteYaml(value);
      else if (key === 'enabled') current.enabled = unquoteYaml(value).toLowerCase() !== 'false';
      else if (key === 'apiKey' || key === 'api_key') current.apiKey = unquoteYaml(value);
      else if (key === 'baseURL' || key === 'baseUrl') current.baseURL = unquoteYaml(value);
      continue;
    }
    if (inOptions && optionsIndent !== null && indent === optionsIndent + 2) {
      if (key === 'baseURL' || key === 'baseUrl') current.baseURL = unquoteYaml(value);
      else if (key === 'apiKey' || key === 'api_key' || key === 'key' || key === 'token') current.apiKey = unquoteYaml(value);
    }
  }
  return providers;
}

function readMcodeProviders() {
  try {
    const file = mcodeConfigPath();
    if (!existsSync(file)) return [];
    return parseCustomProviders(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

function opencodeGoCandidates(config) {
  const out = [];
  const push = (key, source) => {
    const value = nonEmptyString(key);
    if (!value) return;
    if (out.some((item) => item.key === value)) return;
    out.push({ key: value, source });
  };
  push(config.data.opencodeGoKey, '配置文件 ' + config.file);
  push(process.env.OPENCODE_GO_API_KEY, '环境变量 OPENCODE_GO_API_KEY');
  const auth = readOpencodeAuth();
  if (auth) push(extractKey(auth['opencode-go']), 'OpenCode auth.json（opencode-go）');
  for (const provider of readMcodeProviders()) {
    const marker = (provider.id + ' ' + provider.name + ' ' + provider.baseURL).toLowerCase();
    if (!marker.includes('opencode')) continue;
    push(provider.apiKey, 'MCode config.yaml（custom_provider.' + provider.id + '）');
  }
  return out;
}

function zhipuCandidates(config) {
  const out = [];
  const overrideValue = config.data.zhipuPlatform;
  const override = overrideValue === 'cn' || overrideValue === 'china'
    ? 'cn'
    : overrideValue === 'global' || overrideValue === 'intl' || overrideValue === 'international'
      ? 'global'
      : null;
  const push = (key, platform, source) => {
    const value = nonEmptyString(key);
    if (!value) return;
    if (out.some((item) => item.key === value)) return;
    out.push({ key: value, platform: override || platform, source });
  };

  push(config.data.zhipuKey, override || 'cn', '配置文件 ' + config.file);
  for (const provider of readMcodeProviders()) {
    const marker = (provider.id + ' ' + provider.name + ' ' + provider.baseURL).toLowerCase();
    let platform = null;
    if (provider.baseURL.includes('bigmodel.cn')) platform = 'cn';
    else if (provider.baseURL.includes('z.ai')) platform = 'global';
    else if (marker.includes('zhipu') || marker.includes('bigmodel') || marker.includes('glm')) platform = 'cn';
    else if (marker.includes('zai') || marker.includes('z.ai') || marker.includes('z-ai')) platform = 'global';
    if (!platform) continue;
    push(provider.apiKey, platform, 'MCode config.yaml（custom_provider.' + provider.id + '）');
  }
  push(process.env.ZHIPU_API_KEY, 'cn', '环境变量 ZHIPU_API_KEY');
  push(process.env.ZHIPUAI_API_KEY, 'cn', '环境变量 ZHIPUAI_API_KEY');
  push(process.env.ZAI_API_KEY, 'global', '环境变量 ZAI_API_KEY');

  const auth = readOpencodeAuth();
  if (auth) {
    for (const id of Object.keys(auth)) {
      const lower = id.toLowerCase();
      let platform = null;
      if (lower.includes('zhipu') || lower.includes('bigmodel')) platform = 'cn';
      else if (lower.includes('zai') || lower === 'z.ai' || lower === 'z-ai') platform = 'global';
      if (!platform) continue;
      const key = extractKey(auth[id]);
      if (key) push(key, platform, 'OpenCode auth.json（' + id + '）');
    }
  }

  const fromEnv = (env, source) => {
    if (!env || typeof env !== 'object') return;
    const token = nonEmptyString(env.ANTHROPIC_AUTH_TOKEN) || nonEmptyString(env.ANTHROPIC_API_KEY);
    const base = nonEmptyString(env.ANTHROPIC_BASE_URL) || '';
    const platform = base.includes('bigmodel.cn') ? 'cn' : base.includes('z.ai') ? 'global' : null;
    if (token && platform) push(token, platform, source);
  };

  const claude = readJsonFile(join(homedir(), '.claude', 'settings.json'));
  if (claude && typeof claude === 'object') fromEnv(claude.env, 'Claude Code settings.json');
  fromEnv(process.env, '环境变量 ANTHROPIC_AUTH_TOKEN');

  return out;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatReset(resetAt, now, lang) {
  if (typeof resetAt !== 'number' || !Number.isFinite(resetAt)) return null;
  const diff = resetAt - now;
  const en = lang === 'en';
  if (diff <= 0) return en ? 'resets soon' : '即将重置';
  const totalMinutes = Math.max(1, Math.round(diff / 60000));
  let countdown;
  if (en) {
    if (totalMinutes < 60) {
      countdown = totalMinutes + 'm';
    } else if (totalMinutes < 24 * 60) {
      const hours = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      countdown = mins === 0 ? hours + 'h' : hours + 'h ' + mins + 'm';
    } else {
      const days = Math.floor(totalMinutes / (24 * 60));
      const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
      countdown = hours === 0 ? days + 'd' : days + 'd ' + hours + 'h';
    }
  } else if (totalMinutes < 60) {
    countdown = totalMinutes + ' 分钟';
  } else if (totalMinutes < 24 * 60) {
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    countdown = mins === 0 ? hours + ' 小时' : hours + ' 小时 ' + mins + ' 分钟';
  } else {
    const days = Math.floor(totalMinutes / (24 * 60));
    const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
    countdown = hours === 0 ? days + ' 天' : days + ' 天 ' + hours + ' 小时';
  }
  const date = new Date(resetAt);
  const current = new Date(now);
  const sameDay = date.getFullYear() === current.getFullYear()
    && date.getMonth() === current.getMonth()
    && date.getDate() === current.getDate();
  const clock = pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  const absolute = sameDay ? clock : (date.getMonth() + 1) + '/' + date.getDate() + ' ' + clock;
  return en ? 'in ' + countdown + ' (' + absolute + ')' : countdown + '后（' + absolute + '）';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(res) {
  try {
    const value = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
    if (!value) return 0;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, RETRY_AFTER_CAP_MS);
    const at = Date.parse(value);
    if (Number.isFinite(at)) {
      const wait = at - Date.now();
      if (wait > 0) return Math.min(wait, RETRY_AFTER_CAP_MS);
    }
  } catch {}
  return 0;
}

async function fetchJson(url, headers, lang) {
  const t = text(lang);
  let res;
  try {
    res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, retryable: true, error: t.networkFailed + message };
  }
  let body = '';
  try {
    body = await res.text();
  } catch {
    body = '';
  }
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? t.authHint : '';
    const retryable = res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500;
    const retryAfterMs = retryable ? parseRetryAfterMs(res) : 0;
    return {
      ok: false,
      status: res.status,
      retryable,
      retryAfterMs,
      error: 'HTTP ' + res.status + (res.statusText ? ' ' + res.statusText : '') + hint,
    };
  }
  try {
    const json = JSON.parse(body);
    if (json === null || typeof json !== 'object') return { ok: false, retryable: true, error: t.invalidJson };
    return { ok: true, json };
  } catch {
    return { ok: false, retryable: true, error: t.invalidJson };
  }
}

function opencodeWindowDefs(lang) {
  const t = text(lang);
  return [
    ['rolling', t.rolling[0], t.rolling[1]],
    ['weekly', t.weekly[0], t.weekly[1]],
    ['monthly', t.monthly[0], t.monthly[1]],
  ];
}

async function queryOpencodeGo(config, lang) {
  const t = text(lang);
  const candidates = opencodeGoCandidates(config);
  if (candidates.length === 0) {
    return {
      status: 'unconfigured',
      configPath: config.file,
      message: t.opencodeMissing,
    };
  }
  let lastError = null;
  for (const credential of candidates) {
    const res = await fetchJson(OPENCODE_USAGE_URL, {
      authorization: 'Bearer ' + credential.key,
      accept: 'application/json',
    }, lang);
    if (!res.ok) {
      lastError = {
        status: 'error',
        source: credential.source,
        error: res.error,
        retryable: res.retryable === true,
        retryAfterMs: res.retryAfterMs || 0,
      };
      if (res.status === 401 || res.status === 403) continue;
      break;
    }
    const usage = res.json && typeof res.json === 'object' ? res.json.usage : null;
    if (!usage || typeof usage !== 'object') {
      lastError = { status: 'error', source: credential.source, error: t.opencodeNoUsage, retryable: true };
      continue;
    }
    const now = Date.now();
    const windows = [];
    for (const [key, label, short] of opencodeWindowDefs(lang)) {
      const item = usage[key];
      if (!item || typeof item !== 'object') continue;
      const percent = typeof item.percent === 'number' && Number.isFinite(item.percent) ? item.percent : null;
      if (percent === null) continue;
      const rawReset = typeof item.resetsAt === 'string'
        ? Date.parse(item.resetsAt)
        : typeof item.resetsAt === 'number'
          ? item.resetsAt
          : null;
      const resetAt = typeof rawReset === 'number' && Number.isFinite(rawReset) ? rawReset : null;
      windows.push({
        key,
        label,
        short,
        percent,
        resetAt,
        resetText: formatReset(resetAt, now, lang),
        status: typeof item.status === 'string' ? item.status : 'ok',
      });
    }
    if (windows.length === 0) {
      lastError = { status: 'error', source: credential.source, error: t.opencodeNoWindows, retryable: true };
      continue;
    }
    return { status: 'ok', source: credential.source, windows };
  }
  return lastError || { status: 'error', error: t.opencodeFailed, retryable: false };
}

function zhipuErrorDetail(body, lang) {
  if (!body || typeof body !== 'object') return '';
  const parts = [];
  const rawCode = body.code !== undefined ? body.code : body.errorCode !== undefined ? body.errorCode : body.error_code;
  if (typeof rawCode === 'string' || typeof rawCode === 'number') {
    const code = String(rawCode).trim();
    if (code) parts.push('code=' + code.slice(0, 24));
  }
  const rawMessage = body.msg !== undefined ? body.msg : body.message !== undefined ? body.message : body.error !== undefined ? body.error : body.error_message;
  if (typeof rawMessage === 'string' && rawMessage.trim()) {
    const message = rawMessage.trim().replace(/\s+/g, ' ').slice(0, 96);
    if (message) parts.push('msg=' + message);
  }
  if (parts.length === 0) return '';
  return lang === 'en' ? ' (' + parts.join(', ') + ')' : '（' + parts.join('，') + '）';
}

function normalizeZhipu(body, candidate, now, lang) {
  const t = text(lang);
  const detail = zhipuErrorDetail(body, lang);
  const payload = body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body;
  if (!payload || typeof payload !== 'object') return { error: t.zhipuBadFormat + detail, retryable: true };
  const limits = Array.isArray(payload.limits) ? payload.limits : null;
  if (!limits) return { error: t.zhipuNoLimits + detail, retryable: true };
  const windows = [];
  for (const item of limits) {
    if (!item || typeof item !== 'object') continue;
    const percent = typeof item.percentage === 'number' && Number.isFinite(item.percentage) ? item.percentage : null;
    if (percent === null) continue;
    const type = String(item.type || '');
    if (type === 'TOKENS_LIMIT') {
      const unit = item.unit;
      const number = item.number;
      let key = 'tokens';
      let label = t.token[0];
      let short = t.token[1];
      if (unit === 3 && number === 5) {
        key = '5h';
        label = t.token5h[0];
        short = t.token5h[1];
      } else if (unit === 6 && number === 1) {
        key = 'weekly';
        label = t.tokenWeekly[0];
        short = t.tokenWeekly[1];
      } else if (unit !== undefined || number !== undefined) {
        key = 'tokens-' + unit + '-' + number;
        label = t.tokenUnit[0] + unit + t.tokenUnit[1] + number + t.tokenUnit[2];
      }
      const resetAt = typeof item.nextResetTime === 'number' && Number.isFinite(item.nextResetTime) ? item.nextResetTime : null;
      windows.push({ key, label, short, percent, resetAt, resetText: formatReset(resetAt, now, lang) });
    } else if (type === 'TIME_LIMIT') {
      const resetAt = typeof item.nextResetTime === 'number' && Number.isFinite(item.nextResetTime) ? item.nextResetTime : null;
      const currentValue = typeof item.currentValue === 'number' ? item.currentValue : null;
      const total = typeof item.usage === 'number' ? item.usage : null;
      const detail = currentValue !== null && total !== null ? currentValue + ' / ' + total : null;
      windows.push({ key: 'mcp', label: t.mcp[0], short: t.mcp[1], percent, resetAt, resetText: formatReset(resetAt, now, lang), detail });
    }
  }
  const order = { '5h': 0, weekly: 1, mcp: 2 };
  windows.sort((a, b) => {
    const left = Object.prototype.hasOwnProperty.call(order, a.key) ? order[a.key] : 9;
    const right = Object.prototype.hasOwnProperty.call(order, b.key) ? order[b.key] : 9;
    return left - right;
  });
  if (windows.length === 0) return { error: t.zhipuNoWindows + detail, retryable: true };
  const result = {
    status: 'ok',
    source: candidate.source + ' · ' + (candidate.platform === 'cn' ? t.platformCn : t.platformGlobal),
    windows,
  };
  const planRaw = payload.level !== undefined ? payload.level : payload.plan !== undefined ? payload.plan : payload.planType;
  if (typeof planRaw === 'string' && planRaw.trim()) result.plan = planRaw.trim();
  return result;
}

async function queryZhipu(config, lang) {
  const t = text(lang);
  const candidates = zhipuCandidates(config);
  if (candidates.length === 0) {
    return {
      status: 'unconfigured',
      configPath: config.file,
      message: t.zhipuMissing,
    };
  }
  let lastError = null;
  for (const candidate of candidates) {
    const base = ZHIPU_BASES[candidate.platform] || ZHIPU_BASES.cn;
    const res = await fetchJson(base + '/api/monitor/usage/quota/limit', {
      authorization: candidate.key,
      accept: 'application/json',
      'content-type': 'application/json',
      'accept-language': 'en-US,en',
    }, lang);
    const platformName = candidate.platform === 'cn' ? t.platformCn : t.platformGlobal;
    if (!res.ok) {
      lastError = {
        status: 'error',
        source: candidate.source + '（' + platformName + '）',
        error: res.error,
        retryable: res.retryable === true,
        retryAfterMs: res.retryAfterMs || 0,
      };
      if (res.status === 401 || res.status === 403) continue;
      break;
    }
    const normalized = normalizeZhipu(res.json, candidate, Date.now(), lang);
    if (normalized && normalized.status === 'ok') return normalized;
    lastError = {
      status: 'error',
      source: candidate.source + '（' + platformName + '）',
      error: normalized && normalized.error ? normalized.error : t.zhipuBadFormat,
      retryable: normalized && normalized.retryable === true,
    };
  }
  return lastError || { status: 'error', error: t.zhipuFailed, retryable: false };
}

async function safeQuery(query, config, lang) {
  try {
    return await query(config, lang);
  } catch (error) {
    return { status: 'error', error: error instanceof Error ? error.message : String(error) };
  }
}

function stripRetryMeta(result) {
  if (!result || typeof result !== 'object') return result;
  if ('retryable' in result) delete result.retryable;
  if ('retryAfterMs' in result) delete result.retryAfterMs;
  return result;
}

async function queryWithRetry(query, config, lang) {
  const startedAt = Date.now();
  let result = await safeQuery(query, config, lang);
  let attempts = 1;
  while (
    attempts < MAX_ATTEMPTS
    && result
    && result.status === 'error'
    && result.retryable === true
    && Date.now() - startedAt < RETRY_ELAPSED_LIMIT_MS
  ) {
    const requested = typeof result.retryAfterMs === 'number' && Number.isFinite(result.retryAfterMs) ? result.retryAfterMs : 0;
    const delay = requested > 0 ? requested : RETRY_DELAY_MS;
    await sleep(Math.max(150, Math.min(delay, RETRY_AFTER_CAP_MS)));
    attempts += 1;
    result = await safeQuery(query, config, lang);
  }
  return stripRetryMeta(result);
}

const providerCache = new Map();
const providerInflight = new Map();

function queryProvider(key, query, config, lang) {
  const cacheKey = key + '|' + lang;
  const now = Date.now();
  const hit = providerCache.get(cacheKey);
  if (hit && now - hit.at < PROVIDER_CACHE_TTL_MS) return Promise.resolve(hit.result);
  const pending = providerInflight.get(cacheKey);
  if (pending) return pending;
  const promise = queryWithRetry(query, config, lang).then((result) => {
    if (result && result.status === 'ok') {
      providerCache.set(cacheKey, { at: Date.now(), result });
    }
    return result;
  }).finally(() => {
    providerInflight.delete(cacheKey);
  });
  providerInflight.set(cacheKey, promise);
  return promise;
}

function configuredPlanKeys() {
  const providers = readMcodeProviders().filter((provider) => provider.enabled !== false);
  const keys = [];
  const hasOpencode = providers.some((provider) => {
    const marker = (provider.id + ' ' + provider.name + ' ' + provider.baseURL).toLowerCase();
    return marker.includes('opencode');
  });
  if (hasOpencode) keys.push('opencodeGo');
  const hasZhipu = providers.some((provider) => {
    const marker = (provider.id + ' ' + provider.name + ' ' + provider.baseURL).toLowerCase();
    if (provider.baseURL.includes('bigmodel.cn') || provider.baseURL.includes('z.ai')) return true;
    return ['zhipu', 'bigmodel', 'glm', 'zai', 'z-ai'].some((needle) => marker.includes(needle));
  });
  if (hasZhipu) keys.push('zhipu');
  return keys;
}

async function getUsage(lang) {
  const config = readConfig();
  const keys = configuredPlanKeys();
  const providers = {};
  const jobs = [];
  if (keys.includes('opencodeGo')) {
    jobs.push(queryProvider('opencodeGo', queryOpencodeGo, config, lang).then((result) => {
      providers.opencodeGo = result;
    }));
  }
  if (keys.includes('zhipu')) {
    jobs.push(queryProvider('zhipu', queryZhipu, config, lang).then((result) => {
      providers.zhipu = result;
    }));
  }
  await Promise.all(jobs);
  return { fetchedAt: Date.now(), lang, providers };
}

async function callTool(name) {
  if (name === 'get_usage') {
    const payload = await getUsage(detectLanguage());
    return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
  }
  return { content: [{ type: 'text', text: 'Unknown tool ' + String(name) }], isError: true };
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let id;
  let method;
  let params;
  try {
    ({ id, method, params } = JSON.parse(line));
  } catch {
    return;
  }
  if (id === undefined) return;
  try {
    let result;
    if (method === 'initialize') {
      result = {
        protocolVersion: params && params.protocolVersion ? params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'mcode-quota-bar', version: '0.1.0' },
      };
    } else if (method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (method === 'tools/call') {
      result = await callTool(params ? params.name : '');
    } else if (method === 'ping') {
      result = {};
    } else {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method ' + String(method) } }) + '\n');
      return;
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: message }], isError: true } }) + '\n');
  }
});
