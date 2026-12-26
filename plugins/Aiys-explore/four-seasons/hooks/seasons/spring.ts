import { moundHeight } from '../profile';
import { birthFrac, itemMarkup, round, tripShell } from '../scene';

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const GREENS = ['#57a341', '#63b04a', '#74bf53', '#4e963c', '#84c95d', '#5da844'];
const FLOWERS = [
  ['#ff9ec4', '#ffe066'],
  ['#fff7fb', '#ffd166'],
  ['#ffd95e', '#f08a24'],
  ['#c9a7ff', '#ffe066'],
] as const;

const hex2rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgb2hex = (rgb: number[]) =>
  '#' +
  rgb
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('');
const mix = (a: string, b: string, t: number) => {
  const A = hex2rgb(a);
  const B = hex2rgb(b);
  return rgb2hex(A.map((v, i) => v + (B[i]! - v) * t));
};
const DEEP = GREENS.map((c) => mix(c, '#235a24', 0.4));
const LIGHT = GREENS.map((c) => mix(c, '#d6f59e', 0.48));
const HI = GREENS.map((c) => mix(c, '#ffffff', 0.58));

const n1 = (n: number) => {
  const v = Math.round(n * 10) / 10;
  return Object.is(v, -0) ? '0' : String(v);
};

// 一片尖叶：根部宽、叶尖收细，两条二次曲线围成叶形；bend 让叶尖带一点弯。
function blade(
  bx: number,
  w: number,
  tx: number,
  ty: number,
  bend: number,
  fill: string,
  opacity?: number,
) {
  const bw = w * 1.12;
  const lx = bx - bw;
  const rx = bx + bw;
  const d = `M${n1(lx)} 0Q${n1((lx + tx) / 2 + bend)} ${n1(ty * 0.5)} ${n1(tx)} ${n1(ty)}Q${n1((rx + tx) / 2 + bend)} ${n1(ty * 0.54)} ${n1(rx)} 0Z`;
  return `<path d="${d}" fill="${fill}"${opacity ? ` fill-opacity="${opacity}"` : ''}/>`;
}

// 六种填充草丛（扇形、宽叶、高穗、弯叶、嫩芽、矮丛）：深色后排 + 本色中排 + 亮色前排叠出明暗。
// 基点 (0,0) 在根部、向上生长；缩放与旋转由外层施加（2026-12-27 由等宽细线改成填充尖叶）。
function filledTuft(tone: number, v: number) {
  const G = GREENS[tone]!;
  const D = DEEP[tone]!;
  const L = LIGHT[tone]!;
  const H = HI[tone]!;
  const b = (bx: number, w: number, tx: number, ty: number, bend: number, fill: string, op?: number) =>
    blade(bx, w, tx, ty, bend, fill, op);
  if (v === 0)
    return (
      b(-0.3, 0.8, -4.8, -9.2, -0.9, D) +
      b(0.3, 0.8, 5, -8.4, 0.9, D) +
      b(-0.1, 0.95, -2.4, -12, -0.5, G) +
      b(0.1, 0.95, 2.5, -12.6, 0.45, G) +
      b(0, 0.9, 0.3, -13.8, 0.05, L) +
      b(0, 0.3, 0.25, -11.9, 0.03, H, 0.55)
    );
  if (v === 1)
    return (
      b(-2.2, 0.75, -6.6, -6.2, -0.7, D) +
      b(-0.8, 0.8, -4.4, -8.6, -0.5, D) +
      b(0.4, 0.85, -1.6, -10, -0.25, G) +
      b(0.6, 0.85, 1.7, -10.8, 0.2, G) +
      b(1.6, 0.8, 4.8, -8.8, 0.55, G) +
      b(2.6, 0.7, 6.8, -5.8, 0.55, L)
    );
  if (v === 2)
    return (
      b(-0.5, 0.62, -2.8, -14.2, -0.4, D) +
      b(0.5, 0.6, 2.9, -14.8, 0.4, G) +
      b(0, 0.72, 0.4, -16.2, 0.05, L) +
      `<ellipse cx="-2.9" cy="-15" rx="1.05" ry="2.5" transform="rotate(-13 -2.9 -15)" fill="${L}"/><ellipse cx="3" cy="-15.7" rx="1" ry="2.4" transform="rotate(13 3 -15.7)" fill="${H}"/>`
    );
  if (v === 3)
    return (
      b(-0.7, 0.8, 1.6, -8.8, 1.5, D) +
      b(0, 0.85, 3.4, -11.8, 1.7, G) +
      b(0.6, 0.8, 5.6, -10.4, 1.5, G) +
      b(0, 0.75, 2.2, -8.4, 1.0, L)
    );
  if (v === 4)
    return (
      b(-0.3, 1.3, -5.2, -8.2, -1.3, D) +
      b(0.3, 1.3, 5, -8.8, 1.3, G) +
      b(0, 1, 0.2, -12.2, 0.05, L) +
      b(0, 0.32, 0.15, -10.6, 0, H, 0.5)
    );
  return (
    b(-1.8, 0.7, -5.8, -5.4, -0.5, D) +
    b(1.4, 0.7, 5.6, -5.8, 0.6, D) +
    b(-1, 0.8, -3, -8.2, -0.4, G) +
    b(0.9, 0.8, 2.8, -8.8, 0.4, G) +
    b(0, 0.85, 0.2, -9.8, 0.05, L)
  );
}

// 小雏菊：五瓣花带花瓣高光与花蕊亮点，四种花色各定义一次。
function daisyDef(i: number) {
  const petal = FLOWERS[i]![0];
  const center = FLOWERS[i]![1];
  return `<g id="sp-d${i}"><path d="M0 0Q-1.1-5.2 0-10.2" fill="none" stroke="${DEEP[3]}" stroke-width="1.15" stroke-linecap="round"/><g transform="translate(0 -11.5)"><circle cy="-2.3" r="1.75" fill="${petal}"/><circle cx="2.2" cy="-.8" r="1.75" fill="${petal}"/><circle cx="1.35" cy="1.9" r="1.75" fill="${petal}"/><circle cx="-1.35" cy="1.9" r="1.75" fill="${petal}"/><circle cx="-2.2" cy="-.8" r="1.75" fill="${petal}"/><circle cx="-.55" cy="-2.85" r=".72" fill="#ffffff" opacity=".55"/><circle r="1.4" fill="${center}"/><circle cx="-.45" cy="-.45" r=".5" fill="#ffffff" opacity=".5"/></g></g>`;
}

const CLOVER_DEF = `<g id="sp-cl"><path d="M0 0V-5.3M-1.8-3.5L-3.1-4.8M1.8-3.5L3.1-4.8" fill="none" stroke="#3f8a33" stroke-width="1.05" stroke-linecap="round"/><circle cy="-7.3" r="2.55" fill="#63b04a"/><circle cx="-2.8" cy="-5.6" r="2.15" fill="#57a341"/><circle cx="2.8" cy="-5.6" r="2.15" fill="#84c95d"/><circle cx="-.7" cy="-8" r=".75" fill="#ffffff" opacity=".4"/><circle cx="-3.2" cy="-6.1" r=".6" fill="#ffffff" opacity=".3"/></g>`;

// 每种色调的六种草丛只定义一次，每株只引用 <use>；满占用时 SVG 体积比逐株画线小约一半。
function springDefs() {
  const parts: string[] = [];
  for (let tone = 0; tone < GREENS.length; tone++) {
    for (let v = 0; v < 6; v++) parts.push(`<g id="spb-${tone}-${v}">${filledTuft(tone, v)}</g>`);
  }
  for (let i = 0; i < FLOWERS.length; i++) parts.push(daisyDef(i));
  parts.push(CLOVER_DEF);
  return `<defs>${parts.join('')}</defs>`;
}

// 春天：一整片由独立草丛与小花堆出的草坡；草和花随占用升高越铺越厚，清理时被割草机逐簇割走。
export function springBank(
  percent: number,
  width: number,
  _now: number,
  from: number | null = null,
): string {
  if (percent <= 0) return '';
  const rnd = random(1717);
  const dy = 7.4;
  // 画布变宽时同步拉大间距，使满占用时的组件数量（也就是 SVG 体积）不随宽度无限增长。
  const gap = Math.max(14.2, width / 62);
  const travel = width * 1.12;
  const items: string[] = [];
  for (let k = 0; k * dy < 58; k++) {
    const offset = (k % 2) * (gap * 0.5);
    const baseY = 72 - k * dy;
    for (let x = 14 + offset; x < width - 12; x += gap) {
      // 先摇好所有随机量，再判断该位置够不够高：占用变化时已有草簇保持原来的形态。
      const px = x + (rnd() - 0.5) * gap * 0.55;
      const jy = (rnd() - 0.5) * 1.8;
      const roll = rnd();
      const tone = Math.floor(rnd() * GREENS.length);
      const s = round(0.82 + rnd() * 0.34, 2);
      const rot = Math.round((rnd() - 0.5) * 12);
      const pick = Math.floor(rnd() * FLOWERS.length);
      const extra = rnd();
      const lag = (rnd() - 0.5) * 0.08;
      const need = k * dy + 2.4;
      if (moundHeight(px, width, percent) < need) continue;
      const top = Math.max(0.001, moundHeight(px, width, 100));
      const needPct = (need / top) * 100;
      let shape: string;
      if (roll < 0.15) shape = `<use href="#sp-d${pick}"/>`;
      else if (roll < 0.29) shape = `<use href="#spb-${tone}-2"/>`;
      else if (roll < 0.45) shape = `<use href="#sp-cl"/>`;
      else if (roll < 0.67) shape = `<use href="#spb-${tone}-${extra < 0.45 ? 1 : 3}"/>`;
      else shape = `<use href="#spb-${tone}-${extra < 0.3 ? 4 : extra < 0.55 ? 5 : 0}"/>`;
      const at = round(Math.max(0, px - 8) / travel, 3);
      const inFrac = birthFrac(needPct, from, percent, lag);
      items.push(itemMarkup(px, baseY + jy, rot, s, at, inFrac, shape));
    }
  }
  return `<g class="spring-bank">${springDefs()}${items.join('')}</g>`;
}

function wheel(x: number, y: number, r: number) {
  return `<g transform="translate(${x} ${y})">
    <circle r="${r}" fill="#1f2c38"/>
    <circle r="${round(r - 1.6, 2)}" fill="#d9e4ee"/>
    <g class="wx-wheel" stroke="#41566a" stroke-width="${round(r * 0.17, 2)}" stroke-linecap="round">
      ${[0, 60, 120].map((a) => `<path transform="rotate(${a})" d="M0 ${round(-(r - 2.2), 2)}V${round(r - 2.2, 2)}"/>`).join('')}
    </g>
    <circle r="${round(r * 0.3, 2)}" fill="#dc4a3d"/>
  </g>`;
}

// 割草机：红色机身、后挂集草袋，前部喷出碎草屑与花瓣。
const mower = `<g stroke-linecap="round" stroke-linejoin="round">
  <path d="M-38-18L-62-39" stroke="#3b4a59" stroke-width="2.6" fill="none"/>
  <path d="M-66-37L-58-42" stroke="#22303d" stroke-width="3.6"/>
  <path d="M-62-30Q-52-36-42-29L-44-15Q-54-11-60-16Z" fill="#4b8a4f" stroke="#2f5d33" stroke-width="1.1"/>
  <path d="M-56-30l-2 14M-50-32l-2 15" stroke="#2f5d33" stroke-width=".9" opacity=".7"/>
  <path d="M-43-17H-2Q2-17 2-11Q2-6-3-6H-43Z" fill="#dc4a3d" stroke="#8e2820" stroke-width="1.1"/>
  <rect x="-41" y="-10" width="38" height="2.2" rx="1.1" fill="#a83229"/>
  <rect x="-30" y="-27" width="21" height="11" rx="3.5" fill="#42566a" stroke="#22303d" stroke-width="1"/>
  <rect x="-25" y="-31" width="11" height="5" rx="2.2" fill="#9db1c2" stroke="#22303d" stroke-width=".8"/>
  <circle cx="-19.5" cy="-21.5" r="3.2" fill="#dbe7f1" stroke="#22303d" stroke-width=".8"/>
  <path d="M-19.5-21.5l2-1.6" stroke="#42566a" stroke-width="1.1"/>
  <g transform="translate(2 -9)" fill="none" stroke-linecap="round">
    <path class="wx-clip" d="M0 0q4-4 9-5" stroke="#7cc257" stroke-width="1.4" style="animation-delay:-0ms"/>
    <path class="wx-clip" d="M0 0q5-2 10-2" stroke="#94d46a" stroke-width="1.4" style="animation-delay:-120ms"/>
    <path class="wx-clip" d="M0 0q4-6 7-8" stroke="#6cb34c" stroke-width="1.3" style="animation-delay:-240ms"/>
    <path class="wx-clip" d="M0 0q5 0 10 1" stroke="#a5dd7d" stroke-width="1.3" style="animation-delay:-360ms"/>
    <ellipse class="wx-clip" rx="1.7" ry="1" fill="#ffb3cf" stroke="none" style="animation-delay:-180ms"/>
    <ellipse class="wx-clip" rx="1.5" ry=".9" fill="#ffe3ee" stroke="none" style="animation-delay:-420ms"/>
  </g>
  ${wheel(-36, -6.5, 6.5)}
  ${wheel(-7, -6.5, 6.5)}
</g>`;

export function springScene(width: number, bank: string): string {
  const scale = Math.min(0.9, Math.max(0.62, width / 520));
  const travel = width * 1.12;
  const spin = (radius: number) => round(travel / (scale * radius), 1);
  const css = `
    .wx-wheel{animation:wx-roll var(--journey) linear both}
    @keyframes wx-roll{from{transform:rotate(0rad)}to{transform:rotate(${spin(6.5)}rad)}}
    .trip .wx-item{transform-origin:0 0;animation:wx-cut 250ms cubic-bezier(.32,.72,.4,1) both;animation-delay:calc(var(--journey) * var(--at))}
    @keyframes wx-cut{0%{opacity:1;transform:translate(0px,0px) rotate(0rad) scale(1)}45%{opacity:1;transform:translate(5px,-7px) rotate(.45rad) scale(.82)}100%{opacity:0;transform:translate(16px,-13px) rotate(1.2rad) scale(.4)}}
    .wx-clip{opacity:0;animation:wx-clip 520ms linear infinite}
    @keyframes wx-clip{0%{opacity:0;transform:translate(0px,0px) rotate(0rad)}15%{opacity:1}100%{opacity:0;transform:translate(34px,-17px) rotate(150deg)}}`;
  return tripShell(
    width,
    bank,
    css,
    '',
    `<g class="wx-cleaner"><g class="drive"><g transform="translate(0 72) scale(${round(scale, 3)})">${mower}</g></g></g>`,
    false,
  );
}

// 累积入场：每簇草从地面下方弹起，按 --in 一簇一簇错开；回填时先空等 delayMs 再开始。
export function springEnter(windowMs: number, _fromZero = false, delayMs = 0): string {
  const base = delayMs > 0 ? `${delayMs}ms + ` : '';
  return `<style>
    .wx-new{transform-origin:0 0;animation:wx-in-spring 320ms linear both;animation-delay:calc(${base}${windowMs}ms * var(--in))}
    @keyframes wx-in-spring{0%{opacity:0;transform:translate(0px,13px) scale(.86,.1)}16%{opacity:1;transform:translate(0px,3px) scale(.94,.86)}36%{transform:translate(0px,-3.5px) scale(1,1.13)}54%{transform:translate(0px,-1px) scale(1,1.04)}70%{transform:translate(0px,.8px) scale(1,.96)}84%{transform:translate(0px,.1px) scale(1,.995)}93%{transform:translate(0px,-.2px) scale(1,1.008)}100%{opacity:1;transform:translate(0px,0px) scale(1)}}
    @media(prefers-reduced-motion:reduce){.wx-new{animation:none}}
  </style>`;
}
