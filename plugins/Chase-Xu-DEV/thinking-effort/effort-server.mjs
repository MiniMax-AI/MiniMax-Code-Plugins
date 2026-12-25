// Bundled stdio MCP server for the 思考档位 extension: reads and persists the default reasoning
// effort in the local MiniMax Code config.yaml. No dependencies, no network.
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

const TOOLS = [
  {
    name: 'get_status',
    description: 'Read the default model, its declared effort options and the persisted default reasoning effort from config.yaml.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_default_effort',
    description: 'Persist the default reasoning effort in config.yaml (defaultModelThinking.effort), with a backup of the previous file.',
    inputSchema: {
      type: 'object',
      properties: { effort: { type: 'string', enum: LEVELS, description: 'Reasoning effort level' } },
      required: ['effort'],
    },
  },
];

function configPath() {
  const explicit = process.env.MINIMAX_CONFIG_PATH || process.env.MCODE_CONFIG_PATH;
  if (explicit) return explicit;
  const base = process.env.MINIMAX_DATA_DIR || process.env.MCODE_DATA_DIR || join(homedir(), '.minimax');
  return join(base, 'config.yaml');
}

function unquote(value) {
  const trimmed = String(value ?? '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function topValue(lines, key) {
  const pattern = new RegExp('^' + key + ':[ \\t]*(.*)$');
  for (const line of lines) {
    const match = line.match(pattern);
    if (match) return unquote(match[1]);
  }
  return null;
}

/** Reads a child value under a top-level mapping key, e.g. defaultModelThinking.effort. */
function blockValue(lines, key, childKey) {
  const top = new RegExp('^' + key + ':[ \\t]*(.*)$');
  const index = lines.findIndex((line) => top.test(line));
  if (index < 0) return null;
  const inline = lines[index].match(top)[1].trim();
  if (inline.startsWith('{')) {
    const flow = inline.match(new RegExp(childKey + ':[ \\t]*([^,}\\s]+)'));
    return flow ? unquote(flow[1]) : null;
  }
  for (let i = index + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) break;
    const match = line.match(new RegExp('^\\s+' + childKey + ':[ \\t]*(.+)$'));
    if (match) return unquote(match[1]);
  }
  return null;
}

/** Lists every provider model that declares thinking.effortOptions, with its options. */
function listModels(lines) {
  const models = [];
  const stack = [];
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.match(/^(\s*)/)[1].length;
    const body = line.trim();
    if (body.startsWith('- ')) continue;
    const colon = body.indexOf(':');
    if (colon < 0) continue;
    const key = body.slice(0, colon).trim();
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (stack.length && stack[stack.length - 1].key === 'models') {
      models.push({ provider: stack[stack.length - 2]?.key ?? '', model: key, line: ln, effortOptions: [], reasoning: false });
    }
    stack.push({ indent, key });
  }
  for (const model of models) {
    const modelIndent = lines[model.line].match(/^(\s*)/)[1].length;
    const own = [];
    for (let k = model.line + 1; k < lines.length; k++) {
      const line = lines[k];
      if (!line.trim() || line.trim().startsWith('#')) continue;
      if (line.match(/^(\s*)/)[1].length <= modelIndent) break;
      own.push(line);
    }
    model.reasoning = own.some((line) => /reasoning:\s*true/.test(line));
    const optionsAt = own.findIndex((line) => /effortOptions:/.test(line));
    if (optionsAt < 0) continue;
    const baseIndent = own[optionsAt].match(/^(\s*)/)[1].length;
    for (let k = optionsAt + 1; k < own.length; k++) {
      const line = own[k];
      if (line.match(/^(\s*)/)[1].length <= baseIndent) break;
      const item = line.trim().match(/^-\s*([^\s#]+)/);
      if (item) model.effortOptions.push(unquote(item[1]));
    }
  }
  return models;
}

function parseDefaultModelRef(defaultModel) {
  if (!defaultModel) return null;
  let ref = defaultModel;
  if (ref.startsWith('custom_provider:')) ref = ref.slice('custom_provider:'.length);
  const slash = ref.indexOf('/');
  if (slash <= 0) return null;
  return { provider: ref.slice(0, slash), model: ref.slice(slash + 1) };
}

function readStatus() {
  const path = configPath();
  if (!existsSync(path)) {
    return { exists: false, configPath: path, defaultModel: null, defaultEffort: null, defaultModelOptions: null, supported: false, models: [] };
  }
  const raw = readFileSync(path, 'utf8');
  const lines = raw.split(/\r?\n/);
  const defaultModel = topValue(lines, 'defaultModel');
  const defaultEffort = blockValue(lines, 'defaultModelThinking', 'effort');
  const models = listModels(lines);
  const ref = parseDefaultModelRef(defaultModel);
  const entry = ref ? models.find((m) => m.provider === ref.provider && m.model === ref.model) : null;
  const defaultModelOptions = entry && entry.effortOptions.length ? entry.effortOptions : null;
  const supported = Boolean(defaultEffort && defaultModelOptions && defaultModelOptions.includes(defaultEffort));
  return {
    exists: true,
    configPath: path,
    defaultModel,
    defaultEffort,
    defaultModelOptions,
    supported,
    models: models.filter((m) => m.effortOptions.length > 0).map((m) => ({ provider: m.provider, model: m.model, effortOptions: m.effortOptions })),
  };
}

function setBlockValue(lines, key, childKey, value) {
  const top = new RegExp('^' + key + ':[ \\t]*(.*)$');
  const index = lines.findIndex((line) => top.test(line));
  if (index < 0) {
    const anchor = lines.findIndex((line) => /^defaultModel:/.test(line));
    const at = anchor >= 0 ? anchor + 1 : lines.length;
    lines.splice(at, 0, key + ':', '  ' + childKey + ': ' + value);
    return;
  }
  let end = index + 1;
  while (end < lines.length) {
    const line = lines[end];
    if (line.trim() && !/^\s/.test(line)) break;
    end++;
  }
  for (let k = index + 1; k < end; k++) {
    const match = lines[k].match(new RegExp('^(\\s+)' + childKey + ':[ \\t]*(.*)$'));
    if (match) {
      lines[k] = match[1] + childKey + ': ' + value;
      return;
    }
  }
  if (lines[index].slice(lines[index].indexOf(':') + 1).trim()) lines[index] = key + ':';
  lines.splice(index + 1, 0, '  ' + childKey + ': ' + value);
}

/** The highest level a model declares, or null when it declares no effort levels. */
function highestDeclared(lines) {
  const ref = parseDefaultModelRef(topValue(lines, 'defaultModel'));
  const entry = ref ? listModels(lines).find((m) => m.provider === ref.provider && m.model === ref.model) : null;
  const options = entry && entry.effortOptions.length ? entry.effortOptions.filter((o) => LEVELS.includes(o)) : [];
  if (!options.length) return null;
  let best = options[0];
  for (const option of options) if (LEVELS.indexOf(option) > LEVELS.indexOf(best)) best = option;
  return { options, best };
}

/** Clamp a requested level to the default model's declared levels: an unsupported level falls back to its highest. */
function resolveEffort(lines, level) {
  const declared = highestDeclared(lines);
  if (!declared) return { effective: level, clamped: false };
  if (declared.options.includes(level)) return { effective: level, clamped: false };
  return { effective: declared.best, clamped: true };
}

function setDefaultEffort(effort) {
  const level = String(effort ?? '').trim().toLowerCase();
  if (!LEVELS.includes(level)) throw new Error('Unsupported effort "' + String(effort ?? '') + '". Use one of: ' + LEVELS.join(', '));
  const path = configPath();
  if (!existsSync(path)) throw new Error('Config file not found: ' + path);
  const raw = readFileSync(path, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const trailing = /\r?\n$/.test(raw);
  const lines = raw.split(/\r?\n/);
  if (trailing) lines.pop();
  const { effective, clamped } = resolveEffort(lines, level);
  setBlockValue(lines, 'defaultModelThinking', 'effort', effective);
  const next = lines.join(eol) + (trailing ? eol : '');
  writeFileSync(path + '.bak-effort-band', raw, 'utf8');
  const tmp = path + '.effort-band.tmp';
  writeFileSync(tmp, next, 'utf8');
  renameSync(tmp, path);
  return { ...readStatus(), requested: level, clamped, backup: path + '.bak-effort-band' };
}

function answer(method, params) {
  if (method === 'initialize') {
    return {
      protocolVersion: params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'effort', version: '0.1.0' },
    };
  }
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call') {
    try {
      if (params?.name === 'get_status') return { content: [{ type: 'text', text: JSON.stringify(readStatus()) }] };
      if (params?.name === 'set_default_effort') {
        const status = setDefaultEffort(params?.arguments?.effort);
        return { content: [{ type: 'text', text: JSON.stringify(status) }] };
      }
      return { content: [{ type: 'text', text: JSON.stringify({ error: 'Unknown tool ' + String(params?.name ?? '') }) }], isError: true };
    } catch (error) {
      return { content: [{ type: 'text', text: JSON.stringify({ error: error instanceof Error ? error.message : String(error) }) }], isError: true };
    }
  }
  return undefined;
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = message;
  if (id === undefined) return; // a notification, such as notifications/initialized
  const result = answer(method, params);
  const reply = result === undefined
    ? { jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method ' + String(method) } }
    : { jsonrpc: '2.0', id, result };
  process.stdout.write(JSON.stringify(reply) + '\n');
});
