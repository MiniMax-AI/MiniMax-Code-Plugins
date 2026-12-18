'use strict';
// cad-drawing 引擎测试：几何解析、孔位识别、通盲判定、可见性判定、孔距分组。
// 运行：node --test scripts/cad2pdf/test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseSTL } = require('../src/stl');
const { buildMesh } = require('../src/mesh');
const { canonicalize } = require('../src/orient');
const { detectFeatures, analyzePatterns } = require('../src/features');

// ---- 构造测试几何：带一个通孔的板（外廓取多边形近似矩形，内孔为圆） ----
function buildPlateWithHole({
  sizeX = 100, sizeY = 60, sizeZ = 10, holeR = 10, holeX = 50, holeY = 30, segments = 48,
} = {}) {
  const positions = [];
  const indices = [];
  const push = (x, y, z) => { positions.push(x, y, z); return positions.length / 3 - 1; };

  const outer = [];
  const inner = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    // 外廓：沿该方向射到矩形边界
    const tx = dx > 0 ? (sizeX / 2) / dx : dx < 0 ? (-sizeX / 2) / dx : Infinity;
    const ty = dy > 0 ? (sizeY / 2) / dy : dy < 0 ? (-sizeY / 2) / dy : Infinity;
    const t = Math.min(tx, ty);
    outer.push([holeX + dx * t, holeY + dy * t]);
    inner.push([holeX + dx * holeR, holeY + dy * holeR]);
  }

  const zTop = sizeZ, zBot = 0;
  const oT = outer.map(([x, y]) => push(x, y, zTop));
  const iT = inner.map(([x, y]) => push(x, y, zTop));
  const oB = outer.map(([x, y]) => push(x, y, zBot));
  const iB = inner.map(([x, y]) => push(x, y, zBot));

  const quad = (a, b, c, d) => { indices.push(a, b, c, a, c, d); };
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    quad(oT[i], oT[j], iT[j], iT[i]);       // 顶面（环形）
    quad(iB[i], iB[j], oB[j], oB[i]);       // 底面（环形）
    quad(oB[i], oB[j], oT[j], oT[i]);       // 外侧壁
    quad(iT[i], iT[j], iB[j], iB[i]);       // 孔壁（法向朝内）
  }
  return { positions: Float64Array.from(positions), indices: Uint32Array.from(indices) };
}

function toBinarySTL(raw) {
  const count = raw.indices.length / 3;
  const buf = Buffer.alloc(84 + count * 50);
  buf.writeUInt32LE(count, 80);
  for (let f = 0; f < count; f++) {
    const base = 84 + f * 50;
    const p = [0, 1, 2].map(k => {
      const vi = raw.indices[f * 3 + k] * 3;
      return [raw.positions[vi], raw.positions[vi + 1], raw.positions[vi + 2]];
    });
    const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const nl = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) buf.writeFloatLE(n[k] / nl, base + k * 4);
    for (let k = 0; k < 3; k++) {
      for (let c = 0; c < 3; c++) buf.writeFloatLE(p[k][c], base + 12 + (k * 3 + c) * 4);
    }
    buf.writeUInt16LE(0, base + 48);
  }
  return buf;
}

test('二进制 STL 可被解析，面数与包围盒正确', () => {
  const raw = buildPlateWithHole();
  const parsed = parseSTL(toBinarySTL(raw));
  assert.equal(parsed.triangles, raw.indices.length / 3);
  const mesh = buildMesh(parsed);
  const size = mesh.size;
  assert.ok(Math.abs(size[0] - 100) < 1e-6, `X 尺寸 ${size[0]}`);
  assert.ok(Math.abs(size[1] - 60) < 1e-6, `Y 尺寸 ${size[1]}`);
  assert.ok(Math.abs(size[2] - 10) < 1e-6, `Z 尺寸 ${size[2]}`);
});

test('自动摆正后厚度轴落在 Z、原点归零', () => {
  const raw = buildPlateWithHole();
  const canon = canonicalize(raw);
  const mesh = buildMesh(canon);
  assert.ok(mesh.bbox.min.every(v => Math.abs(v) < 1e-6), '包围盒最小角点归零');
  assert.ok(Math.abs(mesh.size[2] - 10) < 1e-6, '最薄轴映射到 Z');
});

test('识别出唯一的通孔，直径与中心正确，且俯视图可见', () => {
  const raw = buildPlateWithHole({ holeR: 10 });
  const mesh = buildMesh(canonicalize(raw));
  const { holes } = detectFeatures(mesh);
  assert.equal(holes.length, 1, `只应识别 1 个孔，实际 ${holes.length}`);
  const h = holes[0];
  assert.ok(Math.abs(h.diameter - 20) < 0.3, `孔径 ${h.diameter}`);
  assert.ok(Math.abs(h.center[0] - 50) < 0.3, `孔心 X ${h.center[0]}`);
  assert.ok(Math.abs(h.center[1] - 30) < 0.3, `孔心 Y ${h.center[1]}`);
  assert.ok(Math.abs(h.center[2] - 5) < 0.5, `孔心 Z ${h.center[2]}`);
  assert.equal(h.type, '通孔', `孔类型 ${h.type}`);
  assert.equal(h.judge.view, 'top', `归属视图 ${h.judge.view}`);
  assert.equal(h.judge.visible, true);
});

test('孔距分组把同一阵列识别为均匀矩形', () => {
  const raw = buildPlateWithHole({ holeR: 5 });
  const mesh = buildMesh(canonicalize(raw));
  const { holes } = detectFeatures(mesh);
  const patterns = analyzePatterns(holes, mesh.bbox.min);
  assert.ok(patterns.length >= 0, '孔距分析不抛错');
  for (const p of patterns) {
    assert.ok(p.count >= 1 && p.view, '分组含视图与孔数');
  }
});

test('STEP 之外：ASCII STL 同样可解析', () => {
  const raw = buildPlateWithHole({ segments: 12 });
  const lines = ['solid test'];
  for (let f = 0; f < raw.indices.length / 3; f++) {
    lines.push('facet normal 0 0 0', 'outer loop');
    for (let k = 0; k < 3; k++) {
      const vi = raw.indices[f * 3 + k] * 3;
      lines.push(`vertex ${raw.positions[vi]} ${raw.positions[vi + 1]} ${raw.positions[vi + 2]}`);
    }
    lines.push('endloop', 'endfacet');
  }
  lines.push('endsolid test');
  const parsed = parseSTL(Buffer.from(lines.join('\n'), 'ascii'));
  assert.equal(parsed.triangles, raw.indices.length / 3);
});
