// SessionStart 钩子 —— 把 <repo>/.agents/guardrails.json（优先）或
// <repo>/.minimax/guardrails.json 的 context 注入上下文。
//
// 补的是这个缺口：MiniMax Code 的**项目级 hooks 要在「设置 → 钩子 → 项目」里手动打开**，
// 而且改动声明会把它重新关掉 —— 项目想自带行为约束，门槛很高。
// 这个用户级插件代替项目级钩子去读项目里的声明文件，于是「项目说了算」重新成立。
//
// 与用户级全局黑名单的分工：
//   全局兜底  = 对所有项目一样的灾难性命令黑名单
//   本插件    = 项目级增量规则（只在这个项目里生效）
// 两者叠加，互不冲突：additionalContext 是累积的，permissionDecision 取最严。

import { readStdinAsync, field, emitContext, emitPass, emitFailOpen } from "../lib/io.mjs";
import { resolveProject } from "../lib/project.mjs";
import { loadGuardrails } from "../lib/guard.mjs";

// 注入体积硬上限。宿主的 stdout 上限是 64 KiB、输出溢出即杀进程 —— 约定写多了，整块注入会
// **静默消失**（实测 108k 字符的 context[] 产出 316.6 KiB stdout）。
// 按**字节**记账（中文 3 字节/字），整行取、取满为止；单条本身超上限时**截断这一条**而不是
// 整条丢掉 —— 否则一份长约定会让注入变成空块，比超限被杀更难查。
const MAX_CONTEXT_BYTES = 20000;

// 整段包在 try/catch 里（与 session-entrypoints.mjs 同构）：任何意外抛错都退化为放行（空输出 + exit 0）。
// 没有这层时库函数一抛错，进程就以非 0 退出码结束，当次注入直接丢失。
// 兜底走 emitFailOpen 而不是 emitPass：遥测里记成 fail_open 并带错误摘要，否则它与「真放行」分不出来。
try {
  const payload = await readStdinAsync();

  if (field(payload, "hook_event_name", "hookEventName") !== "SessionStart") emitPass();

  const cwd = field(payload, "cwd") || process.cwd();
  const ctx = resolveProject(cwd);
  if (ctx.isHome) emitPass(); // home 不是项目

  const g = loadGuardrails(ctx.root);
  if (!g || g.context.length === 0) emitPass();

  const lines = [];
  let used = 0;
  let cutOne = false;
  for (const s of g.context) {
    let line = `- ${s.trim()}`;
    let bytes = Buffer.byteLength(line, "utf-8");
    if (used + bytes > MAX_CONTEXT_BYTES) {
      const room = MAX_CONTEXT_BYTES - used;
      if (room < 40) break; // 剩下的位置连一行开头都放不下
      // 单条就超上限：按字节往回缩到放得下，保留开头并标省略号
      let cut = line.length;
      while (cut > 1 && Buffer.byteLength(`${line.slice(0, cut)}…`, "utf-8") > room) {
        cut = Math.floor(cut * 0.8);
      }
      line = `${line.slice(0, cut)}…`;
      bytes = Buffer.byteLength(line, "utf-8");
      cutOne = true;
      lines.push(line);
      used += bytes + 1;
      break;
    }
    lines.push(line);
    used += bytes + 1;
  }

  const tail =
    lines.length < g.context.length
      ? `\n…（共 ${g.context.length} 条约定，已显示 ${lines.length} 条` +
        `${cutOne ? "，其中一条过长已截断" : ""}，完整内容见 ${g.path}）`
      : "";

  emitContext("SessionStart", `[guardrails] 本项目约定（${g.path}）:\n${lines.join("\n")}${tail}`);
} catch (err) {
  emitFailOpen(err); // fail-open：读配置出错绝不阻塞会话；遥测里留一笔
}
