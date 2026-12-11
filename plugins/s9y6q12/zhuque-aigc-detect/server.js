'use strict';

/**
 * 朱雀 AIGC 文本检测 MCP 服务器（stdio，零依赖）。
 *
 * 调用腾讯云 EdgeOne Makers 内置模型 @makers/zhuque-text，
 * 判断一段文本是否由 AI 生成。
 *
 * API Key 只从环境变量读取，绝不写入日志、响应或错误信息。
 */

const https = require('node:https');

const SERVER_NAME = 'zhuque-detect';
const SERVER_VERSION = '1.0.0';
const ENDPOINT = 'https://ai-gateway.edgeone.link/v1/providers/zhuque-text/classify';
const MODEL_ID = '@makers/zhuque-text';
const KEY_ENV_NAMES = ['MAKERS_MODELS_KEY', 'ZHUQUE_API_KEY'];
const REQUEST_TIMEOUT_MS = 60000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DEFAULT_PROTOCOL_VERSION = '2025-06-18';

const TOOLS = [
  {
    name: 'detect_ai_text',
    description:
      '检测一段文本是否由 AI 生成（朱雀 AIGC 检测）。返回人工 / AI / 疑似 AI 的占比、整体置信度和分段结果。text 必须是待检测的原文，不要改写、翻译或截断。',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: '待检测的原文，原样传入。'
        },
        is_merge: {
          type: 'boolean',
          description: '是否合并段落，默认 true。设为 false 时每个段落独立输出置信度。'
        }
      },
      required: ['text'],
      additionalProperties: false
    }
  },
  {
    name: 'check_zhuque_setup',
    description:
      '检查朱雀检测是否已配置：是否读到 API Key 环境变量、目标接口与模型。可选 probe 发送一次最小请求验证网络与密钥（会消耗少量免费额度）。不会返回密钥内容。',
    inputSchema: {
      type: 'object',
      properties: {
        probe: {
          type: 'boolean',
          description: '是否发送一次最小请求验证网络与密钥，默认 false。'
        }
      },
      additionalProperties: false
    }
  }
];

function textBlock(text) {
  return { type: 'text', text };
}

function errorResult(text) {
  return { content: [textBlock(text)], isError: true };
}

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function truncate(value, limit) {
  const text = typeof value === 'string' ? value : String(value);
  return text.length > limit ? text.slice(0, limit) + '…（已截断）' : text;
}

function describeError(error) {
  if (!error) return '未知错误';
  if (error.code === 'ECONNREFUSED') return '无法连接到接口主机';
  if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') return '接口域名解析失败';
  if (error.code === 'ETIMEDOUT') return '连接超时';
  if (typeof error.message === 'string' && error.message) return error.message;
  return String(error);
}

function parseBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return fallback;
}

function resolveApiKey() {
  for (const name of KEY_ENV_NAMES) {
    const value = process.env[name];
    if (typeof value === 'string' && value.trim()) {
      return { name, value: value.trim() };
    }
  }
  return { name: null, value: null };
}

function missingKeyMessage() {
  return (
    '未找到 API Key。请在系统环境变量中设置 ' +
    KEY_ENV_NAMES[0] +
    '（或 ' +
    KEY_ENV_NAMES[1] +
    '）为 EdgeOne Makers 的 API Key，然后重启 MiniMax Code 再重试。' +
    '密钥不要粘贴到对话里，也不要写进任何文件。'
  );
}

function callClassify(options) {
  const payload = JSON.stringify({ text: options.text, is_merge: options.isMerge });
  const url = new URL(ENDPOINT);
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Content-Length': String(Buffer.byteLength(payload))
  };
  if (options.apiKey) {
    headers.Authorization = 'Bearer ' + options.apiKey;
  }

  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: 'POST',
        headers
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            request.destroy(new Error('响应超过 1 MB 上限'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          resolve({
            statusCode: response.statusCode,
            body: Buffer.concat(chunks).toString('utf8')
          });
        });
        response.on('error', reject);
      }
    );

    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy(new Error('请求超时（' + REQUEST_TIMEOUT_MS + ' ms）'));
    });
    request.on('error', reject);
    request.write(payload);
    request.end();
  });
}

function toPercent(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? (value * 100).toFixed(1) + '%'
    : '未知';
}

function toNumberText(value) {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '未知';
}

function pickRatio(ratio, key) {
  if (!ratio || typeof ratio !== 'object') return undefined;
  return ratio[key] !== undefined ? ratio[key] : ratio[String(key)];
}

function buildSummary(data, isMerge) {
  const ratio = data.labels_ratio;
  const segments = Array.isArray(data.segment_labels) ? data.segment_labels : [];
  const billed = data.makers_models_usage ? data.makers_models_usage.total_tokens : undefined;
  const lines = [
    '朱雀 AIGC 检测结果',
    '- 内容占比：人工 ' +
      toPercent(pickRatio(ratio, '0')) +
      ' / AI ' +
      toPercent(pickRatio(ratio, '1')) +
      ' / 疑似 AI ' +
      toPercent(pickRatio(ratio, '2')),
    '- 整体疑似风险占比 ratio_confidence：' + toNumberText(data.ratio_confidence),
    '- 整体置信度 softmax_confidence：' + toNumberText(data.softmax_confidence),
    '- 分段数：' + segments.length + '（is_merge=' + (isMerge ? 'true' : 'false') + '）'
  ];
  if (billed !== undefined) {
    lines.push('- 本次扣减 Makers 额度 token：' + toNumberText(billed));
  }
  return lines.join('\n');
}

function interpretStatus(statusCode, keyConfigured) {
  if (statusCode >= 200 && statusCode < 300) return '接口可用，密钥有效。';
  if (statusCode === 401 || statusCode === 403) {
    return keyConfigured ? '密钥无效或已过期。' : '未配置密钥。';
  }
  if (statusCode === 429) return '触发限流或免费额度已用尽。';
  return '接口返回了异常状态码。';
}

async function handleDetect(args) {
  const text = typeof args.text === 'string' ? args.text : '';
  if (!text.trim()) {
    return errorResult('参数 text 不能为空：请传入待检测的原文。');
  }
  const isMerge = parseBoolean(args.is_merge, true);
  const key = resolveApiKey();
  if (!key.value) {
    return errorResult(missingKeyMessage());
  }

  let response;
  try {
    response = await callClassify({ text, isMerge, apiKey: key.value });
  } catch (error) {
    return errorResult('调用朱雀接口失败：' + describeError(error));
  }

  if (response.statusCode < 200 || response.statusCode >= 300) {
    return errorResult(
      '朱雀接口返回 HTTP ' +
        response.statusCode +
        '：' +
        truncate(response.body || '（空响应）', 1000)
    );
  }

  let data;
  try {
    data = JSON.parse(response.body);
  } catch (error) {
    return errorResult('朱雀接口返回了无法解析的响应：' + truncate(response.body, 1000));
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return errorResult('朱雀接口返回了非对象响应：' + truncate(response.body, 1000));
  }

  if (typeof data.status === 'string' && data.status !== 'success') {
    return {
      content: [
        textBlock(
          '朱雀推理未成功（status=' + data.status + '，msg=' + (data.msg || '空') + '）。'
        ),
        textBlock(JSON.stringify(data, null, 2))
      ],
      isError: true
    };
  }

  return {
    content: [textBlock(buildSummary(data, isMerge)), textBlock(JSON.stringify(data, null, 2))]
  };
}

async function handleCheck(args) {
  const probe = parseBoolean(args.probe, false);
  const key = resolveApiKey();
  const info = {
    server: SERVER_NAME,
    version: SERVER_VERSION,
    model: MODEL_ID,
    endpoint: ENDPOINT,
    keyConfigured: Boolean(key.value),
    keyEnvName: key.name,
    supportedKeyEnvNames: KEY_ENV_NAMES,
    node: process.version
  };

  if (probe) {
    try {
      const response = await callClassify({ text: 'hello world', isMerge: true, apiKey: key.value });
      info.probe = {
        reachable: true,
        httpStatus: response.statusCode,
        interpretation: interpretStatus(response.statusCode, Boolean(key.value))
      };
    } catch (error) {
      info.probe = { reachable: false, error: describeError(error) };
    }
  }

  const lines = [
    '朱雀检测环境检查',
    '- API Key：' + (key.value ? '已配置（来自环境变量 ' + key.name + '）' : '未配置'),
    '- 接口：' + ENDPOINT,
    '- 模型：' + MODEL_ID
  ];
  if (info.probe) {
    lines.push(
      info.probe.reachable
        ? '- 探测：HTTP ' + info.probe.httpStatus + '，' + info.probe.interpretation
        : '- 探测失败：' + info.probe.error
    );
  }
  if (!key.value) {
    lines.push('- ' + missingKeyMessage());
  }

  return { content: [textBlock(lines.join('\n')), textBlock(JSON.stringify(info, null, 2))] };
}

async function handleToolCall(id, params) {
  const name = params ? params.name : undefined;
  const rawArgs = params ? params.arguments : undefined;
  const args =
    rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};

  try {
    let result;
    if (name === 'detect_ai_text') {
      result = await handleDetect(args);
    } else if (name === 'check_zhuque_setup') {
      result = await handleCheck(args);
    } else {
      result = errorResult(
        '未知工具：' + String(name) + '。可用工具：' + TOOLS.map((tool) => tool.name).join(', ')
      );
    }
    sendResult(id, result);
  } catch (error) {
    sendResult(id, errorResult('工具执行异常：' + describeError(error)));
  }
}

function negotiateProtocolVersion(params) {
  const requested = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
  return SUPPORTED_PROTOCOL_VERSIONS.indexOf(requested) !== -1 ? requested : DEFAULT_PROTOCOL_VERSION;
}

function handleMessage(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    sendError(null, -32600, 'Invalid Request');
    return;
  }

  const id = message.id;
  const method = message.method;
  const params = message.params;

  if (typeof method !== 'string') {
    if (id !== undefined) sendError(id, -32600, 'Invalid Request: missing method');
    return;
  }

  if (id === undefined) {
    return;
  }

  switch (method) {
    case 'initialize':
      sendResult(id, {
        protocolVersion: negotiateProtocolVersion(params),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION }
      });
      return;
    case 'ping':
      sendResult(id, {});
      return;
    case 'tools/list':
      sendResult(id, { tools: TOOLS });
      return;
    case 'tools/call':
      handleToolCall(id, params);
      return;
    default:
      sendError(id, -32601, 'Method not found: ' + method);
  }
}

let buffer = '';

function handleLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch (error) {
    sendError(null, -32700, 'Parse error');
    return;
  }
  handleMessage(message);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let index = buffer.indexOf('\n');
  while (index !== -1) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    handleLine(line);
    index = buffer.indexOf('\n');
  }
});

process.on('uncaughtException', (error) => {
  process.stderr.write('[zhuque-detect] uncaught exception: ' + describeError(error) + '\n');
});

process.on('unhandledRejection', (reason) => {
  process.stderr.write('[zhuque-detect] unhandled rejection: ' + describeError(reason) + '\n');
});
