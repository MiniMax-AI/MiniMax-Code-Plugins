import { moundHeight } from '../profile';
import { birthFrac, itemMarkup, round, tripShell } from '../scene';

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const LEAF_COLORS = ['#f2a33a', '#e0672c', '#c94b2d', '#e8c04a', '#d4552d', '#b85a28'];

// 不同形态的叶片轮廓，中心在原点，尺寸约 8~13；由外层缩放/旋转摆放。
const MAPLE =
  'M0-3.6L1.1-1.5L3.7-1.9L2.1.1L3.9 2.1L1.2 1.7L0 3.7L-1.2 1.7L-3.9 2.1L-2.1.1L-3.7-1.9L-1.1-1.5Z';
const OAK =
  'M0-5.2C2.2-4.8 4-2.8 3.4-.2C4.6 1 3.8 3.4 1.6 4C1 5.2-.8 5.4-1.5 4.4C-3.6 4-4.8 1.8-3.6-.2C-4.6-2.8-2.6-4.8 0-5.2Z';
const GINKGO =
  'M0 3.4C-1.8.8-5.8-1-6.4-4C-4.6-5.6-2-5.4-.6-4L0-5.4L.6-4C2-5.4 4.6-5.6 6.4-4C5.8-1 1.8.8 0 3.4ZM0 3.4V6';
const BIRCH =
  'M0-6.2C2.8-3.2 3.2 1.2 0 6.2C-3.2 1.2-2.8-3.2 0-6.2ZM0-4.4V4.6';
const CURL =
  'M-4.8 1.6C-4.2-2.4-.6-5.4 4.4-4.2C2.2-3.4.6-1.4.4 1.8C.3 3.4-.4 4.6-1.6 4.8C-3.2 4.6-4.6 3.4-4.8 1.6Z';
const SHAPES = [MAPLE, OAK, GINKGO, BIRCH, CURL];

// 秋天：由一片片不同形状与颜色的落叶堆成的叶堆；吹叶机经过时，叶片逐片被吹起卷走。
export function autumnBank(
  percent: number,
  width: number,
  _now: number,
  from: number | null = null,
): string {
  if (percent <= 0) return '';
  const rnd = random(7301);
  const dy = 6.4;
  // 画布变宽时同步拉大间距，使满占用时的叶片总数有界，SVG 不超限。
  const gap = Math.max(12.2, width / 72);
  const travel = width * 1.12;
  const items: string[] = [];
  for (let k = 0; k * dy < 56; k++) {
    const offset = (k % 2) * (gap * 0.5);
    const baseY = 72 - 2.6 - k * dy;
    for (let x = 13 + offset; x < width - 12; x += gap) {
      // 先摇好随机量再按高度筛选，占用变化时已有落叶的形态与位置保持稳定。
      const px = x + (rnd() - 0.5) * gap * 0.66;
      const jy = (rnd() - 0.5) * 2.6;
      const roll = rnd();
      const color = LEAF_COLORS[Math.floor(rnd() * LEAF_COLORS.length)]!;
      const r1 = rnd();
      const r2 = rnd();
      const lag = (rnd() - 0.5) * 0.08;
      const need = k * dy + 2.2;
      if (moundHeight(px, width, percent) < need) continue;
      const top = Math.max(0.001, moundHeight(px, width, 100));
      const needPct = (need / top) * 100;
      let kind: number;
      let rot: number;
      let scale: number;
      if (roll < 0.3) {
        kind = 0;
        rot = r2 * 360;
        scale = 1 + r1 * 0.38;
      } else if (roll < 0.48) {
        kind = 1;
        rot = r2 * 360;
        scale = 0.86 + r1 * 0.34;
      } else if (roll < 0.62) {
        kind = 2;
        rot = (r2 - 0.5) * 100;
        scale = 0.84 + r1 * 0.3;
      } else if (roll < 0.82) {
        kind = 3;
        rot = r2 * 360;
        scale = 0.9 + r1 * 0.4;
      } else {
        kind = 4;
        rot = r2 * 360;
        scale = 0.9 + r1 * 0.38;
      }
      const at = round(Math.max(0, px - 10) / travel, 3);
      const inFrac = birthFrac(needPct, from, percent, lag);
      items.push(
        itemMarkup(
          px,
          baseY + jy,
          Math.round(rot),
          round(scale, 2),
          at,
          inFrac,
          `<path d="${SHAPES[kind]}" fill="${color}"/>`,
        ),
      );
    }
  }
  return `<g class="autumn-bank">${items.join('')}</g>`;
}

function wheel(x: number, y: number, r: number) {
  return `<g transform="translate(${x} ${y})">
    <circle r="${r}" fill="#1f2c38"/>
    <circle r="${round(r - 1.5, 2)}" fill="#d9c9b5"/>
    <g class="wx-wheel" stroke="#5a4a3a" stroke-width="${round(r * 0.17, 2)}" stroke-linecap="round">
      ${[0, 60, 120].map((a) => `<path transform="rotate(${a})" d="M0 ${round(-(r - 2), 2)}V${round(r - 2, 2)}"/>`).join('')}
    </g>
    <circle r="${round(r * 0.3, 2)}" fill="#e8873a"/>
  </g>`;
}

// 吹叶机：橙色风机 + 前伸风筒，把叶子一团团吹向右上方。
const blower = `<g stroke-linecap="round" stroke-linejoin="round">
  <path d="M-48-31q6-8 12 0" fill="none" stroke="#3a2a20" stroke-width="2.2"/>
  <rect x="-52" y="-31" width="26" height="23" rx="5" fill="#d9602b" stroke="#7a3414" stroke-width="1.1"/>
  <rect x="-48" y="-27" width="11" height="8" rx="2" fill="#8a3b18" opacity=".55"/>
  <circle cx="-42" cy="-32" r="2.4" fill="#2f2a26"/>
  <circle cx="-18" cy="-18" r="13" fill="#e8873a" stroke="#7a3414" stroke-width="1.2"/>
  <circle cx="-18" cy="-18" r="7" fill="#33465a" stroke="#1f2c38" stroke-width=".9"/>
  <g transform="translate(-18 -18)">
    <g class="wx-fan">
      <path d="M-5 0H5M0 -5V5M-3.5-3.5L3.5 3.5M-3.5 3.5L3.5-3.5" stroke="#dbe8f3" stroke-width="1.4"/>
    </g>
    <circle r="2" fill="#ffd166"/>
  </g>
  <path d="M-8-24L0-17L0-8L-8-11Z" fill="#33465a" stroke="#1f2c38" stroke-width="1.1"/>
  <path d="M0-16.5V-8.5" stroke="#ffd166" stroke-width="1.6"/>
  <g transform="translate(1 -12)">
    ${[0, 1, 2, 3, 4, 5]
      .map(
        (i) =>
          `<g transform="translate(${(i % 2) * 3} ${-i * 1.8})"><g class="wx-leaf-fly" style="animation-delay:-${i * 130}ms"><path transform="rotate(${i * 52}) scale(${(0.85 + (i % 3) * 0.18).toFixed(2)})" d="${MAPLE}" fill="${LEAF_COLORS[i % LEAF_COLORS.length]}"/></g></g>`,
      )
      .join('')}
  </g>
  ${wheel(-44, -6, 6)}
  ${wheel(-12, -6, 6)}
</g>`;

export function autumnScene(width: number, bank: string): string {
  const scale = Math.min(0.9, Math.max(0.62, width / 520));
  const travel = width * 1.12;
  const spin = (radius: number) => round(travel / (scale * radius), 1);
  const css = `
    .wx-wheel{animation:wx-roll var(--journey) linear both}
    @keyframes wx-roll{from{transform:rotate(0rad)}to{transform:rotate(${spin(6)}rad)}}
    .wx-fan{animation:wx-fan-roll var(--journey) linear both}
    @keyframes wx-fan-roll{from{transform:rotate(0rad)}to{transform:rotate(${-spin(7)}rad)}}
    .trip .wx-item{transform-origin:0 0;animation:wx-blow 340ms cubic-bezier(.25,.6,.4,1) both;animation-delay:calc(var(--journey) * var(--at))}
    @keyframes wx-blow{0%{opacity:1;transform:translate(0px,0px) rotate(0rad) scale(1)}35%{opacity:1;transform:translate(10px,-13px) rotate(.7rad) scale(1.06)}100%{opacity:0;transform:translate(44px,-30px) rotate(2.8rad) scale(.72)}}
    .wx-leaf-fly{opacity:0;animation:wx-leaf-fly 620ms ease-out infinite}
    @keyframes wx-leaf-fly{0%{opacity:0;transform:translate(0px,0px) rotate(0rad) scale(.5)}18%{opacity:1}100%{opacity:0;transform:translate(46px,-27px) rotate(320deg) scale(1.15)}}`;
  return tripShell(
    width,
    bank,
    css,
    '',
    `<g class="wx-cleaner"><g class="drive"><g transform="translate(0 72) scale(${round(scale, 3)})">${blower}</g></g></g>`,
    false,
  );
}

// 累积入场：每片叶子从上方飘落，带一点左右摇摆，落地后堆进叶堆；回填时先空等 delayMs 再开始。
export function autumnEnter(windowMs: number, _fromZero = false, delayMs = 0): string {
  const base = delayMs > 0 ? `${delayMs}ms + ` : '';
  return `<style>
    .wx-new{transform-origin:0 0;animation:wx-in-autumn 520ms linear both;animation-delay:calc(${base}${windowMs}ms * var(--in))}
    @keyframes wx-in-autumn{0%{opacity:0;transform:translate(8px,-46px) rotate(-26deg)}8%{opacity:1;transform:translate(7px,-44px) rotate(-22deg)}20%{transform:translate(5.5px,-39px) rotate(-12deg)}34%{transform:translate(3px,-29px) rotate(2deg)}48%{transform:translate(0px,-15px) rotate(12deg)}62%{transform:translate(-2.5px,2px) rotate(16deg)}72%{transform:translate(-1.5px,-2.4px) rotate(10deg)}82%{transform:translate(1px,.8px) rotate(2deg)}92%{transform:translate(.4px,-.3px) rotate(-1deg)}100%{opacity:1;transform:translate(0px,0px) rotate(0deg)}}
    @media(prefers-reduced-motion:reduce){.wx-new{animation:none}}
  </style>`;
}
