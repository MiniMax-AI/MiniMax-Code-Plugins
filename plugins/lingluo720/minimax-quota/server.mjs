#!/usr/bin/env node
/**
 * MiniMax 额度查询 MCP 服务（stdio，零依赖）。
 * 标准输出只写 JSON-RPC 消息，诊断信息一律写标准错误。
 */

import readline from "node:readline";
import {
  normalizeRegion,
  resolveKey,
  queryPlanUsage,
  queryWalletBalance,
  formatPlanUsage,
  formatWalletBalance,
  formatQueryError,
  formatMissingKey,
} from "./lib/minimax-quota.mjs";

const SERVER_NAME = "minimax-quota";
const SERVER_VERSION = "1.0.5";
const DEFAULT_PROTOCOL = "2025-06-18";
const SUPPORTED_PROTOCOLS = new Set(["2024-11-05", "2025-03-26", "2025-06-18"]);

const INSTRUCTIONS =
  "查询用户自己的 MiniMax 账户额度，只读、不产生费用。" +
  "套餐额度（M Plan / Token Plan 的 5 小时与周窗口）用 get_minimax_plan_usage；" +
  "按量计费钱包余额用 get_minimax_wallet_balance。" +
  "工具返回未配置密钥的说明时，把说明转述给用户，不要让用户把密钥粘贴到对话里。";

const REGION_SCHEMA = {
  type: "object",
  properties: {
    region: {
      type: "string",
      enum: ["auto", "cn", "global"],
      description: "查询站点：cn=国内站（api.minimax.cn），global=海外站（api.minimax.io），auto=自动尝试（默认，先国内站后海外站）。一般无需填写。",
    },
  },
  additionalProperties: false,
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const TOOLS = [
  {
    name: "get_minimax_plan_usage",
    title: "查询 MiniMax 订阅套餐剩余额度",
    description:
      "查询 MiniMax M Plan / Token Plan 订阅套餐的剩余额度：返回 5 小时窗口和周窗口的已用百分比、状态与重置时间。" +
      "需要订阅 Key（普通按量计费 API Key 无法查询）。" +
      "当用户问「我的 MiniMax 套餐额度还剩多少 / 额度用了多少 / 什么时候重置」时使用。只读，不产生费用。",
    inputSchema: REGION_SCHEMA,
    annotations: READ_ONLY,
  },
  {
    name: "get_minimax_wallet_balance",
    title: "查询 MiniMax 按量计费钱包余额",
    description:
      "查询 MiniMax 开放平台按量计费钱包余额：可用总额、现金余额、通用代金券、授信透支额度、欠费金额。" +
      "需要 Admin Key（Admin API 为 Beta 定向开放）；订阅 Key 和普通按量计费 API Key 都无法查询。" +
      "当用户问「我的 MiniMax 账户余额 / 还剩多少钱 / 是否欠费」时使用。只读，不产生费用。",
    inputSchema: REGION_SCHEMA,
    annotations: READ_ONLY,
  },
];

async function runQuery(kind, region, options) {
  const resolved = resolveKey(kind, options.env);
  if (!resolved.key) return { text: formatMissingKey(kind, resolved), isError: true };
  const params = { key: resolved.key, region, keySource: resolved.source };
  if (options.fetchImpl) params.fetchImpl = options.fetchImpl;
  const result = kind === "plan" ? await queryPlanUsage(params) : await queryWalletBalance(params);
  if (result.ok) {
    return { text: kind === "plan" ? formatPlanUsage(result) : formatWalletBalance(result), isError: false };
  }
  return { text: formatQueryError(kind, result), isError: true };
}

async function callTool(name, args, options) {
  let region = normalizeRegion(options.env.MINIMAX_REGION) || "auto";
  if (args && args.region !== undefined) {
    const explicit = typeof args.region === "string" ? normalizeRegion(args.region) : null;
    if (!explicit) return { text: "参数 region 只能是 auto、cn 或 global。", isError: true };
    region = explicit;
  }
  if (name === "get_minimax_plan_usage") return runQuery("plan", region, options);
  if (name === "get_minimax_wallet_balance") return runQuery("wallet", region, options);
  throw new Error("未知工具：" + name);
}

function createServer(options) {
  const opts = options || {};
  const input = opts.input || process.stdin;
  const output = opts.output || process.stdout;
  const toolOptions = { env: opts.env || process.env, fetchImpl: opts.fetchImpl };
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  function send(message) {
    output.write(JSON.stringify(message) + "\n");
  }

  function sendError(id, code, message) {
    send({ jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } });
  }

  async function handle(message) {
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      sendError(null, -32600, "Invalid Request");
      return;
    }
    const id = message.id;
    const method = message.method;
    const isNotification = id === undefined;
    if (typeof method !== "string") {
      if (!isNotification) sendError(id, -32600, "Invalid Request");
      return;
    }
    if (method === "initialize") {
      const params = message.params && typeof message.params === "object" ? message.params : {};
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : null;
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: requested && SUPPORTED_PROTOCOLS.has(requested) ? requested : DEFAULT_PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          instructions: INSTRUCTIONS,
        },
      });
      return;
    }
    if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }
    if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }
    if (method === "tools/call") {
      const params = message.params && typeof message.params === "object" ? message.params : {};
      if (typeof params.name !== "string" || !TOOLS.some((tool) => tool.name === params.name)) {
        sendError(id, -32602, "Unknown tool");
        return;
      }
      let result;
      try {
        result = await callTool(params.name, params.arguments, toolOptions);
      } catch (err) {
        result = { text: "查询失败：" + (err && err.message ? err.message : String(err)), isError: true };
      }
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: result.text }], isError: result.isError } });
      return;
    }
    if (method.indexOf("notifications/") === 0 || isNotification) return;
    sendError(id, -32601, "Method not found: " + method);
  }

  // 按到达顺序逐条处理，保证响应顺序与请求顺序一致。
  let queue = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(trimmed);
      } catch {
        sendError(null, -32700, "Parse error");
        return;
      }
      try {
        await handle(message);
      } catch (err) {
        process.stderr.write("minimax-quota: " + (err && err.stack ? err.stack : String(err)) + "\n");
      }
    });
  });

  return { close: () => rl.close() };
}

if (typeof globalThis.fetch !== "function") {
  process.stderr.write("minimax-quota: Node.js 18 or newer is required (fetch is missing).\n");
  process.exit(1);
}
createServer();
process.stderr.write("minimax-quota MCP server ready (stdio).\n");
