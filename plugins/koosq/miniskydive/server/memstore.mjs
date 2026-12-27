// Computer Memory — persistent chronological store (events.jsonl + frames/) ported from
// MiG-NJU/MiniSkydive context/history_store.py, with time-window recall and keyword search.
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './paths.mjs';

const pad = (n, w = 2) => String(n).padStart(w, '0');
export function fmtLocal(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
export function fmtClock(ms) {
  const d = new Date(ms);
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

const REL_RE = /^(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i;
export function parseRelSeconds(tok) {
  const m = String(tok || '').trim().match(REL_RE);
  if (!m) return null;
  const v = Number(m[1]);
  const u = m[2].toLowerCase();
  if (u.startsWith('d')) return v * 86400;
  if (u.startsWith('h')) return v * 3600;
  if (u.startsWith('m')) return v * 60;
  return v;
}

const CLOCK_RE = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/;
export function parseClock(raw) {
  const m = String(raw || '').trim().match(CLOCK_RE);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]), s = m[3] ? Number(m[3]) : 0, ms = m[4] ? Number(m[4].padEnd(3, '0').slice(0, 3)) : 0;
  if (h > 23 || mi > 59 || s > 59) return null;
  return { h, m: mi, s, ms };
}

const FULL_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function parseTsString(raw, defaultDate) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let m = s.match(FULL_RE);
  if (m) {
    const ms = m[7] ? Number(m[7].padEnd(3, '0').slice(0, 3)) : 0;
    return { ms: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), m[6] ? Number(m[6]) : 0, ms).getTime(), precision: m[6] ? (m[7] ? 'sub' : 'second') : 'minute' };
  }
  m = s.match(DATE_RE);
  if (m) return { ms: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime(), precision: 'date' };
  const c = parseClock(s);
  if (c) {
    const d = defaultDate ? new Date(defaultDate) : new Date();
    return { ms: new Date(d.getFullYear(), d.getMonth(), d.getDate(), c.h, c.m, c.s, c.ms).getTime(), precision: 'clock' };
  }
  return null;
}

function expandEndMs(rawStr, baseMs, precision) {
  const s = String(rawStr || '').trim();
  if (s.includes('.')) return baseMs;
  if (precision === 'date') return baseMs + 86400000 - 1;
  if (s.split(':').length === 2) return baseMs + 59999;
  return baseMs + 999;
}

function splitRange(w) {
  const sep = w.match(/^(.+?)\s*(?:\.\.|\u2014|\u2013|\s-\s|\s+to\s+)\s*(.+)$/i);
  if (sep) return [sep[1].trim(), sep[2].trim()];
  const clockDash = w.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s*-\s*(\d{1,2}:\d{2}(?::\d{2})?)$/);
  if (clockDash) return [clockDash[1], clockDash[2]];
  const toks = w.split(/\s+/).filter(Boolean);
  if (toks.length === 2) return [toks[0], toks[1]];
  if (toks.length === 4 && DATE_RE.test(toks[0]) && DATE_RE.test(toks[2])) return [toks[0] + ' ' + toks[1], toks[2] + ' ' + toks[3]];
  if (toks.length === 3 && DATE_RE.test(toks[0])) return [toks[0] + ' ' + toks[1], toks[0] + ' ' + toks[2]];
  if (toks.length === 1) return [toks[0]];
  return null;
}

/** Resolve a recall window against the recorded timeline. Clock-only ranges cross midnight like the original. */
export function resolveWindow(events, opts = {}) {
  const now = Date.now();
  const times = events.map((e) => e.ts).sort((a, b) => a - b);
  const first = times.length ? times[0] : now;
  const lastTs = times.length ? times[times.length - 1] : now;
  let startStr = opts.start != null && String(opts.start).trim() !== '' ? String(opts.start).trim() : null;
  let endStr = opts.end != null && String(opts.end).trim() !== '' ? String(opts.end).trim() : null;
  let lastSeconds = null;

  if (opts.last != null && String(opts.last).trim() !== '') {
    const secs = typeof opts.last === 'number' ? opts.last : parseRelSeconds(String(opts.last).trim());
    if (!secs || secs <= 0) throw new Error('无法解析 last 时长: ' + opts.last + '（示例: 5m、120s、2h）');
    lastSeconds = secs;
  }
  const windowStr = opts.window != null ? String(opts.window).trim() : '';
  if (windowStr) {
    const low = windowStr.toLowerCase();
    if (low === 'today' || low === '今天') {
      const d = new Date();
      const s = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      return { startMs: s, endMs: Math.max(now, lastTs), desc: 'today' };
    }
    if (low === 'yesterday' || low === '昨天') {
      const d = new Date();
      const s = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - 86400000;
      return { startMs: s, endMs: s + 86400000 - 1, desc: 'yesterday' };
    }
    const mLast = windowStr.match(/^last\s+(.+)$/i);
    if (mLast) {
      const secs = parseRelSeconds(mLast[1].trim());
      if (!secs) throw new Error('无法解析时间范围: ' + windowStr);
      lastSeconds = secs;
    } else {
      const parts = splitRange(windowStr);
      if (!parts) throw new Error('无法解析时间范围: ' + windowStr + '（示例: "last 5m"、"15:00:00 15:10:00"、"2026-12-27 15:00 .. 2026-12-27 15:20"）');
      if (parts.length === 2) { startStr = parts[0]; endStr = parts[1]; }
      else if (parseTsString(parts[0])) startStr = parts[0];
      else throw new Error('无法解析时间范围: ' + windowStr);
    }
  }
  if (lastSeconds) {
    return { startMs: lastTs - lastSeconds * 1000, endMs: lastTs, desc: 'last ' + lastSeconds + 's' };
  }

  const refDate = new Date(lastTs);
  const startClock = startStr ? parseClock(startStr) : null;
  const endClock = endStr ? parseClock(endStr) : null;
  const atClock = (day, c) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), c.h, c.m, c.s, c.ms).getTime();
  const secsOf = (c) => c.h * 3600 + c.m * 60 + c.s + c.ms / 1000;

  if (startClock && endClock) {
    const days = new Set();
    for (const t of times.slice(-3000)) {
      const d = new Date(t);
      days.add(d.toDateString());
      const p = new Date(d); p.setDate(p.getDate() - 1); days.add(p.toDateString());
    }
    days.add(refDate.toDateString());
    const pd = new Date(refDate); pd.setDate(pd.getDate() - 1); days.add(pd.toDateString());
    const anchors = [...days].map((s) => new Date(s)).sort((a, b) => b - a);
    const candidates = anchors.map((anchor) => {
      if (secsOf(startClock) <= secsOf(endClock)) {
        return [atClock(anchor, startClock), expandEndMs(endStr, atClock(anchor, endClock), 'clock')];
      }
      const next = new Date(anchor); next.setDate(next.getDate() + 1);
      return [atClock(anchor, startClock), expandEndMs(endStr, atClock(next, endClock), 'clock')];
    });
    let pick = null;
    for (const c of candidates) if (times.some((t) => t >= c[0] && t <= c[1])) { pick = c; break; }
    if (!pick) {
      const past = candidates.filter((c) => c[0] <= lastTs);
      pick = past.length ? past.reduce((a, b) => (a[0] > b[0] ? a : b)) : candidates[0];
    }
    return { startMs: pick[0], endMs: pick[1], desc: fmtLocal(pick[0]) + ' .. ' + fmtLocal(pick[1]) };
  }

  let startParsed = null, endParsed = null;
  if (startStr && !startClock) {
    startParsed = parseTsString(startStr, refDate);
    if (!startParsed) throw new Error('无法解析起始时间: ' + startStr);
  }
  if (endStr && !endClock) {
    endParsed = parseTsString(endStr, refDate);
    if (!endParsed) throw new Error('无法解析结束时间: ' + endStr);
  }
  let startMs = startParsed ? startParsed.ms : null;
  let endMs = endParsed ? expandEndMs(endStr, endParsed.ms, endParsed.precision) : null;

  if (startClock && endMs == null) {
    endMs = lastTs;
    let s = atClock(new Date(endMs), startClock);
    if (s > endMs) s -= 86400000;
    startMs = s;
  } else if (endClock && startMs == null) {
    startMs = first;
    let e = atClock(new Date(lastTs), endClock);
    if (e < startMs) e += 86400000;
    endMs = expandEndMs(endStr, e, 'clock');
  } else if (startClock && endClock) {
    // unreachable
  } else if (endClock && startMs != null) {
    let e = atClock(new Date(startMs), endClock);
    if (e < startMs) e += 86400000;
    endMs = expandEndMs(endStr, e, 'clock');
  }
  if (startMs == null) startMs = first;
  if (endMs == null) endMs = lastTs;
  if (startMs > endMs) { const t = startMs; startMs = endMs; endMs = t; }
  return { startMs, endMs, desc: fmtLocal(startMs) + ' .. ' + fmtLocal(endMs) };
}

function sampleEvenly(items, maxItems) {
  if (maxItems <= 0) return [];
  if (items.length <= maxItems) return items.slice();
  if (maxItems === 1) return [items[items.length - 1]];
  const n = items.length;
  const seen = new Set();
  const out = [];
  for (let i = 0; i < maxItems; i++) {
    const idx = Math.round((i * (n - 1)) / (maxItems - 1));
    if (!seen.has(idx)) { seen.add(idx); out.push(items[idx]); }
  }
  return out;
}

function fmtFields(ev) {
  const parts = [];
  for (const k of Object.keys(ev)) {
    if (['id', 'ts', 'iso', 'kind', 'file', 'seq', 'width', 'height', 'display', 'ocr'].includes(k)) continue;
    const v = ev[k];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string') continue;
    parts.push(k + '=' + v.replace(/\s+/g, ' ').slice(0, 120));
  }
  if (ev.kind === 'screenshot' && ev.file) parts.push('file=' + ev.file);
  return parts.join(' ');
}

export function eventLine(ev, maxOcr = 320) {
  const ts = fmtLocal(ev.ts);
  const kind = String(ev.kind || 'event');
  if (kind === 'screenshot') {
    let line = '[' + ts + '] [SCREENSHOT seq=' + (ev.seq != null ? ev.seq : '?') + ' ' + (ev.width || '?') + 'x' + (ev.height || '?') + '] ' + fmtFields(ev);
    if (ev.ocr) line += ' | OCR: ' + String(ev.ocr).replace(/\s*\n\s*/g, ' \u23CE ').slice(0, maxOcr);
    return line;
  }
  if (kind === 'action') {
    const cmds = Array.isArray(ev.commands) ? ev.commands : [];
    const results = Array.isArray(ev.results) ? ev.results : [];
    const parts = cmds.map((c, i) => {
      const r = results[i];
      if (!r) return c;
      return c + ' -> ' + (r.ok ? 'OK' : 'ERR(' + (r.error || 'failed') + ')') + (r.simulated ? ' [dry-run]' : '');
    });
    return '[' + ts + '] [ACTION] ' + parts.join(' ; ') + (ev.dryRun ? ' [dry-run]' : '');
  }
  if (kind === 'note') return '[' + ts + '] [NOTE] ' + String(ev.text || '') + (ev.tags ? ' tags=' + [].concat(ev.tags).join(',') : '');
  if (kind === 'voice') return '[' + ts + '] [VOICE] ' + String(ev.text || '');
  if (kind === 'asr') return '[' + ts + '] [ASR] ' + String(ev.text || '');
  if (kind === 'reflection') return '[' + ts + '] [REFLECTION] ' + JSON.stringify(ev.decision || {});
  return '[' + ts + '] [' + kind.toUpperCase() + '] ' + fmtFields(ev);
}

export function searchableText(ev) {
  return (eventLine(ev, 100000) + ' ' + (ev.ocr || '')).toLowerCase();
}

function walkFrames(dir) {
  const out = [];
  let days = [];
  try { days = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of days) {
    if (!d.isDirectory()) continue;
    const dayDir = path.join(dir, d.name);
    let files = [];
    try { files = fs.readdirSync(dayDir); } catch { continue; }
    for (const f of files) {
      if (!/\.(jpe?g|png)$/i.test(f)) continue;
      const p = path.join(dayDir, f);
      try { const st = fs.statSync(p); out.push({ path: p, size: st.size, mtimeMs: st.mtimeMs, name: f }); } catch { /* ignore */ }
    }
  }
  return out;
}

export class MemoryStore {
  constructor(root = dataDir()) {
    this.root = root;
    this.dir = path.join(root, 'memory');
    this.framesDir = path.join(this.dir, 'frames');
    this.eventsPath = path.join(this.dir, 'events.jsonl');
    this.metaPath = path.join(this.dir, 'meta.json');
    fs.mkdirSync(this.framesDir, { recursive: true });
    this.meta = this._loadMeta();
    this.retention = Object.assign({ maxFiles: 4000, maxBytes: 1 << 30, maxAgeHours: 0, minKeep: 64 }, this.meta.retention || {});
  }
  _loadMeta() {
    try { return Object.assign({ seq: 0 }, JSON.parse(fs.readFileSync(this.metaPath, 'utf8'))); } catch { return { seq: 0 }; }
  }
  _saveMeta() {
    try { fs.writeFileSync(this.metaPath, JSON.stringify(this.meta)); } catch { /* ignore */ }
  }
  nextSeq() {
    // Re-read meta.json so the MCP server and the detached watcher never reuse a seq across processes.
    const disk = this._loadMeta();
    this.meta.seq = Math.max(Number(this.meta.seq) || 0, Number(disk.seq) || 0) + 1;
    this._saveMeta();
    return this.meta.seq;
  }
  append(ev) {
    const ts = typeof ev.ts === 'number' ? ev.ts : Date.now();
    const full = Object.assign({ id: ts.toString(36) + '-' + Math.random().toString(36).slice(2, 8), ts, iso: new Date(ts).toISOString() }, ev);
    try { fs.appendFileSync(this.eventsPath, JSON.stringify(full) + '\n'); } catch { /* ignore */ }
    return full;
  }
  recordScreenshot(opts) {
    const ts = Date.now();
    const seq = this.nextSeq();
    const d = new Date(ts);
    const dayDir = path.join(this.framesDir, '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()));
    fs.mkdirSync(dayDir, { recursive: true });
    const fname = 'frame_' + pad(seq, 6) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.jpg';
    const abs = path.join(dayDir, fname);
    if (opts.buffer) fs.writeFileSync(abs, opts.buffer);
    const rel = 'frames/' + path.basename(dayDir) + '/' + fname;
    const ev = { kind: 'screenshot', ts, seq, file: opts.file ? '' : rel, width: opts.width, height: opts.height };
    if (opts.display) ev.display = { slot: opts.display.slot, id: opts.display.id, width: opts.display.width, height: opts.display.height };
    if (opts.app) ev.app = String(opts.app).slice(0, 120);
    if (opts.window) ev.window = String(opts.window).slice(0, 200);
    if (opts.source) ev.source = opts.source;
    if (opts.note) ev.note = String(opts.note).slice(0, 2000);
    if (opts.ocr) ev.ocr = String(opts.ocr).slice(0, 8000);
    const rec = this.append(ev);
    rec._abs = abs;
    this._maybePrune();
    return rec;
  }
  recordAction(opts) {
    return this.append({
      kind: 'action',
      commands: opts.commands || [],
      results: opts.results || [],
      dryRun: !!opts.dryRun,
      app: opts.app || undefined,
      window: opts.window || undefined,
    });
  }
  recordNote(opts) {
    return this.append({ kind: opts.kind || 'note', text: String(opts.text || ''), tags: opts.tags || undefined, app: opts.app || undefined, window: opts.window || undefined });
  }
  recordReflection(decision) {
    return this.append({ kind: 'reflection', decision });
  }
  _maybePrune() {
    const r = this.retention;
    if (!(r.maxFiles > 0 || r.maxBytes > 0 || (r.maxAgeHours > 0))) return;
    let files;
    try { files = walkFrames(this.framesDir); } catch { return; }
    let total = files.reduce((s, f) => s + f.size, 0);
    const now = Date.now();
    const minKeep = Math.max(1, Number(r.minKeep) || 64);
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const drop = new Set();
    if (r.maxAgeHours > 0) {
      for (const f of files) if (now - f.mtimeMs > r.maxAgeHours * 3600000) drop.add(f.path);
    }
    let count = files.length;
    const lowFiles = r.maxFiles > 0 ? Math.floor(r.maxFiles * 0.85) : Infinity;
    const lowBytes = r.maxBytes > 0 ? Math.floor(r.maxBytes * 0.85) : Infinity;
    for (const f of files) {
      if (count <= minKeep) break;
      const over = (r.maxFiles > 0 && count > r.maxFiles) || (r.maxBytes > 0 && total > r.maxBytes);
      const needMore = (r.maxFiles > 0 && count > lowFiles) || (r.maxBytes > 0 && total > lowBytes);
      if (!over && !needMore) break;
      if (!drop.has(f.path)) drop.add(f.path);
      count -= 1; total -= f.size;
    }
    for (const f of files) {
      if (drop.has(f.path) && count > 0) {
        try { fs.unlinkSync(f.path); } catch { /* ignore */ }
        if (f.mtimeMs && !drop.has('counted:' + f.path)) { /* noop */ }
      }
    }
  }
  readEvents() {
    let raw = '';
    try { raw = fs.readFileSync(this.eventsPath, 'utf8'); } catch { return []; }
    const out = [];
    for (const ln of raw.split(/\r?\n/)) {
      if (!ln.trim()) continue;
      try { const ev = JSON.parse(ln); if (ev && typeof ev === 'object' && typeof ev.ts === 'number') out.push(ev); } catch { /* skip corrupt line */ }
    }
    out.sort((a, b) => a.ts - b.ts);
    return out;
  }
  stats() {
    const events = this.readEvents();
    const counts = {};
    for (const ev of events) counts[ev.kind || 'event'] = (counts[ev.kind || 'event'] || 0) + 1;
    const files = walkFrames(this.framesDir);
    return {
      events: events.length, counts, frames: files.length, framesBytes: files.reduce((s, f) => s + f.size, 0),
      firstTs: events.length ? events[0].ts : null, lastTs: events.length ? events[events.length - 1].ts : null,
      lastSeq: Math.max(Number(this.meta.seq) || 0, Number(this._loadMeta().seq) || 0),
    };
  }
  recall(opts = {}) {
    const events = this.readEvents();
    const maxLines = Math.max(1, Math.min(500, Number(opts.maxLines) || 80));
    const maxImages = Math.max(0, Math.min(12, opts.maxImages == null ? 4 : Number(opts.maxImages)));
    const keyword = String(opts.keyword || '').trim();
    const kinds = opts.kinds ? (Array.isArray(opts.kinds) ? opts.kinds : String(opts.kinds).split(',')).map((s) => s.trim()).filter(Boolean) : [];
    if (!events.length) return { header: 'Window: (no archived events yet) | matched_events=0 | attached_screenshots=0/0', lines: [], frames: [], matchedEvents: 0 };

    let windowRes = null;
    let inWindow = [];
    if (opts.seqStart != null && opts.seqEnd != null) {
      const lo = Number(opts.seqStart), hi = Number(opts.seqEnd);
      const hits = events.filter((e) => e.kind === 'screenshot' && e.seq >= lo && e.seq <= hi);
      const all = events.filter((e) => !(e.kind === 'screenshot' && (e.seq < lo || e.seq > hi)));
      if (hits.length) {
        const a = hits[0].ts - 1000, b = hits[hits.length - 1].ts + 1000;
        inWindow = events.filter((e) => e.ts >= a && e.ts <= b);
        windowRes = { startMs: a, endMs: b, desc: 'frame seq ' + lo + '..' + hi };
      } else { inWindow = []; windowRes = { startMs: 0, endMs: 0, desc: 'frame seq ' + lo + '..' + hi }; }
      void all;
    } else {
      windowRes = resolveWindow(events, { window: opts.window, start: opts.start, end: opts.end, last: opts.last });
      inWindow = events.filter((e) => e.ts >= windowRes.startMs && e.ts <= windowRes.endMs);
    }
    if (kinds.length) inWindow = inWindow.filter((e) => kinds.includes(e.kind));

    let selected;
    if (keyword) {
      const tokens = keyword.toLowerCase().split(/\s+/).filter(Boolean);
      const hays = inWindow.map(searchableText);
      let idxs = [];
      for (let i = 0; i < inWindow.length; i++) if (tokens.every((t) => hays[i].includes(t))) idxs.push(i);
      if (!idxs.length && tokens.length > 1) {
        for (let i = 0; i < inWindow.length; i++) if (tokens.some((t) => hays[i].includes(t))) idxs.push(i);
      }
      const expanded = new Set(idxs);
      for (const i of idxs) for (const nb of [i - 1, i + 1]) if (nb >= 0 && nb < inWindow.length && inWindow[nb].kind === 'screenshot') expanded.add(nb);
      selected = [...expanded].sort((a, b) => a - b).map((i) => inWindow[i]);
    } else {
      selected = inWindow.slice();
    }
    const allLines = selected.map((e) => eventLine(e));
    const shotEvents = selected.filter((e) => e.kind === 'screenshot' && e.file);
    const framesAll = [];
    for (const e of shotEvents) {
      const abs = path.join(this.dir, e.file);
      if (fs.existsSync(abs)) framesAll.push({ path: abs, seq: e.seq, ts: e.ts, width: e.width, height: e.height });
    }
    const frames = sampleEvenly(framesAll, maxImages);
    const lines = allLines.length > maxLines ? allLines.slice(allLines.length - maxLines) : allLines;
    const header = 'Window: ' + windowRes.desc + (keyword ? ' | filter=' + JSON.stringify(keyword) : '') + ' | matched_events=' + selected.length + '/' + inWindow.length + ' | attached_screenshots=' + frames.length + '/' + framesAll.length + (allLines.length > lines.length ? ' | lines_truncated_to_last=' + maxLines : '');
    return { header, lines, frames, matchedEvents: selected.length, startMs: windowRes.startMs, endMs: windowRes.endMs, desc: windowRes.desc };
  }
  digest(opts = {}) {
    const minutes = Math.max(1, Math.min(100000, Number(opts.minutes) || 60));
    const maxChars = Math.max(200, Math.min(8000, Number(opts.maxChars) || 2400));
    const events = this.readEvents();
    if (!events.length) return 'Computer Memory 里还没有任何记录（尚未截图、记录或开启监听）。';
    const end = Date.now();
    const start = end - minutes * 60000;
    const inWin = events.filter((e) => e.ts >= start && e.ts <= end);
    if (!inWin.length) return '最近 ' + minutes + ' 分钟内没有任何 Computer Memory 记录。最近一条是 ' + fmtLocal(events[events.length - 1].ts) + '。';
    const counts = {};
    const apps = new Map();
    for (const e of inWin) {
      counts[e.kind] = (counts[e.kind] || 0) + 1;
      if (e.app) apps.set(e.app, (apps.get(e.app) || 0) + 1);
    }
    const topApps = [...apps.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([a, n]) => a + '(' + n + ')');
    let header = '最近 ' + minutes + ' 分钟：' + Object.entries(counts).map(([k, n]) => k + '=' + n).join('、');
    if (topApps.length) header += '；应用：' + topApps.join('、');
    header += '。时间 ' + fmtLocal(inWin[0].ts) + ' .. ' + fmtLocal(inWin[inWin.length - 1].ts) + '。';
    const lines = inWin.map((e) => eventLine(e, 160));
    const kept = [];
    let used = header.length + 1;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (used + lines[i].length + 1 > maxChars) break;
      kept.unshift(lines[i]);
      used += lines[i].length + 1;
    }
    if (kept.length < lines.length) kept.unshift('...（更早的 ' + (lines.length - kept.length) + ' 条已省略，可用 memory_recall 查看）');
    return header + '\n' + kept.join('\n');
  }
}

let _mem = null;
export function getMemory() {
  if (!_mem) _mem = new MemoryStore(dataDir());
  return _mem;
}
