'use strict';
// 特征识别：圆柱面拟合 → 孔 / 凸台分类 → 通孔盲孔判定 → 三视图可见性判断 → 孔距阵列分析。

const M = require('./mesh');

const CREASE = 0.90;           // 折边判定余弦阈值
const CYL_SPREAD_MIN = 0.15;   // 法向在垂直轴平面上的展开度下限（区分平面与圆柱面）
const CYL_AXIS_MAX = 0.06;     // 法向垂直于轴线的程度上限
const MIN_RADIUS = 0.4;        // 最小有效半径 mm
const MIN_AREA = 1.0;          // 区域最小面积 mm^2

// 主视/俯视/左视的观察方向（从物体指向观察者）
const VIEW_DIRS = {
  top: [0, 0, 1],
  front: [0, -1, 0],
  left: [-1, 0, 0],
};

// ---------- 圆柱面拟合 ----------
function fitCylinder(mesh, faceIdxs) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let area = 0;
  let cx = 0, cy = 0, cz = 0;
  for (const fi of faceIdxs) {
    const f = mesh.faces[fi];
    area += f.area;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) C[i][j] += f.area * f.n[i] * f.n[j];
    }
    cx += f.c[0] * f.area; cy += f.c[1] * f.area; cz += f.c[2] * f.area;
  }
  if (area < MIN_AREA) return null;
  const centroid = [cx / area, cy / area, cz / area];
  const { values, vectors } = M.eigenSym3(C);
  const l0 = values[0], l1 = values[1], l2 = values[2];
  if (l2 <= 1e-9) return null;
  if (l0 / l2 > CYL_AXIS_MAX) return null;      // 法向不垂直于候选轴 → 不是圆柱面
  if (l1 / l2 < CYL_SPREAD_MIN) return null;   // 法向未在 2D 平面展开 → 是平面
  const axis = vectors[0];

  // 构造垂直于轴线的正交基
  let ref = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = M.norm(M.cross(ref, axis));
  const e2 = M.norm(M.cross(axis, e1));

  // 顶点投影 + 圆拟合
  const pts = [];
  const vset = new Set();
  for (const fi of faceIdxs) for (const vi of mesh.faces[fi].v) vset.add(vi);
  for (const vi of vset) {
    const p = [mesh.vpos[vi * 3], mesh.vpos[vi * 3 + 1], mesh.vpos[vi * 3 + 2]];
    const d = M.sub(p, centroid);
    pts.push([M.dot(d, e1), M.dot(d, e2)]);
  }
  if (pts.length < 6) return null;
  const fit = M.circleFit(pts);
  if (!fit) return null;
  if (fit.r < MIN_RADIUS) return null;
  const tol = Math.max(0.03, fit.r * 0.04);
  if (fit.residual > tol) return null;

  const center = [
    centroid[0] + e1[0] * fit.cx + e2[0] * fit.cy,
    centroid[1] + e1[1] * fit.cx + e2[1] * fit.cy,
    centroid[2] + e1[2] * fit.cx + e2[2] * fit.cy,
  ];
  const axisPoint = (t) => [
    center[0] + axis[0] * t, center[1] + axis[1] * t, center[2] + axis[2] * t,
  ];

  // 轴向范围
  let t0 = Infinity, t1 = -Infinity;
  for (const vi of vset) {
    const p = [mesh.vpos[vi * 3], mesh.vpos[vi * 3 + 1], mesh.vpos[vi * 3 + 2]];
    const t = M.dot(M.sub(p, center), axis);
    if (t < t0) t0 = t;
    if (t > t1) t1 = t;
  }

  // 孔 / 凸台判定：法向与径向方向的内积符号
  let sign = 0;
  for (const fi of faceIdxs) {
    const f = mesh.faces[fi];
    const rel = M.sub(f.c, center);
    const along = M.dot(rel, axis);
    const radial = M.sub(rel, M.mul(axis, along));
    const rl = M.len(radial);
    if (rl < 1e-9) continue;
    sign += M.dot(f.n, M.mul(radial, 1 / rl)) * f.area;
  }
  const isHole = sign < 0;

  return {
    axis, e1, e2, center, axisPoint, radius: fit.r, residual: fit.residual,
    area, t0, t1, length: t1 - t0, isHole, faceIdxs, vertSet: vset,
  };
}

// ---------- 通孔 / 盲孔判定 ----------
// 孔口判定同时满足两个条件：
//   ① 越出端面后射线不被遮挡（空腔确实延续出去）
//   ② 孔口侧向 8 个方向基本是自由空间（孔口开在外表面，而非被材料包住的腔体内部）
function classifyEnds(cyl, tris, diag) {
  const eps = 0.08;
  const reach = Math.max(1.5, cyl.radius * 1.2);

  const probeEnd = (t, outward) => {
    const origin = cyl.axisPoint(t + outward * eps);
    const hit = M.rayHit(tris, origin, outward);
    const open = hit === null;
    // 侧向暴露度：从孔口沿垂直于轴线的 8 个方向探测
    let free = 0;
    let ref = Math.abs(outward[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u1 = M.norm(M.cross(ref, outward));
    const u2 = M.norm(M.cross(outward, u1));
    const mouth = cyl.axisPoint(t);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const d = M.norm([
        u1[0] * Math.cos(a) + u2[0] * Math.sin(a),
        u1[1] * Math.cos(a) + u2[1] * Math.sin(a),
        u1[2] * Math.cos(a) + u2[2] * Math.sin(a),
      ]);
      const h = M.rayHit(tris, M.add(mouth, M.mul(outward, 0.02)), d);
      if (h === null || h > reach) free++;
    }
    return { open, free, isMouth: open && free >= 3 };
  };

  const lo = probeEnd(cyl.t0, [-cyl.axis[0], -cyl.axis[1], -cyl.axis[2]]);
  const hi = probeEnd(cyl.t1, cyl.axis);
  const openings = [];
  if (lo.isMouth) openings.push({ dir: [-cyl.axis[0], -cyl.axis[1], -cyl.axis[2]], point: cyl.axisPoint(cyl.t0), side: 'lo', exposure: lo.free });
  if (hi.isMouth) openings.push({ dir: cyl.axis, point: cyl.axisPoint(cyl.t1), side: 'hi', exposure: hi.free });
  const type = openings.length === 2 ? '通孔' : openings.length === 1 ? '盲孔' : '内部腔体';
  return { type, openings, lo, hi };
}

// ---------- 可见性判断 ----------
function judgeVisibility(hole, tris, diag) {
  const openings = hole.openings || [];
  if (!openings.length) {
    return {
      view: null, viewName: null, visible: false, blocked: true,
      placement: '内部封闭腔', short: '内部封闭腔·需剖视',
      reason: '孔口被材料完全包围（封闭腔体），三视图均不可见',
    };
  }
  const views = [
    { key: 'top', name: '俯视图', dir: VIEW_DIRS.top },
    { key: 'front', name: '主视图', dir: VIEW_DIRS.front },
    { key: 'left', name: '左视图', dir: VIEW_DIRS.left },
  ];
  const opposite = { top: '底视图', front: '后视图', left: '右视图' };
  const oppositeKey = { top: 'bottom', front: 'back', left: 'right' };

  const blockedAt = (o) => {
    const p = M.add(o.point, M.mul(o.dir, 0.05));
    const hit = M.rayHit(tris, p, o.dir);
    return hit !== null && hit < diag * 2;
  };

  const best = openings.reduce((a, b) => ((b.exposure || 0) > (a.exposure || 0) ? b : a));
  const placement = (best.exposure || 0) >= 6 ? '外表面' : (best.exposure || 0) >= 3 ? '凹槽/腔体内' : '内部封闭腔';

  // 优先匹配三视图方向的开口
  for (const v of views) {
    for (const o of openings) {
      if (M.dot(o.dir, v.dir) > 0.86) {
        const blocked = blockedAt(o);
        return {
          view: v.key, viewName: v.name, visible: !blocked, blocked, placement,
          short: blocked ? '被遮挡·需剖视' : '可见',
          reason: blocked
            ? `开口方向被自身结构遮挡（${v.name}不可见），需剖视或局部放大`
            : `${v.name}可见`,
        };
      }
    }
  }
  // 开口朝向未包含的视图
  for (const v of views) {
    for (const o of openings) {
      if (M.dot(o.dir, M.mul(v.dir, -1)) > 0.86) {
        const blocked = blockedAt(o);
        return {
          view: oppositeKey[v.key], viewName: opposite[v.key], visible: false, blocked, placement,
          short: blocked ? '被遮挡·需剖视' : `需${opposite[v.key]}`,
          reason: blocked
            ? `开口朝向${opposite[v.key]}且被结构遮挡，三视图均不可见，需剖视或局部放大`
            : `开口朝向${opposite[v.key]}，本套三视图未包含，需翻面查看`,
        };
      }
    }
  }
  // 斜向孔
  const o = openings[0];
  const blocked = blockedAt(o);
  return {
    view: null, viewName: null, visible: false, blocked, placement,
    short: blocked ? '被遮挡·需剖视' : '斜向孔·需局部视图',
    reason: blocked ? '孔轴线与三视方向均不平行，且开口方向被结构遮挡' : '孔轴线与三视方向均不平行（斜向孔）',
  };
}

// ---------- 合并同轴同径的圆柱面 ----------
function mergeCylinders(list) {
  const merged = [];
  for (const c of list) {
    let target = null;
    for (const m of merged) {
      const axisDot = Math.abs(M.dot(m.cyl.axis, c.axis));
      if (axisDot < 0.995) continue;
      const d = M.len(M.sub(m.cyl.center, c.center));
      if (d > Math.max(0.15, c.radius * 0.15)) continue;
      const dr = Math.abs(m.cyl.radius - c.radius);
      if (dr > Math.max(0.08, c.radius * 0.06)) continue;
      target = m; break;
    }
    if (target) {
      target.cyl.length = Math.max(target.cyl.length, c.length);
      target.cyl.t0 = Math.min(target.cyl.t0, c.t0);
      target.cyl.t1 = Math.max(target.cyl.t1, c.t1);
      target.cyl.area += c.area;
      target.parts.push(c);
    } else {
      merged.push({ cyl: { ...c }, parts: [c] });
    }
  }
  return merged;
}

// 沉孔识别：同轴不同径且轴向重叠或首尾相接（台阶孔：沉孔段 + 内孔段）
// 同轴判定比的是径向距离（垂直于孔轴），不能比三维中心距——同轴孔的中心沿轴线是错开的
function markCounterbores(list) {
  for (const a of list) {
    for (const b of list) {
      if (a === b) continue;
      if (Math.abs(M.dot(a.axis, b.axis)) < 0.995) continue;
      const delta = M.sub(a.center, b.center);
      const axis = a.axis;
      const radial = M.sub(delta, M.mul(axis, M.dot(delta, axis)));
      if (M.len(radial) > 0.2) continue;
      const big = a.radius > b.radius ? a : b;
      const small = big === a ? b : a;
      const overlap = Math.min(big.t1, small.t1) - Math.max(big.t0, small.t0);
      if (overlap > -0.06) {
        big.counterbore = true;
        big.counterboreOf = small;     // 沉孔段 → 指向内孔段
        small.counterboreOf = big;     // 内孔段 → 指向上方沉孔段
      }
    }
  }
}

// ---------- 主流程 ----------
function detectFeatures(mesh) {
  const tris = M.triangles(mesh);
  const diag = Math.hypot(mesh.size[0], mesh.size[1], mesh.size[2]) || 1;
  const cylinders = [];
  mesh.regions.forEach((faces, ri) => {
    const c = fitCylinder(mesh, faces);
    if (c) cylinders.push(c);
  });

  const merged = mergeCylinders(cylinders);
  const features = [];
  for (const m of merged) {
    const ends = classifyEnds(m.cyl, tris, diag);
    const feat = {
      id: 0,
      kind: m.cyl.isHole ? 'hole' : 'boss',
      type: m.cyl.isHole ? ends.type : '外圆/凸台',
      axis: m.cyl.axis,
      center: m.cyl.center,
      radius: m.cyl.radius,
      diameter: m.cyl.radius * 2,
      length: m.cyl.length,
      t0: m.cyl.t0,
      t1: m.cyl.t1,
      openOutward: ends.openings.length ? ends.openings[0].dir : null,
      openings: ends.openings,
      counterbore: false,
      area: m.cyl.area,
    };
    features.push(feat);
  }
  markCounterbores(features);

  // 编号：孔优先，按可见视图顺序 + 坐标
  const holes = features.filter(f => f.kind === 'hole');
  const viewRank = { top: 0, front: 1, left: 2 };
  for (const f of holes) {
    f.judge = judgeVisibility(f, tris, diag);
    if (f.counterbore) {
      f.type = '沉孔/台阶孔';
    } else if (f.counterboreOf) {
      f.type = `${f.type}·带Φ${f.counterboreOf.diameter.toFixed(2)}沉孔`;
    }
  }
  holes.sort((a, b) => {
    const ra = viewRank[a.judge.view] ?? 9;
    const rb = viewRank[b.judge.view] ?? 9;
    if (ra !== rb) return ra - rb;
    if (Math.abs(a.center[2] - b.center[2]) > 0.01) return b.center[2] - a.center[2];
    return a.center[0] - b.center[0];
  });
  holes.forEach((f, i) => { f.id = i + 1; f.label = 'H' + (i + 1); });

  const bosses = features.filter(f => f.kind === 'boss');
  bosses.forEach((f, i) => { f.id = 100 + i; f.label = 'B' + (i + 1); });

  return { holes, bosses, cylinders: merged, tris };
}

// ---------- 孔距阵列分析 ----------
// 按「归属视图 + 轴向 + 高度层」分组，避免不同直径/不同层的孔混在一起算孔距
function analyzePatterns(holes, bboxMin) {
  const groups = new Map();
  for (const h of holes) {
    if (!h.judge || !h.judge.view) continue;
    const axisKey = h.axis.map(x => (x > 0.9 ? '+' : x < -0.9 ? '-' : '0')).join('');
    const key = h.judge.view + '|' + axisKey;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(h);
  }
  const patterns = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const view = key.split('|')[0];
    // 按 z 分层（1mm 容差）
    const layers = [];
    for (const h of [...list].sort((a, b) => a.center[2] - b.center[2])) {
      const lay = layers.find(l => Math.abs(l.z - h.center[2]) < 1.0);
      if (lay) { lay.holes.push(h); lay.z = (lay.z * (lay.holes.length - 1) + h.center[2]) / lay.holes.length; }
      else layers.push({ z: h.center[2], holes: [h] });
    }
    for (const lay of layers) {
      if (lay.holes.length < 2) continue;
      // 同层内再按直径细分（不同直径 = 不同规格，孔距分开算）
      const byDia = [];
      for (const h of lay.holes) {
        const g = byDia.find(x => Math.abs(x.d - h.diameter) < 0.05);
        if (g) g.holes.push(h);
        else byDia.push({ d: h.diameter, holes: [h] });
      }
      for (const grp of byDia) {
        if (grp.holes.length < 2) continue;
        const us = clusterValues(grp.holes.map(h => h.center[0]), 0.3);
        const vs = clusterValues(grp.holes.map(h => h.center[1]), 0.3);
        const du = diffs(us);
        const dv = diffs(vs);
        const grid = us.length >= 2 && vs.length >= 2;
        const uniformDu = grid ? uniformOf(du) : null;
        const uniformDv = grid ? uniformOf(dv) : null;
        patterns.push({
          view,
          z: lay.z,
          count: grp.holes.length,
          uValues: us,
          vValues: vs,
          du,
          dv,
          uniformDu,
          uniformDv,
          grid,
          holes: grp.holes.map(h => h.id),
          diameter: grp.d,
          diameters: [...new Set(grp.holes.map(h => h.diameter.toFixed(2)))],
        });
      }
    }
  }
  return patterns;
}

function uniformOf(arr) {
  if (!arr.length) return null;
  const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
  return arr.every(x => Math.abs(x - avg) < 0.2) ? avg : null;
}

function clusterValues(vals, tol) {
  const sorted = [...vals].sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) {
    if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(v);
    else out[out.length - 1] = (out[out.length - 1] + v) / 2;
  }
  return out;
}

function diffs(sorted) {
  const d = [];
  for (let i = 1; i < sorted.length; i++) d.push(sorted[i] - sorted[i - 1]);
  return d;
}

module.exports = { detectFeatures, analyzePatterns, VIEW_DIRS };
