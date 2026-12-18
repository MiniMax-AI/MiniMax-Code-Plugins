'use strict';
// 3MF 解析：Bambu Studio / PrusaSlicer / Cura 等切片工程导出的 .3mf
// 3MF = ZIP(3D/3dmodel.model + 3D/Objects/*.model)，内部是 XML 网格。
// 输出与 STL 解析器一致的 { positions, indices }（单位换算为毫米）。

const fs = require('fs');
const zlib = require('zlib');

// ---------- 最小 ZIP 读取（中央目录 + inflateRaw） ----------
function readZip(buf) {
  // 找 End of Central Directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65536; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP/3MF 文件（找不到中央目录）');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    // 本地文件头
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.slice(dataStart, dataStart + compSize);
    const data = method === 0 ? raw : zlib.inflateRawSync(raw);
    files.set(name.replace(/\\/g, '/'), data);
    off += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// ---------- 3MF 模型 XML 解析 ----------
const UNIT_TO_MM = {
  micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000,
};

function parseModel(text) {
  const unit = (text.match(/<model[^>]*\bunit="([^"]+)"/i) || [, 'millimeter'])[1];
  const scale = UNIT_TO_MM[unit] || 1;

  const objects = new Map();
  const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
  let m;
  while ((m = objRe.exec(text)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const id = (attrs.match(/\bid="([^"]+)"/i) || [, ''])[1];
    if (!id) continue;
    const entry = { id, mesh: null, components: [] };

    const meshMatch = body.match(/<mesh>([\s\S]*?)<\/mesh>/i);
    if (meshMatch) {
      const meshBody = meshMatch[1];
      const verts = [];
      const vRe = /<vertex\b[^>]*\/>/gi;
      let vm;
      while ((vm = vRe.exec(meshBody)) !== null) {
        const x = parseFloat((vm[0].match(/\bx="([^"]+)"/i) || [, 0])[1]);
        const y = parseFloat((vm[0].match(/\by="([^"]+)"/i) || [, 0])[1]);
        const z = parseFloat((vm[0].match(/\bz="([^"]+)"/i) || [, 0])[1]);
        verts.push([x, y, z]);
      }
      const tris = [];
      const tRe = /<triangle\b[^>]*\/>/gi;
      let tm;
      while ((tm = tRe.exec(meshBody)) !== null) {
        const a = parseInt((tm[0].match(/\bv1="([^"]+)"/i) || [, -1])[1], 10);
        const b = parseInt((tm[0].match(/\bv2="([^"]+)"/i) || [, -1])[1], 10);
        const c = parseInt((tm[0].match(/\bv3="([^"]+)"/i) || [, -1])[1], 10);
        if (a >= 0 && b >= 0 && c >= 0) tris.push([a, b, c]);
      }
      entry.mesh = { vertices: verts, triangles: tris };
    }

    const compRe = /<component\b([^>]*)\/>/gi;
    let cm;
    while ((cm = compRe.exec(body)) !== null) {
      const cattrs = cm[1];
      const objectid = (cattrs.match(/\bobjectid="([^"]+)"/i) || [, ''])[1];
      const pathAttr = (cattrs.match(/\bp:path="([^"]+)"/i) || [, ''])[1];
      const transform = parseTransform((cattrs.match(/\btransform="([^"]+)"/i) || [, ''])[1]);
      if (objectid) entry.components.push({ objectid, path: pathAttr ? pathAttr.replace(/^\//, '') : null, transform });
    }
    objects.set(id, entry);
  }

  const items = [];
  const buildRe = /<item\b([^>]*)\/>/gi;
  let im;
  while ((im = buildRe.exec(text)) !== null) {
    const attrs = im[1];
    const objectid = (attrs.match(/\bobjectid="([^"]+)"/i) || [, ''])[1];
    const transform = parseTransform((attrs.match(/\btransform="([^"]+)"/i) || [, ''])[1]);
    if (objectid) items.push({ objectid, transform });
  }
  return { unit, scale, objects, items };
}

// 3MF 变换：12 个数按属性顺序 m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32
// 点变换（列向量约定）：x' = m00*x + m10*y + m20*z + m30
function parseTransform(s) {
  const n = (s || '').trim().split(/\s+/).map(Number).filter((v) => !Number.isNaN(v));
  if (n.length < 12) return null;
  return {
    m: [n[0], n[1], n[2], n[3], n[4], n[5], n[6], n[7], n[8], n[9], n[10], n[11]],
  };
}
function mat3(t) {
  const m = t.m;
  return [[m[0], m[3], m[6]], [m[1], m[4], m[7]], [m[2], m[5], m[8]]];
}
function trans(t) { return [t.m[9], t.m[10], t.m[11]]; }
function applyPoint(t, p) {
  const A = mat3(t), T = trans(t);
  return [
    A[0][0] * p[0] + A[0][1] * p[1] + A[0][2] * p[2] + T[0],
    A[1][0] * p[0] + A[1][1] * p[1] + A[1][2] * p[2] + T[1],
    A[2][0] * p[0] + A[2][1] * p[1] + A[2][2] * p[2] + T[2],
  ];
}
// C = A ∘ B（先应用 B，再应用 A）
function mulTransform(A, B) {
  if (!A) return B;
  if (!B) return A;
  const a = mat3(A), b = mat3(B), ta = trans(A), tb = trans(B);
  const c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      c[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
    }
  }
  const ct = [
    a[0][0] * tb[0] + a[0][1] * tb[1] + a[0][2] * tb[2] + ta[0],
    a[1][0] * tb[0] + a[1][1] * tb[1] + a[1][2] * tb[2] + ta[1],
    a[2][0] * tb[0] + a[2][1] * tb[1] + a[2][2] * tb[2] + ta[2],
  ];
  return { m: [c[0][0], c[0][1], c[0][2], c[1][0], c[1][1], c[1][2], c[2][0], c[2][1], c[2][2], ct[0], ct[1], ct[2]] };
}

// ---------- 入口 ----------
function parse3MF(buf) {
  const files = readZip(buf);
  if (!files.size) throw new Error('3MF 包为空');

  // 主模型文件：优先 3D/3dmodel.model，其次任意 .model
  let mainPath = null;
  for (const k of files.keys()) {
    if (/^3d\/3dmodel\.model$/i.test(k)) { mainPath = k; break; }
  }
  if (!mainPath) {
    for (const k of files.keys()) if (/\.model$/i.test(k)) { mainPath = k; break; }
  }
  if (!mainPath) throw new Error('3MF 包内未找到 .model 文件');

  const modelCache = new Map();
  function getModel(p) {
    if (!modelCache.has(p)) modelCache.set(p, parseModel(files.get(p).toString('utf8')));
    return modelCache.get(p);
  }

  const main = getModel(mainPath);
  const positions = [];
  const indices = [];
  const emitted = new Set();

  function emitObject(file, objectId, xf) {
    const key = `${file}#${objectId}`;
    if (emitted.has(key)) return;
    emitted.add(key);
    const model = getModel(file);
    const obj = model.objects.get(objectId);
    if (!obj) return;
    if (obj.mesh) {
      const base = positions.length / 3;
      const s = model.scale;
      for (const v of obj.mesh.vertices) {
        let p = [v[0] * s, v[1] * s, v[2] * s];
        if (xf) p = applyPoint(xf, p);
        positions.push(p[0], p[1], p[2]);
      }
      for (const t of obj.mesh.triangles) indices.push(base + t[0], base + t[1], base + t[2]);
    }
    for (const comp of obj.components) {
      const targetFile = comp.path && files.has(comp.path) ? comp.path : file;
      emitObject(targetFile, comp.objectid, mulTransform(xf, comp.transform));
    }
  }

  for (const item of main.items) {
    emitObject(mainPath, item.objectid, item.transform);
  }
  // 没有 build 项时，直接输出所有 mesh 对象
  if (!main.items.length) {
    for (const [id, obj] of main.objects) if (obj.mesh) emitObject(mainPath, id, null);
  }
  if (!positions.length) throw new Error('3MF 中未找到三角网格（可能只有曲线/点阵资源）');
  return {
    positions: Float64Array.from(positions),
    indices: Uint32Array.from(indices),
    format: '3mf',
    triangles: indices.length / 3,
  };
}

module.exports = { parse3MF, readZip };
