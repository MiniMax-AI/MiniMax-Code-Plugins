// Shared ridge geometry for every season's pile. Adapted from MiniMax Code's built-in snowfall
// plugin: rounded shoulders at both ends and two main drifts near 22% / 65% of the width.

export const columns = 160;
export const baseline = 60;
export const HEIGHT = 72;
export const SKY = 100;
const inset = 12;
const shoulder = 18;
const initialShoulder = 5.2;
export const initialDepth = 0.76;
const ridgeScale = 5;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
function smooth(t: number) {
  const u = clamp(t);
  return u * u * (3 - 2 * u);
}

export const edgeScale = (width: number) => Math.min(1, width / 96);
export const join = (width: number) => (inset + shoulder) * edgeScale(width);

export function snowX(t: number, width: number) {
  return join(width) + t * (width - 2 * join(width));
}

export function crest(t: number, width = 768): number {
  const x = t * width;
  const d = Math.min(x, width - x);
  const shoulderHeight = (initialShoulder / initialDepth) * ridgeScale;
  if (d < join(width)) {
    const u = clamp((d / edgeScale(width) - inset) / shoulder);
    return shoulderHeight * (1 - (1 - u) ** 2);
  }
  const mound = (center: number, span: number) => Math.exp(-(((t - center) / span) ** 2));
  const ridge =
    0.92 * mound(0.22, 0.105) +
    0.12 * mound(0.404, 0.056) +
    0.98 * mound(0.65, 0.115) +
    0.42 * mound(0.867, 0.08);
  const ripple =
    0.2 * Math.sin(x / 36 + 0.4) +
    0.1 * Math.sin(x / 17) +
    0.1 * Math.cos(x / 11 + 0.8 * Math.sin(x / 31));
  // 把起伏留给低谷，积满后两处峰约 50px。
  const height = (4.4 + 5.6 * clamp(ridge + 0.34 * ripple)) * ridgeScale;
  const blend = smooth((d - join(width)) / Math.min(70, width * 0.12));
  return shoulderHeight + (height - shoulderHeight) * blend;
}

// Height in px above the ground line for a given x and context fill (0..100).
export function moundHeight(x: number, width: number, percent: number): number {
  const level = Math.max(0, Math.min(100, percent)) / 100;
  return crest(x / width, width) * level;
}

// Closed ridge contour in the 72px-tall scene space (ground at y = 72).
export function ridgePath(width: number, percent: number): string {
  const level = Math.max(0, Math.min(100, percent)) / 100;
  if (level <= 0) return '';
  let path = 'M0 72';
  let peak = 0;
  for (let i = 0; i <= columns; i++) {
    const x = snowX(i / columns, width);
    const h = crest(x / width, width) * level;
    if (h < 0.05) continue;
    path += `L${(Math.round(x * 10) / 10).toFixed(1)} ${(72 - h).toFixed(2)}`;
    peak = Math.max(peak, h);
  }
  if (peak <= 0) return '';
  return `${path}L${Math.round(width)} 72Z`;
}
