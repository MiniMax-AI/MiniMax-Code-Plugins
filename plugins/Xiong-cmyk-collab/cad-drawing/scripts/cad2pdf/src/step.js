'use strict';
// STEP 加载器：用 occt-import-js（OpenCascade WASM）把 STEP/IGES 转成三角网格。
// 该库为可选依赖：缺失时给出明确提示，不影响 STL 路径。

const fs = require('fs');
const path = require('path');

let occtPromise = null;
function getOcct() {
  if (!occtPromise) {
    occtPromise = (async () => {
      const mod = require('occt-import-js');
      const factory = mod.default || mod;
      return await factory();
    })();
  }
  return occtPromise;
}

async function loadSTEP(filePath) {
  let occt;
  try {
    occt = await getOcct();
  } catch (e) {
    throw new Error('STEP 解析需要可选依赖 occt-import-js，请在项目目录执行：npm install occt-import-js');
  }
  const buf = new Uint8Array(fs.readFileSync(filePath));
  const ext = path.extname(filePath).toLowerCase();
  let result;
  if (ext === '.step' || ext === '.stp') result = occt.ReadStepFile(buf, null);
  else if (ext === '.iges' || ext === '.igs') result = occt.ReadIgesFile(buf, null);
  else throw new Error('不支持的扩展名：' + ext);

  const positions = [];
  const indices = [];
  let offset = 0;
  for (const mesh of result.meshes || []) {
    const posAttr = mesh.attributes && mesh.attributes.position;
    const idxAttr = mesh.index;
    // occt-import-js 的属性是 { array: Float32Array } 包装，也兼容裸数组
    const pos = posAttr && (posAttr.array || posAttr);
    const idx = idxAttr && (idxAttr.array || idxAttr);
    if (!pos || !idx) continue;
    for (let i = 0; i < pos.length; i += 3) {
      positions.push(pos[i], pos[i + 1], pos[i + 2]);
    }
    for (let i = 0; i < idx.length; i++) indices.push(idx[i] + offset);
    offset += pos.length / 3;
  }
  if (!positions.length) {
    throw new Error('STEP 文件未解析出三角面（该文件可能是纯曲面/线框模型，无实体可三角化）');
  }
  return {
    positions: Float64Array.from(positions),
    indices: Uint32Array.from(indices),
    format: 'step',
    triangles: indices.length / 3,
    brepFaces: (result.brep_faces || []).length,
  };
}

module.exports = { loadSTEP };
