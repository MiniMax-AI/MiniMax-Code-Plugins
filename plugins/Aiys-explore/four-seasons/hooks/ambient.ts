import { SKY } from './profile';
import type { SeasonId } from './season';

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}
const fraction = (n: number) => n.toFixed(2);

const MAPLE =
  'M0-3.6L1.1-1.5L3.7-1.9L2.1.1L3.9 2.1L1.2 1.7L0 3.7L-1.2 1.7L-3.9 2.1L-2.1.1L-3.7-1.9L-1.1-1.5Z';

const OPEN = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="${SKY}">`;
const CLOSE = '</svg>';

// ---------- 冬：雪花（沿用内置雪落时分的景深、大小、速度与六角冰晶路径） ----------
const LANES = 19;
const wNext = random(2608);
const flakes = Array.from({ length: LANES }, (_, i) => {
  const depth = wNext();
  const r = i % 19 === 0 ? 2.4 + depth * 1.2 : 0.7 + depth ** 1.5 * 1.5;
  const x = (i + 0.08 + 0.84 * wNext()) / LANES;
  const fall = Math.min(SKY, 26 + Math.max(0, Math.abs(x - 0.5) * 660 - 20));
  const period = Math.round((fall * 1000) / ((17 + 39 * depth) * 0.5));
  return {
    x,
    r,
    fall,
    period,
    ahead: Math.round(wNext() * period),
    alpha: r >= 2.4 ? 0.57 + 0.17 * depth : 0.16 + 0.47 * depth,
    dx: (i % 2 === 0 ? 1 : -1) * (5 + wNext() * 18),
    turn: ((i % 2 ? 0.38 : -0.3) * period) / 1000,
    angle: wNext() * 360,
  };
});

function crystal(r: number) {
  return `<path transform="scale(${fraction(r / 10)})" fill="none" d="M0 -8.5V8.5 M-7.36 -4.25L7.36 4.25 M-7.36 4.25L7.36 -4.25" stroke="currentColor" stroke-linecap="round" stroke-width="${fraction(Math.max(2.8, 10 / r))}"/>`;
}

function winterSky(): string {
  const particles = flakes
    .map(({ x, r, fall, period, ahead, dx, alpha, turn, angle }, i) => {
      const shape =
        r >= 2.4 ? crystal(r) : `<ellipse rx="${fraction(r)}" ry="${fraction(r * (0.62 + (i % 3) * 0.15))}"/>`;
      return `<svg x="${fraction(x * 100)}%" y="${SKY}" width="1" height="1" overflow="visible">
        <g style="--fall:${fall}px;--dx:${fraction(dx)}px;--turn:${fraction(turn)}rad;--alpha:${fraction(alpha)};animation-duration:${period}ms;animation-delay:-${ahead}ms">
          <g transform="rotate(${fraction(angle)})">${shape}</g>
        </g>
      </svg>`;
    })
    .join('');
  return `${OPEN}
    <style>
      svg>g{color:#5fa2d1;fill:currentColor;--strength:.62;animation-name:snow;animation-iteration-count:infinite;animation-timing-function:linear}
      @keyframes snow{
        0%{opacity:0;transform:translate(calc(-.55*var(--dx)),calc(-1*var(--fall))) rotate(0rad)}
        21%{opacity:calc(var(--alpha)*var(--strength))}
        52%{transform:translate(calc(.28*var(--dx)),calc(-.48*var(--fall))) rotate(calc(.6*var(--turn)))}
        84%{opacity:calc(var(--alpha)*var(--strength))}
        100%{opacity:0;transform:translate(0,0) rotate(var(--turn))}
      }
      @media(prefers-color-scheme:dark){svg>g{color:white;--strength:.95}}
      @media(max-width:480px){svg:nth-of-type(even)>g{display:none}}
      @media(prefers-reduced-motion:reduce){svg>g{display:none}}
    </style>${particles}${CLOSE}`;
}

// ---------- 春：飘落的花瓣 ----------
function springSky(): string {
  const next = random(518);
  const colors = ['#ffb3cf', '#ffd2e2', '#f78fb3', '#ffe3ee'];
  const parts: string[] = [];
  for (let i = 0; i < 14; i++) {
    const depth = next();
    const x = 0.04 + next() * 0.92;
    const r = 1.15 + depth * 1.15;
    const fall = 34 + depth * 56;
    const period = Math.round((fall * 1000) / (20 + 26 * depth));
    const ahead = Math.round(next() * period);
    const alpha = 0.5 + depth * 0.45;
    const dx = (i % 2 === 0 ? 1 : -1) * (8 + next() * 14);
    const turn = (i % 2 === 0 ? 1 : -1) * (0.9 + next() * 1.0);
    const angle = next() * 360;
    const color = colors[i % colors.length]!;
    parts.push(`<svg x="${fraction(x * 100)}%" y="${SKY}" width="1" height="1" overflow="visible">
      <g style="--fall:${fraction(fall)}px;--dx:${fraction(dx)}px;--turn:${fraction(turn)}rad;--alpha:${fraction(alpha)};animation-duration:${period}ms;animation-delay:-${ahead}ms">
        <g transform="rotate(${angle.toFixed(0)})"><ellipse rx="${fraction(r)}" ry="${fraction(r * 0.52)}" fill="${color}"/></g>
      </g>
    </svg>`);
  }
  return `${OPEN}
    <style>
      svg>g{--strength:.8;animation-name:petal;animation-iteration-count:infinite;animation-timing-function:linear}
      @keyframes petal{
        0%{opacity:0;transform:translate(calc(-.5*var(--dx)),calc(-1*var(--fall))) rotate(0rad)}
        14%{opacity:calc(var(--alpha)*var(--strength))}
        52%{transform:translate(calc(.32*var(--dx)),calc(-.48*var(--fall))) rotate(calc(.55*var(--turn)))}
        86%{opacity:calc(var(--alpha)*var(--strength))}
        100%{opacity:0;transform:translate(0,0) rotate(var(--turn))}
      }
      @media(prefers-color-scheme:dark){svg>g{--strength:1}}
      @media(prefers-reduced-motion:reduce){svg>g{display:none}}
    </style>${parts.join('')}${CLOSE}`;
}

// ---------- 夏：漂浮的萤火光点 ----------
function summerSky(): string {
  const next = random(821);
  const dots: string[] = [];
  for (let i = 0; i < 18; i++) {
    const x = 4 + next() * 92;
    const y = 12 + next() * 74;
    const r = 0.8 + next() * 1.1;
    const dur = Math.round(2200 + next() * 2600);
    const delay = Math.round(next() * 3000);
    const dx = (next() - 0.5) * 14;
    const dy = -(4 + next() * 10);
    const color = i % 3 === 0 ? '#fff3b0' : i % 3 === 1 ? '#ffd166' : '#ffe9a8';
    dots.push(
      `<circle cx="${x.toFixed(1)}%" cy="${y.toFixed(1)}" r="${fraction(r)}" fill="${color}" style="--dx:${fraction(dx)}px;--dy:${fraction(dy)}px;animation-duration:${dur}ms;animation-delay:-${delay}ms"/>`,
    );
  }
  return `${OPEN}
    <style>
      circle{opacity:.2;animation-name:firefly;animation-iteration-count:infinite;animation-timing-function:ease-in-out;animation-direction:alternate}
      @keyframes firefly{
        0%{opacity:.12;transform:translate(0px,0px)}
        55%{opacity:.95}
        100%{opacity:.3;transform:translate(var(--dx),var(--dy))}
      }
      @media(prefers-reduced-motion:reduce){circle{animation:none;opacity:.55}}
    </style>${dots.join('')}${CLOSE}`;
}

// ---------- 秋：旋转飘落的枫叶 ----------
function autumnSky(): string {
  const next = random(947);
  const colors = ['#e8873a', '#d4552d', '#f0b83f', '#c8412b', '#e6a23c'];
  const parts: string[] = [];
  for (let i = 0; i < 13; i++) {
    const depth = next();
    const x = 0.04 + next() * 0.92;
    const s = 1.1 + depth * 1.0;
    const fall = 40 + depth * 56;
    const period = Math.round((fall * 1000) / (23 + 28 * depth));
    const ahead = Math.round(next() * period);
    const alpha = 0.65 + depth * 0.3;
    const dx = (i % 2 === 0 ? 1 : -1) * (10 + next() * 18);
    const turn = (i % 2 === 0 ? 1 : -1) * (2.2 + next() * 2.6);
    const angle = next() * 360;
    const color = colors[i % colors.length]!;
    parts.push(`<svg x="${fraction(x * 100)}%" y="${SKY}" width="1" height="1" overflow="visible">
      <g style="--fall:${fraction(fall)}px;--dx:${fraction(dx)}px;--turn:${fraction(turn)}rad;--alpha:${fraction(alpha)};animation-duration:${period}ms;animation-delay:-${ahead}ms">
        <g transform="rotate(${angle.toFixed(0)}) scale(${fraction(s)})"><path d="${MAPLE}" fill="${color}"/></g>
      </g>
    </svg>`);
  }
  return `${OPEN}
    <style>
      svg>g{--strength:.92;animation-name:leaffall;animation-iteration-count:infinite;animation-timing-function:linear}
      @keyframes leaffall{
        0%{opacity:0;transform:translate(calc(-.5*var(--dx)),calc(-1*var(--fall))) rotate(0rad)}
        14%{opacity:calc(var(--alpha)*var(--strength))}
        52%{transform:translate(calc(.32*var(--dx)),calc(-.48*var(--fall))) rotate(calc(.55*var(--turn)))}
        86%{opacity:calc(var(--alpha)*var(--strength))}
        100%{opacity:0;transform:translate(0,0) rotate(var(--turn))}
      }
      @media(prefers-reduced-motion:reduce){svg>g{display:none}}
    </style>${parts.join('')}${CLOSE}`;
}

const builders: Record<SeasonId, () => string> = {
  spring: springSky,
  summer: summerSky,
  autumn: autumnSky,
  winter: winterSky,
};

const cache = new Map<SeasonId, string>();

export function skyFor(season: SeasonId): string {
  const hit = cache.get(season);
  if (hit !== undefined) return hit;
  const built = builders[season]();
  cache.set(season, built);
  return built;
}
