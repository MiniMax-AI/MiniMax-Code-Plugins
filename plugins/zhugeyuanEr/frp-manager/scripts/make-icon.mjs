// @ts-check
/**
 * 生成 icon.png（512×512）。只用 Node 自带模块，不依赖图形库。
 *
 * 已停用：按本地插件规范，用户没有自备图标时，包内图标必须是内置分类图标对
 * （icon.png + icon-dark.png，来自同一个文件名的明暗两张）。再用本脚本覆盖 icon.png
 * 会让包退回不合规状态，所以默认拒绝运行；确实要换成自绘图标时才设环境变量放行。
 */
import { deflateSync } from 'node:zlib';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.FRP_MANAGER_ALLOW_ICON_OVERRIDE !== '1') {
  console.error('已停用：插件图标必须来自内置分类图标对（icon.png + icon-dark.png）。');
  console.error('确实要覆盖成自绘图标时，请显式设置 FRP_MANAGER_ALLOW_ICON_OVERRIDE=1。');
  process.exit(1);
}

const SIZE = 512;
const SCALE = 2;
const W = SIZE * SCALE;
const pixels = Buffer.alloc(W * W * 4);

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function blend(x, y, rgba) {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  const i = (y * W + x) * 4;
  const srcA = rgba[3] / 255;
  const dstA = pixels[i + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  for (let c = 0; c < 3; c += 1) {
    const src = rgba[c] * srcA;
    const dst = pixels[i + c] * dstA * (1 - srcA);
    pixels[i + c] = Math.round((src + dst) / outA);
  }
  pixels[i + 3] = Math.round(outA * 255);
}

function insideRoundedRect(x, y, left, top, width, height, radius) {
  const right = left + width;
  const bottom = top + height;
  if (x < left || x >= right || y < top || y >= bottom) return false;
  const cx = Math.min(Math.max(x, left + radius), right - radius);
  const cy = Math.min(Math.max(y, top + radius), bottom - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function fillRoundedRect(left, top, width, height, radius, colorAt) {
  const s = SCALE;
  for (let y = Math.floor(top * s); y < Math.ceil((top + height) * s); y += 1) {
    for (let x = Math.floor(left * s); x < Math.ceil((left + width) * s); x += 1) {
      if (insideRoundedRect(x, y, left * s, top * s, width * s, height * s, radius * s)) {
        blend(x, y, typeof colorAt === 'function' ? colorAt(x / W, y / W) : colorAt);
      }
    }
  }
}

function fillCircle(cx, cy, radius, color) {
  const s = SCALE;
  for (let y = Math.floor((cy - radius) * s); y < Math.ceil((cy + radius) * s); y += 1) {
    for (let x = Math.floor((cx - radius) * s); x < Math.ceil((cx + radius) * s); x += 1) {
      const dx = x - cx * s;
      const dy = y - cy * s;
      if (dx * dx + dy * dy <= radius * s * radius * s) blend(x, y, color);
    }
  }
}

const TOP = [59, 130, 246, 255];
const BOTTOM = [30, 64, 175, 255];
const WHITE = [255, 255, 255, 255];
const DEEP = [30, 58, 138, 255];

// 背景：圆角方块 + 竖向渐变
fillRoundedRect(0, 0, 512, 512, 112, (px, py) => {
  const t = Math.min(Math.max(py, 0), 1);
  return [
    Math.round(TOP[0] + (BOTTOM[0] - TOP[0]) * t),
    Math.round(TOP[1] + (BOTTOM[1] - TOP[1]) * t),
    Math.round(TOP[2] + (BOTTOM[2] - TOP[2]) * t),
    255,
  ];
});

// 图形：两个端点由一条隧道相连
fillRoundedRect(150, 240, 212, 32, 16, WHITE);
fillCircle(150, 256, 58, WHITE);
fillCircle(362, 256, 58, WHITE);
fillCircle(150, 256, 24, DEEP);
fillCircle(362, 256, 24, DEEP);

// 2×2 降采样，得到基本抗锯齿
const out = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const acc = [0, 0, 0, 0];
    for (let dy = 0; dy < SCALE; dy += 1) {
      for (let dx = 0; dx < SCALE; dx += 1) {
        const i = ((y * SCALE + dy) * W + (x * SCALE + dx)) * 4;
        const a = pixels[i + 3];
        acc[0] += pixels[i] * a;
        acc[1] += pixels[i + 1] * a;
        acc[2] += pixels[i + 2] * a;
        acc[3] += a;
      }
    }
    const o = (y * SIZE + x) * 4;
    if (acc[3] > 0) {
      out[o] = Math.round(acc[0] / acc[3]);
      out[o + 1] = Math.round(acc[1] / acc[3]);
      out[o + 2] = Math.round(acc[2] / acc[3]);
    }
    out[o + 3] = Math.round(acc[3] / (SCALE * SCALE));
  }
}

const scanlines = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y += 1) {
  scanlines[y * (SIZE * 4 + 1)] = 0;
  out.copy(scanlines, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 6;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(scanlines, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'icon.png');
await writeFile(target, png);
console.log('已生成 ' + target + '（' + png.length + ' 字节）');
