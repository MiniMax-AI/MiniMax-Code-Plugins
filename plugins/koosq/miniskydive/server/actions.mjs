// Action execution pipeline: parser -> coordinate mapping -> Swift input / overlay / app / TTS -> settle -> post screenshot.
import { parseCommands, catmullRomSmooth, circlePoints, ellipsePoints, colorToHex } from './parser.mjs';
import { runInput, openApp, openUrl, speak, spawnOverlay, clearOverlays, IS_MAC } from './native.mjs';
import { captureScreen, readLatestFrame } from './capture.mjs';
import { getMemory } from './memstore.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round2 = (v) => Math.round(v * 100) / 100;

const POINTER_VERBS = new Set(['move', 'click', 'double_click', 'right_click', 'drag', 'stroke', 'circle', 'ellipse', 'mouse_down', 'mouse_up', 'scroll', 'type', 'press', 'hotkey', 'pen', 'marker', 'label', 'caption']);

function toLogical(frame, x, y) {
  const d = frame.display;
  return [round2(d.x + (Number(x) / frame.width) * d.width), round2(d.y + (Number(y) / frame.height) * d.height)];
}

function toLocalPoint(frame, x, y) {
  const d = frame.display;
  return [round2((Number(x) / frame.width) * d.width), round2((Number(y) / frame.height) * d.height)];
}

function screenRectCocoa(display) {
  const mainH = Number(display.mainHeight) || display.height;
  return { x: display.x, y: mainH - (display.y + display.height), width: display.width, height: display.height };
}

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

export async function executeCommands(opts) {
  const { commands, returnScreenshot = true, settleMs = 220, maxEdge = 1470, dryRun = false, display = 'auto', note = '' } = opts || {};
  const parsed = parseCommands(commands);
  if (!parsed.length) {
    return { ok: false, text: 'Could not parse any valid command from the provided input. See the skydive-computer-use skill for the command grammar.', results: [], frame: null };
  }
  const mem = getMemory();
  const needsFrame = parsed.some((c) => POINTER_VERBS.has(c.verb));

  let frame = null;
  if (!dryRun && needsFrame) {
    const cached = readLatestFrame();
    const fresh = cached && cached.width && cached.height && cached.display && (Date.now() - cached.ts < 15 * 60 * 1000);
    const reqAuto = !display || String(display).toLowerCase() === 'auto';
    const sameDisplay = cached && cached.display && (reqAuto || cached.display.slot === Number(display));
    if (fresh && sameDisplay) frame = cached;
    else {
      captureScreen({ maxEdge: 1470, quality: 65, display, source: 'pre_action', record: true });
      frame = readLatestFrame();
    }
  }

  const results = new Array(parsed.length).fill(null);
  const pending = [];
  const startedAt = Date.now();

  const queueInput = (idx, op) => {
    pending.push({ idx, op });
    results[idx] = { pending: true, simulated: false };
  };

  const flushInput = () => {
    if (!pending.length) return;
    const batch = pending.splice(0, pending.length);
    const resp = runInput(batch.map((b) => b.op));
    if (!resp.ok) {
      let msg = resp.message || resp.error || 'input failed';
      if (resp.error === 'accessibility_not_granted') msg = 'macOS 辅助功能权限未授予：请在 系统设置 → 隐私与安全性 → 辅助功能 中授权 MiniMax Code。';
      for (const b of batch) results[b.idx] = { ok: false, error: msg, simulated: false };
      return;
    }
    const arr = Array.isArray(resp.results) ? resp.results : [];
    batch.forEach((b, k) => {
      const rr = arr[k];
      if (!rr) results[b.idx] = { ok: false, error: 'no result from native helper', simulated: false };
      else results[b.idx] = rr.ok ? { ok: true, simulated: false } : { ok: false, error: rr.error || 'failed', simulated: false };
    });
  };

  const ensureFrameFor = () => {
    if (!frame) throw new Error('没有可用截图作为坐标基准，请先调用 computer_screenshot。');
    return frame;
  };

  for (let idx = 0; idx < parsed.length; idx++) {
    const cmd = parsed[idx];
    const verb = cmd.verb;
    const a = cmd.args || {};
    const t0 = Date.now();
    try {
      if (verb === 'noop' || verb === 'done' || verb === 'escalate') {
        results[idx] = { ok: true, simulated: false };
        continue;
      }
      if (verb === 'wait') {
        const ms = Math.max(0, Math.min(5000, Number(a.ms) || 0));
        if (!dryRun) await sleep(ms);
        results[idx] = { ok: true, simulated: dryRun };
        continue;
      }
      if (verb === 'say') {
        if (dryRun) { results[idx] = { ok: true, simulated: true }; continue; }
        speak(a.text, { wait: false });
        mem.recordNote({ kind: 'voice', text: a.text });
        results[idx] = { ok: true, simulated: false };
        continue;
      }
      if (verb === 'open_app') {
        if (dryRun) { results[idx] = { ok: true, simulated: true }; continue; }
        openApp(a.text);
        await sleep(120);
        results[idx] = { ok: true, simulated: false };
        continue;
      }
      if (verb === 'open_url') {
        if (dryRun) { results[idx] = { ok: true, simulated: true }; continue; }
        openUrl(a.text);
        await sleep(120);
        results[idx] = { ok: true, simulated: false };
        continue;
      }
      if (verb === 'clear') {
        const killed = dryRun ? 0 : clearOverlays();
        results[idx] = { ok: true, simulated: dryRun, killed };
        continue;
      }
      if (verb === 'pen' || verb === 'marker' || verb === 'label' || verb === 'caption') {
        if (dryRun) { results[idx] = { ok: true, simulated: true }; continue; }
        const fr = ensureFrameFor();
        const ttl = Math.max(300, Math.min(600000, Number(a.ttl != null ? a.ttl : 10000) || 10000));
        let op;
        if (verb === 'pen' || verb === 'marker') {
          const pts = Array.isArray(a.points) ? a.points : [];
          if (pts.length < 2) throw new Error(verb + ' 至少需要 2 个坐标点');
          const smooth = catmullRomSmooth(pts);
          op = { kind: verb, points: smooth.map((p) => toLocalPoint(fr, p[0], p[1])), color: colorToHex(a.color, '#ff6b6b'), width: Number(a.width) || (verb === 'marker' ? 18 : 5) };
        } else if (verb === 'label') {
          const [lx, ly] = toLocalPoint(fr, a.x, a.y);
          op = { kind: 'label', x: lx, y: ly, text: a.text, color: colorToHex(a.color, '#ffffff'), bg: a.bg !== false };
        } else {
          op = { kind: 'caption', text: a.text };
        }
        const r = spawnOverlay({ screen: screenRectCocoa(fr.display), ops: [op], ttlMs: ttl });
        if (!r.ok) throw new Error('叠加层显示失败: ' + (r.error || 'unknown'));
        results[idx] = { ok: true, simulated: false, ttlMs: ttl };
        continue;
      }
      // Pointer / keyboard / drawing commands need a pixel coordinate frame.
      if (POINTER_VERBS.has(verb)) {
        const fr = dryRun ? null : ensureFrameFor();
        if (dryRun) {
          // Validate coordinates without executing.
          if (verb === 'stroke' && (!Array.isArray(a.points) || a.points.length < 2)) throw new Error('stroke 至少需要 2 个坐标点');
          results[idx] = { ok: true, simulated: true };
          continue;
        }
        if (verb === 'move') {
          const [x, y] = toLogical(fr, a.x, a.y);
          queueInput(idx, { op: 'move', x, y });
        } else if (verb === 'click') {
          const [x, y] = toLogical(fr, a.x, a.y);
          queueInput(idx, { op: 'click', x, y, button: a.button || 'left' });
        } else if (verb === 'double_click') {
          const [x, y] = toLogical(fr, a.x, a.y);
          queueInput(idx, { op: 'double_click', x, y });
        } else if (verb === 'right_click') {
          const [x, y] = toLogical(fr, a.x, a.y);
          queueInput(idx, { op: 'right_click', x, y });
        } else if (verb === 'drag') {
          const [x1, y1] = toLogical(fr, a.x1, a.y1);
          const [x2, y2] = toLogical(fr, a.x2, a.y2);
          queueInput(idx, { op: 'drag', x1, y1, x2, y2 });
        } else if (verb === 'stroke') {
          const smooth = catmullRomSmooth(a.points);
          queueInput(idx, { op: 'stroke', points: smooth.map((p) => toLogical(fr, p[0], p[1])) });
        } else if (verb === 'circle') {
          const pts = circlePoints(a.cx, a.cy, a.r, a.segments || 36);
          queueInput(idx, { op: 'stroke', points: pts.map((p) => toLogical(fr, p[0], p[1])) });
        } else if (verb === 'ellipse') {
          const pts = ellipsePoints(a.cx, a.cy, a.rx, a.ry, a.angle || 0, a.segments || 36);
          queueInput(idx, { op: 'stroke', points: pts.map((p) => toLogical(fr, p[0], p[1])) });
        } else if (verb === 'mouse_down' || verb === 'mouse_up') {
          const [x, y] = toLogical(fr, a.x, a.y);
          queueInput(idx, { op: verb, x, y });
        } else if (verb === 'scroll') {
          const [x, y] = toLogical(fr, a.x, a.y);
          queueInput(idx, { op: 'scroll', x, y, dx: Number(a.dx) || 0, dy: Number(a.dy) || 0 });
        } else if (verb === 'type') {
          if (!a.text) throw new Error('type 需要文本');
          queueInput(idx, { op: 'type', text: a.text });
        } else if (verb === 'press' || verb === 'hotkey') {
          if (!Array.isArray(a.keys) || !a.keys.length) throw new Error(verb + ' 需要按键名');
          queueInput(idx, { op: 'key', keys: a.keys });
        } else {
          throw new Error('unsupported verb: ' + verb);
        }
        continue;
      }
      throw new Error('unsupported verb: ' + verb);
    } catch (e) {
      results[idx] = { ok: false, error: errorMessage(e), simulated: dryRun };
    } finally {
      if (results[idx] && typeof results[idx].ms !== 'number') results[idx].ms = Date.now() - t0;
    }
  }
  flushInput();

  const settle = Math.max(0, Math.min(3000, Number(settleMs) == null ? 220 : Number(settleMs)));
  if (settle > 0 && !dryRun) await sleep(settle);

  let postFrame = null;
  let captureError = '';
  if (returnScreenshot && !dryRun) {
    try {
      postFrame = captureScreen({ maxEdge, quality: 65, display: 'auto', source: 'post_action', record: true });
    } catch (e) {
      captureError = errorMessage(e);
    }
  }

  const allOk = results.every((r) => r && r.ok);
  const summary = results.map((r, i) => {
    const cmd = parsed[i];
    if (!r || r.ok === undefined) return cmd.raw + ' -> ERR(no result)';
    if (r.ok) {
      let tag = 'OK';
      if (r.simulated) tag = 'OK [dry-run]';
      return cmd.raw + ' -> ' + tag + ' (' + (r.ms || 0) + 'ms)';
    }
    return cmd.raw + ' -> ERR(' + (r.error || 'failed') + ')';
  }).join('\n');

  let text = summary;
  if (dryRun) text += '\n[dry-run] 未执行任何真实鼠标/键盘/系统操作，也未截取后置截图。';
  if (postFrame) {
    text += '\nPost-action screenshot seq=' + postFrame.seq + ' resolution=' + postFrame.width + 'x' + postFrame.height + ' px (X in 0..' + postFrame.width + ', Y in 0..' + postFrame.height + ').' + (postFrame.app ? ' App=' + postFrame.app : '') + (postFrame.window ? ' Window=' + JSON.stringify(postFrame.window) : '');
    if (postFrame.warnings && postFrame.warnings.length) text += '\n' + postFrame.warnings.join('\n');
  }
  if (captureError) {
    text += '\nPost-action screenshot failed: ' + captureError + '. Call computer_screenshot to inspect the current screen.';
  }

  try {
    if (!dryRun) {
      mem.recordAction({
        commands: parsed.map((c) => c.raw),
        results: results.map((r, i) => ({ raw: parsed[i].raw, ok: !!(r && r.ok), error: r && r.error ? String(r.error).slice(0, 300) : undefined, simulated: !!(r && r.simulated), ms: r && r.ms ? r.ms : 0 })),
        dryRun: false,
        app: postFrame ? postFrame.app : undefined,
        window: postFrame ? postFrame.window : undefined,
      });
    }
  } catch { /* memory recording must never break actions */ }

  return {
    ok: allOk && !captureError,
    text,
    results: results.map((r, i) => Object.assign({ raw: parsed[i].raw }, r)),
    frame: postFrame,
    totalMs: Date.now() - startedAt,
    note: note || undefined,
  };
}
