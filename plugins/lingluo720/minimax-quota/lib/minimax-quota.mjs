/**
 * MiniMax 额度查询核心逻辑：密钥解析、接口调用与结果格式化。
 * server.mjs（MCP 服务）与 scripts/ 下的命令行脚本共用本文件。
 *
 * 接口依据 MiniMax 官方文档：
 * - 订阅套餐额度：GET {host}/backend/account/token_plan/remains_percent
 * - 按量计费钱包余额：GET {host}/v1/admin/balance
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const REGIONS = {
  cn: { id: "cn", label: "国内站", host: "https://api.minimax.cn" },
  global: { id: "global", label: "海外站", host: "https://api.minimax.io" },
};

const PLAN_PATH = "/backend/account/token_plan/remains_percent";
const WALLET_PATH = "/v1/admin/balance";
const DEFAULT_TIMEOUT_MS = 10000;

const KEY_SPECS = {
  plan: {
    envNames: ["MINIMAX_API_KEY"],
    fileName: "MINIMAX_API_KEY",
    label: "订阅 Key（M Plan / Token Plan）",
  },
  wallet: {
    envNames: ["MINIMAX_ADMIN_API_KEY"],
    fileName: "MINIMAX_ADMIN_API_KEY",
    label: "Admin Key",
  },
};

const PLAN_AUTH_CODES = new Set([1003, 1004, 1016]);
const WINDOW_STATUS_TEXT = { 1: "正常", 2: "已用尽", 3: "无此限制" };
const CATEGORY_TEXT = {
  auth: "鉴权失败",
  rate_limit: "限流",
  server: "服务错误",
  network: "网络错误",
  unexpected: "无法识别的响应",
};

const REGION_ALIASES = {
  "": "auto",
  auto: "auto",
  cn: "cn",
  china: "cn",
  "国内": "cn",
  "国内站": "cn",
  global: "global",
  intl: "global",
  io: "global",
  international: "global",
  "海外": "global",
  "海外站": "global",
};

// ---------- 密钥 ----------

function normalizeKey(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/^bearer\s+/i, "").trim();
}

function isValidKeyValue(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\s\u0000-\u001f\u007f]/.test(value);
}

function keyFilePath(env) {
  const source = env || process.env;
  const custom = typeof source.MINIMAX_QUOTA_KEY_FILE === "string" ? source.MINIMAX_QUOTA_KEY_FILE.trim() : "";
  return custom ? path.resolve(custom) : path.join(os.homedir(), ".minimax-quota", "keys.env");
}

function parseKeyFile(text) {
  const result = {};
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.charAt(0) === "#") continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    const last = value.length - 1;
    if (last >= 1 && ((value.charAt(0) === '"' && value.charAt(last) === '"') || (value.charAt(0) === "'" && value.charAt(last) === "'"))) {
      value = value.slice(1, -1);
    }
    if (name) result[name] = value;
  }
  return result;
}

function saveKeys(file, updates) {
  let existing = "";
  try {
    existing = fs.readFileSync(file, "utf8");
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }
  const output = [];
  const seen = new Set();
  for (const line of existing.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    const name = match ? match[1] : null;
    if (name && Object.prototype.hasOwnProperty.call(updates, name)) {
      if (seen.has(name)) continue;
      seen.add(name);
      output.push(name + "=" + updates[name]);
    } else {
      output.push(line);
    }
  }
  while (output.length && output[output.length - 1].trim() === "") output.pop();
  for (const name of Object.keys(updates)) {
    if (!seen.has(name)) output.push(name + "=" + updates[name]);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, output.join("\n") + "\n", { encoding: "utf8", mode: 0o600 });
}

function resolveKey(kind, env) {
  const spec = KEY_SPECS[kind];
  if (!spec) throw new Error("未知的密钥类型：" + kind);
  const source = env || process.env;
  const file = keyFilePath(source);
  for (const name of spec.envNames) {
    const value = normalizeKey(source[name]);
    if (value) return { key: value, source: "环境变量 " + name, file };
  }
  try {
    const parsed = parseKeyFile(fs.readFileSync(file, "utf8"));
    const value = normalizeKey(parsed[spec.fileName]);
    if (value) return { key: value, source: "密钥文件 " + file, file };
  } catch (err) {
    if (!err || err.code !== "ENOENT") {
      return { key: "", source: "", file, fileError: file + "（" + (err && err.code ? err.code : "读取失败") + "）" };
    }
  }
  return { key: "", source: "", file };
}

// ---------- 站点 ----------

function normalizeRegion(value) {
  if (value === undefined || value === null) return "auto";
  const key = String(value).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(REGION_ALIASES, key) ? REGION_ALIASES[key] : null;
}

function regionOrder(region) {
  return region === "auto" ? ["cn", "global"] : [region];
}

// ---------- 数值与时间 ----------

function toFiniteNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parsePercent(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const n = Number.parseFloat(value.replace("%", "").trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function remainingPercent(usedRaw, totalRaw) {
  const used = parsePercent(usedRaw);
  const total = parsePercent(totalRaw);
  if (used === null || total === null) return null;
  return Math.max(0, Math.round((total - used) * 100) / 100);
}

function amountText(value) {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return value.toFixed(2);
  return "—";
}

function formatTime(ms) {
  if (ms === null || ms === undefined) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " +
    pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds())
  );
}

function formatDuration(ms) {
  if (ms === null || ms === undefined || ms < 0) return null;
  const total = Math.round(ms / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts = [];
  if (days) parts.push(days + " 天");
  if (hours) parts.push(hours + " 小时");
  if (minutes) parts.push(minutes + " 分");
  if (!days && !hours && (seconds || parts.length === 0)) parts.push(seconds + " 秒");
  return parts.join(" ");
}

function timeZoneLabel() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "本机时区";
  } catch {
    return "本机时区";
  }
}

// ---------- 接口调用 ----------

function previewOf(text) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, 200);
}

async function requestJson(url, key, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    const headers = response.headers;
    const retryAfter = headers && typeof headers.get === "function" ? headers.get("retry-after") : null;
    return {
      httpStatus: typeof response.status === "number" ? response.status : null,
      data,
      preview: previewOf(text),
      retryAfter: retryAfter ? String(retryAfter) : null,
    };
  } catch (err) {
    const aborted = err && (err.name === "AbortError" || err.name === "TimeoutError");
    const reason = err && err.message ? err.message : String(err);
    return { networkError: aborted ? "请求超时（" + timeoutMs + " 毫秒）" : "网络请求失败（" + reason + "）" };
  } finally {
    clearTimeout(timer);
  }
}

function normalizePlanEntry(raw) {
  const entry = raw && typeof raw === "object" ? raw : {};
  return {
    pool: typeof entry.model_name === "string" ? entry.model_name : "unknown",
    interval: {
      usedPercent: parsePercent(entry.current_interval_used_percent),
      totalPercent: parsePercent(entry.current_interval_total_percent),
      remainingPercent: remainingPercent(entry.current_interval_used_percent, entry.current_interval_total_percent),
      status: toFiniteNumber(entry.current_interval_status),
      endTimeMs: toFiniteNumber(entry.end_time),
      remainsMs: toFiniteNumber(entry.remains_time),
    },
    weekly: {
      usedPercent: parsePercent(entry.current_weekly_used_percent),
      totalPercent: parsePercent(entry.current_weekly_total_percent),
      remainingPercent: remainingPercent(entry.current_weekly_used_percent, entry.current_weekly_total_percent),
      status: toFiniteNumber(entry.current_weekly_status),
      endTimeMs: toFiniteNumber(entry.weekly_end_time),
      remainsMs: toFiniteNumber(entry.weekly_remains_time),
    },
  };
}

function normalizeBalance(data) {
  const asOf = toFiniteNumber(data.balance_as_of);
  return {
    availableAmount: amountText(data.available_amount),
    availableNumber: toFiniteNumber(data.available_amount),
    cashBalance: amountText(data.cash_balance),
    voucherBalance: amountText(data.voucher_balance),
    overdraftLimit: amountText(data.overdraft_limit),
    owedAmount: amountText(data.owed_amount),
    currency: typeof data.currency === "string" && data.currency ? data.currency : "",
    asOfMs: asOf === null ? null : asOf * 1000,
    groupId: typeof data.group_id === "string" ? data.group_id : null,
  };
}

function classifyPlan(region, response, statusCode, baseResp) {
  const statusMsg = baseResp && typeof baseResp.status_msg === "string" ? baseResp.status_msg : "";
  const message = statusCode !== null && statusCode !== 0 ? statusMsg || response.preview : response.preview;
  const attempt = { region, category: "unexpected", httpStatus: response.httpStatus, code: statusCode, message, retryAfter: response.retryAfter };
  if ((statusCode !== null && PLAN_AUTH_CODES.has(statusCode)) || response.httpStatus === 401 || response.httpStatus === 403) {
    attempt.category = "auth";
  } else if (statusCode === 1002 || response.httpStatus === 429) {
    attempt.category = "rate_limit";
  } else if (response.httpStatus >= 500 || statusCode === 1001 || statusCode === 1013) {
    attempt.category = "server";
  }
  return attempt;
}

function classifyWallet(region, response) {
  const data = response.data && typeof response.data === "object" ? response.data : null;
  const error = data && data.error && typeof data.error === "object" ? data.error : null;
  const code = error && typeof error.code === "string" ? error.code : null;
  const message = error && typeof error.message === "string" && error.message ? error.message : response.preview;
  const attempt = { region, category: "unexpected", httpStatus: response.httpStatus, code, message, retryAfter: response.retryAfter };
  if (response.httpStatus === 401 || response.httpStatus === 403 || code === "invalid_api_key" || code === "token_type_mismatch") {
    attempt.category = "auth";
  } else if (response.httpStatus === 429 || code === "rate_limit_exceeded") {
    attempt.category = "rate_limit";
  } else if (response.httpStatus >= 500 || code === "internal_error") {
    attempt.category = "server";
  }
  return attempt;
}

async function queryPlanUsage(params) {
  const options = params || {};
  const region = options.region || "auto";
  const keySource = options.keySource || "";
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const attempts = [];
  for (const regionId of regionOrder(region)) {
    const response = await requestJson(REGIONS[regionId].host + PLAN_PATH, options.key, fetchImpl, timeoutMs);
    if (response.networkError) {
      attempts.push({ region: regionId, category: "network", httpStatus: null, code: null, message: response.networkError, retryAfter: null });
      continue;
    }
    const data = response.data && typeof response.data === "object" ? response.data : null;
    const baseResp = data && data.base_resp && typeof data.base_resp === "object" ? data.base_resp : null;
    const statusCode = baseResp ? toFiniteNumber(baseResp.status_code) : null;
    if (response.httpStatus === 200 && statusCode === 0 && Array.isArray(data.model_remains)) {
      return { ok: true, kind: "plan", region: regionId, keySource, windows: data.model_remains.map(normalizePlanEntry) };
    }
    const attempt = classifyPlan(regionId, response, statusCode, baseResp);
    attempts.push(attempt);
    if (attempt.category !== "auth") break;
  }
  return { ok: false, kind: "plan", region, keySource, attempts };
}

async function queryWalletBalance(params) {
  const options = params || {};
  const region = options.region || "auto";
  const keySource = options.keySource || "";
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const attempts = [];
  for (const regionId of regionOrder(region)) {
    const response = await requestJson(REGIONS[regionId].host + WALLET_PATH, options.key, fetchImpl, timeoutMs);
    if (response.networkError) {
      attempts.push({ region: regionId, category: "network", httpStatus: null, code: null, message: response.networkError, retryAfter: null });
      continue;
    }
    const data = response.data && typeof response.data === "object" ? response.data : null;
    if (response.httpStatus === 200 && data && (typeof data.available_amount === "string" || typeof data.available_amount === "number")) {
      return { ok: true, kind: "wallet", region: regionId, keySource, balance: normalizeBalance(data) };
    }
    const attempt = classifyWallet(regionId, response);
    attempts.push(attempt);
    if (attempt.category !== "auth") break;
  }
  return { ok: false, kind: "wallet", region, keySource, attempts };
}

// ---------- 结果格式化 ----------

const BAR_WIDTH = 20;
const WINDOW_LABELS = { interval: "5 小时窗口", weekly: "周窗口" };

function displayWidth(text) {
  let width = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x1f300 && code <= 0x1f64f) ||
      (code >= 0x1f900 && code <= 0x1f9ff) ||
      (code >= 0x20000 && code <= 0x3fffd);
    width += wide ? 2 : 1;
  }
  return width;
}

function padEndDisplay(text, width) {
  const pad = width - displayWidth(text);
  return pad > 0 ? text + " ".repeat(pad) : text;
}

function progressBar(usedPercent) {
  if (usedPercent === null) return null;
  if (usedPercent <= 0) return "░".repeat(BAR_WIDTH);
  const filled = Math.max(1, Math.min(BAR_WIDTH, Math.round((usedPercent / 100) * BAR_WIDTH)));
  return "█".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
}

function shortTime(ms) {
  const full = formatTime(ms);
  return full ? full.slice(5) : null;
}

function hostOf(region) {
  return region.host.replace(/^https?:\/\//, "");
}

function describeWindowLines(label, window, labelWidth) {
  const head = padEndDisplay(label, labelWidth);
  if (window.status === 3) return [head + "无此限制"];
  const parts = [];
  if (window.usedPercent !== null) parts.push("已用 " + window.usedPercent + "%");
  if (window.remainingPercent !== null) parts.push("剩余 " + window.remainingPercent + "%");
  const bar = progressBar(window.usedPercent);
  const detail = [];
  const statusText = window.status === null ? null : WINDOW_STATUS_TEXT[window.status] || "未知（" + window.status + "）";
  if (statusText) detail.push(statusText);
  const reset = shortTime(window.endTimeMs);
  if (reset) {
    const left = window.remainsMs !== null && window.remainsMs > 0 ? formatDuration(window.remainsMs) : null;
    detail.push(left ? reset + " 重置（还有 " + left + "）" : reset + " 重置");
  }
  const lines = [];
  if (parts.length) lines.push(head + (bar ? bar + "  " : "") + parts.join(" · "));
  if (detail.length) lines.push((parts.length ? " ".repeat(labelWidth) : head) + detail.join(" · "));
  if (!lines.length) lines.push(head + "暂无数据");
  return lines;
}

function formatPlanUsage(result) {
  const region = REGIONS[result.region];
  const labelWidth = Math.max(displayWidth(WINDOW_LABELS.interval), displayWidth(WINDOW_LABELS.weekly)) + 2;
  const lines = [
    "MiniMax 订阅套餐额度（M Plan / Token Plan）",
    region.label + " · " + hostOf(region),
  ];
  if (!result.windows.length) {
    lines.push("", "接口未返回任何额度窗口，可能没有生效中的订阅套餐。");
    return lines.join("\n");
  }
  for (const window of result.windows) {
    lines.push("");
    if (window.pool !== "general") lines.push("额度池：" + window.pool);
    for (const line of describeWindowLines(WINDOW_LABELS.interval, window.interval, labelWidth)) lines.push(line);
    for (const line of describeWindowLines(WINDOW_LABELS.weekly, window.weekly, labelWidth)) lines.push(line);
  }
  lines.push("", "密钥来源：" + result.keySource, "时间按本机时区显示（" + timeZoneLabel() + "）。");
  return lines.join("\n");
}

function formatWalletBalance(result) {
  const region = REGIONS[result.region];
  const balance = result.balance;
  const unit = balance.currency ? " " + balance.currency : "";
  const rows = [
    ["可用总额", balance.availableAmount],
    ["现金余额", balance.cashBalance],
    ["通用代金券", balance.voucherBalance],
    ["授信透支额度", balance.overdraftLimit],
    ["欠费金额", balance.owedAmount],
  ];
  const labelWidth = Math.max.apply(null, rows.map((row) => displayWidth(row[0]))) + 2;
  const amountWidth = Math.max.apply(null, rows.map((row) => row[1].length));
  const lines = [
    "MiniMax 按量计费钱包余额",
    region.label + " · " + hostOf(region),
    "",
  ];
  for (const row of rows) {
    lines.push(padEndDisplay(row[0], labelWidth) + row[1].padStart(amountWidth) + unit);
  }
  if (balance.availableNumber !== null && balance.availableNumber < 0) {
    lines.push("", "注意：可用总额为负，账户处于欠费状态。");
  }
  lines.push("");
  if (balance.asOfMs !== null) lines.push("快照 " + shortTime(balance.asOfMs) + "（本机时区 " + timeZoneLabel() + "）");
  lines.push("密钥来源：" + result.keySource);
  lines.push("说明：仅反映按量付费钱包，不含资源包余量、M Plan 套餐额度与积分；数据可能有约 10 秒缓存延迟。");
  return lines.join("\n");
}

function pickPrimary(attempts) {
  const nonAuth = attempts.find((attempt) => attempt.category !== "auth");
  return nonAuth || attempts[attempts.length - 1];
}

function describeAttempt(attempt) {
  if (attempt.category === "network") return attempt.message;
  const parts = [];
  if (attempt.httpStatus !== null && attempt.httpStatus !== undefined) parts.push("HTTP " + attempt.httpStatus);
  if (attempt.code !== null && attempt.code !== undefined) parts.push(String(attempt.code));
  if (attempt.message) parts.push(attempt.message);
  return parts.join("，");
}

function explainFailure(kind, attempt, multiple) {
  const site = REGIONS[attempt.region];
  if (attempt.category === "auth") {
    if (kind === "plan") {
      const reason = multiple
        ? "订阅 Key 无效，或不属于已尝试的站点。普通按量计费 API Key 不能查询套餐额度，请使用订阅 Key。"
        : "订阅 Key 无效或无权访问" + site.label + "。如果 Key 属于另一个站点，请改用对应的 region，或使用 region=auto 自动尝试。";
      return reason + "订阅 Key 可在套餐管理页获取：国内站 https://platform.minimax.cn/console/plan ，海外站 https://platform.minimax.io/console/plan 。";
    }
    if (attempt.code === "token_type_mismatch" || attempt.httpStatus === 403) {
      return "这把 Key 不是 Admin Key。查询钱包余额必须使用 Admin Key（Admin API 目前为 Beta 定向开放，需联系销售开通）；订阅 Key 和普通按量计费 API Key 都无法查询钱包余额。";
    }
    return "Admin Key 无效或已失效" + (multiple ? "（国内站、海外站均已尝试）。" : "。") + "请确认使用的是 Admin Key，且与站点匹配。";
  }
  if (attempt.category === "rate_limit") {
    const wait = attempt.retryAfter ? "请在 " + attempt.retryAfter + " 秒后重试。" : "请稍后重试。";
    return "请求过于频繁（接口限流为每分钟 120 次），" + wait;
  }
  if (attempt.category === "server") return "MiniMax 服务内部错误，请稍后重试。";
  if (attempt.category === "network") return site.label + "请求失败：" + attempt.message + "。请检查网络或代理设置。";
  return "接口返回了无法识别的响应。";
}

function formatQueryError(kind, result) {
  const attempts = result.attempts || [];
  const primary = pickPrimary(attempts);
  const tried = [];
  for (const attempt of attempts) {
    const label = REGIONS[attempt.region].label;
    if (tried.indexOf(label) === -1) tried.push(label);
  }
  const lines = [
    kind === "plan" ? "查询 MiniMax 订阅套餐额度失败" : "查询 MiniMax 按量计费钱包余额失败",
    "已尝试站点：" + tried.join("、"),
    "密钥来源：" + result.keySource,
    explainFailure(kind, primary, attempts.length > 1),
  ];
  if (primary.category !== "network") lines.push("接口返回：" + describeAttempt(primary));
  for (const attempt of attempts) {
    if (attempt === primary) continue;
    lines.push("其他尝试：" + REGIONS[attempt.region].label + " " + (CATEGORY_TEXT[attempt.category] || attempt.category) + "（" + describeAttempt(attempt) + "）");
  }
  return lines.join("\n");
}

function formatMissingKey(kind, resolved) {
  const spec = KEY_SPECS[kind];
  const lines = [];
  lines.push(kind === "plan" ? "尚未配置订阅 Key，无法查询套餐额度。" : "尚未配置 Admin Key，无法查询按量计费钱包余额。");
  if (resolved.fileError) lines.push("读取密钥文件失败：" + resolved.fileError);
  lines.push("配置方式（任选其一，密钥都不会出现在对话中）：");
  lines.push("1. 运行 node \"" + path.join(PLUGIN_ROOT, "scripts", "save-key.mjs") + "\"，按提示粘贴" + spec.label + "（输入不回显）。");
  lines.push("2. 设置环境变量 " + spec.envNames[0] + " 后重启 MiniMax Code。");
  lines.push("密钥文件位置：" + resolved.file);
  if (kind === "plan") {
    lines.push("订阅 Key 获取位置：国内站 https://platform.minimax.cn/console/plan ，海外站 https://platform.minimax.io/console/plan 。");
  } else {
    lines.push("Admin Key 需要开通 Admin API（Beta 定向开放）：国内站 https://platform.minimax.cn/contact-sales ，海外站 https://platform.minimax.io/contact-sales 。订阅 Key 和普通按量计费 API Key 都不能查询钱包余额。");
  }
  return lines.join("\n");
}

export {
  PLUGIN_ROOT,
  REGIONS,
  KEY_SPECS,
  DEFAULT_TIMEOUT_MS,
  normalizeKey,
  isValidKeyValue,
  keyFilePath,
  parseKeyFile,
  saveKeys,
  resolveKey,
  normalizeRegion,
  regionOrder,
  queryPlanUsage,
  queryWalletBalance,
  formatPlanUsage,
  formatWalletBalance,
  formatQueryError,
  formatMissingKey,
};
