#!/usr/bin/env node
// MiniSkydive for MiniMax Code — MCP stdio server (zero npm dependencies) + Computer Memory + macOS native bridge.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { PLUGIN_ROOT, VERSION, SERVER_NAME, dataDir, resolveDataDir, pluginConfig } from './paths.mjs';
import { IS_MAC, ensureHelper, getInfo, listWindows, pidAlive, clearOverlays, speak } from './native.mjs';
import { captureScreen } from './capture.mjs';
import { executeCommands } from './actions.mjs';
import { getMemory, fmtLocal, parseRelSeconds } from './memstore.mjs';

const DEFAULT_PROTOCOL = '2024-11-05';
const toolNames = [];

function watcherPidPath() { return path.join(dataDir(), 'watcher.pid'); }
function watcherStatePath() { return path.join(dataDir(), 'watcher-state.json'); }
function readWatcherRuntime() {
  try { return JSON.parse(fs.readFileSync(watcherPidPath(), 'utf8')); } catch { return null; }
}
function readWatcherState() {
  try { return JSON.parse(fs.readFileSync(watcherStatePath(), 'utf8')); } catch { return null; }
}
function watcherStatus() {
  const rt = readWatcherRuntime();
  const alive = !!(rt && pidAlive(rt.pid));
  return { running: alive, pid: alive ? rt.pid : null, runtime: rt, state: readWatcherState() };
}

// ---------- Tool handlers ----------
function okText(text, extra) {
  return Object.assign({ content: [{ type: 'text', text }], isError: false }, extra || {});
}
function errText(text) {
  return { content: [{ type: 'text', text }], isError: true };
}

async function toolStatus() {
  const h = ensureHelper();
  const mem = getMemory().stats();
  const watch = watcherStatus();
  const lines = [];
  lines.push('MiniSkydive plugin v' + VERSION + ' (MCP server: ' + SERVER_NAME + ')');
  lines.push('Host platform: ' + process.platform + (IS_MAC ? ' (macOS native backend)' : ' (system-control backend currently supports macOS only)'));
  lines.push('Data dir: ' + dataDir() + ' | ENV: PLUGIN_DATA=' + (process.env.PLUGIN_DATA ? 'set' : 'unset') + ', SKYDIVE_DATA_DIR=' + (process.env.SKYDIVE_DATA_DIR ? 'set' : 'unset') + ' (resolver -> ' + resolveDataDir() + ')');
  if (!h.ok) {
    lines.push('Native helper: UNAVAILABLE — ' + (h.message || h.error));
  } else {
    lines.push('Native helper: OK (' + h.path + ')');
    const info = getInfo();
    if (!info.ok) {
      lines.push('System info: FAILED — ' + (info.message || info.error || 'unknown'));
    } else {
      lines.push('Permissions: accessibility=' + info.accessibility + ', screen_recording=' + info.screenRecording + (info.accessibility && info.screenRecording ? '' : '  <-- grant missing permissions in System Settings -> Privacy & Security for MiniMax Code / its terminal'));
      lines.push('Displays: ' + (info.displays || []).map((d) => 'slot ' + d.slot + ' ' + d.width + 'x' + d.height + (d.main ? ' main' : '') + (d.active ? ' active' : '')).join('; '));
      lines.push('Cursor: ' + Math.round(info.cursor.x) + ',' + Math.round(info.cursor.y) + ' | Frontmost: ' + ((info.frontmost && info.frontmost.app) || 'unknown'));
      const wins = listWindows();
      if (wins.ok && wins.windows && wins.windows.length) {
        lines.push('Top window: ' + wins.windows[0].app + (wins.windows[0].title ? ' — ' + wins.windows[0].title : '') + ' | on-screen normal windows: ' + wins.windows.length);
      }
    }
  }
  lines.push('Computer Memory: events=' + mem.events + ', screenshots=' + mem.frames + ' (' + Math.round(mem.framesBytes / 1024) + ' KB)' + (mem.lastTs ? ', range ' + fmtLocal(mem.firstTs) + ' .. ' + fmtLocal(mem.lastTs) : '') + ', last_seq=' + mem.lastSeq + ', kinds=' + JSON.stringify(mem.counts));
  if (watch.running) {
    const st = watch.state || {};
    lines.push('Watcher: RUNNING pid=' + watch.pid + ' interval=' + (watch.runtime && watch.runtime.intervalS) + 's ocr=' + (watch.runtime && watch.runtime.ocr) + ' recorded=' + (st.framesRecorded || 0) + ' skipped=' + (st.skipped || 0) + (st.lastCaptureTs ? ' last_capture=' + fmtLocal(st.lastCaptureTs) + (st.lastApp ? ' (' + st.lastApp + ')' : '') : '') + (st.error ? ' last_error=' + st.error : ''));
  } else {
    lines.push('Watcher: stopped');
  }
  const cfg = pluginConfig();
  const asrUrl = process.env.SKYDIVE_ASR_URL || (cfg.asr && cfg.asr.url) || '';
  lines.push('Voice: TTS=' + (IS_MAC ? 'macOS say ready' : 'unavailable') + '; ASR endpoint=' + (asrUrl ? 'configured' : 'not configured (set SKYDIVE_ASR_URL or config.json asr.url)'));
  return okText(lines.join('\n'));
}

function toolScreenshot(args) {
  const maxEdge = Math.max(480, Math.min(4000, Number(args.max_edge) || 1470));
  const quality = Math.max(20, Math.min(95, Number(args.jpeg_quality) || 65));
  const f = captureScreen({
    maxEdge, quality, display: args.display || 'auto', savePath: args.save_path || null,
    record: true, source: 'screenshot', note: args.note || '', ocr: !!args.ocr,
  });
  let header = 'Screenshot seq=' + f.seq + ' resolution=' + f.width + 'x' + f.height + ' px (X in 0..' + f.width + ', Y in 0..' + f.height + '; top-left origin). Display slot=' + f.display.slot + ' logical=' + f.display.width + 'x' + f.display.height + 'pt.';
  if (f.app) header += ' App=' + f.app;
  if (f.window) header += ' Window=' + JSON.stringify(f.window);
  if (f.savedPath) header += '\nSaved screenshot to ' + f.savedPath;
  if (f.ocrText) header += '\nOCR text (' + f.ocrText.length + ' chars):\n' + f.ocrText.slice(0, 2500);
  if (f.warnings && f.warnings.length) header += '\n' + f.warnings.join('\n');
  return {
    content: [
      { type: 'text', text: header },
      { type: 'image', data: f.buffer.toString('base64'), mimeType: 'image/jpeg' },
    ],
    isError: false,
  };
}

async function toolAction(args) {
  if (args.commands == null || (Array.isArray(args.commands) && !args.commands.length) || (typeof args.commands === 'string' && !args.commands.trim())) {
    return errText('Provide non-empty `commands` (a command string, newline-separated block, or array of command lines).');
  }
  const r = await executeCommands({
    commands: args.commands,
    returnScreenshot: args.return_screenshot !== false,
    settleMs: args.settle_ms == null ? 220 : Number(args.settle_ms),
    maxEdge: args.max_edge == null ? 1470 : Number(args.max_edge),
    dryRun: !!args.dry_run,
    display: args.display || 'auto',
  });
  const content = [{ type: 'text', text: r.text }];
  if (r.frame) content.push({ type: 'image', data: r.frame.buffer.toString('base64'), mimeType: 'image/jpeg' });
  return { content, isError: !r.ok };
}

async function toolOpen(args) {
  const app = String(args.app || '').trim();
  const url = String(args.url || '').trim();
  const cmds = [];
  if (app) cmds.push('open_app ' + JSON.stringify(app));
  if (url) cmds.push('open_url ' + JSON.stringify(url));
  if (!cmds.length) return errText('Provide either `app` or `url`.');
  return toolAction({ commands: cmds, return_screenshot: args.return_screenshot !== false, settle_ms: args.settle_ms == null ? 400 : args.settle_ms, max_edge: args.max_edge, display: args.display });
}

async function toolDelegate(args) {
  const base = String(args.brain_url || 'http://127.0.0.1:8790').replace(/\/+$/, '');
  const timeoutMs = Math.max(1000, Math.min(300000, Number(args.timeout_s || 60) * 1000));
  const goal = String(args.goal || '').trim();
  try {
    const resp = await fetch(base + (goal ? '/v1/input/text' : '/health'), goal
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: goal, wait: true }), signal: AbortSignal.timeout(timeoutMs) }
      : { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
    const text = await resp.text();
    let failed = resp.status >= 400;
    try { const j = JSON.parse(text); if (j && j.status === 'error') failed = true; } catch { /* not json */ }
    return { content: [{ type: 'text', text: text.slice(0, 6000) }], isError: failed };
  } catch (e) {
    return errText('无法连接 MiniSkydive 本地守护进程 ' + base + '（' + (e && e.message ? e.message : e) + '）。computer_delegate 仅用于兼容原版 MiniSkydive 桌面端守护进程（/health、/v1/input/text）；未运行守护进程时请直接用 computer_screenshot / computer_action 操作桌面，或委托 miniskydive:slow-thinker 子 Agent 做慢思考校验。');
  }
}

function toolMemoryCapture(args) {
  const f = captureScreen({
    maxEdge: args.max_edge == null ? 1470 : Number(args.max_edge),
    quality: args.jpeg_quality == null ? 65 : Number(args.jpeg_quality),
    display: args.display || 'auto', savePath: args.save_path || null,
    record: true, source: 'capture', note: args.note || '', ocr: args.ocr !== false && IS_MAC,
  });
  const parts = [];
  parts.push('Memory capture seq=' + f.seq + ' ' + f.width + 'x' + f.height + (f.app ? ' app=' + f.app : '') + (f.window ? ' window=' + JSON.stringify(f.window) : '') + (f.file ? ' file=' + f.file : ''));
  if (f.savedPath) parts.push('Saved to ' + f.savedPath);
  if (f.ocrText) parts.push('OCR text (' + f.ocrText.length + ' chars):\n' + f.ocrText.slice(0, 3000));
  else if (args.ocr !== false) parts.push('(OCR 未返回文本)');
  if (f.warnings && f.warnings.length) parts.push(f.warnings.join('\n'));
  const content = [{ type: 'text', text: parts.join('\n') }];
  if (args.return_screenshot) content.push({ type: 'image', data: f.buffer.toString('base64'), mimeType: 'image/jpeg' });
  return { content, isError: false };
}

function toolMemoryRecord(args) {
  const text = String(args.text || '').trim();
  if (!text) return errText('Provide non-empty `text`.');
  const kind = ['note', 'user_goal', 'reflection', 'observation', 'task'].includes(String(args.kind || 'note')) ? String(args.kind || 'note') : 'note';
  let app = args.app, win = args.window;
  if (!app && !win) {
    try {
      const st = getInfo();
      if (st.ok && st.frontmost) app = st.frontmost.app || undefined;
    } catch { /* ignore */ }
  }
  const ev = getMemory().recordNote({ kind, text, tags: args.tags, app, window: win });
  return okText('Recorded [' + kind + '] id=' + ev.id + ' ts=' + fmtLocal(ev.ts));
}

function toolMemoryRecall(args) {
  const mem = getMemory();
  const r = mem.recall({
    window: args.window, start: args.start, end: args.end, last: args.last,
    keyword: args.keyword, kinds: args.kinds,
    maxLines: args.max_lines, maxImages: args.include_images === false ? 0 : args.max_images,
    seqStart: args.seq_start, seqEnd: args.seq_end,
  });
  let text = r.header + '\n' + (r.lines.length ? r.lines.join('\n') : '(No archived events found in this range.)');
  if (r.frames.length) text += '\n[Attached recalled screenshots in chronological order: ' + r.frames.map((f) => 'seq=' + f.seq + '@' + fmtLocal(f.ts).slice(11) + '(' + f.width + 'x' + f.height + ')').join(', ') + ']';
  const content = [{ type: 'text', text }];
  for (const f of r.frames) {
    try {
      const buf = fs.readFileSync(f.path);
      content.push({ type: 'image', data: buf.toString('base64'), mimeType: 'image/jpeg' });
    } catch { /* skip missing frame */ }
  }
  return { content, isError: false };
}

function toolMemoryDigest(args) {
  return okText(getMemory().digest({ minutes: args.minutes == null ? 60 : Number(args.minutes), maxChars: args.max_chars == null ? 2400 : Number(args.max_chars) }));
}

function toolMemoryWatch(args) {
  const action = String(args.action || 'status').toLowerCase();
  if (action === 'status') {
    const st = watcherStatus();
    if (!st.running) return okText('Watcher: stopped.' + (st.state && st.state.error ? ' last_error=' + st.state.error : ''));
    const s = st.state || {};
    return okText('Watcher: RUNNING pid=' + st.pid + ' interval=' + (st.runtime && st.runtime.intervalS) + 's ocr=' + (st.runtime && st.runtime.ocr) + ' threshold=' + (st.runtime && st.runtime.threshold) + '\nrecorded_frames=' + (s.framesRecorded || 0) + ' skipped=' + (s.skipped || 0) + ' last_capture=' + (s.lastCaptureTs ? fmtLocal(s.lastCaptureTs) : 'none') + (s.lastSeq ? ' last_seq=' + s.lastSeq : '') + (s.lastApp ? ' last_app=' + s.lastApp : '') + (s.lastWindow ? ' last_window=' + JSON.stringify(s.lastWindow) : '') + (s.error ? '\nlast_error=' + s.error : ''));
  }
  if (action === 'stop') {
    const rt = readWatcherRuntime();
    if (!rt || !pidAlive(rt.pid)) { try { fs.unlinkSync(watcherPidPath()); } catch { /* ignore */ } return okText('Watcher is not running.'); }
    try { process.kill(rt.pid, 'SIGTERM'); } catch { /* ignore */ }
    try { fs.unlinkSync(watcherPidPath()); } catch { /* ignore */ }
    return okText('Watcher stopped (pid ' + rt.pid + ').');
  }
  if (action === 'start') {
    const cur = watcherStatus();
    if (cur.running) return okText('Watcher is already running (pid ' + cur.pid + '). Use action="status" or "stop".');
    const interval = Math.max(1, Math.min(3600, Number(args.interval_s) || 5));
    const ocr = args.ocr !== false;
    const threshold = Math.max(0.001, Math.min(1, Number(args.threshold) || 0.03));
    const maxEdge = Math.max(480, Math.min(4000, Number(args.max_edge) || 1280));
    const quality = Math.max(20, Math.min(95, Number(args.jpeg_quality) || 60));
    const display = args.display || 'auto';
    const env = Object.assign({}, process.env, {
      SKYDIVE_DATA_DIR: dataDir(), SKYDIVE_WATCH_INTERVAL: String(interval), SKYDIVE_WATCH_OCR: ocr ? '1' : '0',
      SKYDIVE_WATCH_THRESHOLD: String(threshold), SKYDIVE_WATCH_MAX_EDGE: String(maxEdge), SKYDIVE_WATCH_QUALITY: String(quality), SKYDIVE_WATCH_DISPLAY: String(display),
    });
    const child = spawn(process.execPath, [path.join(PLUGIN_ROOT, 'server', 'watcher.mjs')], { detached: true, stdio: 'ignore', env, cwd: PLUGIN_ROOT });
    child.on('error', () => {});
    child.unref();
    try { fs.writeFileSync(watcherPidPath(), JSON.stringify({ pid: child.pid, startedAt: Date.now(), intervalS: interval, ocr, threshold, maxEdge, quality, display })); } catch { /* ignore */ }
    return okText('Watcher started pid=' + child.pid + ' interval=' + interval + 's ocr=' + ocr + ' threshold=' + threshold + ' max_edge=' + maxEdge + '. It records ONLY visually changed frames (screenshot + OCR + app/window) into Computer Memory until memory_watch action="stop" (or the machine restarts). First capture within ' + interval + 's.');
  }
  if (action === 'once') {
    return toolMemoryCapture({ note: args.note || '', ocr: args.ocr !== false, max_edge: args.max_edge, jpeg_quality: args.jpeg_quality, display: args.display });
  }
  return errText('Unknown action "' + action + '". Use start | stop | status | once.');
}

function toolVoiceSpeak(args) {
  const text = String(args.text || '').trim();
  if (!text) return errText('Provide non-empty `text`.');
  speak(text, { rate: args.rate, voice: args.voice, wait: !!args.wait && args.wait !== 'false' });
  getMemory().recordNote({ kind: 'voice', text });
  return okText('Speaking with macOS say (' + text.length + ' chars, rate=' + (args.rate || 180) + ', wait=' + (!!args.wait) + ').');
}

async function toolVoiceTranscribe(args) {
  const audioPath = String(args.audio_path || '').trim();
  if (!audioPath) return errText('Provide `audio_path` (local audio file: wav/mp3/m4a/webm/ogg/flac).');
  const p = path.resolve(audioPath.replace(/^~(?=$|[\\/])/, process.env.HOME || '~'));
  if (!fs.existsSync(p)) return errText('Audio file not found: ' + p);
  const cfg = pluginConfig();
  const asr = cfg.asr || {};
  const endpoint = String(args.endpoint || process.env.SKYDIVE_ASR_URL || asr.url || '').trim();
  if (!endpoint) {
    return errText('ASR 未配置：请设置环境变量 SKYDIVE_ASR_URL（OpenAI 兼容的 /v1/audio/transcriptions 接口，如 https://api.siliconflow.cn/v1/audio/transcriptions 或本地 whisper 服务），可选 SKYDIVE_ASR_KEY / SKYDIVE_ASR_MODEL，或在 ' + path.join(dataDir(), 'config.json') + ' 写 {"asr":{"url":"...","model":"...","apiKeyEnv":"SKYDIVE_ASR_KEY"}}。原版的内置本地 SenseVoice 流式 ASR 与全双工语音循环未移植到本插件。');
  }
  const keyEnv = args.api_key_env || asr.apiKeyEnv || 'SKYDIVE_ASR_KEY';
  const key = args.api_key || process.env.SKYDIVE_ASR_KEY || process.env[keyEnv] || '';
  const model = String(args.model || process.env.SKYDIVE_ASR_MODEL || asr.model || 'whisper-1');
  const ext = path.extname(p).toLowerCase();
  const mime = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.aac': 'audio/aac' }[ext] || 'application/octet-stream';
  try {
    const buf = fs.readFileSync(p);
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mime }), path.basename(p));
    form.append('model', model);
    if (args.language) form.append('language', String(args.language));
    const headers = key ? { Authorization: 'Bearer ' + key } : {};
    const resp = await fetch(endpoint, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(180000) });
    const raw = await resp.text();
    if (!resp.ok) return errText('ASR 请求失败 HTTP ' + resp.status + ': ' + raw.slice(0, 500));
    let text = '';
    try { const j = JSON.parse(raw); text = j.text || (j.output && j.output.text) || (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || ''; } catch { text = raw.trim(); }
    if (!text) return errText('ASR 返回中没有文本: ' + raw.slice(0, 300));
    getMemory().recordNote({ kind: 'asr', text });
    return okText(text);
  } catch (e) {
    return errText('ASR 请求异常: ' + (e && e.message ? e.message : String(e)));
  }
}

const TOOLS = [
  {
    name: 'computer_screenshot',
    description: 'Capture the current macOS screen as a JPEG and return its exact pixel resolution (W x H) with frontmost app/window context. Always call this before coordinate-based actions; the latest screenshot defines the pixel coordinate space for computer_action. Every screenshot is archived into Computer Memory unless recording is disabled.',
    inputSchema: { type: 'object', properties: {
      max_edge: { type: 'integer', description: 'Resize longest edge to at most this many pixels (default 1470, range 480..4000).', default: 1470 },
      jpeg_quality: { type: 'integer', description: 'JPEG quality 20..95 (default 65).', default: 65 },
      save_path: { type: 'string', description: 'Optional absolute file path to also save the captured JPEG.' },
      display: { type: 'string', description: 'Display selector: "auto" (active cursor display, default), slot number (1, 2...), or display id.' },
      note: { type: 'string', description: 'Optional short note stored alongside the screenshot in Computer Memory.' },
      ocr: { type: 'boolean', description: 'If true, run Vision OCR and include recognized text (also stored in memory). Default false.', default: false },
    } },
  },
  {
    name: 'computer_action',
    description: 'Execute GUI commands on macOS in pixel coordinates matching the latest screenshot (X in 0..W, Y in 0..H, top-left origin). Supported lines: click X Y [left|right|middle], double_click X Y, right_click X Y, move X Y, drag X1 Y1 X2 Y2, stroke X1 Y1 X2 Y2 ..., circle CX CY R [SEGMENTS], ellipse CX CY RX RY [ANGLE], mouse_down X Y, mouse_up X Y, scroll X Y DX DY (DY>0 scrolls down), type "text" (Unicode/CJK safe), press KEY, hotkey KEY+KEY, open_app "Name", open_url "https://...", wait MS, say "text" (speaks via macOS TTS), done "summary", escalate "reason", noop. Overlay HUD commands (drawn on a transparent always-on-top layer, never moving the mouse): pen X1 Y1 X2 Y2 ... [color=...] [width=N] [ttl=MS], marker X1 Y1 X2 Y2 ..., label X Y "text" [color=...] [bg=on|off] [ttl=MS], caption "subtitle" [ttl=MS], clear. circle/ellipse WITH color=... render as overlay shapes; without color= they drag the mouse to draw on an open canvas. Default overlay TTL is 10000 ms.',
    inputSchema: { type: 'object', required: ['commands'], properties: {
      commands: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: 'Single command line, newline-separated block, or list of command lines.' },
      return_screenshot: { type: 'boolean', description: 'Capture and return the updated screenshot after execution (default true).', default: true },
      settle_ms: { type: 'integer', description: 'Milliseconds to wait before the post-action screenshot (default 220, max 3000).', default: 220 },
      max_edge: { type: 'integer', description: 'Longest edge of the returned post-action screenshot (default 1470).', default: 1470 },
      dry_run: { type: 'boolean', description: 'If true, validate commands without touching the real mouse/keyboard/screen.', default: false },
      display: { type: 'string', description: 'Display selector for capture: "auto" (default), slot number, or display id.' },
    } },
  },
  {
    name: 'computer_open',
    description: 'Open an application by name/alias (e.g. "Google Chrome", "微信", "Visual Studio Code") or open a URL on macOS, then return an updated screenshot.',
    inputSchema: { type: 'object', properties: {
      app: { type: 'string', description: 'Application name or alias (e.g. "Google Chrome", "微信", "Visual Studio Code").' },
      url: { type: 'string', description: 'HTTP(S) URL to open directly.' },
      return_screenshot: { type: 'boolean', default: true },
      settle_ms: { type: 'integer', default: 400 },
      max_edge: { type: 'integer' },
      display: { type: 'string' },
    } },
  },
  {
    name: 'computer_delegate',
    description: 'Compatibility bridge to a running MiniSkydive desktop daemon (default http://127.0.0.1:8790): delegate a natural-language desktop goal via POST /v1/input/text, or query GET /health when goal is omitted. Returns a clear message when no daemon is running.',
    inputSchema: { type: 'object', properties: {
      goal: { type: 'string', description: 'Optional natural-language task to run autonomously via a running MiniSkydive daemon.' },
      brain_url: { type: 'string', default: 'http://127.0.0.1:8790' },
      timeout_s: { type: 'number', default: 60 },
    } },
  },
  {
    name: 'skydive_status',
    description: 'Show MiniSkydive plugin status: native helper, macOS permissions (Accessibility, Screen Recording), displays, cursor, frontmost app, top window, Computer Memory stats, watcher status and voice configuration. Call this first when permissions or setup look wrong.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'skydive_slow_think',
    description: 'Record a slow-think verification result (from the miniskydive:slow-thinker subagent or your own review) into Computer Memory, or return the current start-up digest plus the latest post-action screenshot header for the verifier. Useful for the MiniSkydive fast-execute + slow-think loop.',
    inputSchema: { type: 'object', properties: {
      decision: { type: 'object', description: 'Optional reflection JSON {task_completed, should_continue, next_action_plan} to archive.' },
      goal: { type: 'string', description: 'Optional goal text stored with the reflection.' },
    } },
  },
  {
    name: 'memory_capture',
    description: 'Capture the screen now into Computer Memory with macOS Vision OCR text plus frontmost app/window metadata (a "what is on screen right now" snapshot). Searchable later with memory_recall.',
    inputSchema: { type: 'object', properties: {
      note: { type: 'string', description: 'Optional note stored with this capture.' },
      ocr: { type: 'boolean', description: 'Run Vision OCR (default true on macOS).', default: true },
      max_edge: { type: 'integer', default: 1470 },
      jpeg_quality: { type: 'integer', default: 65 },
      display: { type: 'string' },
      save_path: { type: 'string', description: 'Optional absolute path to also save the JPEG.' },
      return_screenshot: { type: 'boolean', description: 'Also return the captured image (default false; OCR text is always returned).', default: false },
    } },
  },
  {
    name: 'memory_record',
    description: 'Append a text event (note, user_goal, observation, reflection, task) to Computer Memory so it can be recalled later by time/keyword.',
    inputSchema: { type: 'object', required: ['text'], properties: {
      text: { type: 'string', description: 'Event text to remember.' },
      kind: { type: 'string', description: 'note | user_goal | observation | reflection | task (default note).', default: 'note' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags.' },
      app: { type: 'string' }, window: { type: 'string' },
    } },
  },
  {
    name: 'memory_recall',
    description: 'Recall Computer Memory (chronological screen history with OCR + actions + notes) for a time window and/or keyword, returning event lines plus evenly sampled historical screenshots. Time selectors: window ("last 5m", "HH:MM:SS HH:MM:SS" crossing midnight, "YYYY-MM-DD HH:MM .. YYYY-MM-DD HH:MM", "today", "yesterday"), or start/end, or last ("5m","120s","2h"), or seq_start+seq_end (frame seq range). Keyword matches OCR text/notes/actions (all tokens first, then any token) and attaches neighboring screenshots.',
    inputSchema: { type: 'object', properties: {
      window: { type: 'string', description: 'Time window string, e.g. "last 5m", "15:00:00 15:10:00", "14:00-14:30", "2026-12-27 15:00 .. 2026-12-27 15:20", "today", "yesterday". Omit for all recorded history.' },
      start: { type: 'string', description: 'Start time: "YYYY-MM-DD HH:MM[:SS]", "HH:MM[:SS]", or "YYYY-MM-DD".' },
      end: { type: 'string', description: 'End time (same formats as start).' },
      last: { type: 'string', description: 'Relative duration from the latest event: "5m", "120s", "2h", "1d".' },
      keyword: { type: 'string', description: 'Optional keyword filter over OCR text, notes and action lines.' },
      kinds: { type: 'array', items: { type: 'string' }, description: 'Optional event kinds filter: screenshot, action, note, voice, asr, reflection, user_goal, observation, task.' },
      seq_start: { type: 'integer', description: 'Screenshot seq range start (with seq_end) to recall around archived frames.' },
      seq_end: { type: 'integer', description: 'Screenshot seq range end (with seq_start).' },
      max_lines: { type: 'integer', description: 'Maximum event lines returned (default 80, keeps the most recent).', default: 80 },
      max_images: { type: 'integer', description: 'Maximum historical screenshots attached, evenly sampled (default 4, 0..12).', default: 4 },
      include_images: { type: 'boolean', description: 'Attach sampled screenshots (default true).', default: true },
    } },
  },
  {
    name: 'memory_digest',
    description: 'Return a compact digest of what happened on the computer during the last N minutes (event counts, top apps, recent OCR/action/note lines) — the Computer Memory "startup digest".',
    inputSchema: { type: 'object', properties: {
      minutes: { type: 'integer', description: 'Look-back window in minutes (default 60).', default: 60 },
      max_chars: { type: 'integer', description: 'Maximum characters of digest text (default 2400).', default: 2400 },
    } },
  },
  {
    name: 'memory_watch',
    description: 'Control the background screen watcher (7x24 Computer Memory): start polls the screen every interval_s seconds, compares with the previous frame and records ONLY visually changed frames (screenshot + OCR + app/window) into memory; stop terminates it; status reports pid/state; once captures one snapshot now. The watcher runs as a detached background process until stopped.',
    inputSchema: { type: 'object', required: ['action'], properties: {
      action: { type: 'string', enum: ['start', 'stop', 'status', 'once'], description: 'start | stop | status | once' },
      interval_s: { type: 'integer', description: 'Polling interval in seconds for start (default 5, 1..3600).', default: 5 },
      ocr: { type: 'boolean', description: 'Run OCR on changed frames (default true).', default: true },
      threshold: { type: 'number', description: 'Changed-pixel ratio 0.001..1 required to record a new frame (default 0.03).', default: 0.03 },
      max_edge: { type: 'integer', description: 'Longest edge of watcher frames (default 1280).', default: 1280 },
      jpeg_quality: { type: 'integer', description: 'JPEG quality for watcher frames (default 60).', default: 60 },
      display: { type: 'string', description: 'Display selector: "auto" (default), slot, or id.' },
      note: { type: 'string', description: 'Note for action="once".' },
    } },
  },
  {
    name: 'voice_speak',
    description: 'Speak text aloud with macOS built-in TTS (say) — the plugin equivalent of the MiniSkydive voice reply. Non-blocking by default (returns immediately); set wait=true to block until speech finishes. Recorded in Computer Memory as a voice event.',
    inputSchema: { type: 'object', required: ['text'], properties: {
      text: { type: 'string', description: 'Text to speak.' },
      rate: { type: 'number', description: 'Words per minute (80..400, default 180).' },
      voice: { type: 'string', description: 'Optional macOS voice name (say -v).' },
      wait: { type: 'boolean', description: 'Wait until speech finishes (default false).', default: false },
    } },
  },
  {
    name: 'voice_transcribe',
    description: 'Transcribe an existing local audio file (wav/mp3/m4a/webm/ogg/flac) through an OpenAI-compatible /v1/audio/transcriptions endpoint configured with SKYDIVE_ASR_URL (+ optional SKYDIVE_ASR_KEY, SKYDIVE_ASR_MODEL) or <dataDir>/config.json asr section. Result is stored in Computer Memory. (The built-in streaming SenseVoice ASR and full-duplex microphone loop of the original project are not ported.)',
    inputSchema: { type: 'object', required: ['audio_path'], properties: {
      audio_path: { type: 'string', description: 'Path to a local audio file.' },
      language: { type: 'string', description: 'Optional ISO language hint (e.g. "zh", "en").' },
      endpoint: { type: 'string', description: 'Optional endpoint override (must be OpenAI-compatible multipart /audio/transcriptions).' },
      model: { type: 'string', description: 'Optional model override.' },
    } },
  },
];
for (const t of TOOLS) toolNames.push(t.name);

const HANDLERS = {
  computer_screenshot: async (a) => toolScreenshot(a),
  computer_action: async (a) => toolAction(a),
  computer_open: async (a) => toolOpen(a),
  computer_delegate: async (a) => toolDelegate(a),
  skydive_status: async () => toolStatus(),
  skydive_slow_think: async (a) => {
    const mem = getMemory();
    const parts = [];
    if (a.decision && typeof a.decision === 'object') {
      let app, win;
      try { const info = getInfo(); if (info.ok && info.frontmost) app = info.frontmost.app; } catch { /* ignore */ }
      const ev = mem.append({ kind: 'reflection', decision: a.decision, goal: a.goal || undefined, app });
      parts.push('Reflection archived id=' + ev.id + ' ts=' + fmtLocal(ev.ts));
      void app; void win;
    }
    parts.push(mem.digest({ minutes: 30, maxChars: 1800 }));
    return okText(parts.join('\n\n'));
  },
  memory_capture: async (a) => toolMemoryCapture(a),
  memory_record: async (a) => toolMemoryRecord(a),
  memory_recall: async (a) => toolMemoryRecall(a),
  memory_digest: async (a) => toolMemoryDigest(a),
  memory_watch: async (a) => toolMemoryWatch(a),
  voice_speak: async (a) => toolVoiceSpeak(a),
  voice_transcribe: async (a) => toolVoiceTranscribe(a),
};

async function callTool(name, args) {
  const h = HANDLERS[name];
  if (!h) return errText('Unknown tool: ' + name);
  try {
    return await h(args || {});
  } catch (e) {
    return errText('Tool error (' + name + '): ' + (e && e.message ? e.message : String(e)));
  }
}

// ---------- JSON-RPC stdio loop ----------
function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

async function handleMessage(msg) {
  const method = msg && msg.method;
  const id = msg && msg.id;
  const params = (msg && msg.params) || {};
  if (method && id === undefined) return null; // notification
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: String(params.protocolVersion || DEFAULT_PROTOCOL),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: VERSION },
        instructions: 'MiniSkydive computer-use + Computer Memory tools for macOS. Read the skydive-computer-use, skydive-computer-memory and skydive-fast-slow skills before driving the desktop. Call computer_screenshot first, ground every coordinate in the latest screenshot, one UI step at a time, and confirm destructive actions with the user.',
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    const result = await callTool(String(params.name || ''), params.arguments || {});
    return { jsonrpc: '2.0', id, result };
  }
  if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: [] } };
  if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: { prompts: [] } };
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } };
}

let chain = Promise.resolve();
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  chain = chain.then(async () => {
    let msg;
    try { msg = JSON.parse(s); } catch (e) {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: ' + (e && e.message ? e.message : String(e)) } });
      return;
    }
    try {
      const reply = await handleMessage(msg);
      if (reply) send(reply);
    } catch (e) {
      send({ jsonrpc: '2.0', id: msg && msg.id, error: { code: -32603, message: e && e.message ? e.message : String(e) } });
    }
  }).catch(() => {});
});
rl.on('close', () => { chain.finally(() => process.exit(0)); });
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
