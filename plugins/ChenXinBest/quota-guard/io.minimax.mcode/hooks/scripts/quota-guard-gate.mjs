#!/usr/bin/env node
// quota-guard-gate: portable PreToolUse gate for mcode plugin hooks.
// Denies heavy work tools when the Token Plan window quota is exhausted while the
// weekly quota still has balance. Silence on stdout means "no opinion".
//
// Response contract (mcode hook specs): print {"decision":"deny","reason":"..."} to
// deny a tool call; print nothing and exit 0 to let the runtime default (allow) apply.
// Any internal error fails open: the gate never blocks when the quota state is unknown.
//
// Environment:
//   QUOTA_GUARD_REGION  API region for `mmx quota show` (default "cn")
//   QUOTA_GUARD_MMX     path/name of the mmx CLI (default "mmx")
//   PLUGIN_DATA         writable per-plugin state directory (runtime-provided)

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const TTL_MS = 60_000;
const HEAVY_TOOLS = new Set([
  "bash",
  "write",
  "edit",
  "task",
  "web_fetch",
  "web_search",
]);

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
  if (!ms) return "unknown";
  try {
    return new Date(ms).toLocaleString("en-GB", { hour12: false });
  } catch {
    return String(ms);
  }
}

function denyReason(q) {
  const weeklyOut = q.weeklyPct !== null && q.weeklyPct <= 0;
  if (weeklyOut) {
    return (
      `Token Plan window and weekly quotas are both exhausted ` +
      `(weekly refresh: ${fmtTime(q.weeklyEndTime)}). Wrap up: tell the user ` +
      `both quotas are spent, then end the turn; do not schedule an automatic resume.`
    );
  }
  const wakeAtMs = (q.endTime || 0) + 30_000;
  return (
    `Token Plan window quota is exhausted (weekly remaining: ${q.weeklyPct}%). ` +
    `Pause work now: 1) stop heavy work, 2) use the cron-manage skill to create a ` +
    `one-time task at ${wakeAtMs} (window refresh ${fmtTime(q.endTime)}) bound to ` +
    `this conversation, with the full task progress and next steps in the task ` +
    `prompt, 3) end the turn and tell the user work resumes automatically after ` +
    `the refresh.`
  );
}

const input = readStdin() || {};
const toolName =
  input.tool_name ||
  input.toolName ||
  (input.tool_input && input.tool_input.tool_name) ||
  null;
if (toolName && !HEAVY_TOOLS.has(toolName)) {
  process.exit(0);
}
const q = getQuota();
if (q && q.intervalPct !== null && q.intervalPct <= 0) {
  process.stdout.write(JSON.stringify({ decision: "deny", reason: denyReason(q) }));
}
process.exit(0);
