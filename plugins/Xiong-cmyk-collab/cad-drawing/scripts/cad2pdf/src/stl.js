'use strict';
// STL 解析器：支持二进制与 ASCII 两种格式。
// 输出统一为 { positions: Float64Array(3n), indices: Uint32Array(3m) }。

function parseSTL(buf) {
  const isAscii = looksAscii(buf);
  if (isAscii) return parseAscii(buf.toString('ascii'));
  return parseBinary(buf);
}

function looksAscii(buf) {
  if (buf.length < 84) return true;
  const head = buf.slice(0, 5).toString('ascii').toLowerCase();
  if (head !== 'solid') return false;
  // 二进制 STL 也可能以 "solid" 开头：用 80 字节后的面数做一致性校验
  const count = buf.readUInt32LE(80);
  if (count === 0) return false;
  const expected = 84 + count * 50;
  if (expected === buf.length) return false;
  return buf.slice(5, 64).toString('ascii').toLowerCase().includes('facet');
}

function parseBinary(buf) {
  const count = buf.readUInt32LE(80);
  const positions = new Float64Array(count * 9);
  const indices = new Uint32Array(count * 3);
  let off = 84;
  for (let f = 0; f < count; f++) {
    const base = f * 9;
    for (let v = 0; v < 3; v++) {
      const o = off + 12 + v * 12;
      positions[base + v * 3] = buf.readFloatLE(o);
      positions[base + v * 3 + 1] = buf.readFloatLE(o + 4);
      positions[base + v * 3 + 2] = buf.readFloatLE(o + 8);
    }
    indices[f * 3] = f * 3;
    indices[f * 3 + 1] = f * 3 + 1;
    indices[f * 3 + 2] = f * 3 + 2;
    off += 50;
  }
  return { positions, indices, format: 'binary', triangles: count };
}

function parseAscii(text) {
  const verts = [];
  const indices = [];
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
  }
  const n = verts.length / 3;
  for (let i = 0; i + 2 < n; i += 3) indices.push(i, i + 1, i + 2);
  return { positions: Float64Array.from(verts), indices: Uint32Array.from(indices), format: 'ascii', triangles: n / 3 };
}

module.exports = { parseSTL };
