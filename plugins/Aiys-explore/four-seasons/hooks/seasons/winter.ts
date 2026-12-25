import { snowBank } from '../bank';
import { round, tripShell } from '../scene';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function winterBank(percent: number, width: number, now: number, from: number | null = null): string {
  if (percent <= 0) return '';
  return snowBank(now, percent / 100, width, from);
}

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

// 雪球表面的冰晶与颗粒，沿用官方雪球的纹理密度。
function grain(seed: number, count: number) {
  const next = random(seed);
  return Array.from({ length: count }, () => {
    const angle = next() * Math.PI * 2;
    const radius = Math.sqrt(next()) * 0.98;
    const x = (Math.cos(angle) * radius).toFixed(3);
    const y = (Math.sin(angle) * radius).toFixed(3);
    return `M${x} ${y}h${(0.008 + next() * 0.034).toFixed(3)}`;
  }).join('');
}

const blueGrain = grain(927, 96);
const whiteGrain = grain(384, 128);

const ballDefs = `<radialGradient id="wx-ball-ice" cx=".37" cy=".3" r=".76" fx=".29" fy=".24">
  <stop offset=".38" stop-color="#f9fdff"/>
  <stop offset=".86" stop-color="#cde8ff"/>
  <stop offset=".97" stop-color="#aac9e5"/>
  <stop offset="1" stop-color="#e0f1ff"/>
</radialGradient>
<clipPath id="wx-ball-clip"><circle r="1"/></clipPath>`;

// 球心在 (0,0)、半径 1 的局部坐标；由外层缩放决定实际大小。
const snowball = `<circle r="1" fill="url(#wx-ball-ice)" stroke="#91afcc" stroke-width=".048"/>
<g clip-path="url(#wx-ball-clip)">
  <path d="M-.93-.43Q-.54-.69-.18-.51M-.44-.12Q-.19-.42 .26-.39M-.79.22Q-.55.52-.09.43M.15.73Q.52.65.76.37" fill="none" stroke="#80a8cd" stroke-width=".045" stroke-linecap="round" opacity=".38"/>
  <path d="M-.86-.07Q-.56-.31-.22-.25M-.61.52Q-.36.69-.08.58M.12-.52Q.45-.54.68-.35M.23.18Q.52.08.76-.16" fill="none" stroke="#fff" stroke-width=".06" stroke-linecap="round" opacity=".86"/>
  <path d="${blueGrain}" stroke="#7199c1" stroke-width=".02" stroke-linecap="round" opacity=".42"/>
  <path d="${whiteGrain}" stroke="#fff" stroke-width=".024" stroke-linecap="round" opacity=".8"/>
</g>`;

// 雪球在铲雪机前方贴着雪面滚：从小逐渐长到约 21px 半径，贴着右侧边缘后下坠出画面。
function ballScene(width: number, scale: number) {
  const k = scale / 0.75;
  const r0 = 5 * k;
  const rmax = 21 * k;
  const gap = 6.5 * k;
  const run = width * 1.12;
  const travelAtFall = Math.max(0, width - gap - 2 * rmax - 2);
  const pFall = clamp(travelAtFall / run, 0.4, 0.93);
  const drop = 86;
  const drift = 9 * k;
  const pct = (fraction: number) => `${round(fraction * 100, 2)}%`;
  // 球心始终保持在铲雪机前脸外侧：半径增大多少，球心就向外移多少。
  const ballGrow = (radius: number) => `translate(${round(radius, 3)}px,0px) scale(${round(radius, 3)})`;

  const grow: string[] = [];
  for (const u of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    const p = u * pFall;
    const radius = r0 + (rmax - r0) * u;
    grow.push(`${pct(p)}{transform:${ballGrow(radius)}}`);
  }
  grow.push(`100%{transform:${ballGrow(rmax)}}`);

  const path: string[] = [
    '0%{transform:translate(0px,0px)}',
    `${pct(pFall)}{transform:translate(${round(travelAtFall, 1)}px,0px)}`,
  ];
  for (const u of [0.2, 0.4, 0.6, 0.8, 1]) {
    const p = pFall + (1 - pFall) * u;
    const x = travelAtFall + drift * (1 - (1 - u) ** 2);
    const y = drop * u ** 2;
    path.push(`${pct(p)}{transform:translate(${round(x, 1)}px,${round(y, 1)}px)}`);
  }

  const spin = round(run / ((r0 + rmax) / 2), 2);
  return {
    css: `.ball-move{animation:wx-ball-path var(--journey) linear both}
      .ball-grow{animation:wx-ball-grow var(--journey) linear both}
      .ball-roll{animation:wx-ball-roll var(--journey) linear both}
      @keyframes wx-ball-path{${path.join('')}}
      @keyframes wx-ball-grow{${grow.join('')}}
      @keyframes wx-ball-roll{from{transform:rotate(0rad)}to{transform:rotate(${spin}rad)}}`,
    svg: `<g class="wx-ball wx-fx"><g class="ball-move"><g transform="translate(${round(gap, 1)} 72)"><g class="ball-grow"><ellipse cx="0" cy="-0.07" rx=".86" ry=".13" fill="#5d7f9e" opacity=".32"/><g transform="translate(0 -1)"><g class="ball-roll">${snowball}</g></g></g></g></g></g>`,
  };
}

function wheel(x: number, y: number, r: number) {
  return `<g transform="translate(${x} ${y})">
    <circle r="${r}" fill="#1f2c38"/>
    <circle r="${round(r - 1.7, 2)}" fill="#5f7d95"/>
    <g class="wx-wheel" stroke="#dfeaf4" stroke-width="${round(r * 0.16, 2)}" stroke-linecap="round">
      ${[0, 60, 120].map((a) => `<path transform="rotate(${a})" d="M0 ${round(-(r - 2), 2)}V${round(r - 2, 2)}"/>`).join('')}
    </g>
    <circle r="${round(r * 0.3, 2)}" fill="#ffd166"/>
  </g>`;
}

// 铲雪机：车头朝右、前保险杠在 x=0、地面在 y=0。
const snowplow = `<g stroke-linecap="round" stroke-linejoin="round">
  <rect x="-68" y="-29" width="24" height="20" rx="4" fill="#3f5a70" stroke="#243746" stroke-width="1.1"/>
  <rect x="-62" y="-35" width="3.4" height="8" rx="1.2" fill="#243746"/>
  <rect x="-50" y="-27" width="4" height="12" rx="1.6" fill="#2c4254" opacity=".8"/>
  <g transform="translate(-60 -36)" fill="#eef4fa" opacity=".9">
    <circle class="wx-puff" r="2.4" style="animation-delay:-0ms"/>
    <circle class="wx-puff" r="2" style="animation-delay:-300ms"/>
    <circle class="wx-puff" r="2.6" style="animation-delay:-600ms"/>
  </g>
  <rect x="-46" y="-37" width="27" height="28" rx="5" fill="#f2952c" stroke="#8f4d12" stroke-width="1.1"/>
  <rect x="-42" y="-32" width="16" height="12" rx="2.4" fill="#cdeaff" stroke="#6f9cc0" stroke-width=".8"/>
  <path d="M-40-30l5-1" stroke="#fff" stroke-width="1.4" opacity=".7"/>
  <rect x="-43" y="-40" width="21" height="3.6" rx="1.5" fill="#ffd166" stroke="#8f4d12" stroke-width=".8"/>
  <circle class="wx-blink" cx="-32.5" cy="-42.4" r="2" fill="#ffb703" stroke="#8f4d12" stroke-width=".7"/>
  <rect x="-22" y="-23" width="21" height="19" rx="6" fill="#d9652b" stroke="#7c3610" stroke-width="1.1"/>
  <g transform="translate(-11 -13.5)">
    <circle r="6.4" fill="#2c3f4f" stroke="#16232e" stroke-width=".9"/>
    <g class="wx-auger">
      <path d="M-4.6 0H4.6M0 -4.6V4.6M-3.2-3.2L3.2 3.2M-3.2 3.2L3.2-3.2" stroke="#dbe8f3" stroke-width="1.3"/>
    </g>
    <circle r="1.7" fill="#ffd166"/>
  </g>
  <path d="M-16-22L-9-24L2-39L-4.5-42Z" fill="#f2952c" stroke="#8f4d12" stroke-width="1.1"/>
  <path d="M-4.5-42L2-39" stroke="#fff0c2" stroke-width="1.6"/>
  <ellipse cx="-1.2" cy="-40.5" rx="3.4" ry="1.9" transform="rotate(29 -1.2 -40.5)" fill="#2c3f4f"/>
  <g transform="translate(-1 -42)" fill="#f8fcff" stroke="#b9d4ea" stroke-width=".5">
    ${[1, 0.72, 1.15, 0.6, 0.9]
      .map((s, i) => `<circle class="wx-spray" r="${round(2.2 * s, 2)}" style="animation-delay:-${i * 110}ms"/>`)
      .join('')}
  </g>
  <path d="M-2-9L4.5-3.5L4.5 0H-4V-9Z" fill="#9fb8cc" stroke="#4d6b84" stroke-width="1"/>
  <circle cx="-1.4" cy="-9.8" r="1.8" fill="#fff3b0"/>
  ${wheel(-55, -8, 8)}
  ${wheel(-15, -8, 8)}
</g>`;

export function winterScene(width: number, bank: string): string {
  const scale = Math.min(0.9, Math.max(0.62, width / 520));
  const travel = width * 1.12;
  const spin = (radius: number) => round(travel / (scale * radius), 1);
  const ball = ballScene(width, scale);
  const css = `
    .wx-wheel{animation:wx-roll var(--journey) linear both}
    @keyframes wx-roll{from{transform:rotate(0rad)}to{transform:rotate(${spin(8)}rad)}}
    .wx-auger{animation:wx-auger-roll var(--journey) linear both}
    @keyframes wx-auger-roll{from{transform:rotate(0rad)}to{transform:rotate(${-spin(6.4)}rad)}}
    .wx-puff{opacity:0;animation:wx-puff 780ms ease-out infinite}
    @keyframes wx-puff{0%{opacity:.85;transform:translate(0px,0px) scale(.6)}100%{opacity:0;transform:translate(-9px,-16px) scale(2)}}
    .wx-blink{animation:wx-blink 520ms steps(1) infinite}
    @keyframes wx-blink{0%,55%{opacity:1}56%,100%{opacity:.25}}
    .wx-spray{opacity:0;animation:wx-spray 560ms ease-out infinite}
    @keyframes wx-spray{0%{opacity:0;transform:translate(0px,0px) scale(.5)}18%{opacity:1}100%{opacity:0;transform:translate(26px,-17px) scale(1.5)}}
    ${ball.css}`;
  return tripShell(
    width,
    bank,
    css,
    ballDefs,
    `<g class="wx-cleaner"><g class="drive"><g transform="translate(0 72) scale(${round(scale, 3)})">${snowplow}</g></g></g>${ball.svg}`,
    true,
  );
}

// 累积入场：雪堆由多层随机曲线叠成，每一层按 --in 从下往上依次落下并轻微回弹压实；
// 首次/回填下落更明显，小增量更轻。回填时先空等 delayMs 再开始。
export function winterEnter(windowMs: number, fromZero = false, delayMs = 0): string {
  const fall = fromZero ? 10 : 5;
  const duration = fromZero ? 480 : 360;
  const base = delayMs > 0 ? `${delayMs}ms + ` : '';
  const y = (v: number) => round(fall * v, 2);
  return `<style>
    .wx-new{animation:wx-in-winter ${duration}ms linear both;animation-delay:calc(${base}${windowMs}ms * var(--in))}
    @keyframes wx-in-winter{0%{opacity:0;transform:translateY(${-fall}px)}16%{opacity:1;transform:translateY(${-y(0.62)}px)}46%{transform:translateY(${y(0.14)}px)}64%{transform:translateY(${y(0.07)}px)}82%{transform:translateY(${y(0.015)}px)}100%{opacity:1;transform:translateY(0px)}}
    @media(prefers-reduced-motion:reduce){.wx-new{animation:none}}
  </style>`;
}
