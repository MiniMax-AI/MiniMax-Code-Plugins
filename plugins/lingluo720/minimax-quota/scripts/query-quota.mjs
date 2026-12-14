#!/usr/bin/env node
/**
 * 命令行查询，与 MCP 工具使用同一套逻辑。
 *
 * 用法：node query-quota.mjs [plan|wallet|all] [--region=cn|global|auto]
 */

import {
  normalizeRegion,
  resolveKey,
  queryPlanUsage,
  queryWalletBalance,
  formatPlanUsage,
  formatWalletBalance,
  formatQueryError,
  formatMissingKey,
} from "../lib/minimax-quota.mjs";

async function main() {
  let kind = "all";
  let rawRegion = process.env.MINIMAX_REGION || "auto";
  for (const arg of process.argv.slice(2)) {
    if (arg === "plan" || arg === "wallet" || arg === "all") {
      kind = arg;
    } else if (arg.indexOf("--region=") === 0) {
      rawRegion = arg.slice("--region=".length);
    } else {
      process.stderr.write("用法：node query-quota.mjs [plan|wallet|all] [--region=cn|global|auto]\n");
      return 2;
    }
  }
  const region = normalizeRegion(rawRegion);
  if (!region) {
    process.stderr.write("未知的站点：" + rawRegion + "（可选 cn / global / auto）\n");
    return 2;
  }

  let exitCode = 0;
  for (const current of kind === "all" ? ["plan", "wallet"] : [kind]) {
    const resolved = resolveKey(current);
    let text;
    if (!resolved.key) {
      text = formatMissingKey(current, resolved);
      exitCode = 1;
    } else {
      const params = { key: resolved.key, region, keySource: resolved.source };
      const result = current === "plan" ? await queryPlanUsage(params) : await queryWalletBalance(params);
      if (result.ok) {
        text = current === "plan" ? formatPlanUsage(result) : formatWalletBalance(result);
      } else {
        text = formatQueryError(current, result);
        exitCode = 1;
      }
    }
    process.stdout.write(text + "\n\n");
  }
  return exitCode;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    process.stderr.write((err && err.stack ? err.stack : String(err)) + "\n");
    process.exitCode = 1;
  });
