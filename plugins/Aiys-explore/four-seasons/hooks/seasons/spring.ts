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

const line = (d: string, stroke: string, width: number) =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;

// 每一种草/花都是一个独立的小组件，基点 (0,0) 在根部、向上生长；缩放与旋转由外层施加。
function fanGrass(color: string) {
  return line('M0 0Q-1.6-5.5-4-9.5M0 0Q-.4-7 .8-12M0 0Q2.2-5 4.6-8', color, 1.5);
}

function wideGrass(color: string) {
  return line('M-1 0Q-2-5-5.5-7.5M0 0Q-1-6-2.2-11M1 0Q1.4-6 1.4-12.5M2 0Q3.2-5 5-8.5M3 0Q4.6-3.4 6.6-5', color, 1.35);
}

function tallGrass(color: string, h: number) {
  const headA = round(-h - 1.4, 2);
  const headB = round(-h + 0.6, 2);
  return `${line(`M-1 0Q-1.5-7-3-${round(h, 2)}M1 0Q1.5-6 2.8-${round(h - 1, 2)}`, color, 1.2)}
    <ellipse cx="-3" cy="${headA}" rx="1.25" ry="2.7" transform="rotate(-14 -3 ${headA})" fill="#c9e28d"/>
    <ellipse cx="2.8" cy="${headB}" rx="1.15" ry="2.4" transform="rotate(12 2.8 ${headB})" fill="#dcefb0"/>`;
}

function clover() {
  return `${line('M0 0V-5.5M-1.8-3.5L-3-4.8M1.8-3.5L3-4.8', '#4e963c', 1.1)}
    <circle cy="-7.2" r="2.5" fill="#74bf53"/>
    <circle cx="-2.7" cy="-5.5" r="2.1" fill="#5da844"/>
    <circle cx="2.7" cy="-5.5" r="2.1" fill="#84c95d"/>`;
}

function daisy(petal: string, center: string, h: number) {
  return `${line(`M0 0Q-1.1-${round(h / 2, 2)} 0-${round(h, 2)}`, '#4e963c', 1.25)}
    <g transform="translate(0 ${round(-h - 1.4, 2)})">
      <circle cy="-2.3" r="1.75" fill="${petal}"/>
      <circle cx="2.2" cy="-.8" r="1.75" fill="${petal}"/>
      <circle cx="1.35" cy="1.9" r="1.75" fill="${petal}"/>
      <circle cx="-1.35" cy="1.9" r="1.75" fill="${petal}"/>
      <circle cx="-2.2" cy="-.8" r="1.75" fill="${petal}"/>
      <circle r="1.4" fill="${center}"/>
    </g>`;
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
      const flower = FLOWERS[pick]!;
      const need = k * dy + 2.4;
      if (moundHeight(px, width, percent) < need) continue;
      const top = Math.max(0.001, moundHeight(px, width, 100));
      const needPct = (need / top) * 100;
      const color = GREENS[tone]!;
      let shape: string;
      if (roll < 0.15) shape = daisy(flower[0], flower[1], 9.6 + extra * 2.6);
      else if (roll < 0.29) shape = tallGrass(color, 13 + extra * 2.6);
      else if (roll < 0.45) shape = clover();
      else if (roll < 0.67) shape = wideGrass(color);
      else shape = fanGrass(color);
      const at = round(Math.max(0, px - 8) / travel, 3);
      const inFrac = birthFrac(needPct, from, percent, lag);
      items.push(itemMarkup(px, baseY + jy, rot, s, at, inFrac, shape));
    }
  }
  return `<g class="spring-bank">${items.join('')}</g>`;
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
