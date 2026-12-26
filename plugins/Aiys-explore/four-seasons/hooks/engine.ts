import { HEIGHT, SKY } from './profile';
import type { SeasonId } from './season';
import { autumnBank, autumnEnter, autumnScene } from './seasons/autumn';
import { springBank, springEnter, springScene } from './seasons/spring';
import { summerBank, summerEnter, summerScene } from './seasons/summer';
import { winterBank, winterEnter, winterScene } from './seasons/winter';
import { REGROW_ENTER_MS, REGROW_HOLD_MS } from './timing';

export type SceneMode = 'idle' | 'clearing' | 'regrowing';
export type TripKind = 'play' | 'clear';

type Art = {
  bank(percent: number, width: number, now: number, from: number | null): string;
  scene(width: number, bank: string): string;
  enter(windowMs: number, fromZero: boolean, delayMs: number): string;
};

const ARTS: Record<SeasonId, Art> = {
  spring: { bank: springBank, scene: springScene, enter: springEnter },
  summer: { bank: summerBank, scene: summerScene, enter: summerEnter },
  autumn: { bank: autumnBank, scene: autumnScene, enter: autumnEnter },
  winter: { bank: winterBank, scene: winterScene, enter: winterEnter },
};

// Accumulation windows (ms): first paint / season switch is slightly quicker than a regrow,
// and incremental growth is quick enough to feel tied to the change. Regrow items also carry
// REGROW_HOLD_MS so the empty band reads for a beat before the pile settles back.
const MOUNT_ENTER_MS = 820;
const GROW_ENTER_MS = 380;

const clampPercent = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));
const rounded = (n: number) => Math.round(n * 1000) / 1000;

// Drives the pile thickness and the clear/regrow state machine for whichever season is active.
export class SeasonEngine {
  private season: SeasonId = 'winter';
  private level = 0; // real context fill, 0..100
  private frozen = 0; // thickness shown while the cleaner wipes the old pile
  private mode: SceneMode = 'idle';
  private revision = 0;
  // Starting percent of the accumulation window currently on screen (null = static pile). Items
  // with a birth percent above this value animate in; older items stay put.
  private pending: number | null = null;

  get currentSeason() {
    return this.season;
  }
  get currentMode() {
    return this.mode;
  }
  get currentLevel() {
    return this.level;
  }
  get percent() {
    return this.mode === 'clearing' ? this.frozen : this.level;
  }

  setSeason(season: SeasonId): boolean {
    if (season === this.season) return false;
    this.season = season;
    this.mode = 'idle';
    this.pending = 0;
    this.revision++;
    return true;
  }

  setLevel(percent: number): boolean {
    const next = clampPercent(percent);
    if (next === this.level) return false;
    const previous = this.level;
    this.level = next;
    // Growing animates only the new band; shrinking drops any pending entrance.
    this.pending = next > previous ? previous : null;
    this.revision++;
    return true;
  }

  begin(_kind: TripKind): boolean {
    if (this.mode !== 'idle') return false;
    this.frozen = this.level;
    this.mode = 'clearing';
    this.pending = null;
    this.revision++;
    return true;
  }

  endClear(): SceneMode {
    if (this.mode !== 'clearing') return this.mode;
    // Every clean trip (play demo, double-click clear or compaction) gets the slow entrance back
    // instead of snapping to the static pile; Drift ends 'regrowing' once the animation settles.
    this.mode = 'regrowing';
    this.pending = null;
    this.revision++;
    return this.mode;
  }

  endRegrow(): boolean {
    if (this.mode !== 'regrowing') return false;
    this.mode = 'idle';
    this.pending = null;
    this.revision++;
    return true;
  }

  hitHeight(): number {
    return Math.max(10, Math.min(58, Math.round((50 * this.percent) / 100) + 8));
  }

  // Deterministic for a given state: the drift layer may re-render with the same board, and the
  // Svg source string must stay identical or CSS animations would restart.
  image(now: number, width: number): string {
    const art = ARTS[this.season];
    const percent = this.percent;
    let from: number | null = null;
    let enterMs = 0;
    let enterDelayMs = 0;
    if (this.mode === 'regrowing') {
      from = 0;
      enterMs = REGROW_ENTER_MS;
      enterDelayMs = REGROW_HOLD_MS;
    } else if (this.mode === 'idle' && this.pending !== null) {
      from = this.pending;
      enterMs = from <= 0 ? MOUNT_ENTER_MS : GROW_ENTER_MS;
    }
    const bank = percent > 0 ? art.bank(percent, width, now, from) : '';
    let body = bank;
    let enterCss = '';
    if (this.mode === 'clearing') {
      body = art.scene(width, bank);
    } else if (enterMs > 0 && bank) {
      body = `<g class="wx-grow">${bank}</g>`;
      enterCss = art.enter(enterMs, from === 0, enterDelayMs);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="${SKY}" data-season="${this.season}" data-mode="${this.mode}" data-action="${this.revision}" data-level="${rounded(percent)}">${enterCss}<g transform="translate(0 ${SKY - HEIGHT})">${body}</g></svg>`;
  }
}
