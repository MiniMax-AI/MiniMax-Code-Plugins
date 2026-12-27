// Screen capture pipeline: screencapture -> Swift resize/JPEG -> context -> Computer Memory.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { dataDir } from './paths.mjs';
import { ensureHelper, getInfo, resizeImage, ocrImage, frontmostContext } from './native.mjs';
import { getMemory } from './memstore.mjs';

export function resolveDisplay(info, requested) {
  if (!info || !info.ok || !Array.isArray(info.displays) || !info.displays.length) return null;
  const list = info.displays;
  const req = String(requested == null ? 'auto' : requested).trim().toLowerCase();
  if (!req || req === 'auto') return list.find((d) => d.active) || list.find((d) => d.main) || list[0];
  const asNum = Number(req);
  if (Number.isFinite(asNum)) return list.find((d) => d.slot === asNum || d.id === asNum) || null;
  return null;
}

function latestPath() { return path.join(dataDir(), 'state', 'latest-frame.json'); }
export function writeLatestFrame(frame) {
  try {
    fs.mkdirSync(path.dirname(latestPath()), { recursive: true });
    fs.writeFileSync(latestPath(), JSON.stringify(frame));
  } catch { /* ignore */ }
}
export function readLatestFrame() {
  try { return JSON.parse(fs.readFileSync(latestPath(), 'utf8')); } catch { return null; }
}

export function captureRaw(opts = {}) {
  const h = ensureHelper();
  if (!h.ok) throw new Error(h.message || h.error || 'native helper unavailable');
  const info = getInfo();
  if (!info.ok) throw new Error('无法获取显示器信息: ' + (info.message || info.error || ''));
  const disp = resolveDisplay(info, opts.display);
  if (!disp) throw new Error('找不到显示器 "' + opts.display + '"，可用: ' + info.displays.map((d) => d.slot + ' (' + d.width + 'x' + d.height + ')').join(', '));
  const me = Math.max(480, Math.min(4000, Math.round(Number(opts.maxEdge) || 1470)));
  const jq = Math.max(20, Math.min(95, Math.round(Number(opts.quality) || 65)));
  const tmpDir = path.join(dataDir(), 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const stamp = Date.now() + '-' + process.pid + '-' + Math.random().toString(36).slice(2, 6);
  const png = path.join(tmpDir, 'cap-' + stamp + '.png');
  const jpg = path.join(tmpDir, 'cap-' + stamp + '.jpg');
  const r = spawnSync('screencapture', ['-x', '-D', String(disp.slot), png], { encoding: 'utf8', timeout: 20000 });
  if (r.status !== 0 || !fs.existsSync(png)) {
    throw new Error('screencapture 失败: ' + String(r.stderr || (r.error && r.error.message) || '').slice(0, 300));
  }
  const rz = resizeImage(png, jpg, me, jq);
  if (!rz.ok || !fs.existsSync(jpg)) {
    try { fs.unlinkSync(png); } catch { /* ignore */ }
    throw new Error('截图缩放失败: ' + (rz.message || rz.error || ''));
  }
  const warnings = [];
  if (info.screenRecording === false) warnings.push('macOS 屏幕录制权限未授权：请到 系统设置 → 隐私与安全性 → 屏幕录制 授权 MiniMax Code（截图可能是空白）。');
  if (info.accessibility === false) warnings.push('macOS 辅助功能权限未授权：请到 系统设置 → 隐私与安全性 → 辅助功能 授权 MiniMax Code（键鼠操作会失败）。');
  const mainDisp = info.displays.find((d) => d.main) || disp;
  return {
    pngPath: png, jpgPath: jpg, width: rz.width, height: rz.height,
    display: Object.assign({}, disp, { mainHeight: mainDisp.height }),
    info, warnings,
  };
}

export function cleanupRaw(raw) {
  if (!raw) return;
  for (const p of [raw.pngPath, raw.jpgPath]) {
    try { if (p && fs.existsSync(p)) fs.unlinkSync(p); } catch { /* ignore */ }
  }
}

export function finalizeCapture(raw, opts = {}) {
  const mem = getMemory();
  const buf = opts.buffer || fs.readFileSync(raw.jpgPath);
  const notes = raw.warnings || [];
  let ocrText = '';
  if (opts.ocr) {
    const o = ocrImage(raw.jpgPath);
    if (o.ok) ocrText = o.text || '';
    else notes.push('OCR 失败: ' + (o.message || o.error || 'unknown'));
  }
  const ctx = frontmostContext();
  let savedPath = null;
  if (opts.savePath) {
    try {
      const p = path.resolve(String(opts.savePath).replace(/^~(?=$|[\\/])/, process.env.HOME || '~'));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, buf);
      savedPath = p;
    } catch (e) { notes.push('保存截图失败: ' + (e && e.message ? e.message : String(e))); }
  }
  let ev = null;
  if (opts.record !== false) {
    ev = mem.recordScreenshot({
      buffer: buf, width: raw.width, height: raw.height, display: raw.display,
      app: ctx.app, window: ctx.window, source: opts.source || 'screenshot', note: opts.note || '', ocr: ocrText,
    });
  }
  const latest = {
    seq: ev ? ev.seq : null, width: raw.width, height: raw.height, display: raw.display,
    ts: Date.now(), app: ctx.app, window: ctx.window,
  };
  writeLatestFrame(latest);
  return {
    seq: latest.seq, buffer: buf, width: raw.width, height: raw.height, display: raw.display,
    app: ctx.app, window: ctx.window, ocrText, savedPath, warnings: notes, file: ev ? ev.file : null,
  };
}

export function captureScreen(opts = {}) {
  const raw = captureRaw(opts);
  try {
    return finalizeCapture(raw, opts);
  } finally {
    cleanupRaw(raw);
  }
}
