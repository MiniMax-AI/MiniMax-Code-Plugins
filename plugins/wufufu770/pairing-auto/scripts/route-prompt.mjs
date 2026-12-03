// UserPromptSubmit：按需注入。默认只给一行极短提醒（含缓存闸门状态）；只有在切换模式未选、
// 命中阶段关键词、或距上次完整提醒已过若干轮时，才给完整提醒（当前模型与窗口、阶段、模式、
// 缓存闸门规则、决策台账、状态路径、手动项与切模型副作用）。
// 永不阻断（不 exit 2）；任何异常都静默放行。
import { detectStage, emit, loadPolicy, readCacheGuard, readState, readStdin, readTurns, resolveWindows, sessionEntry, stateFile, writeTurns } from './lib.mjs';

const BASE_LINE = '[pairing-auto] 先判阶段再选组合；同一阶段内不反复切换。';
const GUARD_SHORT = {
  on: '缓存闸门：开（切换前算 min(当前窗口, 目标窗口)）。',
  off: '缓存闸门：关。',
  '': '缓存闸门：未选择（首次切换前问用户）。'
};

const input = await readStdin();
if (!input) process.exit(0);

const prompt = typeof input.prompt === 'string' ? input.prompt : '';
const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
const model = typeof input.model === 'string' ? input.model : '';
const policy = loadPolicy();
const state = readState();
const session = sessionEntry(state, sessionId);
const mode = typeof session.switchMode === 'string' ? session.switchMode : '';
const guard = readCacheGuard(session);
const decisions = Array.isArray(session.decisions) ? session.decisions.length : 0;
const stage = detectStage(prompt, policy.stages);
const windows = resolveWindows(policy, model);

const turns = readTurns();
const counter = sessionEntry(turns, sessionId);
const promptCount = (Number.isInteger(counter.promptCount) ? counter.promptCount : 0) + 1;
const lastFullAt = Number.isInteger(counter.lastFullAt) ? counter.lastFullAt : 0;
const every = Number.isInteger(policy.fullReminderEvery) && policy.fullReminderEvery > 0 ? policy.fullReminderEvery : 6;
const needFull = mode === '' || stage !== null || promptCount - lastFullAt >= every;

if (sessionId !== '') {
  turns.sessions[sessionId] = { promptCount: promptCount, lastFullAt: needFull ? promptCount : lastFullAt };
  writeTurns(turns);
}

const statePath = stateFile() || '(运行时未注入 PLUGIN_DATA，状态无法持久化)';
const lines = [BASE_LINE + ' ' + GUARD_SHORT[guard]];
if (needFull) {
  if (model !== '') lines.push('当前主会话模型：' + model);
  if (windows) lines.push('当前模型窗口：' + windows.small + (windows.large !== '' ? '（可切 ' + windows.large + '）' : '') + '。');
  if (stage) lines.push('本轮提示词更像「' + stage.label + '」阶段（仅供参考，以你的判断为准）。');
  if (mode !== '') {
    lines.push('主会话切换模式：' + mode + '（已记住；用户要换模式时改写 ' + statePath + '）。');
  } else {
    lines.push('主会话切换模式：未选择。首次到阶段边界时用 ask_user 问用户（只提示 / 先确认 / 自动切），并把选择写进 ' + statePath + '。');
  }
  lines.push('已确认决策：' + decisions + ' 条（需要时读 ' + statePath + ' 的 decisions，避免重复咨询）。');
  if (guard === 'on') {
    lines.push('缓存闸门已开（只管主会话，派子 Agent 不适用）：切换模型、思考程度或上下文窗口前，先算 min(当前窗口, 目标窗口) 并写明；已用上下文长度没有接口（session_get 不返回 token 用量），问用户或用 compressed 判断；已用长度超过 min 时不自动切，只给「现在切（接受重算或压缩）」与「先写交接说明」两个选项，由用户决定。');
  } else if (guard === 'off') {
    lines.push('缓存闸门：关（用户已关闭这条规则，照原流程）。');
  } else {
    lines.push('缓存闸门：未选择。首次要切模型、思考程度或上下文窗口时用 ask_user 问一次（开 / 关），并把选择写进 ' + statePath + ' 的 cacheGuard。');
  }
  lines.push('硬限制：主会话的思考程度、上下文窗口、思考开关没有自动接口；用 session_update 切模型会把思考开关与推理等级清空，切完必须提示用户重新设置；已用上下文长度与缓存命中状态也读不到，不要声称「缓存已命中」。');
}

emit({
  hookSpecificOutput: {
    hookEventName: 'UserPromptSubmit',
    additionalContext: lines.join('\n')
  }
});
