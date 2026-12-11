// PreToolUse（matcher: task）
// 1) 本插件的固定子 Agent（policy.pinnedAgents）：按 pinnedEnforcement 处理。
//    advise（默认）：委派里写了 model/effort 就按委派执行，只提示默认固定配置；不写就用固定配置。
//    enforce：委派里指定的模型或思考程度与固定配置不一致时改回固定配置。
// 2) 本插件的其它子 Agent（agentPrefix 开头，例如按需新建的）：允许按需指定 model/effort，只在取值非法时警告。
// 3) 内置与其它自定义子 Agent：绝不写 model/effort。显式指定模型会让桌面端 Auto 省额度规则失效，
//    所以只给一条建议性上下文（builtinAdvisory）。
// 只在 enforce 时改写 tool_input，不做权限决定，永不拒绝委派；任何异常都静默放行。
import { emit, isEffortAllowed, isPluginAgent, loadPolicy, readStdin, resolveModel } from './lib.mjs';

function output(updatedInput, additionalContext) {
  const hookSpecificOutput = { hookEventName: 'PreToolUse' };
  if (updatedInput) hookSpecificOutput.updatedInput = updatedInput;
  if (additionalContext) hookSpecificOutput.additionalContext = additionalContext;
  emit({ hookSpecificOutput: hookSpecificOutput });
}

function problems(policy, model, effort) {
  const out = [];
  if (model !== '' && model.indexOf('/') === -1) out.push('model 需写成 <provider>/<model>，当前是 ' + model);
  if (effort !== '' && !isEffortAllowed(policy, effort)) out.push('effort「' + effort + '」不在允许档位里');
  return out;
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
    : (typeof policy.enforcement === 'string' ? policy.enforcement : 'advise');
  if (enforcement === 'off') process.exit(0);
  const role = policy.pinnedAgents[pinnedEntry];
  const modelKey = resolveModel(policy, role && role.model);
  const effort = role && typeof role.effort === 'string' ? role.effort : '';
  if (!modelKey || !isEffortAllowed(policy, effort)) process.exit(0);
  const note = '[pairing-auto] ' + pinnedEntry + ' 的默认固定配置是 ' + modelKey + ' · ' + effort + '。';
  if (enforcement === 'advise') {
    if (currentModel === '' && currentEffort === '') {
      output(null, note + '本次委派未指定 model/effort，将使用该默认配置（委派里也可以按需覆盖）。');
      process.exit(0);
    }
    const bad = problems(policy, currentModel, currentEffort);
    if (bad.length > 0) {
      output(null, note + '本次委派指定的值有问题：' + bad.join('；') + '。未改写，请修正后重新委派。');
      process.exit(0);
    }
    let detail;
    if (currentModel !== '' && currentEffort !== '') {
      detail = '本次委派按你指定的 ' + currentModel + ' · ' + currentEffort + ' 执行，未改写。';
    } else if (currentModel !== '') {
      detail = '本次委派指定了 model=' + currentModel + '，未指定思考程度，沿用其默认固定配置里的 ' + effort + '；未改写。';
    } else {
      detail = '本次委派指定了 effort=' + currentEffort + '，未指定模型，沿用其默认固定配置里的 ' + modelKey + '；未改写。';
    }
    output(null, note + detail);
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

// 本插件的其它子 Agent（按需新建的）：允许按需指定 model/effort，不套用桌面 Auto 建议。
if (isPluginAgent(policy, agentName)) {
  const bad = problems(policy, currentModel, currentEffort);
  if (bad.length > 0) output(null, '[pairing-auto] ' + agentName + ' 的委派参数有问题：' + bad.join('；') + '。');
  process.exit(0);
}

if (policy.builtinAdvisory !== true) process.exit(0);
if (currentModel !== '' && currentEffort !== '') process.exit(0);

const advisories = policy.advisories && typeof policy.advisories === 'object' ? policy.advisories : {};
const text = typeof advisories[agentName] === 'string' ? advisories[agentName] : advisories.default;
if (typeof text !== 'string' || text === '') process.exit(0);
output(null, '[pairing-auto] ' + text);
