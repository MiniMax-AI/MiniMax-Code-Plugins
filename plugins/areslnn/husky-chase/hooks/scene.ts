// 哈士奇追咬 Claude Code 吉祥物 —— 像素场景核心（纯计算，HTML 与 extension 共用）
import { GLYPHS } from './glyphs';

export const W = 160;
export const H = 90;
export const DUR = 14;
export const GY = 74;

// 调色板：下标即颜色编号
export const PAL: string[] = [
  '#000000', '#6fc3f0', '#9bd8f5', '#c9ecfa', '#ffe27a', '#ffffff', '#dcecf7', '#9ad68f', '#62b96b', '#3f9a56',
  '#7a5a3c', '#6cc24a', '#4f9e38', '#93dc63', '#b98a54', '#23262e', '#8b93a1', '#565d6b', '#f3f5f8', '#35b6ff',
  '#1c1e24', '#ff6f91', '#e5484d', '#d97757', '#b85c40', '#f09a7a', '#ffd23f', '#ff4d4f', '#8fe3ff', '#efe3c8',
  '#ece9e2', '#a9a59b', '#2b2f3a', '#fff3a0', '#3d7a2f', '#1b1d26',
];

const SKY1 = 1, SKY2 = 2, SKY3 = 3, SUN = 4, WHITE = 5, CLOUD_SH = 6, HILL1 = 7, HILL2 = 8, TREE = 9, TRUNK = 10;
const GRASS = 11, GRASS_D = 12, GRASS_L = 13, DIRT = 14, INK = 15, HG = 16, HD = 17, HW = 18, EYE = 19, NOSE = 20;
const TONGUE = 21, COLLAR = 22, ORG = 23, ORG_D = 24, ORG_L = 25, YEL = 26, RED = 27, SWEAT = 28, DUST = 29;
const KEY = 30, KEY_D = 31, HPBG = 32, STAR = 33, SHADOW = 34, NIGHT = 35;

// ---------- 画布与基本绘制 ----------
let TW = W;
let TH = H;
let buf = new Uint8Array(W * H);
let ox = 0;
let oy = 0;

// 切换画布尺寸；新画布全透明（颜色 0）
export const target = (w: number, h: number): void => {
  TW = w;
  TH = h;
  buf = new Uint8Array(w * h);
};

const px = (x: number, y: number, c: number): void => {
  x = Math.round(x) + ox;
  y = Math.round(y) + oy;
  if (x >= 0 && y >= 0 && x < TW && y < TH) buf[y * TW + x] = c;
};
const rect = (x: number, y: number, w: number, h: number, c: number): void => {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c);
};
const line = (x0: number, y0: number, x1: number, y1: number, c: number): void => {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  for (;;) {
    px(x0, y0, c);
    px(x0 + 1, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * e;
    if (e2 >= dy) { e += dy; x0 += sx; }
    if (e2 <= dx) { e += dx; y0 += sy; }
  }
};
const spr = (m: string[], x: number, y: number, pal: Record<string, number>, flip: boolean): void => {
  for (let j = 0; j < m.length; j++) {
    const row = m[j];
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[i]];
      if (c !== undefined) px(x + (flip ? row.length - 1 - i : i), y + j, c);
    }
  }
};
const kf = (t: number, k: number[][]): number => {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t < k[i][0]) {
      const a = k[i - 1], b = k[i];
      return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
    }
  }
  return k[k.length - 1][1];
};
const rnd = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const arc = (t: number, t0: number, t1: number, h: number): number => {
  const u = (t - t0) / (t1 - t0);
  return u <= 0 || u >= 1 ? 0 : h * 4 * u * (1 - u);
};

// ---------- 精灵 ----------
const HPAL: Record<string, number> = { K: INK, G: HG, D: HD, W: HW, B: EYE, N: NOSE, T: TONGUE };
const HB: string[] = [
  '..KKKKKKKKKKKKKKKK..',
  '.KDDDDGGGGGGGGGGGGK.',
  'KDDDDGGGGGGGGGGGGGGK',
  'KGGGGGGGGGGGGGGGGGGK',
  'KGGGGGGGGGGGGGGGGGGK',
  'KDGGGGGGGGGGGGGGGGDK',
  'KWWWWWWWWWWWWWWWWWWK',
  '.KWWWWWWWWWWWWWWWWK.',
  '..KKKKKKKKKKKKKKKK..',
];
const HT: string[] = [
  '..KKK..',
  '.KWWGK.',
  'KWWGGK.',
  'KWGGGK.',
  '.KGGGK.',
  '.KGGGK.',
  '..KGGK.',
  '..KGGK.',
];
const HH: string[] = [
  '..KK.....KK..',
  '.KDDK...KDDK.',
  '.KDGK...KDGK.',
  '.KGGKKKKKGGK.',
  '.KGGGGGGGGGGK',
  'KGGGGGGGGGGGK',
  'KGGGGBGGGGWWK',
  'KGGGGGGGGWWWK',
  'KGGGGGGGWWWNN',
  '.KGGGGGWWWWWK',
  '.KDGGGWWWWWK.',
  '..KKKKKKKKK..',
];
const HO: string[] = [
  '..KK.....KK..',
  '.KDDK...KDDK.',
  '.KDGK...KDGK.',
  '.KGGKKKKKGGK.',
  '.KGGGGGGGGGGK',
  'KGGGGGGGGGGGK',
  'KGGGGBGGGGWWK',
  'KGGGGGGGGWWWK',
  'KGGGGGGGWWWNN',
  '.KGGGGGWWWWWK',
  '.KDGGGWKKKKK.',
  '..KKKGKKKTTK.',
  '.....KWWWWWK.',
  '......KKKKK..',
];
const CPAL: Record<string, number> = { O: ORG, o: ORG_D, L: ORG_L, E: INK };
const CL: string[] = [
  '..OOOOOOOOOOOOOO..',
  '.OLLOOOOOOOOOOLLO.',
  'OOOOOOOOOOOOOOOOOO',
  'OOOEEOOOOOOOOEEOOO',
  'OOOEEOOOOOOOOEEOOO',
  'OOOOOOOOOOOOOOOOOO',
  'OOOOOOOOOOOOOOOOOO',
  'ooOOOOOOOOOOOOOOoo',
  '.oo..oo....oo..oo.',
  '.oo..oo....oo..oo.',
];
const CLB: string[] = ['.oo....oo.oo....oo', '.oo....oo.oo....oo'];
const CF: string[] = [
  '.OOOOOOOOOOOOOOOO.',
  'OOEEOOOOOOOOEEOOOO',
  'OOOOOOOOOOOOOOOOOO',
  'ooOOOOOOOOOOOOOOoo',
  '.oo..oo....oo..oo.',
];

// 吉祥物每个像素被咬掉的先后次序（小的先掉；两只手臂最先掉）
const CLW = 18, CLH = 10;
const CLN = (() => { let n = 0; for (const r of CL) for (const ch of r) if (ch !== '.') n++; return n; })();
const RANK: number[] = [];
(() => {
  const cells: number[][] = [];
  for (let j = 0; j < CLH; j++) for (let i = 0; i < CLW; i++) if (CL[j][i] !== '.') cells.push([i * 0.7 + j * 0.25 + rnd(i * 7.3 + j * 13.1) * 12, j * CLW + i]);
  cells.sort((a, b) => a[0] - b[0]);
  for (let k = 0; k < CLW * CLH; k++) RANK.push(-1);
  cells.forEach((c, k) => { RANK[c[1]] = k + 4; });
})();

const drawClawd = (x: number, y: number, run: number, face: number, dmg: number): void => {
  x = Math.round(x);
  y = Math.round(y);
  const cut = Math.floor(dmg * (CLN + 4));
  const alive = (i: number, j: number): boolean => RANK[j * CLW + i] >= cut;
  if (cut <= 0) { px(x - 1, y + 4, ORG); px(x - 1, y + 5, ORG_D); }
  if (cut <= 2) { px(x + CLW, y + 4, ORG); px(x + CLW, y + 5, ORG_D); }
  for (let j = 0; j < CLH; j++) {
    const row = j >= 8 && run === 1 ? CLB[j - 8] : CL[j];
    for (let i = 0; i < CLW; i++) {
      const c = CPAL[row[i]];
      if (c !== undefined && RANK[j * CLW + i] >= cut) px(x + i, y + j, c);
    }
  }
  if (face === 1) {
    for (const ex of [3, 13]) {
      if (!alive(ex, 3)) continue;
      rect(x + ex, y + 3, 2, 2, WHITE);
      px(x + ex, y + 4, INK);
    }
    if (alive(8, 6)) rect(x + 8, y + 6, 2, 2, INK);
  } else if (face === 2) {
    if (alive(3, 3)) { px(x + 3, y + 3, INK); px(x + 4, y + 4, INK); px(x + 3, y + 5, INK); }
    if (alive(13, 3)) { px(x + 14, y + 3, INK); px(x + 13, y + 4, INK); px(x + 14, y + 5, INK); }
    if (alive(8, 7)) rect(x + 8, y + 7, 2, 1, INK);
  }
};

// x：躯干中心；y：脚底；ph：奔跑相位（<0 站立）；hdx/hdy：头部偏移；dir：1 朝右，-1 朝左
const drawHusky = (x: number, y: number, ph: number, air: boolean, mouth: boolean, hdx: number, hdy: number, wag: boolean, angry: boolean, dir: number = 1): void => {
  x = Math.round(x);
  y = Math.round(y);
  const by = y - 15 + (ph >= 0 ? Math.round(Math.sin(ph * 2) * 0.8) : 0);
  const hip = y - 7;
  const leg = (off: number, phase: number, front: boolean, c: number): void => {
    const lx = dir > 0 ? x + off : x - off - 1;
    let fx = lx + (front ? 1 : -1) * dir, fy = y - 1;
    if (air) { fx = lx + (front ? 7 : -7) * dir; fy = y - 3; }
    else if (ph >= 0) {
      fx = lx + Math.round(4 * Math.cos(phase)) * dir;
      const s = Math.sin(phase);
      fy = y - 1 - (s < 0 ? Math.round(-3 * s) : 0);
    }
    line(lx, hip, fx, fy, c);
    rect(fx - 1, fy, 3, 1, c);
  };
  leg(-5, Math.PI + 0.7, false, HG);
  leg(8, 0.7, true, HG);
  spr(HT, dir > 0 ? x - 14 : x + 7, by - 7, HPAL, dir > 0 ? wag : !wag);
  spr(HB, x - 10, by, HPAL, dir < 0);
  leg(-7, 0, false, HW);
  leg(6, Math.PI, true, HW);
  rect(dir > 0 ? x + 2 : x - 4, by + 1, 2, 5, COLLAR);
  const hx0 = dir > 0 ? x + 4 + hdx : x - 4 - hdx - 13, hy0 = by - 9 + hdy;
  spr(mouth ? HO : HH, hx0, hy0, HPAL, dir < 0);
  const bc = (i: number): number => (dir > 0 ? i : 12 - i);
  if (angry) { px(hx0 + bc(5), hy0 + 5, INK); px(hx0 + bc(6), hy0 + 5, INK); px(hx0 + bc(7), hy0 + 6, INK); }
};
// ---------- 文字 ----------
const F: Record<string, string> = {
  A: '010101111101101', C: '011100100100011', D: '110101101101110', F: '111100110100100', H: '101101111101101', K: '101101110101101',
  L: '100100100100111', O: '111101101101111', S: '011100010001110', U: '101101101101111', W: '101101111111101',
  Y: '101101010010010', '!': '010010010000010', '>': '100010001010100', _: '000000000000111', '.': '000000000000010',
  '^': '010101000000000', ' ': '000000000000000',
};
const txt = (s: string, x: number, y: number, c: number, k: number): void => {
  for (let n = 0; n < s.length; n++) {
    const g = F[s[n]] || F[' '];
    for (let i = 0; i < 15; i++) if (g[i] === '1') rect(x + (i % 3) * k, y + Math.floor(i / 3) * k, k, k, c);
    x += 4 * k;
  }
};
// 拉丁字幕：放大两倍并描边，浅色主题下也看得清
const shout = (s: string, x: number, y: number, c: number): void => {
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) txt(s, x + di, y + dj, NIGHT, 2);
  txt(s, x, y, c, 2);
};
const capW = (s: string): number => {
  let w = 0;
  for (const ch of s) { const g = GLYPHS[ch]; w += g ? g[0].length + 1 : 6; }
  return w - 1;
};
const cap = (s: string, x: number, y: number, c: number): void => {
  x = Math.round(x);
  y = Math.round(y);
  for (let pass = 0; pass < 2; pass++) {
    let cx = x;
    for (const ch of s) {
      const g = GLYPHS[ch];
      if (!g) { cx += 6; continue; }
      for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) {
        if (g[j][i] !== '#') continue;
        if (pass === 0) { for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) px(cx + i + di, y + j + dj, NIGHT); }
        else px(cx + i, y + j, c);
      }
      cx += g[0].length + 1;
    }
  }
};

// ---------- 特效 ----------
// 抛物线 + 落地弹跳，返回 [x, y, 是否停稳]
const fall = (a: number, x0: number, y0: number, vx: number, vy: number, gy: number): number[] => {
  const G = 300, E = 0.38;
  let x = x0, y = y0, v = vy, t = a;
  for (let b = 0; b < 3; b++) {
    const th = (Math.sqrt(v * v + 2 * G * Math.max(0, gy - y)) - v) / G;
    if (t <= th) return [x + vx * t, y + v * t + 0.5 * G * t * t, 0];
    x += vx * th;
    y = gy;
    v = -(v + G * th) * E;
    vx *= 0.55;
    t -= th;
    if (v < 14) return [x, gy, 1];
  }
  return [x, gy, 1];
};
const ORGS = [ORG, ORG_L, ORG_D, ORG];
const burst = (t: number, t0: number, wx: number, wy: number, n: number, seed: number, dir: number, cam: number, g: number = GY): void => {
  const a = t - t0;
  if (a < 0) return;
  for (let i = 0; i < n; i++) {
    const s = seed * 31 + i;
    const p = fall(a, wx - cam + rnd(s + 2.5) * 8 - 4, wy + rnd(s + 3.5) * 8 - 4, dir * (8 + rnd(s) * 50) + (rnd(s + 0.5) - 0.5) * 30, -(40 + rnd(s + 1.5) * 110), g + 1 + Math.floor(rnd(s + 4.5) * 7));
    px(p[0], p[1], ORGS[i % 4]);
    if (p[2] === 0 && i % 2) px(p[0] + 1, p[1], ORGS[i % 4]);
  }
};
const star = (x: number, y: number, r: number): void => {
  for (let k = 0; k < 8; k++) {
    const an = (k * Math.PI) / 4;
    line(x, y, x + Math.cos(an) * r, y + Math.sin(an) * r, k % 2 ? YEL : WHITE);
  }
  rect(x - 1, y - 1, 3, 3, WHITE);
};
const keycap = (x: number, y: number): void => {
  x = Math.round(x);
  y = Math.round(y);
  rect(x, y, 11, 8, INK);
  rect(x + 1, y + 1, 9, 5, KEY);
  rect(x + 1, y + 6, 9, 1, KEY_D);
  txt('^C', x + 2, y + 1, INK, 1);
};
const shadow = (x: number, w: number, lift: number): void => {
  const ww = Math.max(4, Math.round(w - lift));
  rect(x - ww / 2, GY + 1, ww, 1, SHADOW);
  rect(x - ww / 2 + 2, GY + 2, ww - 4, 1, SHADOW);
};

const background = (t: number, cam: number): void => {
  rect(-4, -4, W + 8, 28, SKY1);
  rect(-4, 24, W + 8, 14, SKY2);
  rect(-4, 38, W + 8, 40, SKY3);
  for (let x = 0; x < W; x += 2) { px(x, 24, SKY1); px(x + 1, 23, SKY2); px(x, 38, SKY2); px(x + 1, 37, SKY3); }
  for (let j = -7; j <= 7; j++) for (let i = -7; i <= 7; i++) if (i * i + j * j <= 49) px(132 + i, 22 + j, SUN);
  for (let k = 0; k < 4; k++) {
    const cx = ((((k * 53 + 20 - cam * 0.12 - t * 1.5) % 212) + 212) % 212) - 26;
    const cy = 24 + (k % 3) * 8;
    rect(cx, cy, 16, 3, WHITE);
    rect(cx + 3, cy - 2, 8, 2, WHITE);
    rect(cx + 6, cy - 4, 4, 2, WHITE);
    rect(cx + 2, cy + 3, 12, 1, CLOUD_SH);
  }
  for (let x = 0; x < W; x++) {
    const w1 = x + cam * 0.25, w2 = x + cam * 0.5;
    const h1 = Math.round(13 + 6 * Math.sin(w1 * 0.05) + 3 * Math.sin(w1 * 0.13 + 1));
    const h2 = Math.round(6 + 4 * Math.sin(w2 * 0.08 + 2) + 2 * Math.sin(w2 * 0.21));
    rect(x, GY - h1, 1, h1, HILL1);
    rect(x, GY - h2, 1, h2, HILL2);
  }
  for (let k = 0; k < 8; k++) {
    const sx = k * 41 + 15 - cam * 0.8;
    if (sx < -10 || sx > W + 4) continue;
    rect(sx, GY - 8, 2, 8, TRUNK);
    rect(sx - 3, GY - 15, 8, 7, TREE);
    rect(sx - 2, GY - 17, 6, 2, TREE);
    rect(sx - 4, GY - 13, 10, 3, TREE);
  }
  rect(-4, GY, W + 8, 1, GRASS_L);
  rect(-4, GY + 1, W + 8, 6, GRASS);
  rect(-4, GY + 7, W + 8, 1, GRASS_D);
  rect(-4, GY + 8, W + 8, 20, DIRT);
  const o = ((Math.floor(cam) % 9) + 9) % 9;
  for (let x = -o; x < W; x += 9) {
    px(x, GY + 2, GRASS_D); px(x + 1, GY + 3, GRASS_D); px(x + 2, GY + 2, GRASS_D);
    px(x + 5, GY + 5, GRASS_D); px(x + 6, GY + 5, GRASS_D);
    px(x + 3, GY + 11, GRASS_D); px(x + 7, GY + 14, GRASS_D); px(x + 1, GY + 15, GRASS_D);
  }
};

// ---------- 时间轴（世界坐标；镜头在 5.7s 后固定） ----------
const CX: number[][] = [[0, 118], [1.8, 118], [5.4, 341.2], [5.5, 344], [5.7, 344], [6.1, 358], [6.4, 338], [6.6, 338], [6.9, 350], [7.5, 350], [7.8, 347], [14, 347]];
const HX: number[][] = [[0, -24], [1, 44], [1.8, 44], [2.2, 58], [3.2, 150], [3.6, 158], [5.2, 300], [5.5, 322], [6.4, 322], [6.6, 306], [6.9, 300], [7.2, 300], [7.5, 324], [7.8, 336], [14, 336]];
const CAM: number[][] = [[0, 0], [1.8, 0], [2.2, 30.8], [5.2, 216.8], [5.7, 262], [14, 262]];
const HPO: number[][] = [[5.5, 100], [5.56, 80], [7.8, 80], [7.86, 45], [8.1, 45], [8.16, 30], [8.7, 30], [10.6, 0]];
const HPH: number[][] = [[6.4, 100], [6.46, 85], [14, 85]];
const IMPACT: number[][] = [[3.2, 2], [5.5, 3], [6.4, 3], [7.8, 3], [8.1, 2]];

export const render = (t: number): Uint8Array => {
  t -= Math.floor(t / DUR) * DUR;
  if (t < 0) t += DUR;
  target(W, H);
  const cx = kf(t, CX), hx = kf(t, HX), cam = kf(t, CAM);
  const shred = t >= 8.7 && t < 10.7;

  // 震屏
  let amp = 0;
  for (const im of IMPACT) if (t >= im[0] && t < im[0] + 0.3) amp = Math.max(amp, im[1] * (1 - (t - im[0]) / 0.3));
  if (shred) amp = Math.max(amp, 1 + (Math.floor((t - 8.7) / 0.1) % 2));
  ox = Math.round(amp * Math.sin(t * 97));
  oy = Math.round(amp * Math.cos(t * 71));
  background(t, cam);

  // 重击瞬间：横向白条
  for (const im of IMPACT) if (im[1] >= 3 && t >= im[0] && t < im[0] + 0.1) for (let k = 0; k < 5; k++) rect(0, 20 + Math.floor(rnd(im[0] * 7 + k) * 50), W, k % 2 ? 1 : 2, WHITE);

  // 追逐：速度线 + 脚下尘土
  const chase = t > 2 && t < 5.2;
  if (chase) {
    for (let i = 0; i < 7; i++) rect(W - ((t * 230 + rnd(i) * 260) % (W + 40)), 22 + Math.floor(rnd(i + 9) * 44), 6 + Math.floor(rnd(i + 3) * 8), 1, WHITE);
    for (let i = 0; i < 3; i++) {
      const t0 = Math.floor(t / 0.1) * 0.1 - i * 0.1, a = t - t0;
      if (t0 < 2.1) continue;
      const dx = kf(t0, HX) - 10 - cam;
      rect(dx - Math.round(a * 10), GY - 2 - Math.round(a * 6), 2, 2, DUST);
      rect(dx - 2 - Math.round(a * 14), GY - 1, 2, 1, DUST);
    }
  }

  // 哈士奇状态
  const hy = GY - arc(t, 5.2, 5.5, 13) - arc(t, 7.2, 7.8, 12);
  const air = hy < GY - 2;
  const angry = t > 1 && t < 10.9;
  let ph = -1, mouth = false, hdx = 0, hdy = 0, wag = false;
  if (t < 1) ph = t * 16;
  else if (t < 1.8) { mouth = t < 1.5 && Math.floor(t * 12) % 2 === 0; hdy = mouth ? -1 : 0; }
  else if (t < 3.2) { ph = t * 20; mouth = t > 2 && t < 2.6; }
  else if (t < 3.6) hdy = 1;
  else if (t < 5.2) ph = t * 20;
  else if (t < 5.5) mouth = true;
  else if (t < 6.4) mouth = Math.floor(t * 8) % 2 === 0;
  else if (t < 6.9) hdy = 1;
  else if (t < 7.8) mouth = t > 7.45;
  else if (t < 8.7) hdx = Math.round(Math.sin(t * 40) * 1.4);
  else if (t < 10.9) { const k = Math.floor((t - 8.7) / 0.1) % 2; hdx = k ? 4 : -4; hdy = k ? -1 : 1; mouth = true; }
  else { wag = Math.floor(t * 9) % 2 === 0; mouth = Math.floor(t * 5) % 2 === 0; }
  const mx = hx + 17 + hdx, my = hy - 14 + hdy;

  // 吉祥物状态
  let ccy = GY - 10, face = 0, run = -1, flat = false;
  if (t < 1.2) ccy -= Math.floor(t * 3) % 2;
  else if (t < 1.8) { face = 1; ccy -= arc(t, 1.25, 1.6, 6); }
  else if (t < 5.2) { face = 1; run = Math.floor(t * 14) % 2; ccy -= run; }
  else if (t < 5.7) { face = 2; flat = t < 5.55; }
  else if (t < 6.1) face = 1;
  else if (t < 6.4) { face = 2; ccy -= arc(t, 6.1, 6.4, 4); }
  else if (t < 6.9) face = 2;
  else if (t < 7.8) face = 1;
  else face = 2;
  const sp = Math.min(1, Math.floor((t - 8.7) / 0.125) / 16);
  const dmg = t < 5.5 ? 0 : t < 7.8 ? 0.12 : t < 8.1 ? 0.35 : t < 8.7 ? 0.5 : 0.5 + 0.5 * sp;
  const held = t >= 7.8 && t < 10.7;
  let ccx = cx;
  if (held) { ccx = mx - 6 + (shred && Math.floor(t * 30) % 2 ? 1 : 0); ccy = my - 5; }

  // 影子、角色
  shadow(hx - cam, 26, GY - hy);
  if (t < 10.7) shadow(ccx - cam + 9, 18, GY - (ccy + 10));
  if (t >= 7 && t < 7.75) keycap(349 - (t - 7) * 160 - cam, GY - 9 - Math.round(Math.abs(Math.sin((t - 7) * 10)) * 4));
  if (t < 7.8) {
    if (flat) spr(CF, ccx - cam, GY - 5, CPAL, false);
    else drawClawd(ccx - cam, ccy, run, face, dmg);
  } else if (held) drawClawd(ccx - cam, ccy, 0, 2, dmg);
  drawHusky(hx - cam, hy, ph, air, mouth, hdx, hdy, wag, angry);
  if (t >= 10.9 && mouth) rect(mx - cam - 3, my - 1, 3, 3, ORG);

  // 第一枚键帽：砸中哈士奇额头后弹开
  if (t >= 3.05 && t < 3.2) keycap(cx - 3 - (t - 3.05) * 217 - cam, GY - 8 - (t - 3.05) * 80);
  else if (t >= 3.2 && t < 3.9) { const p = fall(t - 3.2, 160 - cam, GY - 20, -45, -95, GY - 8); keycap(p[0], p[1]); }

  // 碎屑
  burst(t, 5.5, 346, GY - 8, 10, 1, 1, cam);
  burst(t, 7.8, 350, GY - 12, 14, 2, 1, cam);
  burst(t, 8.1, 350, GY - 12, 10, 3, -1, cam);
  if (t >= 8.7) for (let i = 0; i < 16; i++) burst(t, 8.7 + i * 0.125, 353 + (i % 2 ? 4 : -4), GY - 14, 14, 10 + i, i % 2 ? -1 : 1, cam);
  if (t >= 10.7) {
    for (let i = 0; i < 2; i++) {
      const p = fall(t - 10.7, 350 - cam, GY - 14, i ? 62 : 26, i ? -120 : -150, GY + 1 + i * 3);
      const blink = p[2] === 1 && ((t > 12 && t < 12.15) || (t > 12.7 && t < 12.85));
      rect(p[0], p[1] - (blink ? 1 : 2), 2, blink ? 1 : 2, INK);
    }
  }

  // 汗、惊叹号、终端提示符
  if (face === 1 && t < 7.8) for (let i = 0; i < 3; i++) { const u = (t * 3 + i / 3) % 1; px(ccx - cam - 1 - u * 9, ccy - 1 - Math.sin(u * 3.14) * 5, SWEAT); }
  if (t >= 1.2 && t < 1.8) txt('!', ccx - cam + 7, GY - 28, RED, 2);
  if (t < 1.2) { txt('>', ccx - cam - 7, GY - 8, WHITE, 1); if (Math.floor(t * 3) % 2 === 0) txt('_', ccx - cam + 20, GY - 6, WHITE, 1); }

  // 撞击星、眩晕星
  const bang = (ti: number, wx: number, wy: number, r: number): void => { const a = t - ti; if (a >= 0 && a < 0.2) star(wx - cam, wy, r + a * 30); };
  bang(3.2, 160, GY - 20, 3);
  bang(5.5, 344, GY - 10, 4);
  bang(6.4, 337, GY - 12, 4);
  bang(7.8, 350, GY - 12, 4);
  bang(8.1, 350, GY - 12, 3);
  if ((t >= 3.2 && t < 3.7) || (t >= 6.4 && t < 6.9)) for (let i = 0; i < 3; i++) { const an = t * 12 + i * 2.1; px(hx - cam + 8 + Math.cos(an) * 8, hy - 27 + Math.sin(an) * 2, STAR); }

  // 字幕
  const say = (s: string, x: number, y: number, c: number, t0: number, t1: number): void => {
    if (t < t0 || t >= t1) return;
    cap(s, x - capW(s) / 2, y - Math.round(arc(t, t0, t0 + 0.2, 3)), c);
  };
  say('汪！', hx - cam + 12, GY - 50, WHITE, 1, 1.7);
  say('站住！', hx - cam + 8, GY - 50, WHITE, 2, 2.9);
  say('救命！', cx - cam + 9, GY - 34, WHITE, 2.9, 3.7);
  say('砰！', 160 - cam + 14, GY - 50, YEL, 3.2, 3.75);
  say('咬！', 344 - cam + 10, GY - 28, YEL, 5.5, 5.95);
  say('咚！', 332 - cam, GY - 44, YEL, 6.4, 6.9);
  say('咬！', 350 - cam, GY - 34, YEL, 7.8, 8.35);
  say('扯！', 353 - cam, GY - 44 + (shred ? Math.floor(t * 20) % 2 : 0), RED, 8.8, 10.6);
  say('好吃！', hx - cam + 8, GY - 50, WHITE, 11.5, 12.3);
  say('完成！', W / 2, 26, YEL, 12.4, 13.6);
  if (t >= 10.7 && t < 12.2 && Math.floor(t * 6) % 2 === 0) { txt('K.O.', 58, 23, INK, 3); txt('K.O.', 57, 22, RED, 3); }

  // 血条（不随震屏晃动）
  ox = 0;
  oy = 0;
  const bar = (x: number, v: number, c: number, fromRight: boolean): void => {
    const w = 58, f = Math.round(w * v);
    rect(x - 1, 10, w + 2, 6, INK);
    rect(x, 11, w, 4, HPBG);
    rect(fromRight ? x + w - f : x, 11, f, 4, c);
    rect(fromRight ? x + w - f : x, 11, f, 1, WHITE);
  };
  txt('HUSKY', 5, 5, INK, 1);
  txt('HUSKY', 4, 4, WHITE, 1);
  bar(4, kf(t, HPH) / 100, EYE, false);
  txt('CLAWD', W - 23, 5, INK, 1);
  txt('CLAWD', W - 24, 4, WHITE, 1);
  bar(W - 62, kf(t, HPO) / 100, ORG, true);

  // 首尾抖动淡入淡出
  const fade = t < 0.25 ? 1 - t / 0.25 : t > DUR - 0.35 ? (t - (DUR - 0.35)) / 0.35 : 0;
  if (fade > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fade > (((x >> 1) & 1) + ((y >> 1) & 1) * 2) / 4 + 0.12) buf[y * W + x] = NIGHT;
  return buf;
};

// ---------- 输入框上沿的装饰条：透明背景，w 为实际像素宽，脚踩在条带底边 ----------
export const STRIP_H = 46;
export const STRIP_DUR = 13;
const HOWLS = [8.45, 9.05, 9.65, 10.25];

export const strip = (t: number, w: number): Uint8Array => {
  t -= Math.floor(t / STRIP_DUR) * STRIP_DUR;
  if (t < 0) t += STRIP_DUR;
  w = Math.max(240, Math.round(w));
  target(w, STRIP_H);
  ox = 0;
  oy = 0;
  const G = STRIP_H;
  const c0 = Math.max(24, w * 0.2), c1 = Math.min(w - 150, w * 0.6), xr = w - 34;
  const cx = kf(t, [[0, c0], [1.6, c0], [4.8, c1], [STRIP_DUR, c1]]);
  const gap = kf(t, [[1.5, 62], [3.1, 40], [3.5, 54], [4.8, 22]]);
  const hx = t < 1.5 ? kf(t, [[0.4, -30], [1, c0 - 62], [1.5, c0 - 62]]) : t < 4.8 ? cx - gap : kf(t, [[4.8, c1 - 22], [5.1, c1 - 8], [7.5, c1 - 8], [8.3, xr], [11.2, xr], [11.8, w + 40]]);
  const party = t >= 8.4 && t < 11;
  const dir = t >= 8.3 && t < 11.1 ? -1 : 1;
  const howling = party && HOWLS.some((h) => t >= h && t < h + 0.5);
  let hop = 0;
  for (const h of HOWLS) hop += arc(t, h, h + 0.25, 3);
  const hy = G - arc(t, 4.8, 5.1, 8) - hop;
  const air = hy < G - 2;

  // 哈士奇
  let ph = -1, mouth = false, hdx = 0, hdy = 0, wag = false;
  if (t < 1) ph = t * 16;
  else if (t < 1.5) { mouth = Math.floor(t * 12) % 2 === 0; hdy = mouth ? -1 : 0; }
  else if (t < 3.1) { ph = t * 20; mouth = t > 1.7 && t < 2.2; }
  else if (t < 3.5) hdy = 1;
  else if (t < 4.8) ph = t * 20;
  else if (t < 5.1) mouth = true;
  else if (t < 5.5) hdx = Math.round(Math.sin(t * 40) * 1.4);
  else if (t < 7.5) { const k = Math.floor((t - 5.5) / 0.1) % 2; hdx = k ? 4 : -4; hdy = k ? -1 : 1; mouth = true; }
  else if (t < 8.3) ph = t * 20;
  else if (party) { wag = Math.floor(t * 10) % 2 === 0; mouth = howling; hdy = howling ? -3 : -1; }
  else if (t < 11.2) wag = Math.floor(t * 9) % 2 === 0;
  else ph = t * 20;
  const mx = hx + (17 + hdx) * dir, my = hy - 14 + hdy;

  // 吉祥物
  let face = 0, run = -1, ccy = G - 10, flat = false;
  if (t < 0.9) ccy -= Math.floor(t * 3) % 2;
  else if (t < 1.6) { face = 1; ccy -= arc(t, 0.95, 1.3, 5); }
  else if (t < 4.8) { face = 1; run = Math.floor(t * 14) % 2; ccy -= run; }
  else if (t < 5.1) { face = 2; flat = t < 4.95; }
  else face = 2;
  const sp = Math.min(1, Math.floor((t - 5.5) / 0.125) / 16);
  const dmg = t < 5.1 ? 0 : t < 5.5 ? 0.15 : 0.15 + 0.85 * sp;
  const held = t >= 5.1 && t < 7.5;
  let ccx = cx;
  if (held) { ccx = mx - 6; ccy = my - 5; }

  // 奔跑：速度线与脚下尘土
  if ((t > 1.7 && t < 4.8) || (t > 7.5 && t < 8.3) || t > 11.2) {
    for (let i = 0; i < 4; i++) rect(hx - 18 - ((t * 120 + rnd(i) * 90) % 60), G - 4 - Math.floor(rnd(i + 5) * 20), 5, 1, WHITE);
    for (let i = 0; i < 2; i++) { const a = (t * 6 + i * 0.5) % 1; rect(hx - 10 - Math.round(a * 12), G - 2 - Math.round(a * 4), 2, 1, DUST); }
  }

  if (t < 5.1) {
    if (flat) spr(CF, ccx, G - 5, CPAL, false);
    else drawClawd(ccx, ccy, run, face, dmg);
  } else if (held) drawClawd(ccx, ccy, 0, 2, dmg);
  drawHusky(hx, hy, ph, air, mouth, hdx, hdy, wag, t > 1 && t < 7.5, dir);

  // 键帽：砸中哈士奇额头后弹开
  if (t >= 3 && t < 3.1) keycap(cx - 3 - (t - 3) * ((cx - 3 - (hx + 10)) / 0.1), G - 8 - (t - 3) * 60);
  else if (t >= 3.1 && t < 3.8) { const p = fall(t - 3.1, hx + 10, G - 14, -45, -90, G - 8); keycap(p[0], p[1]); }

  // 碎屑留在输入框上沿
  burst(t, 5.1, c1 - 2, G - 12, 10, 1, 1, 0, G - 7);
  if (t >= 5.5) for (let i = 0; i < 16; i++) burst(t, 5.5 + i * 0.125, c1 + 9 + (i % 2 ? 4 : -4), G - 14, 10, 10 + i, i % 2 ? -1 : 1, 0, G - 7);
  if (t >= 7.5) for (let i = 0; i < 2; i++) { const p = fall(t - 7.5, c1 + 9, G - 14, i ? 58 : 24, i ? -110 : -140, G - 1 - i * 2); rect(p[0], p[1] - 2, 2, 2, INK); }

  // 汗、惊叹号、撞击星、眩晕星
  if (face === 1) for (let i = 0; i < 3; i++) { const u = (t * 3 + i / 3) % 1; px(ccx - 1 - u * 9, ccy - 1 - Math.sin(u * 3.14) * 5, SWEAT); }
  if (t >= 0.9 && t < 1.6) txt('!', ccx + 7, G - 26, RED, 2);
  const bang = (ti: number, x: number, y: number, r: number): void => { const a = t - ti; if (a >= 0 && a < 0.2) star(x, y, r + a * 30); };
  bang(3.1, hx + 12, G - 18, 3);
  bang(5.1, c1 - 2, G - 12, 4);
  if (t >= 3.1 && t < 3.5) for (let i = 0; i < 3; i++) { const an = t * 12 + i * 2.1; px(hx + 8 + Math.cos(an) * 8, hy - 27 + Math.sin(an) * 2, STAR); }

  // 胜利庆祝：转身朝左仰头嚎叫，声波纹、星光、嗷呜字幕
  if (party) {
    if (howling) for (let k = 0; k < 3; k++) {
      const r = 3 + ((t * 14 + k * 3) % 9);
      for (let a = -0.6; a <= 0.61; a += 0.2) px(mx - 2 - Math.cos(a) * r, my - 2 - Math.sin(a) * r - r * 0.3, k % 2 ? STAR : WHITE);
    }
    for (let k = 0; k < 6; k++) if (Math.floor(t * 8 + k) % 3 !== 0) px(hx - 22 + Math.floor(rnd(k) * 44), G - 28 - Math.floor(rnd(k + 7) * 14), STAR);
    for (let n = 0; n < HOWLS.length; n++) {
      const h = HOWLS[n];
      if (t >= h && t < h + 0.5) shout('WOLF WOLF', mx - 84 - (n % 2) * 8, 4 + (n % 2) * 3 - Math.round(arc(t, h, h + 0.15, 2)), n % 2 ? WHITE : YEL);
    }
  }

  // 哈士奇离场后，碎屑抖动淡出
  const fade = t > 11 ? Math.min(1, t - 11) : 0;
  if (fade > 0) for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) { const c = buf[y * TW + x]; if ((c === ORG || c === ORG_D || c === ORG_L || c === INK) && fade > ((x & 1) + (y & 1) * 2) / 4 + 0.1) buf[y * TW + x] = 0; }
  return buf;
};
// 帧缓冲 → SVG（同行同色合并成横条，相邻行同样的横条再合并成矩形）
export const toSvg = (b: Uint8Array): string => {
  const d: string[] = [];
  for (let k = 0; k < PAL.length; k++) d.push('');
  const open = new Map<string, number[]>();
  for (let y = 0; y <= TH; y++) {
    const row = new Set<string>();
    if (y < TH) {
      for (let x = 0; x < TW; ) {
        const c = b[y * TW + x];
        let x1 = x + 1;
        while (x1 < TW && b[y * TW + x1] === c) x1++;
        if (c !== 0) {
          const key = x + ',' + x1 + ',' + c;
          row.add(key);
          if (!open.has(key)) open.set(key, [x, y, x1 - x, c]);
        }
        x = x1;
      }
    }
    for (const [key, r] of open) {
      if (row.has(key)) continue;
      d[r[3]] += 'M' + r[0] + ' ' + r[1] + 'h' + r[2] + 'v' + (y - r[1]) + 'h-' + r[2] + 'z';
      open.delete(key);
    }
  }
  let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + TW + ' ' + TH + '" width="' + TW + '" height="' + TH + '" shape-rendering="crispEdges">';
  for (let k = 1; k < PAL.length; k++) if (d[k]) s += '<path fill="' + PAL[k] + '" d="' + d[k] + '"/>';
  return s + '</svg>';
};
