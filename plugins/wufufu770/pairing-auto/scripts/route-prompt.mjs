// UserPromptSubmit：按需注入。默认只给一行极短提醒；只有在切换模式未选、命中阶段关键词、
// 或距上次完整提醒已过若干轮时，才给完整提醒（当前模型、阶段、模式、决策台账、状态路径、手动项与切模型副作用）。
// 永不阻断（不 exit 2）；任何异常都静默放行。
import { detectStage, emit, loadPolicy, readState, readStdin, readTurns, sessionEntry, stateFile, writeTurns } from './lib.mjs';

const SHORT_LINE = '[pairing-auto] 先判阶段再选组合；同一阶段内不反复切换。';

const input = await readStdin();
if (!input) process.exit(0);

const prompt = typeof input.prompt === 'string' ? input.prompt : '';
const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
const model = typeof input.model === 'string' ? input.model : '';
const policy = loadPolicy();
const state = readState();
const session = sessionEntry(state, sessionId);
const mode = typeof session.switchMode === 'string' ? session.switchMode : '';
const decisions = Array.isArray(session.decisions) ? session.decisions.length : 0;
const stage = detectStage(prompt, policy.stages);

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
const lines = [SHORT_LINE];
if (needFull) {
  if (model !== '') lines.push('当前主会话模型：' + model);
  if (stage) lines.push('本轮提示词更像「' + stage.label + '」阶段（仅供参考，以你的判断为准）。');
  if (mode !== '') {
    lines.push('主会话切换模式：' + mode + '（已记住；用户要换模式时改写 ' + statePath + '）。');
  } else {
    lines.push('主会话切换模式：未选择。首次到阶段边界时用 ask_user 问用户（只提示 / 先确认 / 自动切），并把选择写进 ' + statePath + '。');
  }
  lines.push('已确认决策：' + decisions + ' 条（需要时读 ' + statePath + ' 的 decisions，避免重复咨询）。');
  lines.push('硬限制：主会话的思考程度、上下文窗口、思考开关没有自动接口；用 session_update 切模型会把思考开关与推理等级清空，切完必须提示用户重新设置。');
}

emit({
  hookSpecificOutput: {
    hookEventName: 'UserPromptSubmit',
    additionalContext: lines.join('\n')
  }
});
