#!/usr/bin/env node
/**
 * 把 MiniMax 密钥保存到本机密钥文件，并立即验证能否查询。
 * 密钥不会被打印，也不会进入命令历史。
 *
 * 用法：
 *   node save-key.mjs                       交互式粘贴（输入不回显）
 *   MINIMAX_API_KEY=... node save-key.mjs   从环境变量读取（非交互）
 */

import { StringDecoder } from "node:string_decoder";
import {
  keyFilePath,
  normalizeKey,
  isValidKeyValue,
  saveKeys,
  queryPlanUsage,
  queryWalletBalance,
  formatPlanUsage,
  formatWalletBalance,
  formatQueryError,
} from "../lib/minimax-quota.mjs";

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY || typeof input.setRawMode !== "function") {
      reject(new Error("标准输入不是终端，无法交互式读取"));
      return;
    }
    const decoder = new StringDecoder("utf8");
    let value = "";
    let done = false;

    const finish = (err) => {
      if (done) return;
      done = true;
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (err) reject(err);
      else resolve(value);
    };

    const onData = (chunk) => {
      const text = decoder.write(chunk).replace(/\u001b\[20[01]~/g, "");
      for (const ch of text) {
        if (ch === "\r" || ch === "\n") {
          finish();
          return;
        }
        if (ch === "\u0003") {
          finish(new Error("已取消"));
          return;
        }
        if (ch === "\b" || ch === "\u007f") {
          value = value.slice(0, -1);
          continue;
        }
        if (ch >= " ") value += ch;
      }
    };

    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

async function main() {
  const file = keyFilePath();
  const updates = {};
  const envPlan = normalizeKey(process.env.MINIMAX_API_KEY);
  const envAdmin = normalizeKey(process.env.MINIMAX_ADMIN_API_KEY);

  if (envPlan || envAdmin) {
    if (envPlan) updates.MINIMAX_API_KEY = envPlan;
    if (envAdmin) updates.MINIMAX_ADMIN_API_KEY = envAdmin;
  } else if (process.stdin.isTTY) {
    process.stdout.write("MiniMax 额度查询 · 密钥配置\n");
    process.stdout.write("密钥文件：" + file + "\n");
    process.stdout.write("输入不会回显，密钥不会出现在对话或命令历史中。\n\n");
    const plan = normalizeKey(await promptHidden("订阅 Key（M Plan / Token Plan，用于查询套餐额度；没有就直接回车）："));
    const admin = normalizeKey(await promptHidden("Admin Key（用于查询按量计费钱包余额；没有就直接回车）："));
    if (plan) updates.MINIMAX_API_KEY = plan;
    if (admin) updates.MINIMAX_ADMIN_API_KEY = admin;
    if (!Object.keys(updates).length) {
      process.stdout.write("未输入任何密钥，密钥文件未改动。\n");
      return 0;
    }
  } else {
    process.stderr.write("用法：node save-key.mjs\n");
    process.stderr.write("  交互式：在终端中直接运行，按提示粘贴密钥（输入不回显）。\n");
    process.stderr.write("  非交互式：设置环境变量 MINIMAX_API_KEY 和/或 MINIMAX_ADMIN_API_KEY 后运行。\n");
    return 1;
  }

  for (const name of Object.keys(updates)) {
    if (!isValidKeyValue(updates[name])) {
      process.stderr.write(name + " 的格式不正确（不应包含空格或换行），未保存任何密钥。\n");
      return 1;
    }
  }

  saveKeys(file, updates);
  process.stdout.write("已保存到 " + file + "\n\n");

  let failed = false;
  if (updates.MINIMAX_API_KEY) {
    const result = await queryPlanUsage({ key: updates.MINIMAX_API_KEY, region: "auto", keySource: "刚保存的订阅 Key" });
    process.stdout.write((result.ok ? formatPlanUsage(result) : formatQueryError("plan", result)) + "\n\n");
    failed = failed || !result.ok;
  }
  if (updates.MINIMAX_ADMIN_API_KEY) {
    const result = await queryWalletBalance({ key: updates.MINIMAX_ADMIN_API_KEY, region: "auto", keySource: "刚保存的 Admin Key" });
    process.stdout.write((result.ok ? formatWalletBalance(result) : formatQueryError("wallet", result)) + "\n");
    failed = failed || !result.ok;
  }
  return failed ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    process.stderr.write((err && err.message ? err.message : String(err)) + "\n");
    process.exitCode = 1;
  });
