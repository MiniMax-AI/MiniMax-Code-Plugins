// bili.mjs — 零依赖 B 站网页接口封装（Node 18+，用全局 fetch）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function throttle() { await sleep(350 + Math.random() * 500); }

export function dataDir() {
  return process.env.BILI_SCROLL_DATA || path.join(os.homedir(), ".minimax", "bili-scroll");
}

export function findCredentialFile() {
  const candidates = [
    process.env.BILI_CREDENTIAL_PATH,
    path.join(dataDir(), "bili_credential.json"),
  ].filter(Boolean);
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return null;
}

function readCredential() {
  const file = findCredentialFile();
  if (!file) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const pick = (k) => raw[k] ?? raw[k.toUpperCase()] ?? raw[k.toLowerCase()] ?? "";
    const cred = { sessdata: String(pick("sessdata") || ""), bili_jct: String(pick("bili_jct") || ""), buvid3: String(pick("buvid3") || ""), dedeuserid: String(pick("dedeuserid") || "") };
    return (cred.sessdata && cred.bili_jct) ? { ...cred, file } : null;
  } catch { return null; }
}

let _session = null;
async function rawJson(url, { cookie = "", headers = {}, method = "GET", body } = {}) {
  const h = { "User-Agent": UA, "Referer": "https://www.bilibili.com/", "Accept": "application/json, text/plain, */*", "Accept-Language": "zh-CN,zh;q=0.9", ...headers };
  if (cookie) h["Cookie"] = cookie;
  const res = await fetch(url, { method, headers: h, body });
  const text = await res.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error("B站返回非 JSON (" + res.status + "): " + text.slice(0, 200)); }
  return j;
}

// 会话：优先已保存的登录凭证；凭证过期/缺失时自动匿名访问（部分接口仍可用）
export async function getSession() {
  if (_session) return _session;
  const cred = readCredential();
  if (cred) {
    const cookie = "SESSDATA=" + cred.sessdata + "; bili_jct=" + cred.bili_jct + "; buvid3=" + cred.buvid3 + "; DedeUserID=" + cred.dedeuserid;
    try {
      const nav = await rawJson("https://api.bilibili.com/x/web-interface/nav", { cookie });
      if (nav.code === 0 && nav.data?.isLogin) {
        _session = { mode: "login", cookie, csrf: cred.bili_jct, uname: nav.data.uname || "", mid: nav.data.mid || 0, file: cred.file, note: "已登录" };
        return _session;
      }
    } catch { /* 忽略，走匿名 */ }
  }
  // 匿名：取一个临时 buvid
  let cookie = "";
  try {
    const spi = await rawJson("https://api.bilibili.com/x/frontend/finger/spi");
    if (spi.code === 0 && spi.data?.b_3) cookie = "buvid3=" + spi.data.b_3 + (spi.data.b_4 ? "; buvid4=" + spi.data.b_4 : "");
  } catch { /* 无 cookie 也行 */ }
  _session = { mode: "anon", cookie, csrf: "", uname: "", mid: 0, file: cred?.file || "", note: "未登录（匿名访问，可搜索/读信息/读评论；部分字幕等需要登录——可调用 bili_login 扫码登录）" };
  return _session;
}

async function apiGet(url) {
  const s = await getSession();
  const j = await rawJson(url, { cookie: s.cookie });
  if (j.code !== 0 && j.code !== undefined) {
    const msg = "B站接口错误 code=" + j.code + " " + (j.message || j.msg || "");
    const err = new Error(msg); err.code = j.code; throw err;
  }
  return j.data;
}

// ---- WBI 签名（搜索接口需要） ----
const MIXIN_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
let _wbi = null; let _wbiAt = 0;
export async function getWbiKeys() {
  if (_wbi && Date.now() - _wbiAt < 6 * 3600 * 1000) return _wbi;
  const data = await apiGet("https://api.bilibili.com/x/web-interface/nav");
  const img = (data.wbi_img?.img_url || "").split("/").pop().split(".")[0];
  const sub = (data.wbi_img?.sub_url || "").split("/").pop().split(".")[0];
  if (!img || !sub) throw new Error("拿不到 WBI keys");
  _wbi = { imgKey: img, subKey: sub }; _wbiAt = Date.now();
  return _wbi;
}
async function signedQuery(params) {
  const { imgKey, subKey } = await getWbiKeys();
  const mixin = MIXIN_TAB.map((i) => (imgKey + subKey)[i]).join("").slice(0, 32);
  const p = { ...params, wts: Math.floor(Date.now() / 1000) };
  const query = Object.keys(p).sort().map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(String(p[k]).replace(/[!'()*]/g, ""))).join("&");
  const w_rid = crypto.createHash("md5").update(query + mixin).digest("hex");
  return query + "&w_rid=" + w_rid;
}

// ---- 业务接口 ----
export async function credentialStatus() {
  const s = await getSession();
  return { mode: s.mode, uname: s.uname, mid: s.mid, file: s.file, note: s.note };
}

export async function searchVideos(keyword, { order = "totalrank", page = 1, pageSize = 20, days = 0 } = {}) {
  await throttle();
  const q = "search_type=video&keyword=" + encodeURIComponent(keyword) + "&order=" + encodeURIComponent(order) + "&page=" + page + "&page_size=" + pageSize;
  const data = await apiGet("https://api.bilibili.com/x/web-interface/search/type?" + q);
  let items = (data.result || []).map((r) => ({
    bvid: r.bvid, title: String(r.title || "").replace(/<[^>]+>/g, ""), author: r.author, mid: r.mid,
    play: r.play, danmaku: r.video_review, like: r.like, favorite: r.favorites, duration: r.duration,
    pubdate: r.pubdate, tag: r.tag, description: String(r.description || "").slice(0, 200),
  }));
  if (days > 0) { const cut = Date.now() / 1000 - days * 86400; items = items.filter((x) => !x.pubdate || x.pubdate >= cut); }
  return { total: data.numResults, pages: data.numPages, items };
}

export async function getVideoInfo(bvid) {
  await throttle();
  const data = await apiGet("https://api.bilibili.com/x/web-interface/view?bvid=" + encodeURIComponent(bvid));
  return {
    bvid: data.bvid, aid: data.aid, cid: data.cid, title: data.title, desc: (data.desc || "").slice(0, 500),
    owner: data.owner?.name, owner_mid: data.owner?.mid, duration: data.duration, pubdate: data.pubdate, tname: data.tname,
    stat: data.stat, pages: (data.pages || []).map((p) => ({ cid: p.cid, page: p.page, part: p.part, duration: p.duration })),
  };
}

export async function getSubtitle(bvid, cid, aid) {
  let lastReason = "";
  let emptyStreak = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt > 0) await sleep(400 + attempt * 300);
    await throttle();
    let data;
    try { data = await apiGet("https://api.bilibili.com/x/player/v2?bvid=" + encodeURIComponent(bvid) + "&cid=" + encodeURIComponent(cid)); }
    catch (e) { lastReason = "player/v2 出错: " + (e && e.message || e); continue; }
    const subs = data.subtitle?.subtitles || [];
    if (!subs.length) {
      lastReason = "该视频没有字幕（UP 主未上传，或未开启 AI 字幕；部分 AI 字幕需要登录态）";
      emptyStreak++;
      if (emptyStreak >= 2) return { available: false, reason: lastReason };
      continue;
    }
    emptyStreak = 0;
    const pick = subs.find((s) => s.lan === "ai-zh") || subs.find((s) => /^zh/.test(s.lan)) || subs[0];
    let url = pick.subtitle_url || "";
    if (url.startsWith("//")) url = "https:" + url;
    if (!url) { lastReason = "字幕地址为空（可能是 B 站限流/临时故障，重试中）"; continue; }
    // B 站偶尔会把别的视频的 AI 字幕地址塞回来：用路径前缀（aid+cid）校验是不是这条视频的，不对就重试
    const tail = url.split("?")[0].split("/").pop() || "";
    if (aid && !tail.startsWith(String(aid) + String(cid))) { lastReason = "字幕地址不属于该视频（第 " + (attempt + 1) + " 次）"; continue; }
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, "Referer": "https://www.bilibili.com/" } });
      const j = await res.json();
      const body = (j.body || []).map((x) => ({ from: x.from, to: x.to, content: x.content }));
      if (!body.length) { lastReason = "字幕内容为空"; continue; }
      return { available: true, kind: pick.lan_doc || pick.lan || "", items: body, text: body.map((x) => x.content).join("\n") };
    } catch (e) { lastReason = "拉取字幕失败: " + (e && e.message || e); continue; }
  }
  return { available: false, reason: lastReason || "拿不到这条视频的字幕（重试后仍失败）" };
}

export async function getComments(aid, { page = 1, pageSize = 20, sort = "hot" } = {}) {
  await throttle();
  const sortType = sort === "time" ? 0 : 1;
  const data = await apiGet("https://api.bilibili.com/x/v2/reply?type=1&oid=" + aid + "&sort=" + sortType + "&ps=" + pageSize + "&pn=" + page);
  const fmt = (r) => ({ rpid: r.rpid, user: r.member?.uname, mid: r.member?.mid, message: r.content?.message, like: r.like, ctime: r.ctime, rcount: r.rcount });
  return { total: data.page?.count ?? 0, replies: (data.replies || []).map(fmt), hots: (data.hots || []).map(fmt) };
}

export async function getCommentReplies(aid, root, { page = 1, pageSize = 20 } = {}) {
  await throttle();
  const data = await apiGet("https://api.bilibili.com/x/v2/reply/reply?type=1&oid=" + aid + "&root=" + root + "&ps=" + pageSize + "&pn=" + page);
  const fmt = (r) => ({ rpid: r.rpid, parent: r.parent, root: r.root, user: r.member?.uname, mid: r.member?.mid, message: r.content?.message, like: r.like, ctime: r.ctime });
  const rootMsg = data.root ? { user: data.root.member?.uname, message: data.root.content?.message, like: data.root.like, rcount: data.root.rcount } : null;
  const replies = (data.replies || []).map(fmt);
  const total = data.page?.count ?? data.page?.total ?? data.page?.size ?? replies.length;
  return { total, root: rootMsg, replies };
}

export async function fetchBinary(url) {
  const u = url.startsWith("//") ? "https:" + url : url;
  const res = await fetch(u, { headers: { "User-Agent": UA, "Referer": "https://www.bilibili.com/" } });
  if (!res.ok) throw new Error("下载失败 HTTP " + res.status);
  return Buffer.from(await res.arrayBuffer());
}

export async function getVideoShot(bvid, cid) {
  await throttle();
  return await apiGet("https://api.bilibili.com/x/player/videoshot?bvid=" + encodeURIComponent(bvid) + "&cid=" + encodeURIComponent(cid) + "&index=1");
}

export async function getDashAudio(bvid, cid) {
  await throttle();
  const data = await apiGet("https://api.bilibili.com/x/player/playurl?bvid=" + encodeURIComponent(bvid) + "&cid=" + encodeURIComponent(cid) + "&fnval=16&fnver=0&fourk=0");
  const audios = (data.dash && data.dash.audio) || [];
  if (!audios.length) return null;
  const best = [...audios].sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0))[0];
  return { url: best.baseUrl || best.base_url, bandwidth: best.bandwidth || 0, codecs: best.codecs || "", count: audios.length };
}

// ---- 登录（B 站 App 扫码，passport 二维码接口）----
export function resetSession() { _session = null; }

export async function qrLoginGenerate() {
  const j = await rawJson("https://passport.bilibili.com/x/passport-login/web/qrcode/generate", { headers: { Referer: "https://www.bilibili.com/" } });
  if (j.code !== 0) throw new Error("生成登录二维码失败 code=" + j.code + " " + (j.message || ""));
  return { url: j.data.url, qrcode_key: j.data.qrcode_key };
}

export async function qrLoginPoll(qrcodeKey) {
  const res = await fetch("https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=" + encodeURIComponent(qrcodeKey) + "&source=main-fe-header", { headers: { "User-Agent": UA, "Referer": "https://www.bilibili.com/" } });
  const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { throw new Error("poll 返回非 JSON: " + text.slice(0, 120)); }
  if (j.code !== 0) return { state: "error", message: j.message || ("code " + j.code) };
  const d = j.data || {};
  if (d.code === 0) {
    const out = { session: "", biliJct: "", dedeUserId: "" };
    let paramNames = "";
    try {
      const u = new URL(d.url);
      paramNames = [...u.searchParams.keys()].join(",");
      const get = (name) => { for (const [k, v] of u.searchParams) if (k.toLowerCase() === name.toLowerCase()) return v || ""; return ""; };
      out.session = get("SESSDATA"); out.biliJct = get("bili_jct"); out.dedeUserId = get("DedeUserID");
    } catch {}
    if (!out.session) {
      for (const c of (setCookies || [])) {
        const m = c.match(/SESSDATA=([^;]+)/i); if (m && !out.session) { try { out.session = decodeURIComponent(m[1]); } catch { out.session = m[1]; } }
        const m2 = c.match(/bili_jct=([^;]+)/i); if (m2 && !out.biliJct) out.biliJct = m2[1];
        const m3 = c.match(/DedeUserID=([^;]+)/i); if (m3 && !out.dedeUserId) out.dedeUserId = m3[1];
      }
    }
    return { state: "success", cookies: { sessdata: out.session, bili_jct: out.biliJct, dedeuserid: out.dedeUserId, refresh_token: d.refresh_token || "" }, debug: { urlParamNames: paramNames, setCookieCount: (setCookies || []).length, urlLen: d.url ? String(d.url).length : 0 } };
  }
  if (d.code === 86101) return { state: "waiting", message: "未扫码" };
  if (d.code === 86090) return { state: "scanned", message: "已扫码，请在手机上确认登录" };
  if (d.code === 86038) return { state: "expired", message: "二维码已失效，请重新生成" };
  return { state: "unknown", code: d.code, message: d.message || "" };
}

export async function saveLoginCredential(c) {
  if (!c || !c.sessdata || !c.bili_jct) throw new Error("登录结果缺少 SESSDATA / bili_jct");
  // 有些接口期望 SESSDATA 原样、有些要 URL 编码：用 nav 接口试一下哪个能登录，存能用的那个
  let sess = c.sessdata;
  try {
    const nav1 = await rawJson("https://api.bilibili.com/x/web-interface/nav", { cookie: "SESSDATA=" + sess + "; bili_jct=" + c.bili_jct + "; DedeUserID=" + (c.dedeuserid || "") });
    if (!(nav1.code === 0 && nav1.data && nav1.data.isLogin)) {
      const enc = encodeURIComponent(sess);
      const nav2 = await rawJson("https://api.bilibili.com/x/web-interface/nav", { cookie: "SESSDATA=" + enc + "; bili_jct=" + c.bili_jct + "; DedeUserID=" + (c.dedeuserid || "") });
      if (nav2.code === 0 && nav2.data && nav2.data.isLogin) { sess = enc; nav1.data = nav2.data; }
    }
  } catch {}
  let buvid3 = c.buvid3 || "";
  if (!buvid3) { try { const spi = await rawJson("https://api.bilibili.com/x/frontend/finger/spi"); buvid3 = (spi.code === 0 && spi.data && spi.data.b_3) || ""; } catch {} }
  const file = process.env.BILI_CREDENTIAL_PATH || path.join(dataDir(), "bili_credential.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ sessdata: sess, bili_jct: c.bili_jct, buvid3, dedeuserid: c.dedeuserid || "" }, null, 2), "utf8");
  return file;
}
