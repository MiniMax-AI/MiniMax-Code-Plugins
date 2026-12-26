import { baseline, crest, edgeScale } from './profile';

// Winter snow-bank renderer: a stack of overlapping drift layers built from seeded random
// curves. Each layer fills from its wavy top edge down to the ground; layers are drawn from
// back/top to front/bottom so every lower layer overlaps the foot of the one behind it, leaving
// a scalloped strip of each drift visible. Layers are separated only by soft white-to-pale-blue
// tones and a white crest highlight — the old dark rim stroke read as a visible shadow line under
// every drift (removed 2026-12-27). Entrance animates layers bottom-to-top using the same `--in`
// stagger convention as the other seasons. Geometry is deterministic for a given level/width so
// repeat renders keep CSS animations alive.

const LAYERS = 5;
const SEGMENTS = 32;

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

type Wave = {
  f1: number;
  f2: number;
  f3: number;
  p1: number;
  p2: number;
  p3: number;
  lag: number;
};

// One fixed random wave per layer: three incommensurate frequencies give each drift its own
// irregular, softly rolling ridge instead of repeating a template sine.
const WAVES: Wave[] = Array.from({ length: LAYERS }, (_, j) => {
  const rnd = seeded(0x5ea50 + j * 7919 + 31);
  return {
    f1: 0.95 + rnd() * 1.05,
    f2: 2.3 + rnd() * 1.2,
    f3: 3.9 + rnd() * 1.15,
    p1: rnd() * Math.PI * 2,
    p2: rnd() * Math.PI * 2,
    p3: rnd() * Math.PI * 2,
    lag: (rnd() - 0.5) * 0.12,
  };
});

// Random but fixed thickness shares for the five drifts: uneven bands read as stacked snow
// layers instead of evenly spaced contour stripes. The last bound is the full crest (1).
const BOUNDS: number[] = (() => {
  const rnd = seeded(0x1a7e5);
  const weights = Array.from({ length: LAYERS }, () => 0.66 + rnd() * 0.68);
  const total = weights.reduce((sum, w) => sum + w, 0);
  let acc = 0;
  return weights.map((w, i) => {
    acc += w / total;
    return i === LAYERS - 1 ? 1 : acc;
  });
})();

function waveAt(t: number, w: Wave) {
  return (
    Math.sin(2 * Math.PI * w.f1 * t + w.p1) * 0.58 +
    Math.sin(2 * Math.PI * w.f2 * t + w.p2) * 0.28 +
    Math.sin(2 * Math.PI * w.f3 * t + w.p3) * 0.14
  );
}

// Catmull-Rom spline through the sampled points, written as cubic Bezier segments.
function curvePath(points: Array<[number, number]>) {
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  let d = `M${round2(points[0]![0])} ${round2(points[0]![1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${round2(c1x)} ${round2(c1y)} ${round2(c2x)} ${round2(c2y)} ${round2(p2[0])} ${round2(p2[1])}`;
  }
  return d;
}

export function snowBank(_time: number, level: number, width: number, from: number | null = null): string {
  if (level <= 0) return '';
  const inset = 12 * edgeScale(width);
  const x0 = inset;
  const x1 = Math.max(x0 + 1, width - inset);
  const defs: string[] = [];
  const layers: string[] = [];

  // Back/top layer first, front/bottom layer last: each lower layer paints over the base of the
  // one behind it, leaving every layer's wavy top edge visible as an overlapping band.
  for (let j = LAYERS - 1; j >= 0; j--) {
    const fraction = BOUNDS[j]!;
    const below = j > 0 ? BOUNDS[j - 1]! : 0;
    const share = fraction - below;
    const wave = WAVES[j]!;
    const points: Array<[number, number]> = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      const x = x0 + (x1 - x0) * t;
      const base = crest(x / width, width) * level;
      // Ripple stays mostly inside this layer's own band, so layers crisscross at the ridges
      // without ever erasing each other.
      const amp = Math.min(5.6, 1.3 + base * share * 0.62);
      const envelope = Math.sin(Math.PI * t);
      const height = Math.max(0, base * fraction + waveAt(t, wave) * amp * envelope);
      points.push([x, baseline - height]);
    }
    const d = curvePath(points);
    const id = `wx-snow-l${j}`;
    defs.push(`<path id="${id}" d="${d}"/>`);

    // Bottom layers start first, top layers last; the same ramp as the other seasons (fast in,
    // easing at the end) plus a small per-layer lag keeps the seams from arriving in lockstep.
    const eased = 1 - (1 - fraction) ** 1.7;
    const inFrac = from === null ? null : round2(clamp01(eased + wave.lag));
    const cls = inFrac === null ? 'snow-layer' : 'snow-layer wx-new';
    const style = inFrac === null ? '' : ` style="--in:${inFrac.toFixed(3)}"`;
    layers.push(`<g class="${cls}"${style}>
      <use href="#${id}" fill="var(--sb-${j})"/>
      <use href="#${id}" fill="none" stroke="var(--sb-hi)" stroke-width="1.3" opacity=".95"/>
    </g>`);
  }

  return `<g class="snow-bank">
  <style>
    .snow-bank{--sb-0:#cde3fa;--sb-1:#daecfd;--sb-2:#e7f3ff;--sb-3:#f2f9ff;--sb-4:#fcfdff;--sb-hi:#ffffff}
    @media(prefers-color-scheme:dark){.snow-bank{--sb-0:#b6d1eb;--sb-1:#c4dbf0;--sb-2:#d2e5f5;--sb-3:#dfeefa;--sb-4:#ecf5fd;--sb-hi:#ffffff}}
  </style>
  <svg y="${72 - baseline}" width="100%" height="${baseline}" viewBox="0 0 ${width} ${baseline}" preserveAspectRatio="none">
    <defs>${defs.join('')}</defs>
    ${layers.join('')}
  </svg>
</g>`;
}
