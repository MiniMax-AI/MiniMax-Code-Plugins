#!/usr/bin/env node
'use strict';
// cad-drawing MCP 服务（stdio / JSON-RPC 2.0，零第三方依赖）
// 把 3D 工程文件（STL / STEP）转成 1:1 可打印 A4 图纸，并给出孔位可见性判定。
//
// 工具核心位置解析顺序：
//   1) 环境变量 CAD2PDF_TOOL_DIR
//   2) 默认安装目录 scripts/cad2pdf
//   3) 插件内自带副本 <plugin>/scripts/cad2pdf

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const SERVER_NAME = 'cad-drawing';
const SERVER_VERSION = '1.0.0';
const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

function resolveToolDir() {
  const candidates = [
    process.env.CAD2PDF_TOOL_DIR,
    path.join(__dirname, '..', 'scripts', 'cad2pdf'),
  ].filter(Boolean);
  for (const dir of candidates) {
    const lib = path.join(dir, 'src', 'lib.js');
    if (fs.existsSync(lib)) return dir;
  }
  return null;
}

let lib = null;
function getLib() {
  if (lib) return lib;
  const dir = resolveToolDir();
  if (!dir) {
    throw new Error('cad2pdf engine not found. Run npm install inside scripts/cad2pdf, or set CAD2PDF_TOOL_DIR to an engine directory.');
  }
  try {
    lib = require(path.join(dir, 'src', 'lib.js'));
  } catch (e) {
    throw new Error('Engine dependencies are not installed. Run npm install inside scripts/cad2pdf, or set CAD2PDF_TOOL_DIR to an engine directory that already has them.');
  }
  return lib;
}

// ---------- 工具定义 ----------
const TOOLS = [
  {
    name: 'convert_to_drawing',
    description: '把 3D 工程文件（.stl/.step/.stp/.iges）转成 1:1 可打印 A4 工程图 PDF（俯视/主视/左视三视图 + 孔位明细表 + 可见性判定），同时输出孔位 CSV 与特征 JSON。返回产出路径、页数、孔位统计与逐孔判定。',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: '3D 工程文件绝对路径（.stl / .step / .stp / .iges / .igs）' },
        output_dir: { type: 'string', description: '输出目录；省略则输出到输入文件所在目录' },
        name: { type: 'string', description: '零件名（决定文件名）；省略则取文件名' },
        orient: { type: 'string', enum: ['auto', 'none'], description: '自动摆正（厚度轴→Z、长轴→X）；默认 auto' },
      },
      required: ['file_path'],
    },
  },
  {
    name: 'inspect_holes',
    description: '只做几何分析不落盘：识别零件上的孔位，给出每个孔的直径、深度、轴心坐标、通孔/盲孔类型、归属视图与可见性判定，并给出孔距阵列分组。用于在正式出图前先确认识别结果。',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: '3D 工程文件绝对路径' },
        orient: { type: 'string', enum: ['auto', 'none'], description: '自动摆正开关；默认 auto' },
      },
      required: ['file_path'],
    },
  },
];

// ---------- 工具实现 ----------
async function runConvert(args) {
  const file = String(args.file_path || '').trim();
  if (!file) throw new Error('缺少参数 file_path');
  if (!fs.existsSync(file)) throw new Error('文件不存在：' + file);
  const l = getLib();
  const r = await l.convert(file, {
    outputDir: args.output_dir,
    name: args.name,
    orient: args.orient || 'auto',
  });
  const lines = [];
  lines.push(`已生成：${r.pdfPath}`);
  lines.push(`孔位 CSV：${r.csvPath}`);
  lines.push(`特征 JSON：${r.jsonPath}`);
  lines.push('');
  lines.push(`零件：${r.meta.name}　外形：${r.meta.sizeText}　定向：${r.meta.orientation}`);
  lines.push(`孔位 ${r.counts.holes} 个（可见 ${r.counts.visible} / 需翻面 ${r.counts.needFlip} / 内部不可见 ${r.counts.invisible}）`);
  if (r.extraViews.length) lines.push(`追加视图：${r.extraViews.join('、')}`);
  if (r.patterns.length) {
    lines.push('孔距阵列：');
    for (const p of r.patterns) {
      lines.push(`  - ${p.view} ${p.count} 孔 Ø${p.diameter}　X ${p.du !== null ? p.du.toFixed(2) + 'mm' : '不均匀'}　Y ${p.dv !== null ? p.dv.toFixed(2) + 'mm' : '不均匀'}`);
    }
  }
  const needFlip = r.holes.filter(h => /需(底|后|右)视图|剖视|局部/.test(h.judge));
  if (needFlip.length) {
    lines.push('');
    lines.push('需单独核对（不在三视图内）：');
    for (const h of needFlip) lines.push(`  ${h.label}　Ø${h.diameter.toFixed(2)}　${h.view}　${h.judge}`);
  }
  const payload = {
    pdf_path: r.pdfPath, csv_path: r.csvPath, json_path: r.jsonPath,
    meta: r.meta, counts: r.counts, extra_views: r.extraViews,
    patterns: r.patterns, holes: r.holes,
  };
  return { text: lines.join('\n'), payload };
}

async function runInspect(args) {
  const file = String(args.file_path || '').trim();
  if (!file) throw new Error('缺少参数 file_path');
  if (!fs.existsSync(file)) throw new Error('文件不存在：' + file);
  const l = getLib();
  const r = await l.analyze(file, { orient: args.orient || 'auto' });
  const lines = [];
  lines.push(`零件外形：${r.mesh.size.map(x => x.toFixed(2)).join(' × ')} mm　定向：${r.transform.description}`);
  lines.push(`孔位 ${r.counts.holes} 个（可见 ${r.counts.visible} / 需翻面 ${r.counts.needFlip} / 内部不可见 ${r.counts.invisible}）`);
  lines.push('');
  lines.push('编号\t类型\t直径\t深度\tX\tY\tZ\t归属视图\t判定');
  for (const h of r.holes) {
    lines.push([
      h.label, h.type, h.diameter.toFixed(2), h.length.toFixed(2),
      h.center[0].toFixed(2), h.center[1].toFixed(2), h.center[2].toFixed(2),
      h.judge && h.judge.viewName ? h.judge.viewName : '—',
      h.judge ? (h.judge.short || h.judge.reason) : '',
    ].join('\t'));
  }
  const payload = {
    bbox: r.mesh.bbox, transform: r.transform, counts: r.counts,
    holes: r.holes.map(h => ({
      label: h.label, type: h.type, diameter: +h.diameter.toFixed(2), depth: +h.length.toFixed(2),
      center: h.center.map(x => +x.toFixed(2)),
      view: h.judge && h.judge.viewName ? h.judge.viewName : '—',
      judge: h.judge ? h.judge.reason : '',
    })),
    patterns: r.patterns.map(p => ({ view: p.view, count: p.count, diameter: +p.diameter.toFixed(2), du: p.uniformDu, dv: p.uniformDv })),
  };
  return { text: lines.join('\n'), payload };
}

// ---------- JSON-RPC 处理 ----------
function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function ok(id, result) {
  if (id === undefined || id === null) return;   // 通知不回包
  send({ jsonrpc: '2.0', id, result });
}

function fail(id, message, code = -32000) {
  if (id === undefined || id === null) return;
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handle(msg) {
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize': {
      const want = params && params.protocolVersion;
      const proto = SUPPORTED_PROTOCOLS.includes(want) ? want : SUPPORTED_PROTOCOLS[0];
      ok(id, {
        protocolVersion: proto,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      });
      return;
    }
    case 'ping':
      ok(id, {});
      return;
    case 'notifications/initialized':
    case 'initialized':
      return;                                   // 通知，不回包
    case 'tools/list':
      ok(id, { tools: TOOLS });
      return;
    case 'tools/call': {
      const name = params && params.name;
      const args = (params && params.arguments) || {};
      try {
        let out;
        if (name === 'convert_to_drawing') out = await runConvert(args);
        else if (name === 'inspect_holes') out = await runInspect(args);
        else throw new Error('未知工具：' + name);
        ok(id, {
          content: [{ type: 'text', text: out.text }],
          structuredContent: out.payload,
          isError: false,
        });
      } catch (e) {
        ok(id, {
          content: [{ type: 'text', text: `执行失败：${e.message}` }],
          isError: true,
        });
      }
      return;
    }
    case 'resources/list':
      ok(id, { resources: [] });
      return;
    case 'prompts/list':
      ok(id, { prompts: [] });
      return;
    default:
      fail(id, `不支持的方法：${method}`, -32601);
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try { msg = JSON.parse(s); } catch (e) { return; }
  Promise.resolve(handle(msg)).catch(e => fail(msg && msg.id, e.message));
});
rl.on('close', () => process.exit(0));
