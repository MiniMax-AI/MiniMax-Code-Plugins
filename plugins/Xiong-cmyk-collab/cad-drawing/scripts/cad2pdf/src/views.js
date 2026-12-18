'use strict';
// 视图构建：正交投影 + 可见棱边提取。
// 采用第一角投影（GB 惯例）：俯视图在主视图下方，左视图在主视图右方。
//   主视图：h = +X, v = +Z        观察者在 -Y
//   俯视图：h = +X, v = +Y        观察者在 +Z
//   左视图：h = -Y, v = +Z        观察者在 -X

const M = require('./mesh');

const CREASE_COS = 0.90; // 折边阈值（夹角 > 25.8°）

const VIEW_DEFS = {
  top: { key: 'top', name: '俯视图', en: 'TOP VIEW', dir: [0, 0, 1], hp: (p) => p[0], vp: (p) => p[1], hVec: [1, 0, 0], vVec: [0, 1, 0], hAxis: 'X', vAxis: 'Y' },
  front: { key: 'front', name: '主视图', en: 'FRONT VIEW', dir: [0, -1, 0], hp: (p) => p[0], vp: (p) => p[2], hVec: [1, 0, 0], vVec: [0, 0, 1], hAxis: 'X', vAxis: 'Z' },
  left: { key: 'left', name: '左视图', en: 'LEFT VIEW', dir: [-1, 0, 0], hp: (p) => -p[1], vp: (p) => p[2], hVec: [0, -1, 0], vVec: [0, 0, 1], hAxis: 'Y(反向)', vAxis: 'Z' },
  bottom: { key: 'bottom', name: '底视图', en: 'BOTTOM VIEW', dir: [0, 0, -1], hp: (p) => p[0], vp: (p) => -p[1], hVec: [1, 0, 0], vVec: [0, -1, 0], hAxis: 'X', vAxis: 'Y' },
  back: { key: 'back', name: '后视图', en: 'REAR VIEW', dir: [0, 1, 0], hp: (p) => -p[0], vp: (p) => p[2], hVec: [-1, 0, 0], vVec: [0, 0, 1], hAxis: 'X(反向)', vAxis: 'Z' },
  right: { key: 'right', name: '右视图', en: 'RIGHT VIEW', dir: [1, 0, 0], hp: (p) => p[1], vp: (p) => p[2], hVec: [0, 1, 0], vVec: [0, 0, 1], hAxis: 'Y', vAxis: 'Z' },
};

function buildView(mesh, viewKey) {
  const def = VIEW_DEFS[viewKey];
  const dir = def.dir;
  const hp = def.hp, vp = def.vp;

  const proj = (vi) => {
    const p = [mesh.vpos[vi * 3], mesh.vpos[vi * 3 + 1], mesh.vpos[vi * 3 + 2]];
    return [hp(p), vp(p)];
  };

  const segments = [];
  let minH = Infinity, maxH = -Infinity, minV = Infinity, maxV = -Infinity;
  const touch = (x, y) => {
    if (x < minH) minH = x;
    if (x > maxH) maxH = x;
    if (y < minV) minV = y;
    if (y > maxV) maxV = y;
  };

  for (const e of mesh.edges) {
    const a = proj(e.u), b = proj(e.w);
    const f1 = mesh.faces[e.f1];
    const front1 = M.dot(f1.n, dir) > 1e-6;
    let draw = false;
    let kind = 'edge';
    if (e.f2 >= 0) {
      const f2 = mesh.faces[e.f2];
      const front2 = M.dot(f2.n, dir) > 1e-6;
      const crease = Math.abs(M.dot(f1.n, f2.n)) < CREASE_COS;
      const silhouette = front1 !== front2;
      if ((crease || silhouette) && (front1 || front2)) {
        draw = true;
        kind = crease ? 'crease' : 'silhouette';
      }
    } else {
      // 开放边界边：仅在该面朝向观察者时绘制
      draw = front1;
      kind = 'boundary';
    }
    if (!draw) continue;
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) continue;
    segments.push({ a, b, kind });
    touch(a[0], a[1]); touch(b[0], b[1]);
  }

  // 整体投影轮廓（用于确定视图外框，不绘制）
  for (let i = 0; i < mesh.vcount; i++) {
    const p = [mesh.vpos[i * 3], mesh.vpos[i * 3 + 1], mesh.vpos[i * 3 + 2]];
    const x = hp(p), y = vp(p);
    touch(x, y);
  }

  return {
    key: viewKey, name: def.name, en: def.en, dir, hAxis: def.hAxis, vAxis: def.vAxis,
    segments, bbox: { minH, maxH, minV, maxV },
    width: maxH - minH, height: maxV - minV,
  };
}

// 孔位在指定视图中的投影：圆柱正投影为椭圆
//   垂直于投影轴的半轴 = R；沿投影轴的半轴 = R * |cos(轴, 视线)|
// 视线与孔轴平行时退化为半径 R 的圆。
function projectHole(hole, viewKey) {
  const def = VIEW_DEFS[viewKey];
  const p = hole.center;
  const h = def.hp(p), v = def.vp(p);
  const ax = hole.axis;
  const dir = def.dir;
  const c = Math.abs(M.dot(ax, dir));
  const semiMajor = hole.radius;                 // 垂直于投影轴
  const semiMinor = hole.radius * c;             // 沿投影轴
  // 投影后的轴方向（在视图平面内）
  const hv = def.hVec, vv = def.vVec;
  const ah = M.dot(ax, hv), av = M.dot(ax, vv);
  const al = Math.hypot(ah, av);
  return {
    h, v, r: hole.radius, semiMajor, semiMinor,
    axisAngle: al > 1e-9 ? Math.atan2(av, ah) : 0,
    isCircle: c > 0.995,
    visible: hole.judge ? hole.judge.view === viewKey : false,
  };
}

module.exports = { buildView, projectHole, VIEW_DEFS };
