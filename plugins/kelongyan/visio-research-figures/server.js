#!/usr/bin/env node
'use strict';

/**
 * visio-figures MCP server (stdio, JSON-RPC 2.0, newline-delimited).
 *
 * Exposes tools that drive Microsoft Visio through COM automation on Windows to
 * build publication-ready architecture figures for deep-learning papers
 * (person re-identification focus), and to export them as .vsdx / SVG / high-DPI PNG.
 *
 * The Visio COM work itself is delegated to scripts/visio-render.ps1, which
 * receives a JSON "render plan" and returns a JSON result on stdout.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const SERVER_NAME = 'visio-figures';
const SERVER_VERSION = '1.0.0';
const PROTOCOL_VERSION = '2024-11-05';

const PLUGIN_ROOT = __dirname;
const RENDER_SCRIPT = path.join(PLUGIN_ROOT, 'scripts', 'visio-render.ps1');

/* ------------------------------------------------------------------ utils */

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function reply(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  send({ jsonrpc: '2.0', id, error: err });
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Default output directory for generated figures.
 *
 * Never the current working directory: the runtime launches this server with the
 * package root as its working directory, so cwd would write figures into the
 * Plugin package itself and consume its file and entry budget.
 */
function defaultOutDir() {
  const candidates = [];
  if (process.env.MCODE_PLUGIN_DATA) {
    candidates.push(path.join(process.env.MCODE_PLUGIN_DATA, 'visio-research-figures', 'output'));
  }
  candidates.push(path.join(os.homedir(), '.minimax', 'v2', 'plugin-data', 'visio-research-figures', 'output'));
  candidates.push(path.join(os.tmpdir(), 'visio-research-figures', 'output'));

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch (_) { /* try the next candidate */ }
  }
  return os.tmpdir();
}

function ensureParent(filePath) {
  const dir = path.dirname(filePath);
  if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/* --------------------------------------------------- render plan building */

/**
 * Turn the high-level figure spec (blocks / edges / groups) into the primitive
 * list understood by scripts/visio-render.ps1.
 *
 * Coordinates in the spec are in inches with a TOP-LEFT origin (y grows down),
 * which matches how figures are normally described and how SVG/PNG look.
 */
function buildRenderPlan(spec) {
  const canvas = spec.canvas || {};
  const widthIn = isFiniteNumber(canvas.width_in) ? canvas.width_in : 7.0;
  const heightIn = isFiniteNumber(canvas.height_in) ? canvas.height_in : 4.5;

  const primitives = [];
  const blocks = Array.isArray(spec.blocks) ? spec.blocks : [];
  const edges = Array.isArray(spec.edges) ? spec.edges : [];
  const annotations = Array.isArray(spec.annotations) ? spec.annotations : [];

  const byId = new Map();
  for (const b of blocks) {
    if (b && typeof b.id === 'string') byId.set(b.id, b);
  }

  // Count how many edges touch each side of each block, so anchors can be
  // staggered along the border instead of collapsing onto one arrowhead.
  const inCount = new Map();
  const outCount = new Map();
  const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    bump(outCount, e.from);
    bump(inCount, e.to);
  }
  const inSeen = new Map();
  const outSeen = new Map();

  for (const b of blocks) {
    const style = Object.assign({}, b.style || {});
    if (b.fill) style.fill = b.fill;
    if (b.stroke) style.stroke = b.stroke;
    if (b.text_color) style.color = b.text_color;

    const base = {
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      label: b.label || '',
      style,
    };
    if (b.id) base.name = String(b.id);

    switch (b.shape) {
      case 'ellipse':
        primitives.push(Object.assign({ type: 'ellipse' }, base));
        break;
      case 'diamond':
        primitives.push(Object.assign({ type: 'diamond' }, base));
        break;
      case 'text':
        primitives.push(Object.assign({ type: 'text' }, base));
        break;
      default:
        primitives.push(Object.assign({ type: 'rect' }, base));
    }
  }

  // Edges: straight connectors between block borders.
  for (const e of edges) {
    const from = byId.get(e.from);
    const to = byId.get(e.to);
    if (!from || !to) continue;

    const style = Object.assign({}, e.style || {});
    if (e.color) style.stroke = e.color;
    if (e.dashed !== undefined) style.dashed = !!e.dashed;
    if (e.arrow !== undefined) style.arrow = !!e.arrow;

    const outIndex = outSeen.get(from.id) || 0;
    const inIndex = inSeen.get(to.id) || 0;
    outSeen.set(from.id, outIndex + 1);
    inSeen.set(to.id, inIndex + 1);
    const outTotal = outCount.get(from.id) || 1;
    const inTotal = inCount.get(to.id) || 1;

    const [x1, y1] = anchorPoint(from, to, 'out', outIndex, outTotal);
    const [x2, y2] = anchorPoint(from, to, 'in', inIndex, inTotal);

    if (e.label) {
      // Edge label sits above the midpoint of the connector.
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const lw = 0.18 * Math.max(2, String(e.label).length);
      primitives.push({
        type: 'text',
        x: mx - lw / 2,
        y: my - 0.30,
        w: lw,
        h: 0.24,
        label: String(e.label),
        style: Object.assign({ font_size_pt: 7.5, align: 'center' }, e.label_style || {}),
      });
    }

    const primitiveType = e.orthogonal ? 'polyline' : 'line';
    const points = e.orthogonal
      ? orthogonalPoints(from, to, outIndex, outTotal, inIndex, inTotal)
      : [x1, y1, x2, y2];
    primitives.push(Object.assign({ type: primitiveType, points }, { style }));
  }

  for (const a of annotations) {
    primitives.push({
      type: 'text',
      x: a.x,
      y: a.y,
      w: a.w,
      h: a.h || 0.24,
      label: a.text || a.label || '',
      style: Object.assign({ font_size_pt: 8, align: 'left' }, a.style || {}),
    });
  }

  return { canvas: { width_in: widthIn, height_in: heightIn }, primitives };
}

/** Anchor on the border of `from` that faces `to`. */
/**
 * Anchor on the border of `from` that faces `to`.
 * `which` = 'out' returns the point on `from`; 'in' returns the point on `to`.
 *
 * `index` / `total` stagger the anchor along the border when several edges
 * share the same side, so they do not collapse into one arrowhead.
 */
function anchorPoint(from, to, which, index, total) {
  const idx = index || 0;
  const tot = Math.max(1, total || 1);
  // Spread the anchors over the middle 60% of the border.
  const spread = tot > 1 ? 0.6 / (tot - 1) : 0;
  const offset = tot > 1 ? -0.3 + idx * spread : 0;

  const fcX = from.x + from.w / 2;
  const fcY = from.y + from.h / 2;
  const tcX = to.x + to.w / 2;
  const tcY = to.y + to.h / 2;
  const dx = tcX - fcX;
  const dy = tcY - fcY;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const right = dx >= 0;
    if (which === 'out') return [right ? from.x + from.w : from.x, fcY + offset * from.h];
    return [right ? to.x : to.x + to.w, tcY + offset * to.h];
  }
  const down = dy >= 0;
  if (which === 'out') return [fcX + offset * from.w, down ? from.y + from.h : from.y];
  return [tcX + offset * to.w, down ? to.y : to.y + to.h];
}

/** L-shaped (orthogonal) connector points between two blocks. */
function orthogonalPoints(from, to, outIndex, outTotal, inIndex, inTotal) {
  const [x1, y1] = anchorPoint(from, to, 'out', outIndex, outTotal);
  const [x2, y2] = anchorPoint(from, to, 'in', inIndex, inTotal);
  const midX = (x1 + x2) / 2;
  if (Math.abs(x1 - x2) < 1e-9 || Math.abs(y1 - y2) < 1e-9) return [x1, y1, x2, y2];
  return [x1, y1, midX, y1, midX, y2, x2, y2];
}

/* ------------------------------------------------------- Visio invocation */

function runVisio(args, timeoutMs) {
  return runScript(RENDER_SCRIPT, args, timeoutMs);
}

function runScript(scriptPath, args, timeoutMs) {
  return new Promise((resolve) => {
    const powershell = process.env.SystemRoot
      ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      : 'powershell.exe';

    const child = spawn(
      powershell,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath].concat(args),
      { windowsHide: true }
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch (_) { /* ignore */ }
      resolve({ ok: false, error: `Visio automation timed out after ${timeoutMs}ms` });
    }, timeoutMs || 120000);

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, error: `Failed to start PowerShell: ${err.message}` });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const text = stdout.trim();
      let parsed = null;
      if (text) {
        const lastLine = text.split(/\r?\n/).filter(Boolean).pop();
        try { parsed = JSON.parse(lastLine); } catch (_) { parsed = null; }
      }
      if (parsed && parsed.ok) {
        resolve(parsed);
        return;
      }
      if (parsed && parsed.error) {
        resolve({ ok: false, error: parsed.error });
        return;
      }
      resolve({
        ok: false,
        error: stderr.trim() || `Visio automation failed (exit code ${code})`,
      });
    });
  });
}

/* ------------------------------------------------------------- MCP methods */

const TOOLS = [
  {
    name: 'visio_create_figure',
    description:
      'Create a publication-ready architecture figure for a deep-learning paper using Microsoft Visio. ' +
      'Takes a declarative spec (blocks with text/colors, connectors, annotations) and writes a .vsdx file, ' +
      'optionally exporting SVG and a high-DPI PNG (300/600 dpi) suitable for LaTeX/Word submission. ' +
      'Use for network diagrams, training pipelines, and ablation schematics.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Figure title used as the Visio document name.' },
        canvas: {
          type: 'object',
          description: 'Figure canvas size in inches (top-left origin, y grows down).',
          properties: {
            width_in: { type: 'number', description: 'Canvas width in inches. Typical: 3.5 (single column) or 7.0 (double column).' },
            height_in: { type: 'number', description: 'Canvas height in inches.' },
          },
        },
        blocks: {
          type: 'array',
          description: 'Figure blocks (boxes). Each block is a rectangle, ellipse, diamond, or text-only label.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Unique id; connectors reference it.' },
              label: { type: 'string', description: 'Text inside the block. Use "\\n" for line breaks.' },
              shape: { type: 'string', enum: ['rect', 'ellipse', 'diamond', 'text'], description: 'Block shape. Default: rect.' },
              x: { type: 'number', description: 'Left edge in inches (top-left origin).' },
              y: { type: 'number', description: 'Top edge in inches (top-left origin).' },
              w: { type: 'number', description: 'Width in inches.' },
              h: { type: 'number', description: 'Height in inches.' },
              fill: { type: 'string', description: 'Fill color as #RRGGBB.' },
              stroke: { type: 'string', description: 'Border color as #RRGGBB.' },
              text_color: { type: 'string', description: 'Label color as #RRGGBB.' },
            },
            required: ['label', 'x', 'y', 'w', 'h'],
          },
        },
        edges: {
          type: 'array',
          description: 'Connectors between blocks.',
          items: {
            type: 'object',
            properties: {
              from: { type: 'string', description: 'Source block id.' },
              to: { type: 'string', description: 'Target block id.' },
              label: { type: 'string', description: 'Optional text on the connector.' },
              color: { type: 'string', description: 'Connector color as #RRGGBB.' },
              dashed: { type: 'boolean', description: 'Use a dashed line.' },
              orthogonal: { type: 'boolean', description: 'Use an L-shaped (orthogonal) connector.' },
            },
            required: ['from', 'to'],
          },
        },
        annotations: {
          type: 'array',
          description: 'Free-floating text (captions, legends, brace labels).',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'Annotation text.' },
              x: { type: 'number', description: 'Left edge in inches.' },
              y: { type: 'number', description: 'Top edge in inches.' },
              w: { type: 'number', description: 'Width in inches.' },
              h: { type: 'number', description: 'Height in inches.' },
            },
            required: ['text', 'x', 'y', 'w'],
          },
        },
        out_dir: { type: 'string', description: 'Directory for generated files. Defaults to the Plugin output directory.' },
        basename: { type: 'string', description: 'Output file base name without extension. Defaults to the title.' },
        export_svg: { type: 'boolean', description: 'Also export a vector .svg (recommended for LaTeX). Default true.' },
        export_png: { type: 'boolean', description: 'Also export a raster .png. Default true.' },
        png_dpi: { type: 'integer', description: 'PNG resolution in dpi: 300 or 600. Default 300.' },
      },
      required: ['blocks'],
    },
  },
  {
    name: 'visio_export_figure',
    description:
      'Export an existing .vsdx figure to SVG and/or high-DPI PNG using Microsoft Visio. ' +
      'Use after editing the .vsdx by hand, or to re-export at a different resolution.',
    inputSchema: {
      type: 'object',
      properties: {
        vsdx_path: { type: 'string', description: 'Absolute path of the .vsdx file to export.' },
        out_dir: { type: 'string', description: 'Directory for exported files.' },
        basename: { type: 'string', description: 'Output base name without extension. Defaults to the .vsdx name.' },
        export_svg: { type: 'boolean', description: 'Export .svg. Default true.' },
        export_png: { type: 'boolean', description: 'Export .png. Default true.' },
        png_dpi: { type: 'integer', description: 'PNG resolution in dpi: 300 or 600. Default 300.' },
      },
      required: ['vsdx_path'],
    },
  },
  {
    name: 'visio_list_stencils',
    description:
      'List the Microsoft Visio shape masters (stencils) available on this machine, so a figure can reuse ' +
      'standard Visio shapes (flowchart, network, UML) instead of hand-built rectangles.',
    inputSchema: {
      type: 'object',
      properties: {
        filter: { type: 'string', description: 'Optional case-insensitive substring filter on stencil file names, e.g. "flow" or "network".' },
        stencil_names: { type: 'string', description: 'Optional comma-separated stencil names to expand, e.g. "FLOWCHART_M,NETWORK_M". Returns the master shapes inside them.' },
      },
    },
  },
];

async function handleToolCall(name, args) {
  const a = args || {};

  if (name === 'visio_create_figure') {
    const blocks = Array.isArray(a.blocks) ? a.blocks : [];
    if (blocks.length === 0) {
      return { ok: false, error: 'At least one block is required.' };
    }
    for (const b of blocks) {
      for (const k of ['x', 'y', 'w', 'h']) {
        if (!isFiniteNumber(b[k])) {
          return { ok: false, error: `Block "${b.id || b.label || '?'}" is missing numeric "${k}".` };
        }
      }
    }

    const plan = buildRenderPlan(a);
    const outDir = a.out_dir ? String(a.out_dir) : defaultOutDir();
    ensureParent(path.join(outDir, 'x'));
    const rawBase = a.basename || a.title || 'figure';
    const basename = String(rawBase).replace(/[\\/:*?"<>|]/g, '_').trim() || 'figure';

    const vsdxPath = path.join(outDir, basename + '.vsdx');
    const svgPath = a.export_svg === false ? '' : path.join(outDir, basename + '.svg');
    const pngPath = a.export_png === false ? '' : path.join(outDir, basename + '.png');
    const dpi = [150, 300, 600].includes(Number(a.png_dpi)) ? Number(a.png_dpi) : 300;

    const planPath = path.join(os.tmpdir(), `visio-plan-${process.pid}-${Date.now()}.json`);
    const resultPath = path.join(os.tmpdir(), `visio-result-${process.pid}-${Date.now()}.json`);
    fs.writeFileSync(planPath, JSON.stringify(plan), 'utf8');

    try {
      const res = await runVisio([
        '-PlanPath', planPath,
        '-VsdxPath', vsdxPath,
        '-ResultPath', resultPath,
        '-Mode', 'render',
        '-ExportSvg', svgPath,
        '-ExportPng', pngPath,
        '-PngDpi', String(dpi),
      ], 180000);

      if (!res.ok) return { ok: false, error: res.error };

      const outputs = { vsdx: vsdxPath };
      if (svgPath && fs.existsSync(svgPath)) outputs.svg = svgPath;
      if (pngPath && fs.existsSync(pngPath)) outputs.png = pngPath;
      if (fs.existsSync(resultPath)) {
        try { fs.unlinkSync(resultPath); } catch (_) { /* ignore */ }
      }
      return {
        ok: true,
        title: a.title || basename,
        canvas: plan.canvas,
        block_count: blocks.length,
        edge_count: (a.edges || []).length,
        png_dpi: dpi,
        outputs,
      };
    } finally {
      try { fs.unlinkSync(planPath); } catch (_) { /* ignore */ }
      try { fs.unlinkSync(resultPath); } catch (_) { /* ignore */ }
    }
  }

  if (name === 'visio_export_figure') {
    const vsdxPath = String(a.vsdx_path || '');
    if (!vsdxPath || !fs.existsSync(vsdxPath)) {
      return { ok: false, error: `vsdx_path not found: ${vsdxPath || '(empty)'}` };
    }
    const outDir = a.out_dir ? String(a.out_dir) : path.dirname(vsdxPath);
    ensureParent(path.join(outDir, 'x'));
    const basename = a.basename
      ? String(a.basename).replace(/[\\/:*?"<>|]/g, '_')
      : path.basename(vsdxPath, path.extname(vsdxPath));
    const svgPath = a.export_svg === false ? '' : path.join(outDir, basename + '.svg');
    const pngPath = a.export_png === false ? '' : path.join(outDir, basename + '.png');
    const dpi = [150, 300, 600].includes(Number(a.png_dpi)) ? Number(a.png_dpi) : 300;

    const res = await runVisio([
      '-PlanPath', '',
      '-VsdxPath', vsdxPath,
      '-Mode', 'export',
      '-ExportSvg', svgPath,
      '-ExportPng', pngPath,
      '-PngDpi', String(dpi),
    ], 180000);

    if (!res.ok) return { ok: false, error: res.error };
    const outputs = {};
    if (svgPath && fs.existsSync(svgPath)) outputs.svg = svgPath;
    if (pngPath && fs.existsSync(pngPath)) outputs.png = pngPath;
    return { ok: true, png_dpi: dpi, outputs };
  }

  if (name === 'visio_list_stencils') {
    const resultPath = path.join(os.tmpdir(), `visio-stencils-${process.pid}-${Date.now()}.json`);
    const args = ['-ResultPath', resultPath];
    if (a.filter) args.push('-Filter', String(a.filter));
    if (a.stencil_names) args.push('-StencilNames', String(a.stencil_names));
    try {
      const res = await runScript(path.join(PLUGIN_ROOT, 'scripts', 'visio-stencils.ps1'),
        args, 120000);
      if (!res.ok) return { ok: false, error: res.error };
      const stencils = res.stencils || [];
      const masters = res.masters || [];
      let out = { ok: true, total: res.total, count: stencils.length };
      if (a.filter) {
        out.filter = String(a.filter);
      }
      out.stencils = stencils.slice(0, 200);
      if (masters.length > 0) out.masters = masters.slice(0, 300);
      return out;
    } finally {
      try { fs.unlinkSync(resultPath); } catch (_) { /* ignore */ }
    }
  }

  return { ok: false, error: `Unknown tool: ${name}` };
}

/* ---------------------------------------------------------- JSON-RPC loop */

let initialized = false;

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  switch (method) {
    case 'initialize':
      initialized = true;
      reply(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      });
      return;
    case 'notifications/initialized':
      return;
    case 'ping':
      if (id !== undefined) reply(id, {});
      return;
    case 'tools/list':
      reply(id, { tools: TOOLS });
      return;
    case 'tools/call':
      handleToolCall(params && params.name, params && params.arguments || {})
        .then((result) => {
          const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
          reply(id, { content: [{ type: 'text', text }] });
        })
        .catch((err) => {
          reply(id, { content: [{ type: 'text', text: `Tool error: ${err && err.message ? err.message : String(err)}` }], isError: true });
        });
      return;
    default:
      if (id !== undefined) replyError(id, -32601, `Method not found: ${method}`);
  }
}

let buffer = '';

function startStdioLoop() {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      try {
        handleMessage(JSON.parse(line));
      } catch (err) {
        send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${err.message}` } });
      }
    }
  });

  process.stdin.on('end', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

if (require.main === module) startStdioLoop();

module.exports = { buildRenderPlan, TOOLS, handleToolCall, anchorPoint, orthogonalPoints };
