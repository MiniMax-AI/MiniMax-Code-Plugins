import { moundHeight } from '../profile';
import { birthFrac, itemMarkup, round, tripShell } from '../scene';

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const RINDS = [
  ['#2f7d3a', '#8fd15c'],
  ['#3a8a41', '#a2da6c'],
  ['#35823c', '#7fc653'],
  ['#2d7737', '#99d764'],
] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

// 共用光影渐变：sm-* 给瓜堆（内联在每家 bank 的 <defs> 里），sd-* 给推车里的三只瓜；
// 两组 id 分开，避免同一棵 SVG 里出现重复定义。
function melonGradients(prefix: string) {
  return `<radialGradient id="${prefix}-sh" cx=".36" cy=".28" r="1">
    <stop offset=".42" stop-color="#0b3d1d" stop-opacity="0"/>
    <stop offset=".76" stop-color="#0b3d1d" stop-opacity=".24"/>
    <stop offset="1" stop-color="#082f16" stop-opacity=".52"/>
  </radialGradient>
  <radialGradient id="${prefix}-gl" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#ffffff" stop-opacity=".62"/>
    <stop offset=".55" stop-color="#ffffff" stop-opacity=".18"/>
    <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
  </radialGradient>`;
}

// 贴地投影：内层深、外圈淡；跟着瓜一起旋转/缩放，落在下层瓜或输入框上沿。
function contact(cy: number, rx: number, ry: number) {
  return `<ellipse cy="${cy}" rx="${rx}" ry="${ry}" fill="#123d1c" opacity=".31"/><ellipse cy="${round2(cy + 0.6)}" rx="${round2(rx * 1.3)}" ry="${round2(ry * 1.3)}" fill="#123d1c" opacity=".13"/>`;
}

// 每个西瓜都是独立组件：圆瓜、长瓜、切开半瓜、带叶小瓜四种形态，条纹直接画在瓜身上；
// 每颗都带贴地投影 + 球面明暗（右下压暗、左上柔光高光）+ 高光小点，切面另加果肉高光（2026-12-27）。
function roundMelon(fill: string, stripe: string) {
  return `${contact(9.4, 9.6, 2.5)}
    <ellipse rx="11" ry="10" fill="${fill}"/>
    <path d="M-6.4-7.2Q-2.2 0-6.4 7.2M0-9.3Q3.8 0 0 9.3M6-7.2Q8.3 0 6 7.2" fill="none" stroke="${stripe}" stroke-width="2.1" stroke-linecap="round"/>
    <path d="M-7.4-4.4Q-5.2-7.4-2.2-8.4" fill="none" stroke="#e9f7cc" stroke-width="1.3" stroke-linecap="round" opacity=".55"/>
    <ellipse rx="11" ry="10" fill="url(#sm-sh)"/>
    <ellipse cx="-3.6" cy="-4" rx="4.6" ry="2.5" transform="rotate(-32 -3.6 -4)" fill="url(#sm-gl)"/>
    <ellipse cx="-4.9" cy="-5.7" rx="1.15" ry=".6" transform="rotate(-34 -4.9 -5.7)" fill="#fff" opacity=".85"/>
    <ellipse rx="11" ry="10" fill="none" stroke="#1e5228" stroke-width="1.1"/>
    <path d="M.4-9.6Q.8-12.6 3.4-12.9Q2.4-10.8 2.2-9.4" fill="none" stroke="#3f6b2a" stroke-width="1.2" stroke-linecap="round"/>
    <path d="M3.3-12.8Q4.7-13.4 5.3-12.1" fill="none" stroke="#4f8a35" stroke-width=".85" stroke-linecap="round"/>`;
}

function ovalMelon(fill: string, stripe: string) {
  return `${contact(8.2, 11.6, 2.2)}
    <ellipse rx="13.4" ry="8.8" fill="${fill}"/>
    <path d="M-9.2-5.9Q-4.4 0-9.2 5.9M-3.2-7.9Q1.6 0-3.2 7.9M3.6-7.9Q8 0 3.6 7.9M9.6-5.4Q12.2 0 9.6 5.4" fill="none" stroke="${stripe}" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M-9.4-3.6Q-7.4-6.4-4.6-7.3" fill="none" stroke="#e9f7cc" stroke-width="1.2" stroke-linecap="round" opacity=".5"/>
    <ellipse rx="13.4" ry="8.8" fill="url(#sm-sh)"/>
    <ellipse cx="-4.8" cy="-3.3" rx="5.2" ry="2.3" transform="rotate(-28 -4.8 -3.3)" fill="url(#sm-gl)"/>
    <ellipse cx="-5.6" cy="-4.2" rx="1.3" ry=".62" transform="rotate(-30 -5.6 -4.2)" fill="#fff" opacity=".85"/>
    <ellipse rx="13.4" ry="8.8" fill="none" stroke="#1e5228" stroke-width="1.1"/>
    <path d="M-1-8.6Q.2-11.2 3-10.9" fill="none" stroke="#3f6b2a" stroke-width="1.2" stroke-linecap="round"/>
    <path d="M2.9-10.9Q4.2-11.3 4.7-10.1" fill="none" stroke="#4f8a35" stroke-width=".85" stroke-linecap="round"/>`;
}

function halfMelon() {
  return `${contact(4.1, 10.8, 2.2)}
    <path d="M-11.6 4A11.6 11.6 0 0 1 11.6 4Z" fill="#3f8f45" stroke="#1e5228" stroke-width="1"/>
    <path d="M-10.4 4A10.4 10.4 0 0 1 10.4 4Z" fill="#f2f4d8"/>
    <path d="M-9.2 4A9.2 9.2 0 0 1 9.2 4Z" fill="#e94f4f"/>
    <ellipse cx="-3.2" cy="-1.2" rx="1.05" ry="1.65" transform="rotate(20 -3.2 -1.2)" fill="#3a2a23"/>
    <ellipse cx="3" cy="-1.8" rx="1.05" ry="1.65" transform="rotate(-18 3 -1.8)" fill="#3a2a23"/>
    <ellipse cx=".2" cy="-4" rx="1" ry="1.55" fill="#3a2a23"/>
    <path d="M-8.4-2.8A10.2 10.2 0 0 1-2.8-10.9" fill="none" stroke="#8fd15c" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M-9.2 4A9.2 9.2 0 0 1 9.2 4Z" fill="url(#sm-sh)"/>
    <ellipse cx="-4" cy="-3.8" rx="4.4" ry="2.3" transform="rotate(-30 -4 -3.8)" fill="url(#sm-gl)"/>
    <path d="M-7.6-1.8A8.2 8.2 0 0 1-3.2-7.2" fill="none" stroke="#fff" stroke-width="1" stroke-linecap="round" opacity=".5"/>
    <circle cx="-.5" cy="-2.9" r=".55" fill="#fff" opacity=".7"/>`;
}

function babyMelon(fill: string, stripe: string) {
  return `${contact(6.2, 6.4, 1.7)}
    <ellipse rx="7.6" ry="6.6" fill="${fill}"/>
    <path d="M-3.4-4.8Q-1 0-3.4 4.8M2-5Q4.4 0 2 5" fill="none" stroke="${stripe}" stroke-width="1.7" stroke-linecap="round"/>
    <ellipse rx="7.6" ry="6.6" fill="url(#sm-sh)"/>
    <ellipse cx="-2.4" cy="-2.6" rx="3.1" ry="1.7" transform="rotate(-32 -2.4 -2.6)" fill="url(#sm-gl)"/>
    <ellipse rx="7.6" ry="6.6" fill="none" stroke="#1e5228" stroke-width="1"/>
    <path d="M0-6.4Q.2-8.8 2.4-8.9" fill="none" stroke="#3f6b2a" stroke-width="1.1" stroke-linecap="round"/>
    <path d="M2.4-8.9Q4.6-9.9 5.2-8.1Q3.4-7.4 2.4-8.9Z" fill="#6db84f" stroke="#2f6b2e" stroke-width=".5"/>`;
}

// 夏天：由一个个完整/切开/带叶的西瓜摞成瓜堆；推车经过时，瓜逐个被铲起收走。
export function summerBank(
  percent: number,
  width: number,
  _now: number,
  from: number | null = null,
): string {
  if (percent <= 0) return '';
  const rnd = random(2026);
  const dy = 13.2;
  // 画布越宽间距越大，保持满占用时西瓜总数有界，SVG 不超限。
  const gap = Math.max(25.5, width / 34);
  const travel = width * 1.12;
  const items: string[] = [];
  for (let k = 0; k * dy < 56; k++) {
    const offset = (k % 2) * (gap * 0.5);
    const baseY = 72 - 11 - k * dy;
    for (let x = 16 + offset; x < width - 14; x += gap) {
      // 先摇好随机量再按高度筛选，占用变化时已有西瓜的位置、形态保持稳定。
      const px = x + (rnd() - 0.5) * 10;
      const jy = (rnd() - 0.5) * 3.2;
      const roll = rnd();
      const tone = Math.floor(rnd() * RINDS.length);
      const r1 = rnd();
      const r2 = rnd();
      const r3 = rnd();
      const lag = (rnd() - 0.5) * 0.08;
      // 低占用时也留出落地的一排瓜：4.2 的支撑阈值让少量瓜在峰顶附近先冒出来。
      const need = k * dy + 4.2;
      if (moundHeight(px, width, percent) < need) continue;
      const top = Math.max(0.001, moundHeight(px, width, 100));
      const needPct = (need / top) * 100;
      const [fill, stripe] = RINDS[tone]!;
      let shape: string;
      let rot: number;
      let scale: number;
      if (roll < 0.4) {
        shape = roundMelon(fill, stripe);
        rot = (r1 - 0.5) * 22;
        scale = 0.86 + r2 * 0.2;
      } else if (roll < 0.68) {
        shape = ovalMelon(fill, stripe);
        rot = (r1 < 0.5 ? -1 : 1) * (14 + r2 * 18);
        scale = 0.82 + r3 * 0.16;
      } else if (roll < 0.82) {
        shape = halfMelon();
        rot = (r1 - 0.5) * 20;
        scale = 0.86 + r2 * 0.16;
      } else {
        shape = babyMelon(fill, stripe);
        rot = (r1 - 0.5) * 32;
        scale = 0.88 + r2 * 0.26;
      }
      const at = round(Math.max(0, px - 10) / travel, 3);
      const inFrac = birthFrac(needPct, from, percent, lag);
      items.push(
        itemMarkup(px, baseY + jy, round(rot, 0), round(scale, 2), at, inFrac, shape),
      );
    }
  }
  return `<g class="summer-bank"><defs>${melonGradients('sm')}</defs>${items.join('')}</g>`;
}

function wheel(x: number, y: number, r: number) {
  return `<g transform="translate(${x} ${y})">
    <circle r="${r}" fill="#3b2f25"/>
    <circle r="${round(r - 1.8, 2)}" fill="#c98a4b" stroke="#7c5228" stroke-width=".8"/>
    <g class="wx-wheel" stroke="#7c5228" stroke-width="1.1" stroke-linecap="round">
      ${[0, 60, 120].map((a) => `<path transform="rotate(${a})" d="M0 ${round(-(r - 2), 2)}V${round(r - 2, 2)}"/>`).join('')}
    </g>
    <circle r="1.6" fill="#4a3320"/>
  </g>`;
}

// 装瓜小推车：木质车斗里码着三只西瓜，前端握把朝右；三只瓜与瓜堆共用同一套球面明暗。
const cart = `<g stroke-linecap="round" stroke-linejoin="round">
  <defs>${melonGradients('sd')}</defs>
  <path d="M-4-24L10-35" stroke="#7a5230" stroke-width="2.4" fill="none"/>
  <circle cx="11" cy="-36" r="2.4" fill="#4a3320"/>
  <path d="M-58-27H-2L-5-11H-55Z" fill="#cf9555" stroke="#7c5228" stroke-width="1.2"/>
  <path d="M-58-22H-3M-56-17H-5" stroke="#a06d38" stroke-width="1.1"/>
  <path d="M-49-27V-11M-38-27V-11M-27-27V-11M-16-27V-11" stroke="#7c5228" stroke-width=".9" opacity=".55"/>
  <ellipse cx="-43" cy="-33" rx="10" ry="7" transform="rotate(-8 -43 -33)" fill="#3a8a41"/>
  <path d="M-49-36Q-44-33-49-30M-40-38Q-36-33-40-29" fill="none" stroke="#8fd15c" stroke-width="1.5" stroke-linecap="round"/>
  <ellipse cx="-43" cy="-33" rx="10" ry="7" transform="rotate(-8 -43 -33)" fill="url(#sd-sh)"/>
  <ellipse cx="-46.4" cy="-35.6" rx="3.8" ry="1.8" transform="rotate(-26 -46.4 -35.6)" fill="url(#sd-gl)"/>
  <ellipse cx="-47.2" cy="-36.6" rx=".9" ry=".5" transform="rotate(-28 -47.2 -36.6)" fill="#fff" opacity=".8"/>
  <ellipse cx="-43" cy="-33" rx="10" ry="7" transform="rotate(-8 -43 -33)" fill="none" stroke="#1e5228" stroke-width="1"/>
  <ellipse cx="-23" cy="-34" rx="10.5" ry="7.2" transform="rotate(6 -23 -34)" fill="#2f7d3a"/>
  <path d="M-30-37Q-25-34-30-31M-20-39Q-16-34-20-30" fill="none" stroke="#a2da6c" stroke-width="1.5" stroke-linecap="round"/>
  <ellipse cx="-23" cy="-34" rx="10.5" ry="7.2" transform="rotate(6 -23 -34)" fill="url(#sd-sh)"/>
  <ellipse cx="-26.4" cy="-36.6" rx="4" ry="1.9" transform="rotate(-24 -26.4 -36.6)" fill="url(#sd-gl)"/>
  <ellipse cx="-27.3" cy="-37.6" rx=".95" ry=".5" transform="rotate(-26 -27.3 -37.6)" fill="#fff" opacity=".8"/>
  <ellipse cx="-23" cy="-34" rx="10.5" ry="7.2" transform="rotate(6 -23 -34)" fill="none" stroke="#1e5228" stroke-width="1"/>
  <ellipse cx="-33" cy="-42.5" rx="9.5" ry="6.6" transform="rotate(-4 -33 -42.5)" fill="#35823c"/>
  <path d="M-39-45Q-35-42.5-39-40M-30-46.5Q-26.5-42.5-30-39" fill="none" stroke="#7fc653" stroke-width="1.4" stroke-linecap="round"/>
  <ellipse cx="-33" cy="-42.5" rx="9.5" ry="6.6" transform="rotate(-4 -33 -42.5)" fill="url(#sd-sh)"/>
  <ellipse cx="-36.2" cy="-45" rx="3.7" ry="1.8" transform="rotate(-28 -36.2 -45)" fill="url(#sd-gl)"/>
  <ellipse cx="-37" cy="-45.9" rx=".9" ry=".48" transform="rotate(-30 -37 -45.9)" fill="#fff" opacity=".8"/>
  <ellipse cx="-33" cy="-42.5" rx="9.5" ry="6.6" transform="rotate(-4 -33 -42.5)" fill="none" stroke="#1e5228" stroke-width="1"/>
  <path d="M-20-44q5-5 10-2q-4 4-10 2Z" fill="#4f9a3e"/>
  ${wheel(-48, -7, 7)}
  ${wheel(-12, -7, 7)}
</g>`;

export function summerScene(width: number, bank: string): string {
  const scale = Math.min(0.9, Math.max(0.62, width / 520));
  const travel = width * 1.12;
  const spin = (radius: number) => round(travel / (scale * radius), 1);
  const css = `
    .wx-wheel{animation:wx-roll var(--journey) linear both}
    @keyframes wx-roll{from{transform:rotate(0rad)}to{transform:rotate(${spin(7)}rad)}}
    .trip .wx-item{transform-origin:0 0;animation:wx-pick 240ms cubic-bezier(.3,.7,.4,1) both;animation-delay:calc(var(--journey) * var(--at))}
    @keyframes wx-pick{0%{opacity:1;transform:translate(0px,0px) rotate(0rad) scale(1)}35%{opacity:.9;transform:translate(-2px,-4px) rotate(-.1rad) scale(.86)}100%{opacity:0;transform:translate(-9px,-11px) rotate(-.35rad) scale(.3)}}`;
  return tripShell(
    width,
    bank,
    css,
    '',
    `<g class="wx-cleaner"><g class="drive"><g transform="translate(0 72) scale(${round(scale, 3)})">${cart}</g></g></g>`,
    false,
  );
}

// 累积入场：每只西瓜从小弹到大，带回弹地逐颗冒出来；回填时先空等 delayMs 再开始。
export function summerEnter(windowMs: number, _fromZero = false, delayMs = 0): string {
  const base = delayMs > 0 ? `${delayMs}ms + ` : '';
  return `<style>
    .wx-new{transform-origin:0 0;animation:wx-in-summer 300ms linear both;animation-delay:calc(${base}${windowMs}ms * var(--in))}
    @keyframes wx-in-summer{0%{opacity:0;transform:scale(.05)}20%{opacity:1;transform:scale(1.1)}38%{transform:scale(1.18)}58%{transform:scale(.93)}74%{transform:scale(1.035)}86%{transform:scale(.988)}95%{transform:scale(1.004)}100%{opacity:1;transform:scale(1)}}
    @media(prefers-reduced-motion:reduce){.wx-new{animation:none}}
  </style>`;
}
