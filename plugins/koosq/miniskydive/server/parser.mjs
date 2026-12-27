// Action grammar parser — ported from MiG-NJU/MiniSkydive src/skydive_agent/actions/parser.py (Apache-2.0).
// Lines are parsed into { verb, args, raw }. Coordinates are integers on the latest screenshot (0..W, 0..H);
// fractional 0..1 pairs are treated as 0..1000 normalized coordinates like the original parser.

const STRING_VERBS = new Set(['say', 'reply', 'answer', 'popup', 'speak', 'type', 'open_app', 'open_url', 'done', 'escalate', 'plan']);

const OVERLAY_ALIASES = {
  draw: 'pen', ink_pen: 'pen', line: 'pen', polyline: 'pen', curve: 'pen',
  highlight: 'marker', ink_marker: 'marker',
  annotate: 'label', subtitle: 'caption',
  clear_ink: 'clear', clear_overlay: 'clear', clear_draw: 'clear',
};

const OVERLAY_OPTIONS = {
  pen: new Set(['color', 'width', 'ttl']),
  marker: new Set(['color', 'width', 'ttl']),
  label: new Set(['color', 'bg', 'ttl']),
  caption: new Set(['ttl']),
  clear: new Set(),
};

export const INK_COLORS = {
  coral: '#ff6b6b', rose: '#ff4d8d', amber: '#ffb020', gold: '#f5c542', sky: '#3fa9ff', mint: '#3ddc97',
  violet: '#9b7bff', white: '#ffffff', ink: '#111827',
  red: '#ff3b30', crimson: '#dc143c', maroon: '#800000', yellow: '#ffd60a', blue: '#0a84ff', green: '#34c759',
  lime: '#a3e635', purple: '#bf5af2', pink: '#ff7ab6', magenta: '#ff2d92', orange: '#ff9f0a', peach: '#ffc9a3',
  emerald: '#10b981', cyan: '#22d3ee', teal: '#14b8a6', indigo: '#6366f1', navy: '#1e3a8a', brown: '#8b5e3c',
  chocolate: '#d2691e', tan: '#d2b48c', beige: '#f5f5dc', cream: '#fffdd0', gray: '#8e8e93', grey: '#8e8e93',
  silver: '#c0c0c0', black: '#000000',
};

function clampInt(raw) {
  const cleaned = String(raw).trim().replace(/^[(\[,]+|[)\]",]+$/g, '');
  return Math.max(0, Math.min(10000, Math.round(Number(cleaned))));
}

function parseXY(rawX, rawY) {
  const sx = String(rawX).trim().replace(/^[(\[,]+|[)\]",]+$/g, '');
  const sy = String(rawY).trim().replace(/^[(\[,]+|[)\]",]+$/g, '');
  let fx = Number(sx);
  let fy = Number(sy);
  if (!Number.isFinite(fx) || !Number.isFinite(fy)) throw new TypeError('bad coordinate');
  if (sx.includes('.') && sy.includes('.') && fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1) {
    fx *= 1000;
    fy *= 1000;
  }
  return [Math.max(0, Math.min(10000, Math.round(fx))), Math.max(0, Math.min(10000, Math.round(fy)))];
}

function cleanLine(raw) {
  let s = String(raw).trim();
  if (s.includes('<｜DSML｜') || s.includes('<|DSML|')) {
    s = s.replace(/^<[｜|]DSML[｜|]\s*invoke\s+name=["']([A-Za-z_]+)["']\s*>?\s*/, '$1 ');
    s = s.replace(/<\/?[｜|]DSML[｜|][^>]*>/g, '').trim();
  }
  for (const [a, b] of [['\u201C', '"'], ['\u201D', '"'], ['\u201E', '"'], ['\u2018', "'"], ['\u2019', "'"]]) s = s.split(a).join(b);
  s = s.replace(/^(?:[-*\u2022>]+\s*|\d+[.)]\s+|`+)/, '').trim();
  while (s.endsWith('`')) s = s.slice(0, -1).trim();
  return s;
}

function unquote(s) {
  const t = String(s).trim();
  if (t.length >= 2 && t[0] === t[t.length - 1] && (t[0] === '"' || t[0] === "'")) {
    return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\');
  }
  return t;
}

function stripInlineComment(body) {
  let quote = null;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === quote && (i === 0 || body[i - 1] !== '\\')) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '#' && (i === 0 || /\s/.test(body[i - 1]))) return body.slice(0, i).trimEnd();
  }
  return body;
}

function parseOverlayOptions(body, allowed) {
  body = stripInlineComment(body).trim();
  const args = {};
  while (body && !body.endsWith('"') && !body.endsWith("'")) {
    const m = body.match(/^(.*\S)\s+(\S+)$/s);
    if (!m) break;
    const token = m[2];
    const eq = token.indexOf('=');
    if (eq <= 0) break;
    const key = token.slice(0, eq).toLowerCase();
    const value = token.slice(eq + 1);
    if (!allowed.has(key)) break;
    if (Object.prototype.hasOwnProperty.call(args, key)) return null;
    if (key === 'color') {
      const low = value.toLowerCase();
      if (INK_COLORS[low]) args.color = low;
      else if (/^#[0-9a-fA-F]{6}$/.test(value)) args.color = value;
      else return null;
    } else if (key === 'width') {
      const w = Number(value.toLowerCase().replace(/px$/, ''));
      if (!Number.isFinite(w) || w <= 0) return null;
      args.width = w;
    } else if (key === 'ttl') {
      const t = Number(value.toLowerCase().replace(/ms$/, ''));
      if (!Number.isFinite(t) || t < 0) return null;
      args.ttl = Math.round(t);
    } else if (key === 'bg') {
      const low = value.toLowerCase();
      if (low !== 'on' && low !== 'off') return null;
      args.bg = low === 'on';
    }
    body = m[1].trimEnd();
  }
  return { body, args };
}

function sampleOverlayShape(verb, body, line) {
  const parsed = parseOverlayOptions(body, new Set(['color', 'width', 'ttl']));
  if (!parsed) return null;
  const { body: coordBody, args: opts } = parsed;
  if (!Object.keys(opts).length) return null;
  const rawTokens = coordBody.split(/\s+/).flatMap((tok) => tok.split(/[,;]+/)).filter((t) => t && t.replace(/^[(\[]+|[)\]]+$/g, ''));
  const nums = [];
  for (let t of rawTokens) {
    t = t.replace(/^[(\[]+|[)\]]+$/g, '');
    if (t.includes('=')) {
      const [k, v] = t.split(/=(.*)/s);
      if (['cx', 'cy', 'x', 'y', 'r', 'rx', 'ry', 'angle', 'deg', 'segments', 'segs'].includes(k.toLowerCase())) t = v.trim().replace(/^[(\[]+|[)\]]+$/g, '');
    }
    if (t) nums.push(t);
  }
  let pts = null;
  if (verb === 'circle' && nums.length >= 3) {
    const [cx, cy] = parseXY(nums[0], nums[1]);
    const r = Math.max(2, Math.min(2000, Math.round(Number(nums[2].replace(/[()\[\]]/g, '')))));
    const segs = nums.length >= 4 ? Math.max(12, Math.min(48, Math.round(Number(nums[3].replace(/[()\[\]]/g, ''))))) : 24;
    pts = circlePoints(cx, cy, r, segs);
  } else if (verb === 'ellipse' && nums.length >= 4) {
    const [cx, cy] = parseXY(nums[0], nums[1]);
    const rx = Math.max(2, Math.min(2000, Math.round(Number(nums[2].replace(/[()\[\]]/g, '')))));
    const ry = Math.max(2, Math.min(2000, Math.round(Number(nums[3].replace(/[()\[\]]/g, '')))));
    const angle = nums.length >= 5 ? Number(nums[4].replace(/[()\[\]]/g, '')) : 0;
    const segs = nums.length >= 6 ? Math.max(12, Math.min(48, Math.round(Number(nums[5].replace(/[()\[\]]/g, ''))))) : 24;
    pts = ellipsePoints(cx, cy, rx, ry, angle, segs);
  }
  if (!pts) return null;
  opts.points = pts;
  return { verb: 'pen', args: opts, raw: line };
}

function parseOverlay(verb, body, line) {
  if (verb === 'clear') return body.trim() ? null : { verb: 'clear', args: {}, raw: line };
  const parsed = parseOverlayOptions(body, OVERLAY_OPTIONS[verb]);
  if (!parsed) return null;
  body = parsed.body;
  const args = parsed.args;
  if (verb === 'pen' || verb === 'marker') {
    const cleaned = body.replace(/->|\u2192/g, ' ');
    const rawTokens = cleaned.split(/[\s,;\uFF0C]+/).filter(Boolean);
    const nums = [];
    for (let t of rawTokens) {
      t = t.replace(/^[()\[\]]+|[()\[\]]+$/g, '');
      if (!t) continue;
      if (/^[MLQCSZHVmlqcszhv]$/.test(t)) continue;
      if (/^[MLQCSmlqcs][+-]?\d+(?:\.\d+)?$/.test(t)) t = t.slice(1);
      nums.push(t);
    }
    if (nums.length < 4 || nums.length % 2 !== 0) return null;
    args.points = [];
    for (let i = 0; i < nums.length; i += 2) args.points.push(parseXY(nums[i], nums[i + 1]));
    return { verb, args, raw: line };
  }
  if (verb === 'label') {
    const m = body.match(/^\s*(\S+?)[\s,;\uFF0C]+(\S+?)[\s,;\uFF0C]+([\s\S]+)$/);
    if (!m) return null;
    const [x, y] = parseXY(m[1], m[2]);
    args.x = x;
    args.y = y;
    if (args.bg === undefined) args.bg = true;
    body = m[3];
  }
  const text = unquote(body);
  if (!text.trim()) return null;
  args.text = text;
  return { verb, args, raw: line };
}

export function shlexSplit(line) {
  const out = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) { quote = null; continue; }
      if (ch === '\\' && quote === '"' && i + 1 < line.length) {
        const n = line[++i];
        cur += n === 'n' ? '\n' : n === 't' ? '\t' : n;
      } else cur += ch;
    } else if (ch === '"' || ch === "'") { quote = ch; has = true; }
    else if (/\s/.test(ch)) {
      if (cur.length || has) { out.push(cur); cur = ''; has = false; }
    } else if (ch === '\\' && i + 1 < line.length) { cur += line[++i]; has = true; }
    else cur += ch;
  }
  if (quote) throw new SyntaxError('unclosed quote');
  if (cur.length || has) out.push(cur);
  return out;
}

export function parseActionLine(rawLine) {
  const line = cleanLine(rawLine);
  if (!line || line.startsWith('#') || line.startsWith('```')) return null;
  if (line.startsWith('{') && line.endsWith('}')) {
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object' && typeof obj.verb === 'string') {
        const { verb, ...rest } = obj;
        return { verb: String(verb).trim().toLowerCase(), args: rest, raw: line };
      }
    } catch { /* fall through */ }
  }
  const firstVerb = line.split(/\s+/, 1)[0].toLowerCase();
  const firstSpace = line.search(/\s/);
  const firstBody = firstSpace < 0 ? '' : line.slice(firstSpace + 1).trim();
  const overlayVerb = OVERLAY_ALIASES[firstVerb] || firstVerb;
  if (Object.prototype.hasOwnProperty.call(OVERLAY_OPTIONS, overlayVerb)) {
    try {
      return parseOverlay(overlayVerb, firstBody, line);
    } catch { return null; }
  }
  if ((firstVerb === 'circle' || firstVerb === 'ellipse') && firstBody.includes('=')) {
    try {
      const sampled = sampleOverlayShape(firstVerb, firstBody, line);
      if (sampled) return sampled;
    } catch { return null; }
  }
  if (STRING_VERBS.has(firstVerb)) {
    const m = line.match(/^\S+\s+([\s\S]+)$/);
    if (!m) return null;
    const text = unquote(m[1]);
    if (!text) return null;
    let normVerb = firstVerb;
    if (['say', 'reply', 'answer', 'popup', 'speak'].includes(firstVerb)) normVerb = 'say';
    else if (['escalate', 'plan'].includes(firstVerb)) normVerb = 'escalate';
    return { verb: normVerb, args: { text }, raw: line };
  }
  let tokens;
  try { tokens = shlexSplit(line); } catch { return null; }
  if (!tokens.length) return null;
  const verb = tokens[0].toLowerCase();
  let rest = tokens.slice(1);
  if ((verb === 'move' || verb === 'click' || verb === 'double_click' || verb === 'right_click') && rest.length === 1 && rest[0].includes(',')) {
    rest = rest[0].split(',').filter(Boolean);
  }
  try {
    if ((verb === 'move' || verb === 'click' || verb === 'double_click' || verb === 'right_click') && rest.length >= 2) {
      const [x, y] = parseXY(rest[0], rest[1]);
      const args = { x, y };
      if (verb === 'click' && rest.length >= 3) args.button = rest[2].toLowerCase();
      return { verb, args, raw: line };
    }
    if (verb === 'drag' && rest.length >= 4) {
      const [x1, y1] = parseXY(rest[0], rest[1]);
      const [x2, y2] = parseXY(rest[2], rest[3]);
      return { verb: 'drag', args: { x1, y1, x2, y2 }, raw: line };
    }
    if (['stroke', 'polyline', 'path', 'draw_path'].includes(verb) && rest.length >= 2) {
      const nums = [];
      for (const tok of rest) for (const piece of tok.split(/[,;]+/)) {
        const p = piece.replace(/^[()\[\]]+|[()\[\]]+$/g, '');
        if (p) nums.push(p);
      }
      if (nums.length >= 4) {
        const pts = [];
        for (let i = 0; i < nums.length - 1; i += 2) pts.push(parseXY(nums[i], nums[i + 1]));
        if (pts.length >= 2) return { verb: 'stroke', args: { points: pts }, raw: line };
      }
    }
    if (verb === 'circle' && rest.length >= 1) {
      const nums = rest.flatMap((tok) => tok.split(/[,;]+/)).filter((p) => p.replace(/^[()\[\]]+|[()\[\]]+$/g, ''));
      if (nums.length >= 3) {
        const [cx, cy] = parseXY(nums[0], nums[1]);
        const r = Math.max(2, Math.min(2000, Math.round(Number(nums[2].replace(/[()\[\]]/g, '')))));
        const segments = nums.length >= 4 ? Math.max(12, Math.min(72, Math.round(Number(nums[3].replace(/[()\[\]]/g, ''))))) : 36;
        return { verb: 'circle', args: { cx, cy, r, segments }, raw: line };
      }
    }
    if (verb === 'ellipse' && rest.length >= 1) {
      const nums = rest.flatMap((tok) => tok.split(/[,;]+/)).filter((p) => p.replace(/^[()\[\]]+|[()\[\]]+$/g, ''));
      if (nums.length >= 4) {
        const [cx, cy] = parseXY(nums[0], nums[1]);
        const rx = Math.max(2, Math.min(2000, Math.round(Number(nums[2].replace(/[()\[\]]/g, '')))));
        const ry = Math.max(2, Math.min(2000, Math.round(Number(nums[3].replace(/[()\[\]]/g, '')))));
        const angle = nums.length >= 5 ? Number(nums[4].replace(/[()\[\]]/g, '')) : 0;
        const segments = nums.length >= 6 ? Math.max(12, Math.min(72, Math.round(Number(nums[5].replace(/[()\[\]]/g, ''))))) : 36;
        return { verb: 'ellipse', args: { cx, cy, rx, ry, angle, segments }, raw: line };
      }
    }
    if ((verb === 'mouse_down' || verb === 'mouse_up') && rest.length >= 2) {
      const [x, y] = parseXY(rest[0], rest[1]);
      return { verb, args: { x, y }, raw: line };
    }
    if (verb === 'scroll' && rest.length >= 4) {
      const [x, y] = parseXY(rest[0], rest[1]);
      const dx = Math.round(Number(rest[2].replace(/[(),\[\]]/g, '')));
      const dy = Math.round(Number(rest[3].replace(/[(),\[\]]/g, '')));
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
      return { verb: 'scroll', args: { x, y, dx, dy }, raw: line };
    }
    if ((verb === 'press' || verb === 'hotkey') && rest.length >= 1) {
      const keys = rest[0].split('+').map((k) => k.trim().toLowerCase()).filter(Boolean);
      if (!keys.length) return null;
      return { verb, args: { keys }, raw: line };
    }
    if (verb === 'wait' && rest.length >= 1) {
      const ms = Math.round(Number(rest[0]));
      if (!Number.isFinite(ms)) return null;
      return { verb: 'wait', args: { ms: Math.max(0, Math.min(10000, ms)) }, raw: line };
    }
    if (verb === 'noop') return { verb: 'noop', args: {}, raw: line };
    if (verb === 'escalate' || verb === 'plan') return { verb: 'escalate', args: { text: rest.join(' ').trim() || 'hand off to slow planner' }, raw: line };
  } catch { return null; }
  return null;
}

export function parseCommands(input) {
  let lines = [];
  if (Array.isArray(input)) lines = input.map((v) => String(v));
  else if (typeof input === 'string') lines = input.split(/\r?\n/);
  const out = [];
  for (const ln of lines) {
    const cmd = parseActionLine(ln);
    if (cmd) out.push(cmd);
  }
  return out;
}

// ---------- Geometry ----------
export function catmullRomSmooth(pts) {
  if (pts.length < 3) {
    if (pts.length === 2) {
      const [[ax, ay], [bx, by]] = pts;
      const n = Math.max(2, Math.min(24, Math.trunc(Math.hypot(bx - ax, by - ay) / 8)));
      const out = [];
      for (let i = 0; i <= n; i++) out.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
      return out;
    }
    return pts.slice();
  }
  const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 4;
  const out = [pts[0]];
  const m = pts.length;
  for (let i = 0; i < m - 1; i++) {
    const p0 = closed && i === 0 ? pts[(i - 1 + (m - 1)) % (m - 1)] : pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = closed && i === m - 2 ? pts[1] : pts[Math.min(m - 1, i + 2)];
    const dist = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(3, Math.min(18, Math.trunc(dist / 8)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  return out;
}

export function circlePoints(cx, cy, r, segments = 36) {
  const segs = Math.max(12, Math.min(72, Math.trunc(segments)));
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const th = (2 * Math.PI * i) / segs;
    pts.push([Math.round(cx + r * Math.cos(th)), Math.round(cy + r * Math.sin(th))]);
  }
  return pts;
}

export function ellipsePoints(cx, cy, rx, ry, angleDeg = 0, segments = 36) {
  const segs = Math.max(12, Math.min(72, Math.trunc(segments)));
  const rad = (Number(angleDeg) * Math.PI) / 180;
  const ca = Math.cos(rad), sa = Math.sin(rad);
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const th = (2 * Math.PI * i) / segs;
    const lx = rx * Math.cos(th), ly = ry * Math.sin(th);
    pts.push([Math.round(cx + lx * ca - ly * sa), Math.round(cy + lx * sa + ly * ca)]);
  }
  return pts;
}

export function colorToHex(nameOrHex, fallback = '#ff6b6b') {
  if (!nameOrHex) return fallback;
  const key = String(nameOrHex).toLowerCase();
  if (INK_COLORS[key]) return INK_COLORS[key];
  if (/^#[0-9a-fA-F]{6}$/.test(String(nameOrHex))) return String(nameOrHex);
  return fallback;
}
