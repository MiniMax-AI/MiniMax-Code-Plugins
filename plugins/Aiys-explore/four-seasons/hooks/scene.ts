import { TRIP_MS } from './timing';

export function round(n: number, digits = 2) {
  const m = 10 ** digits;
  return Math.round(n * m) / m;
}

// One discrete item of a pile (a grass tuft, a watermelon or a leaf). The outer group only
// positions the item; the middle `.wx-item` carries no transform attribute so CSS animations on
// it (entrance / clearing) move and scale it around its own anchor instead of the scene origin.
// `inFrac` is the item's birth position within the current accumulation window (0..1), or null
// when the pile is static.
export function itemMarkup(
  x: number,
  y: number,
  rot: number,
  scale: number,
  at: number,
  inFrac: number | null,
  shape: string,
) {
  const cls = inFrac === null ? 'wx-item' : 'wx-item wx-new';
  const style = inFrac === null ? `--at:${at}` : `--at:${at};--in:${inFrac}`;
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><g class="${cls}" style="${style}"><g transform="rotate(${rot}) scale(${scale})">${shape}</g></g></g>`;
}

// Start of an item's entrance animation within the accumulation window (0..1), or null when the
// item already existed before this growth step. The front-loaded curve fills the pile quickly and
// eases into the real level at the end; `lag` adds a small per-item offset so pieces appear one by
// one instead of as a solid row.
export function birthFrac(
  needPct: number,
  from: number | null,
  percent: number,
  lag: number,
): number | null {
  if (from === null || needPct <= from + 0.01) return null;
  const span = Math.max(0.01, percent - from);
  const u = Math.min(1, Math.max(0, (needPct - from) / span));
  const eased = 1 - (1 - u) ** 1.7;
  return round(Math.min(1, Math.max(0, eased + lag)), 3);
}

// Shared "cleaner drives across" shell. The cleaner wrapper and (for winter) the mask's black
// wipe rect both carry `.drive`, so they move in lockstep: the black right edge is always at the
// cleaner's front bumper, erasing the pile it just passed. Seasons built from discrete items
// (grass, watermelons, leaves) skip the mask: each item carries `--at` and wipes itself as the
// cleaner reaches it, so the pile comes apart piece by piece rather than as one solid block.
export function tripShell(
  width: number,
  bank: string,
  css: string,
  defs: string,
  actors: string,
  wipe = true,
): string {
  const travel = round(width * 1.12, 1);
  const w = width;
  const wipeWidth = round(2 * w, 1);
  const maskDef = wipe
    ? `<mask id="wx-wipe" maskUnits="userSpaceOnUse" x="-12" y="-60" width="${round(w + 24, 1)}" height="150">
        <rect x="-12" y="-60" width="${round(w + 24, 1)}" height="150" fill="white"/>
        <g class="drive"><rect x="${round(-2 * w, 1)}" y="-60" width="${wipeWidth}" height="150" fill="black"/></g>
      </mask>`
    : '';
  const bankPart = bank ? (wipe ? `<g mask="url(#wx-wipe)">${bank}</g>` : bank) : '';
  return `<g class="trip">
    <style>
      .trip{--journey:${TRIP_MS}ms}
      .drive{animation:wx-travel var(--journey) linear both}
      @keyframes wx-travel{from{transform:translateX(0px)}to{transform:translateX(${travel}px)}}
      ${css}
      @media(prefers-reduced-motion:reduce){
        .drive{animation:none}
        .trip .wx-item{animation:none}
        .wx-cleaner,.wx-fx{display:none}
      }
    </style>
    <defs>
      ${maskDef}
      ${defs}
    </defs>
    ${bankPart}
    ${actors}
  </g>`;
}
