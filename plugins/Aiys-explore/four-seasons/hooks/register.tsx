import type { Register } from '@minimax/mcode-plugin-extension';
import { Box, Island, Svg } from '@minimax/mcode-plugin-extension/ui';
import { skyFor } from './ambient';
import {
  DEFAULT_BINDINGS,
  labelBindings,
  parseBindingUpdate,
  parseBindings,
  serializeBindings,
} from './bindings';
import { SKY } from './profile';
import {
  isSeason,
  monthSeason,
  nextSeason,
  parseSeason,
  SEASON_FULL,
  type SeasonId,
} from './season';

export { state } from './state';

// How often the plugin samples ctx.session.usage() while a manual /compact may be running.
// The host fires no extension hook and no above-prompt redraw when a manual compaction finishes
// (verified 2026-12-25: compact ended 18:34:05, first extension call 18:34:43 on the next turn), so
// this light poll is what starts the clean animation right away instead of waiting for a message.
const POLL_MS = 3000;
const DROP_RATIO = 0.7;
const DROP_MIN = 2000;

function seasonFrom(raw: string, now: number): SeasonId {
  return isSeason(raw) ? raw : monthSeason(now);
}

type Verdict = 'drop' | 'baseline' | 'none';

function verdictOf(previous: number, tokens: number): Verdict {
  if (previous <= 0) return 'baseline';
  if (tokens < previous * DROP_RATIO && previous - tokens > DROP_MIN) return 'drop';
  return 'none';
}

export const register: Register = (on) => {
  on('session.start', async (ctx) => {
    if (!isSeason(ctx.state.get('season'))) {
      await ctx.state.set('season', monthSeason(ctx.clock.now()));
    }
    try {
      await ctx.command.register({
        name: 'season',
        description: '切换四季主题，或查看、修改点击手势',
        argumentHint: '[春|夏|秋|冬 | bind 双击=clear]',
      });
    } catch (error) {
      console.warn(String(error));
    }
    ctx.clock.every(POLL_MS, async () => {
      try {
        const { context } = await ctx.session.usage();
        const tokens = context.tokens;
        if (typeof tokens !== 'number' || tokens <= 0) return;
        const previous = ctx.state.get('lastTokens');
        const verdict = verdictOf(previous, tokens);
        if (verdict === 'baseline') {
          await ctx.state.set('lastTokens', tokens);
        } else if (verdict === 'drop') {
          await ctx.state.set('request', ctx.clock.now());
          await ctx.state.set('lastTokens', tokens);
          ctx.ui.invalidate();
        }
      } catch (error) {
        console.warn(String(error));
      }
    });
  });

  on('session.measure', async (ctx, e) => {
    const tokens = e.context.tokens;
    if (e.changed.includes('context') && typeof tokens === 'number' && tokens > 0) {
      const previous = ctx.state.get('lastTokens');
      const verdict = verdictOf(previous, tokens);
      if (verdict === 'drop') {
        await ctx.state.set('request', ctx.clock.now());
        await ctx.state.set('lastTokens', tokens);
      } else if (verdict === 'baseline' || tokens !== previous) {
        await ctx.state.set('lastTokens', tokens);
      }
    }
    ctx.ui.invalidate();
  });

  on('ui.render', { site: 'above-prompt', frameless: true, overlay: true }, async (ctx) => {
    const { context } = await ctx.session.usage();
    if (context.percent === undefined) return undefined;
    // Prefer the unrounded token ratio when the host reports tokens; otherwise use the rounded %.
    const exact =
      typeof context.tokens === 'number' && context.window > 0
        ? (context.tokens / context.window) * 100
        : context.percent;
    const level = Math.round(Math.max(0, Math.min(100, exact)) * 10) / 10;
    // `request` is the dispatch timestamp for a real compaction. The Island adopts it on mount; a
    // still-fresh request starts right away, while a stale one never replays. Any later request
    // change launches the wipe even if this redraw is delayed.
    const request = ctx.state.get('request');
    const age = ctx.clock.now() - request;
    const fresh = request >= 0 && age >= 0 && age < 2000;
    const season = seasonFrom(ctx.state.get('season'), ctx.clock.now());
    const bindings = serializeBindings(parseBindings(ctx.state.get('bindings')));
    const scope = ctx.session.id;

    return Box({
      width: '100%',
      position: 'relative',
      children: [
        Svg({ key: 'sky', source: skyFor(season), width: '100%', height: SKY, alt: '' }),
        Box({
          position: 'absolute',
          bottom: 0,
          left: 0,
          width: '100%',
          height: SKY,
          children: Island({
            key: 'art',
            module: './drift.tsx',
            width: '100%',
            height: '100%',
            props: { art: true, scope, season },
          }),
        }),
        Box({
          position: 'absolute',
          bottom: 0,
          left: 0,
          width: '100%',
          height: 0,
          children: Island({
            key: 'drift',
            module: './drift.tsx',
            width: '100%',
            height: 0,
            props: { scope, season, level, request, fresh, bindings },
          }),
        }),
      ],
    });
  });

  // The built-in 雪落时分 plugin already owns an above-prompt snow row, and the earlier 雪国列车
  // prototype (snow-train) draws a similar band. While this plugin draws its own row, tuck those
  // rows away so two banks never stack; they come right back if this plugin hides or is withdrawn.
  on('ui.render', { site: 'above-prompt-list' }, (ctx, e, next) => {
    if (!e.props.rows.some((row) => row.plugin === ctx.plugin.id)) return next();
    return next({
      ...e,
      props: {
        ...e.props,
        rows: e.props.rows.filter((row) => row.plugin !== 'snowfall' && row.plugin !== 'snow-train'),
      },
    });
  });

  on('ui.message', { element: 'drift' }, async (ctx, e) => {
    const data = e.data;
    if (typeof data === 'object' && data !== null && !Array.isArray(data) && data.action === 'next-season') {
      const season = nextSeason(seasonFrom(ctx.state.get('season'), ctx.clock.now()));
      await ctx.state.set('season', season);
      await ctx.ui.toast(`已切换到${SEASON_FULL[season]}`);
      ctx.ui.invalidate();
    }
    return undefined;
  });

  on('command.run', { command: 'season' }, async (ctx, e) => {
    const raw = e.args.trim();
    if (!raw) {
      const season = seasonFrom(ctx.state.get('season'), ctx.clock.now());
      return {
        text: `当前：${SEASON_FULL[season]} · ${labelBindings(parseBindings(ctx.state.get('bindings')))}。用法：/season 春|夏|秋|冬；/season bind 双击=clear`,
      };
    }
    const picked = parseSeason(raw);
    if (picked) {
      await ctx.state.set('season', picked);
      ctx.ui.invalidate();
      return { text: `已切换到${SEASON_FULL[picked]}` };
    }
    const lower = raw.toLowerCase();
    if (lower === 'reset' || raw === '默认') {
      await ctx.state.set('bindings', serializeBindings(DEFAULT_BINDINGS));
      ctx.ui.invalidate();
      return { text: `手势已恢复默认：${labelBindings(DEFAULT_BINDINGS)}` };
    }
    if (/^bind\b/i.test(raw) || /[=:：]/.test(raw)) {
      const update = parseBindingUpdate(raw, parseBindings(ctx.state.get('bindings')));
      if (update.error || !update.bindings) return { text: `未修改：${update.error ?? '参数无效'}` };
      await ctx.state.set('bindings', serializeBindings(update.bindings));
      ctx.ui.invalidate();
      return { text: `手势已更新：${labelBindings(update.bindings)}` };
    }
    return { text: `没看懂「${raw}」。用法：/season 春|夏|秋|冬，或 /season bind 双击=clear` };
  });
};
