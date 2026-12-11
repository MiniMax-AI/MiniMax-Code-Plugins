'use strict';
// cad2pdf 核心库：供命令行与 MCP 服务共同调用。
// 职责：解析几何 → 自动摆正 → 孔位识别与判定 → 孔距分析 → 产出 PDF / CSV / JSON。

const fs = require('fs');
const path = require('path');
const { parseSTL } = require('./stl');
const { parse3MF } = require('./mf3mf');
const { loadSTEP } = require('./step');
const { buildMesh } = require('./mesh');
const { canonicalize } = require('./orient');
const { detectFeatures, analyzePatterns } = require('./features');
const { buildView } = require('./views');
const { renderPDF } = require('./pdfout');

async function loadModel(input) {
  const ext = path.extname(input).toLowerCase();
  if (ext === '.stl') return parseSTL(fs.readFileSync(input));
  if (ext === '.3mf') return parse3MF(fs.readFileSync(input));
  if (ext === '.step' || ext === '.stp' || ext === '.iges' || ext === '.igs') return await loadSTEP(input);
  throw new Error('仅支持 .stl / .3mf / .step / .stp / .iges / .igs，当前：' + ext);
}

// 解析 + 识别 + 判定（不落盘）
async function analyze(input, opts = {}) {
  const raw = await loadModel(input);
  const canon = canonicalize(raw, { orient: opts.orient || 'auto' });
  const mesh = buildMesh(canon);
  const feat = detectFeatures(mesh);
  const holes = feat.holes;
  const patterns = analyzePatterns(holes, mesh.bbox.min);

  const viewKeys = ['top', 'front', 'left'];
  const views = viewKeys.map(k => buildView(mesh, k));
  const need = new Set();
  for (const h of holes) {
    if (!h.judge) continue;
    if (!h.judge.view) { need.add('bottom'); continue; }
    if (!viewKeys.includes(h.judge.view)) need.add(h.judge.view);
  }
  const extraViews = [...need].map(k => buildView(mesh, k));

  return {
    raw, mesh, holes, patterns, views, extraViews,
    bosses: feat.bosses,
    transform: canon.transform,
    counts: {
      faces: mesh.faces.length,
      holes: holes.length,
      bosses: feat.bosses.length,
      visible: holes.filter(h => h.judge && h.judge.visible).length,
      needFlip: holes.filter(h => h.judge && !h.judge.visible && h.judge.view).length,
      invisible: holes.filter(h => h.judge && !h.judge.view).length,
    },
  };
}

// 解析 + 识别 + 出图（落盘）
async function convert(input, opts = {}) {
  const res = await analyze(input, opts);
  const size = res.mesh.size;
  const name = opts.name || path.basename(input).replace(/\.[^.]+$/, '');
  const outDir = path.resolve(opts.outputDir || path.dirname(input));
  fs.mkdirSync(outDir, { recursive: true });

  const meta = {
    name,
    source: path.basename(input),
    sizeText: `${size[0].toFixed(2)} × ${size[1].toFixed(2)} × ${size[2].toFixed(2)} mm`,
    date: new Date().toISOString().slice(0, 10),
    triangles: res.raw.triangles,
    orientation: res.transform.description,
  };

  const pdfPath = path.join(outDir, `${name}_打印图.pdf`);
  await renderPDF({
    meta, views: res.views, holes: res.holes, patterns: res.patterns,
    extraViews: res.extraViews, outPath: pdfPath,
  });

  const csvPath = path.join(outDir, `${name}_孔位明细.csv`);
  const csv = ['编号,类型,直径mm,深度mm,X坐标mm,Y坐标mm,Z坐标mm,归属视图,可见性判定'];
  for (const h of res.holes) {
    csv.push([
      h.label, h.type, h.diameter.toFixed(2), h.length.toFixed(2),
      h.center[0].toFixed(2), h.center[1].toFixed(2), h.center[2].toFixed(2),
      h.judge && h.judge.viewName ? h.judge.viewName : '—',
      h.judge ? h.judge.reason : '',
    ].join(','));
  }
  fs.writeFileSync(csvPath, '\ufeff' + csv.join('\r\n'), 'utf8');

  const jsonPath = path.join(outDir, `${name}_特征.json`);
  const report = {
    meta,
    bbox: res.mesh.bbox,
    transform: res.transform,
    counts: res.counts,
    holes: res.holes.map(h => ({
      label: h.label, type: h.type, diameter: +h.diameter.toFixed(3), depth: +h.length.toFixed(3),
      center: h.center.map(x => +x.toFixed(3)), judge: h.judge,
    })),
    bosses: res.bosses.map(b => ({
      label: b.label, diameter: +b.diameter.toFixed(3), center: b.center.map(x => +x.toFixed(3)),
    })),
    patterns: res.patterns,
    extraViews: res.extraViews.map(v => v.key),
  };
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');

  return {
    meta, counts: res.counts,
    pdfPath, csvPath, jsonPath,
    holes: res.holes.map(h => ({
      label: h.label, type: h.type, diameter: +h.diameter.toFixed(2), depth: +h.length.toFixed(2),
      x: +h.center[0].toFixed(2), y: +h.center[1].toFixed(2), z: +h.center[2].toFixed(2),
      view: h.judge && h.judge.viewName ? h.judge.viewName : '—',
      judge: h.judge ? h.judge.reason : '',
    })),
    patterns: res.patterns.map(p => ({
      view: p.view, count: p.count, diameter: +p.diameter.toFixed(2),
      du: p.uniformDu, dv: p.uniformDv,
    })),
    extraViews: res.extraViews.map(v => v.key),
  };
}

module.exports = { analyze, convert, loadModel };
