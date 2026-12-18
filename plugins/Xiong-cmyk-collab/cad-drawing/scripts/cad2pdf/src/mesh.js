'use strict';
// 网格内核：顶点焊接、面/边拓扑、平滑区域生长、特征拟合、射线查询。
// 全部尺寸单位与输入文件一致（STL/STEP 通常为毫米）。

const WELD = 1e-3; // 顶点焊接容差 0.001mm

// ---------- 线性代数 ----------
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function len(a) { return Math.hypot(a[0], a[1], a[2]); }
function norm(a) { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// 3x3 对称矩阵 Jacobi 特征分解，返回 { values:[λ0≤λ1≤λ2], vectors:[[v],[v],[v]] }
function eigenSym3(m) {
  const a = [
    [m[0][0], m[0][1], m[0][2]],
    [m[1][0], m[1][1], m[1][2]],
    [m[2][0], m[2][1], m[2][2]],
  ];
  let v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) off += a[i][j] * a[i][j];
    if (off < 1e-24) break;
    for (let p = 0; p < 2; p++) {
      for (let q = p + 1; q < 3; q++) {
        if (Math.abs(a[p][q]) < 1e-30) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 3; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 3; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 3; k++) {
          const vkp = v[k][p], vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const pairs = [0, 1, 2].map(i => ({ val: a[i][i], vec: norm([v[0][i], v[1][i], v[2][i]]) }));
  pairs.sort((x, y) => x.val - y.val);
  return { values: pairs.map(p => p.val), vectors: pairs.map(p => p.vec) };
}

// Kåsa 圆拟合：输入平面上的一组点，返回 { cx, cy, r, residual }
function circleFit(pts) {
  const n = pts.length;
  if (n < 3) return null;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sz = 0, szx = 0, szy = 0;
  for (const [x, y] of pts) {
    const z = x * x + y * y;
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
    sz += z; szx += z * x; szy += z * y;
  }
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const b = [szx, szy, sz];
  const sol = solve3(A, b);
  if (!sol) return null;
  const cx = sol[0] / 2, cy = sol[1] / 2;
  const r2 = sol[2] + cx * cx + cy * cy;
  if (!(r2 > 0)) return null;
  const r = Math.sqrt(r2);
  let acc = 0;
  for (const [x, y] of pts) {
    const d = Math.hypot(x - cx, y - cy) - r;
    acc += d * d;
  }
  return { cx, cy, r, residual: Math.sqrt(acc / n) };
}

function solve3(A, b) {
  const M = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];
  for (let c = 0; c < 3; c++) {
    let piv = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-18) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
    }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

// ---------- 网格构建 ----------
function buildMesh(raw) {
  const { positions, indices } = raw;
  const key = (x, y, z) => `${Math.round(x / WELD)},${Math.round(y / WELD)},${Math.round(z / WELD)}`;
  const map = new Map();
  const vp = [];
  const remap = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    const vi = indices[i] * 3;
    const x = positions[vi], y = positions[vi + 1], z = positions[vi + 2];
    const k = key(x, y, z);
    let idx = map.get(k);
    if (idx === undefined) {
      idx = vp.length / 3;
      map.set(k, idx);
      vp.push(x, y, z);
    }
    remap[i] = idx;
  }
  const vcount = vp.length / 3;
  const vpos = Float64Array.from(vp);

  const faces = [];
  const edgeMap = new Map();
  for (let f = 0; f < remap.length; f += 3) {
    const a = remap[f], b = remap[f + 1], c = remap[f + 2];
    if (a === b || b === c || a === c) continue;
    const pa = [vpos[a * 3], vpos[a * 3 + 1], vpos[a * 3 + 2]];
    const pb = [vpos[b * 3], vpos[b * 3 + 1], vpos[b * 3 + 2]];
    const pc = [vpos[c * 3], vpos[c * 3 + 1], vpos[c * 3 + 2]];
    const n = cross(sub(pb, pa), sub(pc, pa));
    const area = len(n) / 2;
    if (area < 1e-10) continue;
    const unit = mul(n, 1 / (area * 2));
    const fi = faces.length;
    faces.push({ v: [a, b, c], n: unit, area, c: mul(add(add(pa, pb), pc), 1 / 3), f1: -1, f2: -1, region: -1 });
    const tri = [a, b, c];
    for (let e = 0; e < 3; e++) {
      const u = tri[e], w = tri[(e + 1) % 3];
      const ek = u < w ? `${u}_${w}` : `${w}_${u}`;
      let ed = edgeMap.get(ek);
      if (!ed) { ed = { u: Math.min(u, w), w: Math.max(u, w), f1: fi, f2: -1 }; edgeMap.set(ek, ed); }
      else ed.f2 = fi;
    }
  }
  const edges = [...edgeMap.values()];
  edges.forEach((e, i) => { e.id = i; });

  // 面邻接
  const faceEdges = [];
  for (const f of faces) faceEdges.push([]);
  for (const e of edges) {
    if (e.f2 >= 0) { faceEdges[e.f1].push({ edge: e.id, other: e.f2 }); faceEdges[e.f2].push({ edge: e.id, other: e.f1 }); }
  }

  // 平滑区域生长（并查集）
  const parent = faces.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
  for (const e of edges) {
    if (e.f2 < 0) continue;
    const d = Math.abs(dot(faces[e.f1].n, faces[e.f2].n));
    if (d > 0.90) union(e.f1, e.f2); // 夹角 < ~25.8° 视为同一光滑面
  }
  const regions = [];
  const regionIndex = new Map();
  for (let i = 0; i < faces.length; i++) {
    const r = find(i);
    let ri = regionIndex.get(r);
    if (ri === undefined) { ri = regions.length; regionIndex.set(r, ri); regions.push([]); }
    regions[ri].push(i);
    faces[i].region = ri;
  }

  const bbox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < vcount; i++) {
    for (let k = 0; k < 3; k++) {
      const val = vpos[i * 3 + k];
      if (val < bbox.min[k]) bbox.min[k] = val;
      if (val > bbox.max[k]) bbox.max[k] = val;
    }
  }
  const size = [bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2]];

  return { vpos, vcount, faces, edges, faceEdges, regions, bbox, size, remap };
}

// 三角形列表（用于射线查询）
function triangles(mesh) {
  const list = [];
  for (const f of mesh.faces) {
    const a = f.v[0] * 3, b = f.v[1] * 3, c = f.v[2] * 3;
    list.push({
      p0: [mesh.vpos[a], mesh.vpos[a + 1], mesh.vpos[a + 2]],
      p1: [mesh.vpos[b], mesh.vpos[b + 1], mesh.vpos[b + 2]],
      p2: [mesh.vpos[c], mesh.vpos[c + 1], mesh.vpos[c + 2]],
      n: f.n,
    });
  }
  return list;
}

// Möller–Trumbore：射线与三角形求交，返回最近正 t
function rayHit(tris, origin, dir) {
  let best = Infinity;
  for (const t of tris) {
    const e1 = sub(t.p1, t.p0);
    const e2 = sub(t.p2, t.p0);
    const p = cross(dir, e2);
    const det = dot(e1, p);
    if (Math.abs(det) < 1e-12) continue;
    const invDet = 1 / det;
    const tv = sub(origin, t.p0);
    const u = dot(tv, p) * invDet;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const q = cross(tv, e1);
    const v = dot(dir, q) * invDet;
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const tt = dot(e2, q) * invDet;
    if (tt > 1e-7 && tt < best) best = tt;
  }
  return best === Infinity ? null : best;
}

// 奇偶判定：点是否在实体内部（射线方向取通用向量，规避退化）
function pointInside(tris, p, seed = 0) {
  const ang = 0.7 + seed * 0.6180339887;
  const dir = norm([Math.cos(ang), Math.sin(ang) * 0.7 + 0.31, Math.sin(ang) * 0.43 + 0.17]);
  let count = 0;
  for (const t of tris) {
    const e1 = sub(t.p1, t.p0);
    const e2 = sub(t.p2, t.p0);
    const pvec = cross(dir, e2);
    const det = dot(e1, pvec);
    if (Math.abs(det) < 1e-12) continue;
    const invDet = 1 / det;
    const tv = sub(p, t.p0);
    const u = dot(tv, pvec) * invDet;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const q = cross(tv, e1);
    const v = dot(dir, q) * invDet;
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const tt = dot(e2, q) * invDet;
    if (tt > 1e-7) count++;
  }
  return count % 2 === 1;
}

module.exports = {
  WELD, buildMesh, triangles, rayHit, pointInside,
  eigenSym3, circleFit, solve3,
  sub, add, mul, dot, cross, len, norm, clamp,
};
