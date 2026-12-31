// Pure helpers behind the monthly usage trend chart and its linear forecast.
// No extension runtime APIs live here, so the maths and SVG markup can be tested on their own.

export type TrendPoint = { t: number; p: number };
export type MonthlyHistory = { resetsAt: string; points: TrendPoint[] };
export type MonthlyWindowLike = { percent: number; resetsAt: string };

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MAX_HISTORY_POINTS = 400;

/** Record an unchanged reading again after this long, so flat stretches keep an anchor. */
export const SAMPLE_INTERVAL_MS = 6 * HOUR_MS;

export type Forecast = {
  valid: boolean;
  ended: boolean;
  cycleStart: number;
  cycleEnd: number;
  elapsedDays: number;
  totalDays: number;
  remainingMs: number;
  dailyAvg: number | null;
  predicted: number | null;
};

const INVALID_FORECAST: Forecast = {
  valid: false,
  ended: false,
  cycleStart: 0,
  cycleEnd: 0,
  elapsedDays: 0,
  totalDays: 0,
  remainingMs: 0,
  dailyAvg: null,
  predicted: null,
};

/** Same wall-clock time one calendar month earlier. */
export function monthBefore(ts: number): number {
  const d = new Date(ts);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d.getTime();
}

/**
 * Linear forecast over the monthly subscription cycle: average daily percentage so far,
 * projected to the reset instant. This mirrors the console's "at the current pace" figure.
 */
export function computeForecast(monthly: MonthlyWindowLike, now: number): Forecast {
  const cycleEnd = Date.parse(monthly.resetsAt);
  if (!Number.isFinite(cycleEnd)) return INVALID_FORECAST;
  const cycleStart = monthBefore(cycleEnd);
  const totalMs = cycleEnd - cycleStart;
  if (!(totalMs > 0)) return INVALID_FORECAST;
  const totalDays = totalMs / DAY_MS;
  const cur = Number.isFinite(monthly.percent) ? Math.max(0, monthly.percent) : 0;
  if (now >= cycleEnd) {
    return {
      valid: true,
      ended: true,
      cycleStart,
      cycleEnd,
      elapsedDays: totalDays,
      totalDays,
      remainingMs: 0,
      dailyAvg: cur / totalDays,
      predicted: cur,
    };
  }
  const elapsedMs = Math.max(0, now - cycleStart);
  const elapsedDays = elapsedMs / DAY_MS;
  const remainingMs = cycleEnd - now;
  // Under an hour into the cycle the extrapolation is too noisy to show.
  if (now < cycleStart || elapsedDays < 1 / 24) {
    return { valid: true, ended: false, cycleStart, cycleEnd, elapsedDays, totalDays, remainingMs, dailyAvg: null, predicted: null };
  }
  const dailyAvg = cur / elapsedDays;
  const predicted = Math.min(cur * (totalDays / elapsedDays), 100000);
  return { valid: true, ended: false, cycleStart, cycleEnd, elapsedDays, totalDays, remainingMs, dailyAvg, predicted };
}

/**
 * Append one authoritative reading to the local monthly series. A changed reset instant
 * starts a fresh series; an unchanged reading is stored at most once per SAMPLE_INTERVAL_MS.
 */
export function recordSample(
  history: MonthlyHistory | undefined,
  resetsAt: string,
  now: number,
  percent: number,
): MonthlyHistory {
  const p = Math.round(Math.max(0, Math.min(100, percent)) * 100) / 100;
  if (!history || history.resetsAt !== resetsAt) {
    return { resetsAt, points: [{ t: now, p }] };
  }
  const points = history.points.slice();
  const last = points[points.length - 1];
  if (last && last.t <= now && last.p === p && now - last.t < SAMPLE_INTERVAL_MS) {
    return history;
  }
  if (last && now < last.t) {
    if (last.p === p) return history;
    points[points.length - 1] = { t: last.t, p };
  } else {
    points.push({ t: now, p });
  }
  if (points.length > MAX_HISTORY_POINTS) {
    const kept: TrendPoint[] = [points[0]!];
    for (let i = 1; i < points.length; i += 2) kept.push(points[i]!);
    const tail = points[points.length - 1]!;
    if (kept[kept.length - 1] !== tail) kept.push(tail);
    return { resetsAt, points: kept.slice(-MAX_HISTORY_POINTS) };
  }
  return { resetsAt, points };
}

/** Validate a value read back from persistent storage. */
export function parseHistory(value: unknown): MonthlyHistory | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  if (typeof rec.resetsAt !== 'string' || !Array.isArray(rec.points)) return undefined;
  const points: TrendPoint[] = [];
  for (const raw of rec.points) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const t = Number(item.t);
    const p = Number(item.p);
    if (Number.isFinite(t) && t >= 0 && Number.isFinite(p)) {
      points.push({ t, p: Math.max(0, Math.min(100, p)) });
    }
  }
  points.sort((a, b) => a.t - b.t);
  return { resetsAt: rec.resetsAt, points: points.slice(-MAX_HISTORY_POINTS) };
}

export function shortDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function renewalDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export type MonthlyChart = {
  svg: string;
  forecast: Forecast;
  /** True when the stretch before the first recorded sample is drawn dashed as an estimate. */
  estimated: boolean;
};

const CHART_CAP = 400;

/**
 * SVG for the monthly usage line chart: recorded readings in green, the linear forecast to
 * the reset date in orange, and the 100% limit as a dashed line. Rendered through the host's
 * isolated Svg element, so it uses plain standard SVG markup and fixed data colours.
 */
export function buildMonthlyTrendSvg(input: {
  now: number;
  monthly: MonthlyWindowLike;
  points: readonly TrendPoint[];
}): MonthlyChart | undefined {
  const forecast = computeForecast(input.monthly, input.now);
  if (!forecast.valid) return undefined;
  const { cycleStart, cycleEnd } = forecast;
  const span = Math.max(1, cycleEnd - cycleStart);
  const cur = Math.max(0, Math.min(100, input.monthly.percent));
  const predicted = forecast.predicted;
  const peak = Math.max(100, cur, predicted == null ? 0 : Math.min(predicted, CHART_CAP));
  const yMax = Math.min(CHART_CAP, Math.max(150, Math.ceil((peak + 10) / 50) * 50));

  const W = 720;
  const H = 272;
  const left = 46;
  const right = 676;
  const top = 18;
  const bottom = 216;
  const plotW = right - left;
  const plotH = bottom - top;
  const xOf = (t: number) => left + Math.max(0, Math.min(1, (t - cycleStart) / span)) * plotW;
  const yOf = (v: number) => bottom - (Math.max(0, Math.min(yMax, v)) / yMax) * plotH;
  const n = (v: number) => v.toFixed(1);

  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif">`);

  // Horizontal grid and percentage labels; 100% is the monthly limit line.
  for (let v = 0; v <= yMax; v += 50) {
    const y = yOf(v);
    const capLine = v === 100;
    out.push(`<line x1="${left}" y1="${n(y)}" x2="${right}" y2="${n(y)}" stroke="#8A94A6" stroke-opacity="${capLine ? '0.8' : '0.22'}" stroke-width="1"${capLine ? ' stroke-dasharray="4 4"' : ''}/>`);
    out.push(`<text x="${left - 8}" y="${n(y + 4)}" text-anchor="end" font-size="12" fill="#8A94A6">${v}%</text>`);
  }
  // Date labels across the cycle.
  const ticks = [cycleStart, cycleStart + span / 3, cycleStart + (span * 2) / 3, cycleEnd];
  for (let i = 0; i < ticks.length; i++) {
    const x = xOf(ticks[i]!);
    const anchor = i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle';
    out.push(`<text x="${n(x)}" y="${bottom + 22}" text-anchor="${anchor}" font-size="12" fill="#8A94A6">${shortDate(ticks[i]!)}</text>`);
  }
  // Dotted guide at the present moment.
  if (input.now > cycleStart && input.now < cycleEnd) {
    const nx = xOf(input.now);
    out.push(`<line x1="${n(nx)}" y1="${top}" x2="${n(nx)}" y2="${bottom}" stroke="#8A94A6" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="3 4"/>`);
  }

  // Recorded samples in this cycle, ending with the authoritative current reading at now.
  const real: TrendPoint[] = [];
  const sorted = input.points
    .filter((pt) => pt.t >= cycleStart && pt.t <= input.now + 60000 && Number.isFinite(pt.t) && Number.isFinite(pt.p))
    .slice()
    .sort((a, b) => a.t - b.t);
  for (const pt of sorted) {
    const last = real[real.length - 1];
    if (last && pt.t <= last.t) continue;
    real.push({ t: pt.t, p: Math.max(0, Math.min(100, pt.p)) });
  }
  const nowX = xOf(input.now);
  const lastReal = real[real.length - 1];
  if (lastReal && Math.abs(lastReal.t - input.now) <= 60000) {
    lastReal.p = cur;
  } else {
    real.push({ t: input.now, p: cur });
  }
  const first = real[0]!;
  const estimated = first.t - cycleStart > HOUR_MS;
  if (real.length >= 2) {
    const linePts = real.map((pt) => `${n(xOf(pt.t))},${n(yOf(pt.p))}`).join(' ');
    const tail = real[real.length - 1]!;
    const area = `M ${n(xOf(first.t))} ${bottom} L ${real.map((pt) => `${n(xOf(pt.t))} ${n(yOf(pt.p))}`).join(' L ')} L ${n(xOf(tail.t))} ${bottom} Z`;
    out.push(`<path d="${area}" fill="#10B981" fill-opacity="0.10"/>`);
    out.push(`<polyline points="${linePts}" fill="none" stroke="#10B981" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`);
  }
  if (estimated) {
    out.push(`<line x1="${n(xOf(cycleStart))}" y1="${n(yOf(0))}" x2="${n(xOf(first.t))}" y2="${n(yOf(first.p))}" stroke="#10B981" stroke-opacity="0.55" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round"/>`);
  }
  // Current reading marker.
  out.push(`<circle cx="${n(nowX)}" cy="${n(yOf(cur))}" r="4" fill="#10B981" stroke="#ffffff" stroke-width="1.5"/>`);

  // Forecast to the reset instant.
  const hasForecast = predicted != null && !forecast.ended && cycleEnd > input.now;
  if (hasForecast) {
    const endY = yOf(predicted!);
    out.push(`<line x1="${n(nowX)}" y1="${n(yOf(cur))}" x2="${right}" y2="${n(endY)}" stroke="#F59E0B" stroke-width="2.4" stroke-dasharray="5 4" stroke-linecap="round"/>`);
    out.push(`<circle cx="${right}" cy="${n(endY)}" r="3.5" fill="#F59E0B"/>`);
    const label = predicted! > CHART_CAP ? `>${CHART_CAP}%` : `${Math.round(predicted!)}%`;
    out.push(`<text x="${right}" y="${n(endY - 9)}" text-anchor="end" font-size="12" font-weight="600" fill="#F59E0B">${label}</text>`);
  }

  // Legend along the bottom edge.
  const legendY = 256;
  let lx = 424;
  const drawLegend = (label: string, color: string, dash: string) => {
    out.push(`<line x1="${lx}" y1="${legendY}" x2="${lx + 16}" y2="${legendY}" stroke="${color}" stroke-width="2.4"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round"/>`);
    out.push(`<text x="${lx + 21}" y="${legendY + 4}" font-size="12" fill="#8A94A6">${label}</text>`);
    lx += label.length * 12 + 44;
  };
  drawLegend('用量', '#10B981', '');
  if (hasForecast) drawLegend('预测', '#F59E0B', '5 4');
  drawLegend('月度上限', '#8A94A6', '4 4');
  out.push('</svg>');

  return { svg: out.join(''), forecast, estimated };
}
