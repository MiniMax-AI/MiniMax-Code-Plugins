// Background screen watcher: polls the screen, compares with the previous frame, records changed frames
// (screenshot + OCR + app/window) into Computer Memory. Started/stopped through memory_watch.
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, VERSION } from './paths.mjs';
import { ensureHelper, diffImages, ocrImage } from './native.mjs';
import { captureRaw, cleanupRaw, finalizeCapture } from './capture.mjs';

const intervalS = Math.max(1, Math.min(3600, Number(process.env.SKYDIVE_WATCH_INTERVAL || 5)));
const ocr = !(process.env.SKYDIVE_WATCH_OCR === '0' || process.env.SKYDIVE_WATCH_OCR === 'false');
const threshold = Math.max(0.001, Math.min(1, Number(process.env.SKYDIVE_WATCH_THRESHOLD || 0.03)));
const maxEdge = Math.max(480, Math.min(4000, Number(process.env.SKYDIVE_WATCH_MAX_EDGE || 1280)));
const quality = Math.max(20, Math.min(95, Number(process.env.SKYDIVE_WATCH_QUALITY || 60)));
const display = process.env.SKYDIVE_WATCH_DISPLAY || 'auto';
const statePath = path.join(dataDir(), 'watcher-state.json');

let stopping = false;
process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });

const startedAt = Date.now();
let framesRecorded = 0;
let skipped = 0;
let lastCaptureTs = null;
let lastSeq = null;
let lastApp = '';
let lastWindow = '';
let lastFile = '';
let lastRatio = 1;

function writeState(extra) {
  const base = {
    version: VERSION, startedAt, intervalS, ocr, threshold, maxEdge, quality, display,
    framesRecorded, skipped, lastCaptureTs, lastSeq, lastApp, lastWindow, lastFile, lastRatio, updatedAt: Date.now(),
  };
  try { fs.writeFileSync(statePath, JSON.stringify(Object.assign(base, extra || {}))); } catch { /* ignore */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const h = ensureHelper();
  if (!h.ok) { writeState({ error: h.message || h.error || 'helper unavailable' }); process.exit(1); }
  writeState({});
  let prevPath = null;
  while (!stopping) {
    const t0 = Date.now();
    let raw = null;
    try {
      raw = captureRaw({ display, maxEdge, quality });
      let ratio = 1;
      if (prevPath && fs.existsSync(prevPath)) {
        const d = diffImages(prevPath, raw.jpgPath, 64, 36);
        if (d.ok && typeof d.changedRatio === 'number') ratio = d.changedRatio;
      }
      lastRatio = Math.round(ratio * 1000) / 1000;
      if (prevPath && ratio < threshold) {
        skipped += 1;
        writeState({ skippedLast: true, lastRatio });
      } else {
        const res = finalizeCapture(raw, { ocr, source: 'watch', note: '' });
        framesRecorded += 1;
        lastCaptureTs = Date.now();
        lastSeq = res.seq;
        lastApp = res.app || '';
        lastWindow = res.window || '';
        lastFile = res.file || '';
        prevPath = res.file ? path.join(dataDir(), 'memory', res.file) : null;
        writeState({ skippedLast: false, lastRatio, ocrChars: (res.ocrText || '').length });
      }
    } catch (e) {
      writeState({ error: e && e.message ? e.message : String(e) });
    } finally {
      cleanupRaw(raw);
    }
    while (!stopping && Date.now() - t0 < intervalS * 1000) {
      await sleep(Math.min(200, Math.max(0, intervalS * 1000 - (Date.now() - t0))));
    }
  }
  writeState({ stoppedAt: Date.now() });
  process.exit(0);
}

main();
