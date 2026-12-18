'use strict';
// 自动定向：把零件摆正为「长轴 = X、宽轴 = Y、厚度轴 = Z」的标准工程坐标系，
// 并把原点平移到包围盒最小角点，使图纸上的坐标可直接用卡尺比对。

const M = require('./mesh');

function canonicalize(raw, opts = {}) {
  const mode = opts.orient || 'auto';
  const positions = raw.positions;
  const count = positions.length / 3;

  // 包围盒
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i * 3 + k];
      if (v < mn[k]) mn[k] = v;
      if (v > mx[k]) mx[k] = v;
    }
  }
  const ext = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];

  let ex = [1, 0, 0], ey = [0, 1, 0], ez = [0, 0, 1];
  let desc = '保持原始坐标';
  if (mode === 'auto') {
    const order = [0, 1, 2].sort((a, b) => ext[b] - ext[a]);
    const longAx = order[0], shortAx = order[2];
    const axisVec = (k) => { const v = [0, 0, 0]; v[k] = 1; return v; };
    ez = axisVec(shortAx);
    ex = axisVec(longAx);
    ey = M.norm(M.cross(ez, ex));
    const name = { 0: 'X', 1: 'Y', 2: 'Z' };
    desc = `厚度轴 ${name[shortAx]}→Z，长轴 ${name[longAx]}→X`;
  }

  const out = new Float64Array(positions.length);
  for (let i = 0; i < count; i++) {
    const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    out[i * 3] = M.dot(p, ex);
    out[i * 3 + 1] = M.dot(p, ey);
    out[i * 3 + 2] = M.dot(p, ez);
  }
  // 平移：包围盒最小角点 → 原点
  const mn2 = [Infinity, Infinity, Infinity], mx2 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const v = out[i * 3 + k];
      if (v < mn2[k]) mn2[k] = v;
      if (v > mx2[k]) mx2[k] = v;
    }
  }
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) out[i * 3 + k] -= mn2[k];
  }
  return {
    positions: out,
    indices: raw.indices,
    transform: {
      ex, ey, ez,
      offset: mn2,
      originalBBox: { min: mn, max: mx, size: ext },
      newBBox: { min: [0, 0, 0], max: [mx2[0] - mn2[0], mx2[1] - mn2[1], mx2[2] - mn2[2]] },
      description: desc,
    },
  };
}

module.exports = { canonicalize };
