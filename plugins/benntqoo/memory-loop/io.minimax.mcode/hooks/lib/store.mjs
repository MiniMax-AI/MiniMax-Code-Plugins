// 事实候选收件箱的读写。全部同步 IO —— 技能调用的 CLI 退出前必须已经写完。
//
// 形态：一条事实一个文件，放在 <memoryDir>/inbox/<内容指纹>.json。
//
// 为什么不是追加式 jsonl：收件箱要随仓库在多台设备之间同步（私人仓入库）。两台设备
// 各自往同一个文件尾追加，合并时必冲突；各写各的文件永不冲突。
// 文件名 = 类型 + 事实正文的指纹：同一条事实写两次落在同一个文件上，天然去重
// （重复写入不覆盖已有记录，只补它缺的来源 —— 见 addFact）。
//
// 移植自 zcode-plugin 的同名文件（MIT）；语义照搬，见上游提交 b74ab1d。

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 事实类型。 */
export const FACT_TYPES = ["convention", "pitfall", "fact", "preference", "pointer"];
export const FACT_MAX_CHARS = 600;
export const EVIDENCE_MAX_CHARS = 300;
export const FILE_MAX_CHARS = 200;

const INBOX_DIR = "inbox";

/** 内容指纹：只取类型与事实正文，首尾空白不计。 */
export function factId(type, fact) {
  return createHash("sha256").update(`${type}\u0000${String(fact).trim()}`).digest("hex").slice(0, 16);
}

/** 校验并规整一条事实。成功返回 { record }，否则 { error }（绝不抛错）。 */
export function normalizeFact({ type, fact, evidence, files } = {}) {
  if (!FACT_TYPES.includes(type)) {
    return { error: `未知类型「${type}」—— 只认 ${FACT_TYPES.join(" / ")}` };
  }
  const text = typeof fact === "string" ? fact.split(/\r?\n/).map((l) => l.trim()).join("\n").trim() : "";
  if (!text) return { error: "事实正文为空" };
  if (text.length > FACT_MAX_CHARS) {
    return { error: `事实正文 ${text.length} 字符，超过上限 ${FACT_MAX_CHARS} —— 收成一句话，细节留给来源说明` };
  }
  const record = { type, fact: text };
  if (typeof evidence === "string" && evidence.trim()) {
    if (evidence.trim().length > EVIDENCE_MAX_CHARS) {
      return { error: `来源说明超过上限 ${EVIDENCE_MAX_CHARS} 字符` };
    }
    record.evidence = evidence.trim();
  }
  if (Array.isArray(files)) {
    const list = [...new Set(files
      .filter((f) => typeof f === "string" && f.trim())
      .map((f) => f.trim().replace(/\\/g, "/"))
      .filter((f) => f.length <= FILE_MAX_CHARS))];
    if (list.length) record.files = list;
  }
  return { record };
}

export function inboxDir(ctx) {
  return join(ctx.memoryDir, INBOX_DIR);
}

/** 收件箱里的有效候选及其文件名（按写入时间排序）。坏文件、非 .json 一律跳过。 */
function readInbox(ctx) {
  const dir = inboxDir(ctx);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".json")) continue;
    try {
      const v = JSON.parse(readFileSync(join(dir, name), "utf-8"));
      if (v && typeof v === "object" && typeof v.fact === "string" && v.fact) out.push({ name, record: v });
    } catch {
      // 坏文件跳过
    }
  }
  return out.sort((a, b) => String(a.record.ts).localeCompare(String(b.record.ts)));
}

/** 待蒸馏的候选（按写入时间排序）。 */
export function listInbox(ctx) {
  return readInbox(ctx).map((e) => e.record);
}

/** 读一个候选文件；不存在、坏文件、形状不对 → null。 */
function readRecord(file) {
  if (!existsSync(file)) return null;
  try {
    const v = JSON.parse(readFileSync(file, "utf-8"));
    return v && typeof v === "object" && typeof v.fact === "string" && v.fact ? v : null;
  } catch {
    return null;
  }
}

/**
 * 写入一条候选。同指纹已存在时不覆盖：保留先写的那份（原时间戳），
 * 只把它缺的来源说明 / 文件补上 —— 去重不能以丢信息为代价。
 * 先写临时文件再改名 —— 原子落盘，不会留下半截文件被当成候选读到。
 */
export function addFact(ctx, input) {
  const n = normalizeFact(input);
  if (n.error) return { error: n.error };
  const id = factId(n.record.type, n.record.fact);
  const dir = inboxDir(ctx);
  const file = join(dir, `${id}.json`);
  try {
    mkdirSync(dir, { recursive: true });
    const existing = readRecord(file);
    let record = { id, ts: new Date().toISOString(), ...n.record };
    if (existing) {
      record = { ...existing };
      if (!record.evidence && n.record.evidence) record.evidence = n.record.evidence;
      if (!record.files && n.record.files) record.files = n.record.files;
      if (JSON.stringify(record) === JSON.stringify(existing)) {
        return { added: false, id, duplicate: true, pending: listInbox(ctx).length }; // 没有新信息，不写
      }
    }
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`, "utf-8");
    renameSync(tmp, file);
    return { added: true, id, duplicate: !!existing, pending: listInbox(ctx).length };
  } catch (e) {
    return { error: `写入收件箱失败：${String(e?.message ?? e)}` };
  }
}

/**
 * 清空收件箱（蒸馏完成后调用）。只清有效候选；坏文件与其它文件原样留着，
 * 所以目录清不空时也不删目录。返回清掉的条数。
 */
export function clearInbox(ctx) {
  const dir = inboxDir(ctx);
  if (!existsSync(dir)) return { cleared: 0, pending: 0 };
  let cleared = 0;
  for (const { name } of readInbox(ctx)) {
    try {
      rmSync(join(dir, name));
      cleared += 1;
    } catch {
      // 单个删不掉不影响其余；留到下次
    }
  }
  try {
    rmdirSync(dir); // 只能删空目录；抛错说明里面还有别的文件，留着
  } catch {
    // 目录非空：保留
  }
  return { cleared, pending: listInbox(ctx).length };
}
