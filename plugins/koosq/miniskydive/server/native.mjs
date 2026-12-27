// macOS native bridge: on-demand compiled Swift helper, app/url launch, TTS, overlay process tracking.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { dataDir, PLUGIN_ROOT } from './paths.mjs';

export const IS_MAC = process.platform === 'darwin';

export const APP_ALIASES = {
  '微信': 'WeChat', wechat: 'WeChat', '浏览器': 'Google Chrome', '谷歌浏览器': 'Google Chrome', chrome: 'Google Chrome',
  'google chrome': 'Google Chrome', safari: 'Safari', 'safari浏览器': 'Safari', '访达': 'Finder', finder: 'Finder',
  '终端': 'Terminal', terminal: 'Terminal', '备忘录': 'Notes', notes: 'Notes', '系统设置': 'System Settings',
  '设置': 'System Settings', settings: 'System Settings', 'system settings': 'System Settings',
  'system preferences': 'System Settings', '计算器': 'Calculator', calculator: 'Calculator', '日历': 'Calendar',
  calendar: 'Calendar', '邮件': 'Mail', mail: 'Mail', '音乐': 'Music', '网易云音乐': 'NeteaseMusic', '飞书': 'Lark',
  lark: 'Lark', feishu: 'Lark', '钉钉': 'DingTalk', vscode: 'Visual Studio Code', 'vs code': 'Visual Studio Code',
  code: 'Visual Studio Code', '预览': 'Preview', preview: 'Preview', '活动监视器': 'Activity Monitor',
  '信息': 'Messages', messages: 'Messages', wps: 'wpsoffice', 'wps office': 'wpsoffice', wpsoffice: 'wpsoffice',
  powerpoint: 'wpsoffice', ppt: 'wpsoffice', '无边记': 'Freeform', freeform: 'Freeform', '画板': 'Freeform', '白板': 'Freeform',
};

let _helperPath = null;
let _helperError = null;

function findSwiftc() {
  for (const c of ['/usr/bin/swiftc', '/opt/homebrew/bin/swiftc', '/usr/local/bin/swiftc']) {
    try { if (fs.statSync(c).isFile()) return c; } catch { /* ignore */ }
  }
  try {
    const r = spawnSync('xcrun', ['-f', 'swiftc'], { encoding: 'utf8', timeout: 8000 });
    const p = (r.stdout || '').trim();
    if (r.status === 0 && p && fs.existsSync(p)) return p;
  } catch { /* ignore */ }
  return null;
}

export function ensureHelper() {
  if (!IS_MAC) return { ok: false, error: 'macos_only', message: '当前版本的系统操作后端只支持 macOS 主机。' };
  if (_helperPath) return { ok: true, path: _helperPath };
  if (_helperError) return { ok: false, error: 'helper_unavailable', message: _helperError };
  try {
    const src = path.join(PLUGIN_ROOT, 'server', 'helper.swift');
    const hash = crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex').slice(0, 10);
    const binDir = path.join(dataDir(), 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const target = path.join(binDir, 'skydive-helper-' + hash);
    if (fs.existsSync(target)) { _helperPath = target; return { ok: true, path: target }; }
    const swiftc = findSwiftc();
    if (!swiftc) {
      _helperError = '未找到 swiftc（需要 Xcode Command Line Tools，可运行 xcode-select --install）。';
      return { ok: false, error: 'swiftc_not_found', message: _helperError };
    }
    const tmp = target + '.tmp-' + process.pid;
    const r = spawnSync(swiftc, ['-O', src, '-o', tmp], { encoding: 'utf8', timeout: 240000 });
    if (r.status !== 0 || !fs.existsSync(tmp)) {
      _helperError = 'Swift 助手编译失败: ' + String((r.stderr || '') + (r.stdout || '')).slice(-600);
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      return { ok: false, error: 'helper_compile_failed', message: _helperError };
    }
    fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, target);
    for (const f of fs.readdirSync(binDir)) {
      if (f.startsWith('skydive-helper-') && f !== 'skydive-helper-' + hash) { try { fs.unlinkSync(path.join(binDir, f)); } catch { /* ignore */ } }
    }
    _helperPath = target;
    return { ok: true, path: target };
  } catch (e) {
    _helperError = 'Swift 助手准备失败: ' + (e && e.message ? e.message : String(e));
    return { ok: false, error: 'helper_setup_failed', message: _helperError };
  }
}

export function helperReady() {
  return ensureHelper();
}

export function callHelper(args, opts = {}) {
  const h = ensureHelper();
  if (!h.ok) return { ok: false, error: h.error, message: h.message };
  const r = spawnSync(h.path, args, {
    encoding: 'utf8',
    input: opts.input !== undefined ? JSON.stringify(opts.input) : undefined,
    timeout: opts.timeoutMs || 30000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) return { ok: false, error: 'helper_spawn_failed', message: String(r.error.message || r.error) };
  const out = (r.stdout || '').trim();
  if (!out) return { ok: false, error: 'helper_empty_output', message: String(r.stderr || '').slice(-400) };
  try {
    const lastLine = out.split(/\r?\n/).filter(Boolean).pop();
    return JSON.parse(lastLine);
  } catch (e) {
    return { ok: false, error: 'helper_bad_json', message: out.slice(0, 400) };
  }
}

export function getInfo() {
  const info = callHelper(['info'], { timeoutMs: 15000 });
  if (!info.ok) return info;
  return info;
}

export function listWindows() {
  return callHelper(['windows'], { timeoutMs: 15000 });
}

export function frontmostContext() {
  const w = listWindows();
  if (!w.ok) return { app: '', window: '' };
  const wins = Array.isArray(w.windows) ? w.windows : [];
  const top = wins[0];
  const front = w.frontmost && w.frontmost.app ? w.frontmost.app : '';
  if (top) return { app: top.app || front, window: top.title || '' };
  return { app: front, window: '' };
}

export function resizeImage(inPath, outPath, maxEdge, quality) {
  return callHelper(['resize', inPath, outPath, String(maxEdge), String(quality)], { timeoutMs: 30000 });
}

export function diffImages(a, b, gw = 64, gh = 36) {
  return callHelper(['diff', a, b, String(gw), String(gh)], { timeoutMs: 30000 });
}

export function ocrImage(imagePath) {
  return callHelper(['ocr', imagePath], { timeoutMs: 120000 });
}

export function runInput(actions) {
  return callHelper(['input'], { input: { actions }, timeoutMs: 60000 });
}

// ---------- Overlay HUD processes ----------
function pidFile() { return path.join(dataDir(), 'overlay-pids.json'); }
export function pidAlive(pid) {
  if (!pid || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
function readPids() {
  try {
    const arr = JSON.parse(fs.readFileSync(pidFile(), 'utf8'));
    return Array.isArray(arr) ? arr.filter((p) => typeof p === 'number') : [];
  } catch { return []; }
}
function writePids(list) {
  try { fs.writeFileSync(pidFile(), JSON.stringify(list)); } catch { /* ignore */ }
}
export function spawnOverlay(spec) {
  const h = ensureHelper();
  if (!h.ok) return { ok: false, error: h.message || h.error };
  try {
    const child = spawn(h.path, ['overlay'], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', () => {});
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(spec));
    child.unref();
    const pids = readPids().filter(pidAlive);
    pids.push(child.pid);
    writePids(pids);
    return { ok: true, pid: child.pid };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}
export function clearOverlays() {
  let killed = 0;
  for (const pid of readPids()) {
    if (pidAlive(pid)) { try { process.kill(pid, 'SIGTERM'); killed++; } catch { /* ignore */ } }
  }
  writePids([]);
  return killed;
}

// ---------- App / URL / TTS ----------
export function resolveAppName(rawName) {
  const cleaned = String(rawName || '').trim().replace(/^["']+|["']+$/g, '');
  if (!cleaned) return '';
  return APP_ALIASES[cleaned.toLowerCase()] || APP_ALIASES[cleaned] || cleaned;
}

function findAppBundle(name) {
  const dirs = ['/Applications', '/System/Applications', '/System/Applications/Utilities', path.join(process.env.HOME || '', 'Applications')];
  const want = (name.endsWith('.app') ? name.slice(0, -4) : name).toLowerCase();
  for (const dir of dirs) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        const stem = entry.replace(/\.app$/i, '').toLowerCase();
        if (stem === want) return path.join(dir, entry);
      }
    } catch { /* ignore */ }
  }
  return null;
}

export function openApp(rawName) {
  if (!IS_MAC) throw new Error('open_app 目前只支持 macOS。');
  const resolved = resolveAppName(rawName);
  if (!resolved) throw new Error('open_app 需要应用名称。');
  const cleaned = String(rawName).trim().replace(/^["']+|["']+$/g, '');
  const candidates = cleaned && cleaned !== resolved ? [resolved, cleaned] : [resolved];
  let lastErr = '';
  for (const name of candidates) {
    const r = spawnSync('open', ['-a', name], { encoding: 'utf8', timeout: 8000 });
    if (r.status === 0) {
      try { spawnSync('osascript', ['-e', 'tell application "' + name.replace(/"/g, '\\"') + '" to activate'], { timeout: 3000, stdio: 'ignore' }); } catch { /* ignore */ }
      return name;
    }
    lastErr = String(r.stderr || r.error || '').trim();
  }
  const bundle = findAppBundle(resolved) || findAppBundle(cleaned);
  if (bundle) {
    const r2 = spawnSync('open', [bundle], { encoding: 'utf8', timeout: 8000 });
    if (r2.status === 0) return path.basename(bundle);
    lastErr = String(r2.stderr || '').trim();
  }
  throw new Error('打开应用失败 ' + JSON.stringify(rawName) + ': ' + (lastErr || 'not found'));
}

export function openUrl(rawUrl) {
  if (!IS_MAC) throw new Error('open_url 目前只支持 macOS。');
  let url = String(rawUrl || '').trim().replace(/^["']+|["']+$/g, '');
  if (!url) throw new Error('open_url 需要 URL。');
  if (!url.includes('://')) url = 'https://' + url;
  const r = spawnSync('open', [url], { encoding: 'utf8', timeout: 8000 });
  if (r.status !== 0) throw new Error('打开 URL 失败: ' + String(r.stderr || '').slice(0, 200));
  return url;
}

export function speak(text, opts = {}) {
  if (!IS_MAC) throw new Error('voice_speak 目前只支持 macOS 的 say 命令。');
  const args = [];
  if (opts.rate) args.push('-r', String(Math.max(80, Math.min(400, Number(opts.rate) || 180))));
  if (opts.voice) args.push('-v', String(opts.voice));
  args.push(String(text));
  if (opts.wait) {
    const r = spawnSync('say', args, { timeout: Math.max(15000, String(text).length * 400) });
    if (r.status !== 0) throw new Error('say 失败: ' + String(r.stderr || '').slice(0, 200));
  } else {
    const child = spawn('say', args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  }
}
