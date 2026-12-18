// quota-guard hook script (MiniMax Plugin, synchronous command handler)
// Events: SessionStart / UserPromptSubmit (plain-text stdout -> model context),
//         PreToolUse (exit 2 + stderr -> deny tool call).
// Data source: `mmx quota show --region <region> --output json` (Token Plan usage).
// Failure policy: fail open. Never block when the quota state is unknown.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const TTL_MS = 60_000;

function readStdin() {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return null;
  }
}

function cachePath() {
  const dir = process.env.PLUGIN_DATA;
  return dir ? join(dir, "quota-cache.json") : null;
}

function fetchQuota() {
  const mmx = process.env.QUOTA_GUARD_MMX || "mmx";
  const region = process.env.QUOTA_GUARD_REGION || "cn";
  try {
    const out = execFileSync(
      mmx,
      ["quota", "show", "--region", region, "--output", "json"],
      {
        encoding: "utf8",
        timeout: 6000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      },
    );
    const parsed = JSON.parse(out);
    const list = Array.isArray(parsed && parsed.model_remains)
      ? parsed.model_remains
      : [];
    const entry =
      list.find((x) => x && x.model_name === "general") || list[0] || null;
    if (!entry) return null;
    return {
      intervalPct:
        typeof entry.current_interval_remaining_percent === "number"
          ? entry.current_interval_remaining_percent
          : null,
      weeklyPct:
        typeof entry.current_weekly_remaining_percent === "number"
          ? entry.current_weekly_remaining_percent
          : null,
      endTime: entry.end_time || null,
      weeklyEndTime: entry.weekly_end_time || null,
      boostPermille: entry.weekly_boost_permille || null,
    };
  } catch {
    return null;
  }
}

function getQuota() {
  const cp = cachePath();
  if (cp && existsSync(cp)) {
    try {
      const cached = JSON.parse(readFileSync(cp, "utf8"));
      if (
        cached &&
        typeof cached.fetchedAt === "number" &&
        Date.now() - cached.fetchedAt < TTL_MS &&
        cached.data
      ) {
        return cached.data;
      }
    } catch {
      // ignore broken cache
    }
  }
  const data = fetchQuota();
  if (data && cp) {
    try {
      mkdirSync(dirname(cp), { recursive: true });
      writeFileSync(cp, JSON.stringify({ fetchedAt: Date.now(), data }));
    } catch {
      // cache is best-effort
    }
  }
  return data;
}

function fmtTime(ms) {
  if (!ms) return "未知";
  try {
    return new Date(ms).toLocaleString("zh-CN", { hour12: false });
  } catch {
    return String(ms);
  }
}

function statusLine(q) {
  const boost =
    q.boostPermille && q.boostPermille > 1000
      ? ` | 周加成: ${q.boostPermille / 1000}x`
      : "";
  return (
    `时段额度(general): ${q.intervalPct}% | 周额度: ${q.weeklyPct}%` +
    ` | 本窗口刷新: ${fmtTime(q.endTime)} | 周刷新: ${fmtTime(q.weeklyEndTime)}` +
    boost
  );
}

function wakeAtMs(q) {
  return (q.endTime || 0) + 30_000;
}

function pauseInstructions(q) {
  const weeklyOut = q.weeklyPct !== null && q.weeklyPct <= 0;
  if (weeklyOut) {
    return (
      `[quota-guard] 时段与周额度均已用完（周刷新: ${fmtTime(q.weeklyEndTime)}）。立即收尾：\n` +
      `1. 不要创建定时唤醒。\n` +
      `2. 告知用户额度已全部耗尽与周刷新时刻，结束回合等待用户。`
    );
  }
  return (
    `[quota-guard] 时段窗口额度已用完（周额度剩余 ${q.weeklyPct}%）。立即暂停工作：\n` +
    `1. 不要再执行任何工作工具（bash/write/edit/task/网络工具已被拦截），也不要尝试绕过。\n` +
    `2. 用 skill 工具加载 cron-manage，再通过 mcp_invoke 调 cron_create 创建一次性定时任务：` +
    `at = ${wakeAtMs(q)}（即窗口刷新时刻 ${fmtTime(q.endTime)} 后 30 秒），session.mode=sessionId 绑定本会话；` +
    `prompt 写明“继续上次因额度暂停的工作”，并完整包含当前任务进度摘要、已完成项、下一步具体动作。\n` +
    `3. 结束回合，告知用户：额度已用完，将于 ${fmtTime(q.endTime)} 自动继续。`
  );
}

function contextText(q) {
  if (!q || q.intervalPct === null) {
    return "quota-guard: 额度查询失败，本次不注入额度状态（fail-open，不拦截）。\n";
  }
  const exhausted = q.intervalPct <= 0;
  let text = `<quota-guard>\n${statusLine(q)}\n`;
  if (exhausted) {
    text += `${pauseInstructions(q)}\n`;
  } else {
    text += `额度充足时正常工作；时段余额紧张时优先收尾当前步骤，大任务尽量安排在窗口刷新后开始。\n`;
  }
  text += `</quota-guard>\n`;
  return text;
}

const input = readStdin() || {};
const event = input.hook_event_name || "";
const q = getQuota();

if (event === "PreToolUse") {
  if (q && q.intervalPct !== null && q.intervalPct <= 0) {
    process.stderr.write(pauseInstructions(q) + "\n");
    process.exit(2);
  }
  process.exit(0);
}

if (event === "SessionStart" || event === "UserPromptSubmit") {
  process.stdout.write(contextText(q));
  process.exit(0);
}

process.exit(0);
