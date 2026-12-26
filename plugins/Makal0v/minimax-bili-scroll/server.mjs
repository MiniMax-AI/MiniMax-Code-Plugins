#!/usr/bin/env node
// server.mjs — bili-scroll MCP stdio server（B站查看：搜索/视频信息/字幕/评论/楼中楼/抽帧/Whisper转写）
import readline from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import * as bili from "./bili.mjs";

const execFileP = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VERSION = "0.6.2";
const ALLOW = (process.env.BILI_MCP_TOOLS || "").split(",").map((s) => s.trim()).filter(Boolean);
const log = (...a) => { try { console.error("[bili-scroll]", ...a); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DATA_DIR = process.env.BILI_SCROLL_DATA || path.join(os.homedir(), ".minimax", "bili-scroll");
const TMP_DIR = path.join(DATA_DIR, "tmp");
const JOBS_DIR = path.join(TMP_DIR, "jobs");
const FRAMES_DIR = path.join(DATA_DIR, "frames");
const HOME = os.homedir();
function findFirst(list) { for (const p of list) { if (!p) continue; try { if (fs.existsSync(p)) return p; } catch {} } return ""; }
const VENV_PY = () => findFirst([
  path.join(DATA_DIR, "venv", "Scripts", "python.exe"),
  path.join(DATA_DIR, "venv", "bin", "python"),
]);
const ASR_PY = () => process.env.BILI_ASR_PYTHON || VENV_PY();
const ASR_SCRIPT = () => process.env.BILI_ASR_SCRIPT || path.join(__dirname, "scripts", "transcribe.py");
const WHISPER_MODEL = () => process.env.BILI_WHISPER_MODEL || path.join(DATA_DIR, "models", "faster-whisper-small");
const IMG_PY = () => process.env.BILI_IMG_PYTHON || VENV_PY();
// 抽帧默认关闭：config.json 的 "frames": true 或环境变量 BILI_ENABLE_FRAMES=1 才启用
function framesEnabled() {
  const v = String(process.env.BILI_ENABLE_FRAMES || "").toLowerCase();
  if (v === "1" || v === "true" || v === "yes") return true;
  try { const cfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "config.json"), "utf8")); return cfg.frames === true || cfg.enableFrames === true; } catch { return false; }
}

const TOOLS = [
  {
    name: "bili_status",
    description: "查看当前 B 站登录状态（已登录/匿名访问）和凭证文件位置。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "bili_login",
    description: "生成 B 站登录二维码（PNG）。把返回的二维码图片给用户，用 B 站 App 扫码并在手机上确认；再用 bili_login_status 查询结果。成功后凭证保存到数据目录的 bili_credential.json，部分字幕（AI 字幕）等需要登录态的能力即可用。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "bili_login_status",
    description: "查询 bili_login 的扫码状态：waiting（未扫码）/ scanned（已扫码待确认）/ expired（已失效）/ success（成功并已保存凭证）。qrcode_key 可省略，默认用最近一次 bili_login 的。",
    inputSchema: { type: "object", properties: { qrcode_key: { type: "string", description: "可选：bili_login 返回的 qrcode_key" } }, additionalProperties: false },
  },
  {
    name: "bili_search_videos",
    description: "按关键词搜索 B 站视频，返回 BV 号、标题、UP 主、播放量、发布时间、时长等。当用户要搜索/查找某话题的视频或内容时，除了默认搜索，也可以用本工具搜索哔哩哔哩（B 站）的视频。",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "搜索关键词" },
        order: { type: "string", enum: ["totalrank", "click", "pubdate", "dm", "stow"], description: "排序：totalrank 综合（默认）/ click 播放 / pubdate 最新发布 / dm 弹幕 / stow 收藏" },
        page: { type: "integer", minimum: 1, default: 1 },
        page_size: { type: "integer", minimum: 1, maximum: 50, default: 20 },
        days: { type: "integer", minimum: 0, default: 0, description: "只保留最近 N 天发布的（0=不限）" },
      },
      required: ["keyword"],
      additionalProperties: false,
    },
  },
  {
    name: "bili_video_info",
    description: "读取单个视频的信息：标题、UP 主、简介、播放/点赞/投币/收藏/评论数、时长、发布时间、分P。",
    inputSchema: { type: "object", properties: { bvid: { type: "string", description: "BV 号，例如 BV1qokazkEsM" } }, required: ["bvid"], additionalProperties: false },
  },
  {
    name: "bili_video_subtitle",
    description: "读取视频字幕原文（纯文本）。没有字幕时返回 available=false 与原因——此时优先提示用户可登录后重试（未登录时会自动附上登录二维码；bili_login → bili_login_status）；仍无字幕再用 bili_video_transcript 转写音频；只有视频没有音频流（无声视频）才考虑 bili_video_frames（默认未启用）。",
    inputSchema: { type: "object", properties: { bvid: { type: "string" }, cid: { type: "integer", description: "可选，分 P 的 cid" } }, required: ["bvid"], additionalProperties: false },
  },
  {
    name: "bili_video_comments",
    description: "读取视频的一级评论（分页，每页最多 50 条），可按热度或时间排序；返回每条评论的 rpid 与回复数。",
    inputSchema: {
      type: "object",
      properties: {
        bvid: { type: "string" },
        page: { type: "integer", minimum: 1, default: 1 },
        page_size: { type: "integer", minimum: 1, maximum: 50, default: 20 },
        sort: { type: "string", enum: ["hot", "time"], default: "hot" },
      },
      required: ["bvid"],
      additionalProperties: false,
    },
  },
  {
    name: "bili_comment_replies",
    description: "读取某条一级评论下的楼中楼回复（分页，每页最多 50 条）。root 传一级评论的 rpid（bili_video_comments 的返回里有）；按 parent 关系输出缩进树。",
    inputSchema: {
      type: "object",
      properties: {
        bvid: { type: "string" },
        root: { type: "integer", description: "一级评论的 rpid（整数）" },
        page: { type: "integer", minimum: 1, default: 1 },
        page_size: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
      required: ["bvid", "root"],
      additionalProperties: false,
    },
  },
  {
    name: "bili_video_frames",
    description: "看视频画面（兜底）：从 B 站自带故事板裁 1-6 帧（默认 3 帧），返回 JPEG 图片（MCP image）和本地路径。主要用于没有音频流（无声）的视频，或需要确认画面内容时；有音频的视频请优先用 bili_video_transcript 转写。需要当前模型支持图片输入。多P 只覆盖第 1P。",
    inputSchema: {
      type: "object",
      properties: {
        bvid: { type: "string" },
        num: { type: "integer", minimum: 1, maximum: 6, default: 3, description: "取几帧（默认 3，最多 6）" },
        at: { type: "array", items: { type: "number" }, description: "可选：指定时间点（秒）列表；传了就忽略 num，取最接近的那一帧" },
      },
      required: ["bvid"],
      additionalProperties: false,
    },
  },
  {
    name: "bili_video_transcript",
    description: "用本地 Whisper 把视频音频转成文字（走 B 站 DASH 音频流直下，不依赖 yt-dlp；慢，CPU small 模型）。没有字幕时的首选方案；结果按 BV 号缓存在本地，重复调用不会重跑。最多等 25 秒：跑完直接返回文字，没跑完返回 job_id，稍后用 bili_video_transcript_result(job_id) 取。若视频没有音频流会提示改用 bili_video_frames。",
    inputSchema: { type: "object", properties: { bvid: { type: "string" } }, required: ["bvid"], additionalProperties: false },
  },
  {
    name: "bili_video_transcript_start",
    description: "启动一条 Whisper 转写任务并立即返回 job_id（不等待）。之后用 bili_video_transcript_result(job_id) 取结果。",
    inputSchema: { type: "object", properties: { bvid: { type: "string" } }, required: ["bvid"], additionalProperties: false },
  },
  {
    name: "bili_video_transcript_result",
    description: "取 Whisper 转写任务的结果（state: running / done / error）。job_id 来自 bili_video_transcript 或 bili_video_transcript_start。",
    inputSchema: { type: "object", properties: { job_id: { type: "string" } }, required: ["job_id"], additionalProperties: false },
  },
];

const active = TOOLS.filter((t) => (!ALLOW.length || ALLOW.includes(t.name)) && (t.name !== "bili_video_frames" || framesEnabled()));

const fmtDate = (ts) => (ts ? new Date(ts * 1000).toISOString().slice(0, 10) : "");
const fmtDuration = (d) => { if (typeof d === "number") { const m = Math.floor(d / 60), s = d % 60; return m + ":" + String(s).padStart(2, "0"); } return String(d || ""); };
const fmtCount = (n) => { n = Number(n) || 0; return n >= 10000 ? (n / 10000).toFixed(1) + "w" : String(n); };

// ---------- Whisper 转写（插件自带 venv + transcribe.py：detached 子进程 + 落盘缓存 + job 取结果） ----------
const _transcribeJobs = new Map();
function _pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e && e.code === "EPERM"; } }
function _jobNote(jobId, bv) { try { fs.mkdirSync(JOBS_DIR, { recursive: true }); fs.writeFileSync(path.join(JOBS_DIR, jobId + ".json"), JSON.stringify({ bvid: bv, started: Date.now() }), "utf8"); } catch {} }
function _jobBvid(jobId) { try { return String(JSON.parse(fs.readFileSync(path.join(JOBS_DIR, jobId + ".json"), "utf8")).bvid || ""); } catch { return ""; } }
function _transcribePaths(bv) {
  const py = ASR_PY(); if (!py) return [null, "找不到插件自己的 Python 环境（~/.minimax/bili-scroll/venv）。可用环境变量 BILI_ASR_PYTHON 指定。", null];
  const script = ASR_SCRIPT(); if (!script || !fs.existsSync(script)) return [null, "找不到转写脚本 scripts/transcribe.py", null];
  fs.mkdirSync(TMP_DIR, { recursive: true });
  return [py, script, path.join(TMP_DIR, bv + ".txt")];
}
function _transcribeRead(out) {
  try {
    if (!fs.existsSync(out)) return "转写没产出文件 —— 按「读不到」处理";
    const text = fs.readFileSync(out, "utf8").trim();
    if (!text) return "（空）—— 这条没有语音";
    if (text.length <= 40 && /字幕by/i.test(text)) return "（只有署名「" + text.slice(0, 40) + "」）—— 当没有语音处理";
    return text.slice(0, 12000);
  } catch (e) { return "读转写结果失败:" + e.message; }
}
function _cleanupTranscribe(bv) {
  for (const f of [bv + ".running", bv + ".audio.m4s"]) { try { fs.unlinkSync(path.join(TMP_DIR, f)); } catch {} }
}
async function _ensureAudioFile(bv) {
  const audioPath = path.join(TMP_DIR, bv + ".audio.m4s");
  try { if (fs.existsSync(audioPath) && fs.statSync(audioPath).size > 1000) return { path: audioPath }; } catch {}
  const info = await bili.getVideoInfo(bv);
  const a = await bili.getDashAudio(bv, info.cid);
  if (!a || !a.url) return { noaudio: true };
  const buf = await bili.fetchBinary(a.url);
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(audioPath, buf);
  return { path: audioPath };
}
async function _transcribeStart(bv, waitMs) {
  const [py, script, out] = _transcribePaths(bv);
  if (!py) return { kind: "text", text: String(script) };
  if (fs.existsSync(out)) { _cleanupTranscribe(bv); return { kind: "text", text: _transcribeRead(out) }; }
  const runningPath = path.join(TMP_DIR, bv + ".running");
  if (fs.existsSync(runningPath)) {
    const pid = parseInt((fs.readFileSync(runningPath, "utf8") || "0").trim(), 10);
    if (pid && _pidAlive(pid)) return { kind: "text", text: "这条视频已经在转写了（pid " + pid + "）。稍后调用 bili_video_transcript_result 取结果。" };
    try { fs.unlinkSync(runningPath); } catch {}
  }
  const jobId = "tj" + Date.now().toString(36) + "-" + bv.slice(-4);
  _jobNote(jobId, bv);
  _transcribeJobs.set(jobId, { state: "running", text: "", bvid: bv, started: Date.now() });
  // 直走 DASH 音频流（替代 yt-dlp，避免 416）
  let audio;
  try { audio = await _ensureAudioFile(bv); }
  catch (e) { const msg = "下载音频流失败: " + (e && e.message || e); _transcribeJobs.set(jobId, { state: "error", text: msg, bvid: bv }); return { kind: "text", text: msg }; }
  if (audio.noaudio) { const msg = "该视频没有音频流（无声视频）—— 改用 bili_video_frames 看画面。"; _transcribeJobs.set(jobId, { state: "error", text: msg, bvid: bv }); return { kind: "text", text: msg }; }
  const logPath = path.join(TMP_DIR, bv + ".log");
  let fd;
  try { fd = fs.openSync(logPath, "a"); } catch { fd = "ignore"; }
  let child;
  try {
    child = spawn(py, [script, audio.path, "-o", out, "--model", WHISPER_MODEL()], { windowsHide: true, stdio: ["ignore", fd, fd], env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" } }); // 不 detached：detached 会新建控制台窗口（弹黑框），windowsHide 在 detached 下不生效
    child.unref();
  } catch (e) {
    _transcribeJobs.set(jobId, { state: "error", text: "转写启动失败: " + e.message, bvid: bv });
    return { kind: "text", text: "转写启动失败: " + e.message };
  }
  try { fs.writeFileSync(runningPath, String(child.pid), "utf8"); } catch {}
  const deadline = Date.now() + (waitMs || 0);
  while (Date.now() < deadline) {
    if (fs.existsSync(out)) { const t = _transcribeRead(out); _transcribeJobs.set(jobId, { state: "done", text: t, bvid: bv }); _cleanupTranscribe(bv); return { kind: "text", text: t }; }
    await sleep(400);
  }
  if (fs.existsSync(out)) { const t = _transcribeRead(out); _cleanupTranscribe(bv); return { kind: "text", text: t }; }
  return { kind: "job", jobId };
}
function _transcribeResult(jobId) {
  const jid = String(jobId || "").trim();
  const job = _transcribeJobs.get(jid);
  const bv = (job && job.bvid) || _jobBvid(jid);
  if (!bv) return "没有这个 job_id（内存和磁盘都找不到）: " + jid;
  const out = path.join(TMP_DIR, bv + ".txt");
  if (fs.existsSync(out)) { _cleanupTranscribe(bv); return "state: done\n" + _transcribeRead(out); }
  const runningPath = path.join(TMP_DIR, bv + ".running");
  if (fs.existsSync(runningPath)) {
    const pid = parseInt((fs.readFileSync(runningPath, "utf8") || "0").trim(), 10);
    if (pid && _pidAlive(pid)) return "state: running\n（还在转写，稍后再用 bili_video_transcript_result 查）";
  }
  let tail = "";
  try { tail = fs.readFileSync(path.join(TMP_DIR, bv + ".log"), "utf8").slice(-400); } catch {}
  return "state: error 或已退出（没有产出文件）。日志末尾: " + tail;
}

// ---------- 故事板裁帧 ----------
function _parseIndex(index, covered) {
  const raws = [];
  (index || []).forEach((item, i) => { const ts = item && typeof item === "object" ? item.timestamp : item; const v = Number(ts); if (Number.isFinite(v)) raws.push([v, i]); });
  if (!raws.length) return [];
  const biggest = Math.max(...raws.map((x) => x[0]));
  const looksMs = covered > 0 && biggest > covered * 1.5;
  const scale = looksMs ? 1000 : 1;
  return raws.map(([v, i]) => ({ sec: v / scale, tile: i }));
}
async function _entriesFromPvdata(url, covered) {
  try {
    const buf = await bili.fetchBinary(url);
    if (!buf || buf.length % 2) return [];
    const count = buf.length / 2; if (count > 20000) return [];
    const arr = []; for (let i = 0; i < count; i++) arr.push({ sec: buf.readUInt16BE(i * 2), tile: i });
    return arr;
  } catch { return []; }
}

// 抽帧/故事板缓存的本地清理：按 TTL 清过期文件（默认 60 分钟，可用 BILI_FRAME_TTL_MIN 改）
function _cleanupOldFrames() {
  const ttlMin = Number(process.env.BILI_FRAME_TTL_MIN) > 0 ? Number(process.env.BILI_FRAME_TTL_MIN) : 60;
  const ttlMs = ttlMin * 60 * 1000; const now = Date.now();
  const sweepDir = (dir) => {
    try {
      if (!fs.existsSync(dir)) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        try {
          if (e.isDirectory()) { sweepDir(p); try { if (fs.readdirSync(p).length === 0) fs.rmdirSync(p); } catch {} }
          else if (now - fs.statSync(p).mtimeMs > ttlMs) { try { fs.unlinkSync(p); } catch {} }
        } catch {}
      }
    } catch {}
  };
  sweepDir(FRAMES_DIR);
  sweepDir(path.join(TMP_DIR, "frames"));
}

let _lastQrKey = "";
async function _makeLoginQr() {
  const imgPy = IMG_PY();
  if (!imgPy) throw new Error("找不到插件 venv 的 Python（先运行 scripts/setup-env.ps1）");
  const q = await bili.qrLoginGenerate();
  _lastQrKey = q.qrcode_key;
  const loginDir = path.join(DATA_DIR, "login");
  fs.mkdirSync(loginDir, { recursive: true });
  try { for (const f of fs.readdirSync(loginDir)) { if (f.startsWith("qr_")) { try { fs.unlinkSync(path.join(loginDir, f)); } catch {} } } } catch {}
  const outPath = path.join(loginDir, "qr_" + Date.now() + ".png");
  await execFileP(imgPy, [path.join(__dirname, "scripts", "qr_png.py"), q.url, outPath], { timeout: 30000, windowsHide: true });
  const raw = fs.readFileSync(outPath);
  return { qrcode_key: q.qrcode_key, url: q.url, png_path: outPath, buf: raw };
}
function _loginQrContent(q, hintText) {
  return [
    { type: "text", text: JSON.stringify({ qrcode_key: q.qrcode_key, url: q.url, png_path: q.png_path, hint: hintText }, null, 2) },
    { type: "image", data: q.buf.toString("base64"), mimeType: "image/png" },
  ];
}
const HANDLERS = {
  async bili_login() {
    try {
      const q = await _makeLoginQr();
      return _loginQrContent(q, "把 png_path 作为图片附件贴到回复里（聊天界面不会自动显示 MCP 返回的图片），用 B 站 App 扫码并在手机上确认登录；然后调用 bili_login_status（可省略 qrcode_key）查询。二维码几分钟内有效。");
    } catch (e) { return "生成登录二维码失败: " + (e && e.message || e); }
  },
  async bili_login_status(a) {
    const key = a.qrcode_key || _lastQrKey;
    if (!key) return "没有 qrcode_key：请先调用 bili_login 生成二维码。";
    const r = await bili.qrLoginPoll(key);
    if (r.state === "success") {
      if (!r.cookies || !r.cookies.sessdata) return "登录返回成功但没解析出 SESSDATA。" + (r.debug ? "（debug: " + JSON.stringify(r.debug) + "）" : "");
      const saved = await bili.saveLoginCredential(r.cookies);
      bili.resetSession();
      return "登录成功。凭证已保存到本机数据目录（账号信息只存在凭证文件里，不在输出中显示）；现在可以重试 bili_video_subtitle 等需要登录态的功能。";
    }
    if (r.state === "waiting") return "state: waiting（还未扫码）——请用户用 B 站 App 扫 bili_login 给出的二维码。";
    if (r.state === "scanned") return "state: scanned（已扫码，等用户在手机上确认登录）。";
    if (r.state === "expired") return "state: expired（二维码已失效）——重新调用 bili_login 生成新的。";
    return "state: " + r.state + " " + (r.message || "") + " " + (r.code ?? "");
  },
  async bili_status() {
    const s = await bili.credentialStatus();
    return "登录模式: " + s.mode + "\n凭证文件: " + (s.file ? s.file : "无") + "\n说明: " + s.note;
  },
  async bili_search_videos(a) {
    const r = await bili.searchVideos(a.keyword, { order: a.order || "totalrank", page: a.page || 1, pageSize: a.page_size || 20, days: a.days || 0 });
    if (!r.items.length) return "没有搜到视频。total=" + r.total;
    const lines = r.items.map((x, i) => (i + 1) + ". " + x.bvid + " | " + x.title + " | UP " + x.author + " | 播放 " + fmtCount(x.play) + " | " + fmtDate(x.pubdate) + " | " + x.duration + "\n   " + (x.description || "").replace(/\n/g, " ").slice(0, 80));
    return "搜索「" + a.keyword + "」共 " + r.total + " 条，第 " + (a.page || 1) + " 页 " + r.items.length + " 条：\n" + lines.join("\n");
  },
  async bili_video_info(a) {
    const i = await bili.getVideoInfo(a.bvid);
    const st = i.stat || {};
    return [
      "标题: " + i.title, "BV号: " + i.bvid + "  aid: " + i.aid + "  cid: " + i.cid,
      "UP主: " + i.owner + " (mid " + i.owner_mid + ")", "发布时间: " + new Date(i.pubdate * 1000).toLocaleString("zh-CN", { hour12: false }) + "  时长: " + fmtDuration(i.duration),
      "分区: " + i.tname,
      "播放 " + fmtCount(st.view) + " | 点赞 " + fmtCount(st.like) + " | 投币 " + fmtCount(st.coin) + " | 收藏 " + fmtCount(st.favorite) + " | 分享 " + fmtCount(st.share) + " | 评论 " + fmtCount(st.reply) + " | 弹幕 " + fmtCount(st.danmaku),
      "简介: " + (i.desc || "（无）").replace(/\n/g, " ").slice(0, 300),
      i.pages.length > 1 ? "分P: " + i.pages.map((p) => p.page + ":" + p.part + "(cid " + p.cid + ")").join(" / ") : "",
    ].filter(Boolean).join("\n");
  },
  async bili_video_subtitle(a) {
    const info = await bili.getVideoInfo(a.bvid);
    const cid = a.cid || info.cid;
    const s = await bili.getSubtitle(a.bvid, cid, info.aid);
        if (!s.available) {
      const sess = await bili.getSession();
      if (sess.mode !== "login") {
        try {
          const q = await _makeLoginQr();
          return [
            { type: "text", text: "无字幕: " + s.reason + "\n当前未登录：已自动生成登录二维码（下面图片 / png_path）。请让用户用 B 站 App 扫码并在手机上确认，然后调用 bili_login_status 确认登录，再重新调用 bili_video_subtitle 重试（部分字幕尤其 AI 字幕需要登录态）。\n如果登录后仍无字幕：用 bili_video_transcript 转写音频；无声视频再考虑 bili_video_frames（默认未启用，先征得用户同意后按 README「启用抽帧」开启）。\n" + JSON.stringify({ qrcode_key: q.qrcode_key, png_path: q.png_path, hint: "把 png_path 作为图片附件贴到回复里给用户扫码（聊天界面不会自动显示 MCP 返回的图片）；扫码确认后用 bili_login_status 确认，再重试 bili_video_subtitle" }) },
            { type: "image", data: q.buf.toString("base64"), mimeType: "image/png" },
          ];
        } catch (e) { /* 二维码生成失败则退回文字提示 */ }
      }
      return "无字幕: " + s.reason + "\n可以登录后重试（调用 bili_login 生成二维码，bili_login_status 确认后重试 bili_video_subtitle；部分字幕尤其 AI 字幕需要登录态）。\n仍无字幕：用 bili_video_transcript 转写音频；无声视频再考虑 bili_video_frames（默认未启用，先征得用户同意）。";
    }
    return "字幕（" + (s.kind || "未知语言") + "，共 " + s.items.length + " 条）:\n" + s.text;
  },
  async bili_video_comments(a) {
    const i = await bili.getVideoInfo(a.bvid);
    const c = await bili.getComments(i.aid, { page: a.page || 1, pageSize: a.page_size || 20, sort: a.sort || "hot" });
    const lines = [];
    if (c.hots.length) lines.push("【置顶/热评】", ...c.hots.map((x) => "- " + x.user + "（赞 " + fmtCount(x.like) + "）: " + String(x.message || "").replace(/\n/g, " ").slice(0, 200)));
    lines.push("【评论 共 " + c.total + " 条，第 " + (a.page || 1) + " 页】（回复数>0 的可传其 rpid 给 bili_comment_replies 看楼中楼）", ...c.replies.map((x) => "- " + x.user + "（rpid " + x.rpid + "，赞 " + fmtCount(x.like) + "，回 " + (x.rcount || 0) + "）: " + String(x.message || "").replace(/\n/g, " ").slice(0, 200)));
    return lines.join("\n");
  },
  async bili_comment_replies(a) {
    const i = await bili.getVideoInfo(a.bvid);
    const r = await bili.getCommentReplies(i.aid, a.root, { page: a.page || 1, pageSize: a.page_size || 20 });
    const nodes = new Map();
    for (const x of r.replies) nodes.set(String(x.rpid), { ...x, children: [] });
    const orphan = [];
    for (const n of nodes.values()) { const p = String(n.parent); if (nodes.has(p)) nodes.get(p).children.push(n); else orphan.push(n); }
    const rootLine = r.root ? "【根评论 rpid " + a.root + "】" + r.root.user + "（赞 " + fmtCount(r.root.like) + "，回 " + (r.root.rcount ?? "") + "）: " + String(r.root.message || "").replace(/\n/g, " ").slice(0, 200) : "【根评论 rpid " + a.root + "】";
    const out = [rootLine, "【楼中楼 共 " + r.total + " 条，第 " + (a.page || 1) + " 页；缩进表示回复关系，parent 是它直接回复的那条评论的 rpid】"];
    const walk = (n, depth) => {
      const pUser = nodes.get(String(n.parent))?.user;
      const tag = pUser ? "→ 回复 " + pUser : "→ 回复根评论";
      out.push("  ".repeat(depth) + "- " + n.user + "（rpid " + n.rpid + "，parent " + n.parent + " " + tag + "，赞 " + fmtCount(n.like) + "）: " + String(n.message || "").replace(/\n/g, " ").slice(0, 200));
      for (const c of n.children) walk(c, depth + 1);
    };
    for (const n of orphan) walk(n, 0);
    return out.join("\n");
  },
  async bili_video_transcript(a) {
    const r = await _transcribeStart(a.bvid, 25000);
    if (r.kind === "text") return r.text;
    return "转写还没跑完（超过 25 秒），已排进后台：job_id=" + r.jobId + "\n先干别的，稍后用 bili_video_transcript_result(job_id=\"" + r.jobId + "\") 取结果（结果会缓存在本地，之后的调用直接返回）。";
  },
  async bili_video_transcript_start(a) {
    const r = await _transcribeStart(a.bvid, 0);
    if (r.kind === "text") return r.text;
    return "job_id=" + r.jobId + "\n用 bili_video_transcript_result(job_id=\"" + r.jobId + "\") 取结果。";
  },
  async bili_video_transcript_result(a) {
    return _transcribeResult(a.job_id);
  },
  async bili_video_frames(a) {
    _cleanupOldFrames();
    const info = await bili.getVideoInfo(a.bvid);
    try { const d0 = path.join(FRAMES_DIR, info.bvid); if (fs.existsSync(d0)) for (const f of fs.readdirSync(d0)) { try { fs.unlinkSync(path.join(d0, f)); } catch {} } } catch {}
    const cid = info.cid;
    const pages = info.pages || [];
    const covered0 = (pages.length > 1 && pages[0] && pages[0].duration) ? Number(pages[0].duration) : Number(info.duration || 0);
    let snap = {}; let entries = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      try { snap = await bili.getVideoShot(a.bvid, cid) || {}; } catch { snap = {}; }
      entries = _parseIndex(snap.index, covered0);
      if (!entries.length && snap.pvdata) entries = await _entriesFromPvdata(snap.pvdata, covered0);
      if (entries.length && (snap.image || []).length) break;
      if (attempt === 0) await sleep(1000);
    }
    const sheets = snap.image || [];
    if (!entries.length || !sheets.length) return "取不到画面快照（故事板接口没给数据）";
    let covered = covered0;
    const storyMax = Math.max(...entries.map((e) => e.sec));
    if (storyMax > 0) covered = Math.min(covered0 || storyMax, storyMax);
    let targets;
    if (Array.isArray(a.at) && a.at.length) targets = a.at.slice(0, 6).map((t) => Math.min(Math.max(0, Number(t) || 0), Math.max(0, covered - 0.1)));
    else { const n = Math.max(1, Math.min(Number(a.num) || 3, 6)); targets = []; for (let i = 0; i < n; i++) targets.push(covered * (i + 1) / (n + 1)); }
    const tw = Number(snap.img_x_size) || 480;
    const th = Number(snap.img_y_size) || 270;
    const cols = Number(snap.img_x_len) || 10;
    const rows = Number(snap.img_y_len) || 10;
    const cap = Math.max(1, cols * rows);
    const imgPy = IMG_PY();
    if (!imgPy) return "需要带 Pillow 的 Python 来裁帧：可用环境变量 BILI_IMG_PYTHON 指定（默认 ~/.minimax/bili-scroll/venv）";
    fs.mkdirSync(path.join(TMP_DIR, "frames"), { recursive: true });
    const outDir = path.join(FRAMES_DIR, info.bvid);
    fs.mkdirSync(outDir, { recursive: true });
    const content = [];
    const frames = []; const failed = [];
    const sheetCache = new Map();
    for (let i = 0; i < targets.length; i++) {
      const want = targets[i];
      let best = entries[0];
      for (const e of entries) if (Math.abs(e.sec - want) < Math.abs(best.sec - want)) best = e;
      try {
        const sheetNo = Math.floor(best.tile / cap), pos = best.tile % cap;
        if (sheetNo >= sheets.length) throw new Error("拼图 " + sheetNo + " 不存在（共 " + sheets.length + " 张）");
        if (!sheetCache.has(sheetNo)) {
          const buf = await bili.fetchBinary(sheets[sheetNo]);
          const sp = path.join(TMP_DIR, "frames", info.bvid + "-sheet-" + sheetNo + ".jpg");
          fs.writeFileSync(sp, buf); sheetCache.set(sheetNo, sp);
        }
        const outPath = path.join(outDir, "frame-" + (i + 1) + "_" + Math.round(best.sec) + "s.jpg");
        await execFileP(imgPy, [path.join(__dirname, "scripts", "crop_frame.py"), sheetCache.get(sheetNo), String(pos), String(tw), String(th), outPath], { timeout: 30000, windowsHide: true });
        const raw = fs.readFileSync(outPath);
        content.push({ type: "image", data: raw.toString("base64"), mimeType: "image/jpeg" });
        frames.push({ index: i, want_sec: Math.round(want * 10) / 10, got_sec: Math.round(best.sec * 10) / 10, path: outPath, kb: Math.round(raw.length / 1024 * 10) / 10 });
      } catch (e) { failed.push({ index: i, want_sec: Math.round(want * 10) / 10, reason: e.message }); }
    }
    for (const sp of new Set(sheetCache.values())) { try { fs.unlinkSync(sp); } catch {} } // 拼图只用于本次裁帧，用完即删
    if (!content.length) return "一帧都没取到: " + JSON.stringify(failed);
    const meta = { bvid: info.bvid, title: info.title, duration: info.duration, covered_sec: Math.round(covered * 10) / 10, pages: Math.max(1, pages.length), tile: tw + "x" + th, frames, failed, note: "want_sec 是想要的时刻，got_sec 是实际取到的那一帧（故事板固定间隔采样）；多P 只覆盖第 1P；图片同时以 MCP image 和本地 jpg 路径给出" };
    return [{ type: "text", text: JSON.stringify(meta, null, 2) }, ...content];
  },
};

// 服务启动时也清一遍：旧帧（过 TTL）、旧 .running（pid 已死的）、旧 .audio.m4s（没有对应 .txt 结果的）
function _startupCleanup() {
  try { _cleanupOldFrames(); } catch {}
  try {
    if (fs.existsSync(TMP_DIR)) {
      for (const f of fs.readdirSync(TMP_DIR)) {
        const p = path.join(TMP_DIR, f);
        if (f.endsWith(".running")) {
          const bv = f.slice(0, -".running".length);
          let pid = 0; try { pid = parseInt((fs.readFileSync(p, "utf8") || "0").trim(), 10); } catch {}
          if (!(pid && _pidAlive(pid))) { try { fs.unlinkSync(p); } catch {} }
        }
        if (f.endsWith(".audio.m4s")) {
          const bv = f.slice(0, -".audio.m4s".length);
          let busy = false;
          try { const rp = path.join(TMP_DIR, bv + ".running"); if (fs.existsSync(rp)) { const rpid = parseInt((fs.readFileSync(rp, "utf8") || "0").trim(), 10); if (rpid && _pidAlive(rpid)) busy = true; } } catch {}
          if (!busy && !fs.existsSync(path.join(TMP_DIR, bv + ".txt"))) { try { fs.unlinkSync(p); } catch {} }
        }
      }
    }
  } catch {}
}
_startupCleanup();
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
function send(obj) { process.stdout.write(JSON.stringify(obj) + "\n"); }
function reply(id, result) { send({ jsonrpc: "2.0", id, result }); }
function replyErr(id, code, message) { send({ jsonrpc: "2.0", id, error: { code, message } }); }

rl.on("line", async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  try {
    if (method === "initialize") {
      reply(id, { protocolVersion: params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "bili-scroll", version: VERSION }, instructions: "B站查看：当用户要搜索或查找视频、某话题内容时，除了默认搜索，也可以用本插件的 bili_search_videos 按关键词搜索哔哩哔哩（B 站）；选中视频后可读视频信息、字幕、评论，没字幕可用 bili_video_transcript 本地转写。" });
    } else if (method === "notifications/initialized" || id === undefined) {
      return;
    } else if (method === "ping") {
      reply(id, {});
    } else if (method === "tools/list") {
      reply(id, { tools: active });
    } else if (method === "tools/call") {
      const name = params?.name;
      const fn = HANDLERS[name];
      if ((!active.some((t) => t.name === name) || !fn) && name === "bili_video_frames" && !framesEnabled()) {
        reply(id, { content: [{ type: "text", text: "bili_video_frames 默认未启用（需要 Pillow 依赖）。请先征得用户同意下载依赖并启用抽帧，再运行插件 scripts/enable-frames.ps1（或 <数据目录>/venv/Scripts/python.exe -m pip install pillow 并在 <数据目录>/config.json 写 {\"frames\": true}），然后重载 MCP / 开新会话。详见 README「启用抽帧」。" }], isError: true });
        return;
      }
      if (!active.some((t) => t.name === name) || !fn) { reply(id, { content: [{ type: "text", text: "未知工具或未启用: " + name }], isError: true }); return; }
      try {
        const res = await fn(params.arguments || {});
        if (Array.isArray(res)) reply(id, { content: res, isError: false });
        else reply(id, { content: [{ type: "text", text: String(res) }], isError: false });
      } catch (e) {
        reply(id, { content: [{ type: "text", text: "工具 " + name + " 出错: " + (e?.message || e) }], isError: true });
      }
    } else if (id !== undefined) {
      replyErr(id, -32601, "Method not found: " + method);
    }
  } catch (e) {
    log("handler error", e);
    if (id !== undefined) replyErr(id, -32603, String(e?.message || e));
  }
});
