'use strict';
// cad2pdf 命令行入口：3D 工程文件（STL / STEP）→ 1:1 可打印 A4 工程图（PDF）
//
// 用法：
//   node src/cli.js <输入文件.stl|.step> [--out 输出目录] [--name 零件名] [--orient auto|none]
//
// 输出：
//   <零件名>_打印图.pdf      三视图(1:1) + 孔位明细表 + 可见性判定
//   <零件名>_孔位明细.csv    孔位数据（可再导入 Excel）
//   <零件名>_特征.json      完整几何/特征报告

const fs = require('fs');
const path = require('path');
const { convert } = require('./lib');

function parseArgs(argv) {
  const args = { input: null, out: null, name: null, orient: 'auto' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') args.out = argv[++i];
    else if (a === '--name' || a === '-n') args.name = argv[++i];
    else if (a === '--orient') args.orient = argv[++i];
    else if (!a.startsWith('-') && !args.input) args.input = a;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    console.error('用法：node src/cli.js <输入文件.stl|.step> [--out 输出目录] [--name 零件名]');
    process.exit(1);
  }
  const input = path.resolve(args.input);
  if (!fs.existsSync(input)) { console.error('文件不存在：' + input); process.exit(1); }

  const r = await convert(input, { outputDir: args.out, name: args.name, orient: args.orient });
  console.log(`完成：${r.pdfPath}`);
  console.log(`孔位 ${r.counts.holes} 个（可见 ${r.counts.visible} / 需翻面 ${r.counts.needFlip} / 内部不可见 ${r.counts.invisible}）`);
  console.log(`附加视图：${r.extraViews.join(',') || '无'}`);
  console.log(`孔距阵列 ${r.patterns.length} 组`);
  console.log(`CSV：${r.csvPath}`);
  console.log(`JSON：${r.jsonPath}`);
}

main().catch(e => { console.error('错误：' + e.message); if (process.env.DEBUG_STACK) console.error(e.stack); process.exit(1); });
