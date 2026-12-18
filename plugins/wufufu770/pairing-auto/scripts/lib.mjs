// pairing-auto 共享工具：读 stdin、加载策略、读状态、输出 JSON。
// 约定：任何失败都静默退出（exit 0 且不写 stdout），让 Hook 以失败开放的方式放行。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));

export const PLUGIN_ROOT = process.env.PLUGIN_ROOT || process.env.MINIMAX_PLUGIN_ROOT || join(HERE, '..');
export const PLUGIN_DATA = process.env.PLUGIN_DATA || '';
export const POLICY_REL = 'config/pairing-policy.default.json';
export const POLICY_OVERRIDE_REL = 'pairing-policy.json';
export const STATE_REL = 'pairing-state.json';
export const TURNS_REL = 'pairing-turns.json';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function readJsonFile(path) {
  try {
    if (!path || !existsSync(path)) return null;
    const value = JSON.parse(readFileSync(path, 'utf8'));
    return isPlainObject(value) ? value : null;
  } catch (error) {
    return null;
  }
}

function mergeObjects(base, over) {
  const out = isPlainObject(base) ? { ...base } : {};
  if (!isPlainObject(over)) return out;
  for (const key of Object.keys(over)) {
    const prev = out[key];
    const next = over[key];
    out[key] = isPlainObject(prev) && isPlainObject(next) ? { ...prev, ...next } : next;
  }
  return out;
}

export function loadPolicy() {
  const base = readJsonFile(join(PLUGIN_ROOT, POLICY_REL)) || {};
  const over = PLUGIN_DATA ? readJsonFile(join(PLUGIN_DATA, POLICY_OVERRIDE_REL)) : null;
  return isPlainObject(over) ? mergeObjects(base, over) : base;
}

export function stateFile() {
  return PLUGIN_DATA ? join(PLUGIN_DATA, STATE_REL) : '';
}

export function turnsFile() {
  return PLUGIN_DATA ? join(PLUGIN_DATA, TURNS_REL) : '';
}

export function sessionEntry(container, sessionId) {
  if (!isPlainObject(container) || !isPlainObject(container.sessions)) return {};
  if (typeof sessionId !== 'string' || sessionId === '') return {};
  const entry = container.sessions[sessionId];
  return isPlainObject(entry) ? entry : {};
}

export function readState() {
  const state = readJsonFile(stateFile());
  if (!isPlainObject(state) || !isPlainObject(state.sessions)) return { schemaVersion: 2, sessions: {} };
  return state;
}

export function readTurns() {
  const state = readJsonFile(turnsFile());
  const out = { schemaVersion: 1, sessions: {} };
  if (isPlainObject(state) && isPlainObject(state.sessions)) out.sessions = { ...state.sessions };
  return out;
}

export function writeTurns(state) {
  const file = turnsFile();
  if (!file || !isPlainObject(state)) return false;
  try {
    mkdirSync(PLUGIN_DATA, { recursive: true });
    writeFileSync(file, JSON.stringify(state) + '\n', 'utf8');
    return true;
  } catch (error) {
    return false;
  }
}

export function resolveModel(policy, ref) {
  if (typeof ref !== 'string' || ref === '') return null;
  const models = isPlainObject(policy) && isPlainObject(policy.models) ? policy.models : {};
  if (Object.prototype.hasOwnProperty.call(models, ref)) {
    const value = models[ref];
    return typeof value === 'string' && value.indexOf('/') !== -1 ? value : null;
  }
  return ref.indexOf('/') !== -1 ? ref : null;
}

export function isEffortAllowed(policy, effort) {
  if (typeof effort !== 'string' || effort === '') return false;
  const options = isPlainObject(policy) && Array.isArray(policy.effortOptions) ? policy.effortOptions : null;
  return options ? options.indexOf(effort) !== -1 : true;
}

// 缓存闸门：把模型引用解析成策略里的上下文窗口（small = 默认档，large = 可切的大档）。
// 只认 policy.models 里已登记的模型；认不出就返回 null，调用方不写窗口行。
export function resolveWindows(policy, ref) {
  if (!isPlainObject(policy) || typeof ref !== 'string') return null;
  const needle = ref.trim().toLowerCase();
  if (needle === '') return null;
  const models = isPlainObject(policy.models) ? policy.models : {};
  const windows = isPlainObject(policy.contextWindows) ? policy.contextWindows : {};
  for (const key of Object.keys(models)) {
    const value = models[key];
    if (typeof value !== 'string') continue;
    const candidate = value.trim().toLowerCase();
    if (candidate !== needle && candidate.split('/').pop() !== needle) continue;
    const entry = windows[key];
    if (!isPlainObject(entry)) return null;
    const small = typeof entry.small === 'string' ? entry.small.trim() : '';
    const large = typeof entry.large === 'string' ? entry.large.trim() : '';
    return small === '' ? null : { small: small, large: large };
  }
  return null;
}

// 本插件自己的子 Agent：名字以 agentPrefix 开头（默认 pairing-auto:）。
// 这类子 Agent 允许在委派里按需指定 model / effort，不套用桌面 Auto 的建议。
export function isPluginAgent(policy, agentName) {
  if (typeof agentName !== 'string' || agentName === '') return false;
  const prefix = isPlainObject(policy) && typeof policy.agentPrefix === 'string' && policy.agentPrefix.trim() !== ''
    ? policy.agentPrefix.trim().toLowerCase()
    : 'pairing-auto:';
  return agentName.trim().toLowerCase().indexOf(prefix) === 0;
}

// 缓存闸门开关：只认 on / off；其它值（含没写）一律当作未选择。
export function readCacheGuard(session) {
  if (!isPlainObject(session) || typeof session.cacheGuard !== 'string') return '';
  const value = session.cacheGuard.trim().toLowerCase();
  return value === 'on' || value === 'off' ? value : '';
}

// 阶段判断：统计每个阶段命中的关键词数，返回命中数最多的阶段。
// 被更长关键词完全覆盖的命中不计，避免「审查」里的「查」把阶段带偏。
// 命中数相同时取阶段表里靠前的阶段（先摸底/定方案，再实现/审查）。
export function detectStage(text, stages) {
  if (typeof text !== 'string' || text === '' || !Array.isArray(stages)) return null;
  const hay = text.toLowerCase();
  const occurrences = [];
  stages.forEach(function (stage, stageIndex) {
    if (!stage || typeof stage.id !== 'string' || !Array.isArray(stage.keywords)) return;
    for (const keyword of stage.keywords) {
      if (typeof keyword !== 'string' || keyword === '') continue;
      const needle = keyword.toLowerCase();
      let index = hay.indexOf(needle);
      while (index !== -1) {
        occurrences.push({ stageIndex: stageIndex, start: index, end: index + needle.length, length: needle.length });
        index = hay.indexOf(needle, index + needle.length);
      }
    }
  });
  if (occurrences.length === 0) return null;
  occurrences.sort(function (a, b) {
    return b.length - a.length || a.start - b.start || a.stageIndex - b.stageIndex;
  });
  const claimed = [];
  const hits = stages.map(function () { return 0; });
  for (const occ of occurrences) {
    let covered = false;
    for (const range of claimed) {
      if (occ.start >= range.start && occ.end <= range.end) {
        covered = true;
        break;
      }
    }
    if (covered) continue;
    claimed.push({ start: occ.start, end: occ.end });
    hits[occ.stageIndex] += 1;
  }
  let best = null;
  let bestHits = 0;
  for (let i = 0; i < stages.length; i++) {
    if (hits[i] > bestHits) {
      best = stages[i];
      bestHits = hits[i];
    }
  }
  return best;
}

export async function readStdin() {
  try {
    if (process.stdin.isTTY) return null;
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (raw === '') return null;
    const value = JSON.parse(raw);
    return isPlainObject(value) ? value : null;
  } catch (error) {
    return null;
  }
}

export function emit(payload) {
  process.stdout.write(JSON.stringify(payload));
}
