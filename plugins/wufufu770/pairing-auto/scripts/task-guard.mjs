// PreToolUse（matcher: task）
// 1) pairing-auto: 开头的固定子 Agent：按 pinnedEnforcement 处理（enforce 时缺省只说明、冲突则改回固定配置）。
// 2) 内置与自定义子 Agent：绝不写 model/effort。显式指定模型会让桌面端 Auto 省额度规则失效，
//    所以只给一条建议性上下文（builtinAdvisory）。
// 只改写 tool_input，不做权限决定，永不拒绝委派；任何异常都静默放行。
import { emit, isEffortAllowed, loadPolicy, readStdin, resolveModel } from './lib.mjs';

function output(updatedInput, additionalContext) {
  const hookSpecificOutput = { hookEventName: 'PreToolUse' };
  if (updatedInput) hookSpecificOutput.updatedInput = updatedInput;
  if (additionalContext) hookSpecificOutput.additionalContext = additionalContext;
  emit({ hookSpecificOutput: hookSpecificOutput });
}

const input = await readStdin();
if (!input) process.exit(0);
if (typeof input.tool_name === 'string' && input.tool_name !== 'task') process.exit(0);

const toolInput = input.tool_input;
if (!toolInput || typeof toolInput !== 'object' || Array.isArray(toolInput)) process.exit(0);

const policy = loadPolicy();
const agentName = typeof toolInput.agent_name === 'string' ? toolInput.agent_name.trim().toLowerCase() : '';
const currentModel = typeof toolInput.model === 'string' ? toolInput.model.trim() : '';
const currentEffort = typeof toolInput.effort === 'string' ? toolInput.effort.trim() : '';

const pinnedEntry = Object.keys(policy.pinnedAgents || {}).find(function (key) {
  return key.toLowerCase() === agentName;
});

if (pinnedEntry) {
  const enforcement = typeof policy.pinnedEnforcement === 'string'
    ? policy.pinnedEnforcement
    : (typeof policy.enforcement === 'string' ? policy.enforcement : 'enforce');
  if (enforcement === 'off') process.exit(0);
  const role = policy.pinnedAgents[pinnedEntry];
  const modelKey = resolveModel(policy, role && role.model);
  const effort = role && typeof role.effort === 'string' ? role.effort : '';
  if (!modelKey || !isEffortAllowed(policy, effort)) process.exit(0);
  const note = '[pairing-auto] ' + pinnedEntry + ' 的固定配置是 ' + modelKey + ' · ' + effort + '。';
  if (enforcement === 'advise') {
    output(null, note + '本次不改写委派参数。');
    process.exit(0);
  }
  if (currentModel === '' && currentEffort === '') {
    output(null, note + '模型、思考程度与上下文窗口已在其定义里钉死，无需在委派里再指定。');
    process.exit(0);
  }
  if (currentModel === modelKey && currentEffort === effort) process.exit(0);
  output({ ...toolInput, model: modelKey, effort: effort }, note + '委派里指定的模型或思考程度与固定配置不一致，已改回固定配置。');
  process.exit(0);
}

if (policy.builtinAdvisory !== true) process.exit(0);
if (currentModel !== '' && currentEffort !== '') process.exit(0);

const advisories = policy.advisories && typeof policy.advisories === 'object' ? policy.advisories : {};
const text = typeof advisories[agentName] === 'string' ? advisories[agentName] : advisories.default;
if (typeof text !== 'string' || text === '') process.exit(0);
output(null, '[pairing-auto] ' + text);
