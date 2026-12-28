import type { SamplePoint } from './types';
import type { Theme } from './themes';

const W = 320;
const H = 96;
const PAD_L = 6;
const PAD_R = 6;
const PAD_T = 18;
const PAD_B = 14;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function hhmm(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export type MetricKey = 'cpu' | 'mem' | 'io';

/** Choose a readable Y maximum: never above 100, but zoomed in for low-usage hosts. */
function niceMax(values: number[]): number {
  const peak = values.reduce((m, v) => Math.max(m, v), 0);
  if (!(peak > 0)) return 10;
  const target = Math.min(100, peak * 1.25);
  for (const step of [5, 10, 20, 25, 50, 100]) {
    if (target <= step) return step;
  }
  return 100;
}

/**
 * Line chart for the last N samples. X axis is real time, so a gap while a host
 * was unreachable stays a gap; the line breaks on failed samples instead of
 * drawing a fake zero. Y axis auto-scales to the data so a 0-2% CPU or IO curve
 * is still visible (ticks are labelled with their real values).
 */
export function lineChartSvg(
  points: SamplePoint[],
  metric: MetricKey,
  color: string,
  theme: Theme,
  label: string,
  threshold: number,
): string {
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="6" fill="${theme.panel}"/>`);

  const values = points
    .filter((p) => p.ok && typeof p[metric] === 'number' && !Number.isNaN(p[metric] as number))
    .map((p) => p[metric] as number);
  const yMax = niceMax(values);
  const y = (v: number) => PAD_T + plotH * (1 - Math.min(yMax, Math.max(0, v)) / yMax);

  const ticks = [0, yMax / 2, yMax];
  for (const g of ticks) {
    const gy = y(g).toFixed(1);
    parts.push(
      `<line x1="${PAD_L}" y1="${gy}" x2="${W - PAD_R}" y2="${gy}" stroke="${theme.grid}" stroke-width="1"${g === 0 ? '' : ' stroke-dasharray="2 3"'}/>`,
    );
  }
  // Tick labels for the top and mid grid lines, in the real value space.
  parts.push(
    `<text x="${PAD_L + 2}" y="${(y(yMax) + 9).toFixed(1)}" font-family="Consolas,Menlo,monospace" font-size="8" fill="${theme.sub}" opacity="0.85">${esc(`${yMax}%`)}</text>`,
    `<text x="${PAD_L + 2}" y="${(y(yMax / 2) + 9).toFixed(1)}" font-family="Consolas,Menlo,monospace" font-size="8" fill="${theme.sub}" opacity="0.6">${esc(`${(yMax / 2).toFixed(yMax % 2 === 0 ? 0 : 1)}%`)}</text>`,
  );
  if (threshold > 0 && threshold < 100 && threshold <= yMax) {
    const ty = y(threshold).toFixed(1);
    parts.push(`<line x1="${PAD_L}" y1="${ty}" x2="${W - PAD_R}" y2="${ty}" stroke="${theme.danger}" stroke-opacity="0.55" stroke-width="1" stroke-dasharray="4 3"/>`);
  }

  const lastVal = values.length ? values[values.length - 1] : null;
  const valueText = lastVal === null ? '--' : `${lastVal.toFixed(1)}%`;

  parts.push(
    `<text x="${PAD_L}" y="12" font-family="Consolas,Menlo,monospace" font-size="10" fill="${theme.sub}">${esc(label)}</text>`,
    `<text x="${W - PAD_R}" y="12" text-anchor="end" font-family="Consolas,Menlo,monospace" font-size="11" font-weight="600" fill="${color}">${esc(valueText)}</text>`,
  );

  if (points.length === 0) {
    parts.push(`<text x="${W / 2}" y="${(PAD_T + plotH / 2).toFixed(1)}" text-anchor="middle" font-size="10" fill="${theme.sub}">暂无采样数据</text>`);
    parts.push('</svg>');
    return wrap(parts.join(''));
  }

  const t0 = points[0].ts;
  const t1 = points[points.length - 1].ts;
  const span = Math.max(1, t1 - t0);
  const x = (ts: number) => PAD_L + plotW * ((ts - t0) / span);

  let seg: string[] = [];
  const flush = () => {
    if (seg.length >= 2) {
      parts.push(`<polyline fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" points="${seg.join(' ')}"/>`);
    } else if (seg.length === 1) {
      const [cx, cy] = seg[0].split(',');
      parts.push(`<circle cx="${cx}" cy="${cy}" r="1.8" fill="${color}"/>`);
    }
    seg = [];
  };
  for (const p of points) {
    const v = p[metric];
    if (p.ok && typeof v === 'number' && !Number.isNaN(v)) seg.push(`${x(p.ts).toFixed(1)},${y(v).toFixed(1)}`);
    else flush();
  }
  flush();

  if (lastVal !== null) {
    const lastPoint = points.filter((p) => p.ok && typeof p[metric] === 'number' && !Number.isNaN(p[metric] as number)).slice(-1)[0];
    parts.push(`<circle cx="${x(lastPoint.ts).toFixed(1)}" cy="${y(lastVal).toFixed(1)}" r="2.4" fill="${color}" stroke="${theme.panel}" stroke-width="1"/>`);
  }

  parts.push(
    `<text x="${PAD_L}" y="${H - 3}" font-family="Consolas,Menlo,monospace" font-size="9" fill="${theme.sub}">${esc(hhmm(t0))}</text>`,
    `<text x="${W - PAD_R}" y="${H - 3}" text-anchor="end" font-family="Consolas,Menlo,monospace" font-size="9" fill="${theme.sub}">${esc(hhmm(t1))}</text>`,
  );

  if (values.length === 0) {
    parts.push(`<text x="${W / 2}" y="${(PAD_T + plotH / 2).toFixed(1)}" text-anchor="middle" font-size="10" fill="${theme.sub}">采样全部失败</text>`);
  }

  parts.push('</svg>');
  return wrap(parts.join(''));
}

function wrap(inner: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${inner}`;
}
