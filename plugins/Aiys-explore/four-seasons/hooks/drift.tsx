import type { IslandPointerEvent, IslandSurface, Json } from '@minimax/mcode-plugin-extension';
import { Box, Svg } from '@minimax/mcode-plugin-extension/ui';
import { parseBindings, type Action, type Bindings, type Gesture } from './bindings';
import { SeasonEngine } from './engine';
import { SKY } from './profile';
import { isSeason, type SeasonId } from './season';
import { DOUBLE_CLICK_MS, REGROW_MS, TRIP_MS } from './timing';

// Two Island instances share this module: the art layer paints the pile / cleaner, and the
// zero-height interaction layer owns the pointer target over the pile strip so the transparent
// sky stays click-through. Boards are keyed by session scope, never one module-level singleton.
interface Board {
  engine: SeasonEngine;
  season: SeasonId;
  level: number;
  request: number;
  bindings: Bindings;
  width: number;
  pendingSingle: boolean;
  clickTimer?: () => void;
  tripTimer?: () => void;
  regrowTimer?: () => void;
}
type Layer = IslandSurface<{ board?: Board }>;

const boards = new Map<string, Board>();
const painters = new Map<string, () => void>();

function remember(scope: string, board: Board) {
  boards.delete(scope);
  boards.set(scope, board);
  while (boards.size > 8) {
    const oldest = boards.keys().next().value;
    if (oldest === undefined) break;
    boards.delete(oldest);
    painters.delete(oldest);
  }
}

function paintFor(scope: string) {
  painters.get(scope)?.();
}

function scopeOf(props: Readonly<Record<string, Json>>) {
  return typeof props.scope === 'string' ? props.scope : '';
}

function size(surface: Layer) {
  return (surface.columns > 0 ? surface.columns + 0.5 : 90) * 8;
}

function once(surface: Layer, ms: number, fn: () => void) {
  let stop: () => void = () => {};
  stop = surface.every(ms, () => {
    stop();
    fn();
  });
  return () => stop();
}

function renderHit(board: Board) {
  return Box({
    position: 'relative',
    width: '100%',
    height: 0,
    children: [
      Box({
        key: 'bank',
        position: 'absolute',
        bottom: 0,
        left: 12,
        right: 12,
        height: board.engine.hitHeight(),
      }),
    ],
  });
}

function artwork(props: Readonly<Record<string, Json>>, surface: Layer) {
  const scope = scopeOf(props);
  if (!surface.state) {
    surface.setState({});
    let pending = false;
    painters.set(scope, () => {
      if (pending) return;
      pending = true;
      // 在绘图层自己的时钟上合并连续重绘；静止时不轮询。
      const stop = surface.every(16, () => {
        stop();
        pending = false;
        surface.setState({});
      });
    });
  }
  const board = boards.get(scope);
  if (!board) {
    return Box({ position: 'relative', width: '100%', height: SKY, children: [] });
  }
  return Box({
    position: 'relative',
    width: '100%',
    height: SKY,
    children: [
      Svg({
        key: 'snowpack',
        source: board.engine.image(Date.now(), board.width),
        width: '100%',
        height: SKY,
        position: 'absolute',
        bottom: 0,
        left: 0,
        alt: '',
      }),
    ],
  });
}

export default function Drift(props: Readonly<Record<string, Json>>, surface: Layer) {
  if (props.art === true) return artwork(props, surface);

  const scope = scopeOf(props);
  const stored = surface.state?.board;
  const freshMount = !stored;
  const seasonProp = isSeason(props.season) ? props.season : 'winter';
  const levelProp = typeof props.level === 'number' ? props.level : 0;
  const requestProp = typeof props.request === 'number' ? props.request : -1;
  const bindingsProp = parseBindings(typeof props.bindings === 'string' ? props.bindings : undefined);

  const board: Board =
    stored ??
    (() => {
      const engine = new SeasonEngine();
      engine.setSeason(seasonProp);
      engine.setLevel(levelProp);
      return {
        engine,
        season: seasonProp,
        level: levelProp,
        request: requestProp,
        bindings: bindingsProp,
        width: size(surface),
        pendingSingle: false,
      };
    })();

  const stopTimers = () => {
    board.clickTimer?.();
    board.tripTimer?.();
    board.regrowTimer?.();
    board.clickTimer = undefined;
    board.tripTimer = undefined;
    board.regrowTimer = undefined;
    board.pendingSingle = false;
  };

  const redraw = () => surface.setState({ board });

  const startTrip = (kind: 'play' | 'clear') => {
    if (!board.engine.begin(kind)) return false;
    paintFor(scope);
    board.tripTimer?.();
    board.tripTimer = once(surface, TRIP_MS + 140, () => {
      board.tripTimer = undefined;
      const mode = board.engine.endClear();
      if (mode === 'regrowing') {
        paintFor(scope);
        board.regrowTimer = once(surface, REGROW_MS + 120, () => {
          board.regrowTimer = undefined;
          board.engine.endRegrow();
          paintFor(scope);
          redraw();
        });
      } else {
        paintFor(scope);
      }
      redraw();
    });
    return true;
  };

  const runAction = (gesture: Gesture) => {
    const action: Action = board.bindings[gesture];
    if (action === 'season') {
      surface.post({ action: 'next-season' });
      return;
    }
    if (action === 'play' || action === 'clear') startTrip(action);
  };

  if (freshMount) {
    remember(scope, board);
    surface.onPointer((e: IslandPointerEvent) => {
      if (e.type !== 'up') return;
      if (e.button === 'right') {
        runAction('right');
        return;
      }
      if (e.button === 'middle') return;
      if (board.pendingSingle) {
        board.pendingSingle = false;
        board.clickTimer?.();
        board.clickTimer = undefined;
        runAction('double');
        return;
      }
      board.pendingSingle = true;
      board.clickTimer = once(surface, DOUBLE_CLICK_MS, () => {
        board.clickTimer = undefined;
        if (!board.pendingSingle) return;
        board.pendingSingle = false;
        runAction('single');
      });
    });
    if (requestProp >= 0 && props.fresh === true) startTrip('clear');
    paintFor(scope);
    redraw();
    return renderHit(board);
  }

  // Subsequent renders: reconcile the latest props into the board.
  if (requestProp !== board.request) {
    board.request = requestProp;
    if (requestProp >= 0 && board.engine.currentMode === 'idle') {
      // Compression: wipe the pre-compaction pile first, then regrow to the new real level.
      startTrip('clear');
    }
  }
  if (seasonProp !== board.season) {
    board.season = seasonProp;
    stopTimers();
    board.engine.setSeason(seasonProp);
    paintFor(scope);
  }
  board.bindings = bindingsProp;
  if (levelProp !== board.level) {
    board.level = levelProp;
    const changed = board.engine.setLevel(levelProp);
    if (changed && board.engine.currentMode !== 'clearing') {
      if (board.engine.currentMode === 'regrowing') {
        board.regrowTimer?.();
        board.regrowTimer = undefined;
        board.engine.endRegrow();
      }
      paintFor(scope);
    }
  }
  const widthNow = size(surface);
  if (widthNow !== board.width) {
    board.width = widthNow;
    if (board.engine.currentMode !== 'clearing') paintFor(scope);
  }
  return renderHit(board);
}
