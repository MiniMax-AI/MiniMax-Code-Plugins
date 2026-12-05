// SessionStart 钩子 —— 把项目级蒸馏记忆注入上下文，并提示怎样新增事实。
//
// 注入三样东西：
//  1. <memoryDir>/MEMORY.md —— 蒸馏后的长期记忆（截断到 MAX_CHARS），有内容才发
//  2. 一句待蒸馏提示 —— 仅当收件箱里有候选时
//  3. 一句「怎样新增事实」的提示 —— 每次都发。候选由 agent 在收尾时自己写
//     （memory-add 技能），不写这一句，agent 不知道有这条通道，事实就永远进不来
//
// 外加**每次都发**的插件根那一行 —— 两个技能都要靠它定位本插件的 CLI。
// 旧版把它放在 `if (parts.length === 0) emitPass();` 之后，于是「本项目还没有记忆」
// 时插件根永远发不出去，技能找不到 CLI。这行不能省。
//
// 这里是「记忆闭环」里唯一真正让记忆**生效**的一步：钩子是外部往上下文里塞内容的
// 唯一入口（技能是按需调用的工具，开场不会自动加载）。
//
// 整段包在 try/catch 里：任何意外抛错（如收件箱目录在读的当口被 clear-inbox 删掉）都退化为
// 放行（空输出 + exit 0）。没有这层时进程以 exit 1 结束，当次注入整体丢失。
// 兜底走 emitFailOpen 而不是 emitPass：遥测里记成 fail_open 并带错误摘要，
// 否则它与「真放行」分不出来。
//
// 移植自 zcode-plugin 的同名文件（MIT）；语义照搬，见上游提交 b74ab1d。

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readStdinAsync, field, emitContext, emitPass, emitFailOpen } from "../lib/io.mjs";
import { resolveProject } from "../lib/project.mjs";
import { listInbox } from "../lib/store.mjs";

// 注入越多越占上下文预算，默认 4000 字符。
const MAX_CHARS = Number(process.env.MEMORY_LOOP_MAX_CHARS) || 4000;

const ADD_HINT =
  "[memory-loop] 本轮若得到值得长期保留的事实（可复用的口径 / 非显然的坑及根因 / 外部系统与环境事实 / 用户偏好），" +
  "收尾时用 memory-add 技能写入候选；进度、数字、一次性过程不记。";

try {
  const payload = await readStdinAsync();

  if (field(payload, "hook_event_name", "hookEventName") !== "SessionStart") emitPass();

  const cwd = field(payload, "cwd") || process.cwd();
  const ctx = resolveProject(cwd); // 抛错由外层兜底
  // home 不是项目 —— 放弃，否则等于把全局目录当项目写。
  if (ctx.isHome) emitPass();

  const memFile = join(ctx.memoryDir, "MEMORY.md");
  const parts = [];

  if (existsSync(memFile)) {
    let mem = "";
    try {
      mem = readFileSync(memFile, "utf-8").trim();
    } catch {
      mem = "";
    }
    if (mem) {
      if (mem.length > MAX_CHARS) {
        // 尽量截在行边界上，别把最后一条事实切成半句
        const cut = mem.lastIndexOf("\n", MAX_CHARS);
        mem = `${mem.slice(0, cut > MAX_CHARS * 0.8 ? cut : MAX_CHARS)}\n…（已截断，完整内容见 ${memFile}）`;
      }
      parts.push(`[memory-loop] 本项目长期记忆（${memFile}）:\n${mem}`);
    }
  }

  // 只有「有还没蒸馏的候选」时才提示，避免每次开会话都唠叨。
  const pending = listInbox(ctx).length;
  if (pending > 0) {
    parts.push(
      `[memory-loop] 收件箱有 ${pending} 条待蒸馏的事实候选（${join(ctx.memoryDir, "inbox")}）。` +
        `需要时用 memory-loop 技能蒸馏进 MEMORY.md —— 不做也不影响当前任务。`,
    );
  }

  // 插件根路径随注入一起给出。
  //
  // 为什么：两个技能都要调用本插件的 CLI（status / add / pending / clear-inbox），
  // 而 CLI 的位置随安装路径而变 —— 插件可能装在任何数据目录里。把绝对路径写死在
  // SKILL.md 里既不可移植，也会把本机路径泄露进仓库。钩子进程拿得到 PLUGIN_ROOT，
  // 在这里告诉模型一次即可。**无条件发**：本项目还没有记忆时技能照样要用。
  const pluginRoot = process.env.PLUGIN_ROOT || process.env.MINIMAX_PLUGIN_ROOT || "";
  parts.push(
    pluginRoot
      ? `[memory-loop] 插件根（技能据此调用 CLI）：${pluginRoot}`
      : "[memory-loop] 插件根未提供（PLUGIN_ROOT / MINIMAX_PLUGIN_ROOT 为空）—— 技能无法定位 CLI，请如实报告",
  );

  parts.push(ADD_HINT);
  emitContext("SessionStart", parts.join("\n\n"));
} catch (err) {
  emitFailOpen(err); // fail-open：记忆注入失败绝不阻塞会话；遥测里留一笔
}
