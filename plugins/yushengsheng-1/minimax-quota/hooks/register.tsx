import type { Register, RenderTree, ToneToken } from '@minimax/mcode-plugin-extension';
import { Box, Button, Progress, Spinner, Tag, Text } from '@minimax/mcode-plugin-extension/ui';

import { EMPTY_MODEL, state } from './state';
import type { QuotaModel, QuotaSnapshot, QuotaState, QuotaWindow } from './state';

export { state };

const AUTO_REFRESH_MS = 5 * 60 * 1000;
const MIN_GAP_MS = 45 * 1000;
const TICK_MS = 60 * 1000;
const ERROR_TEXT_LIMIT = 80;

type LoadResult =
  | { ok: true; status: 'ready' | 'empty'; snapshot: QuotaSnapshot }
  | { ok: false; error: string };

const pad = (value: number): string => (value < 10 ? '0' + value : String(value));

function formatTime(ts: number): string {
  if (!ts) return '—';
  const date = new Date(ts);
  return (
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    ' ' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
}

function countdown(endTime: number, now: number): string {
  if (!endTime) return '重置时间未知';
  const ms = endTime - now;
  if (ms <= 0) return '窗口已重置';
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return '约 ' + minutes + ' 分钟后重置';
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) {
    return '约 ' + hours + ' 小时' + (restMinutes > 0 ? ' ' + restMinutes + ' 分' : '') + '后重置';
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return '约 ' + days + ' 天' + (restHours > 0 ? ' ' + restHours + ' 小时' : '') + '后重置';
}

function windowTag(prefix: string, window: QuotaWindow): { label: string; tone?: ToneToken } {
  if (window.status === 3) return { label: prefix + ' 无限制' };
  if (window.status === 2) return { label: prefix + ' 已用尽', tone: 'danger' };
  if (window.remainingPercent < 0) return { label: prefix + ' 未知' };
  const percent = Math.max(0, Math.min(100, Math.round(window.remainingPercent)));
  const tone: ToneToken = percent >= 30 ? 'success' : percent >= 10 ? 'warning' : 'danger';
  return { label: prefix + ' 剩 ' + percent + '%', tone };
}

function mainWindow(models: QuotaModel[]): QuotaModel {
  return models.find((item) => item.model === 'general') ?? models[0] ?? EMPTY_MODEL;
}

function hasData(quota: QuotaState): boolean {
  return quota.snapshot.fetchedAt > 0 && quota.status !== 'idle';
}

function shortError(quota: QuotaState): string {
  const text = quota.error || '额度查询失败';
  return text.length > ERROR_TEXT_LIMIT ? text.slice(0, ERROR_TEXT_LIMIT) + '…' : text;
}

function summaryText(quota: QuotaState, now: number): string {
  if (!hasData(quota)) return quota.status === 'error' ? shortError(quota) : '还没有额度数据';
  const main = mainWindow(quota.snapshot.windows);
  const five = windowTag('5h', main.interval);
  const week = windowTag('周', main.weekly);
  const reset = main.interval.status === 3 ? '不设限额' : countdown(main.interval.endTime, now);
  return five.label + '（' + reset + '）；' + week.label;
}

function answerText(content: readonly { type: string; [field: string]: unknown }[]): string {
  return content
    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text.trim() : ''))
    .filter(Boolean)
    .join('\n');
}

// Reads the JSON the bundled `quota` server answers with. No `ctx` here: the host asks every
// `ctx` call to be written in full inside its own hook or callback.
function parseAnswer(text: string, isError: boolean, now: number): LoadResult {
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = null;
  }
  const windows =
    parsed && Array.isArray(parsed.windows) ? (parsed.windows as QuotaModel[]) : null;
  if (isError || !parsed || parsed.ok !== true || !windows) {
    const reason = parsed && typeof parsed.error === 'string' ? parsed.error : text;
    return { ok: false, error: reason || '额度查询失败' };
  }
  return {
    ok: true,
    status: windows.length > 0 ? 'ready' : 'empty',
    snapshot: {
      fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : now,
      source: typeof parsed.source === 'string' ? parsed.source : '',
      keySource: typeof parsed.keySource === 'string' ? parsed.keySource : '',
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      windows: windows.length > 0 ? windows : [EMPTY_MODEL],
    },
  };
}

export const register: Register = (on) => {
  // Seed the band as soon as the plugin is active, keep the countdown fresh every minute and
  // refresh the upstream every five minutes.
  on('session.start', async (ctx) => {
    const current = ctx.state.get('quota') as QuotaState;
    // State survives a reload, an in-flight query does not.
    if (current.status === 'loading') {
      await ctx.state.set('quota', { ...current, status: 'idle' });
    }

    const runLoad = async (force: boolean) => {
      const before = ctx.state.get('quota') as QuotaState;
      if (before.status === 'loading') return;
      if (
        !force &&
        before.snapshot.fetchedAt > 0 &&
        ctx.clock.now() - before.snapshot.fetchedAt < MIN_GAP_MS
      ) {
        return;
      }
      await ctx.state.set('quota', { ...before, status: 'loading', error: '' });
      try {
        const result = await ctx.mcp.call('quota', 'get_quota', { force });
        const parsed = parseAnswer(
          answerText(result.content),
          result.isError === true,
          ctx.clock.now(),
        );
        if (!parsed.ok) throw new Error(parsed.error);
        await ctx.state.set('quota', {
          status: parsed.status,
          error: '',
          snapshot: parsed.snapshot,
        });
      } catch (error) {
        await ctx.state.set('quota', {
          status: 'error',
          error: (error instanceof Error ? error.message : String(error)) || '额度查询失败',
          snapshot: before.snapshot,
        });
      }
    };

    await runLoad(true);
    ctx.clock.every(TICK_MS, () => {
      ctx.ui.invalidate();
    });
    ctx.clock.every(AUTO_REFRESH_MS, () => runLoad(false));
    try {
      await ctx.command.register({
        name: 'quota',
        description: '查看 MiniMax 的 5 小时额度与周额度',
      });
    } catch {
      // A built-in or another plugin already holds the name.
    }
  });

  // Usage grows during a turn, so refresh after it; `MIN_GAP_MS` keeps it to one query per window.
  on('turn.complete', async (ctx) => {
    const before = ctx.state.get('quota') as QuotaState;
    if (before.status === 'loading') return;
    if (
      before.snapshot.fetchedAt > 0 &&
      ctx.clock.now() - before.snapshot.fetchedAt < MIN_GAP_MS
    ) {
      return;
    }
    await ctx.state.set('quota', { ...before, status: 'loading', error: '' });
    try {
      const result = await ctx.mcp.call('quota', 'get_quota', { force: false });
      const parsed = parseAnswer(answerText(result.content), result.isError === true, ctx.clock.now());
      if (!parsed.ok) throw new Error(parsed.error);
      await ctx.state.set('quota', { status: parsed.status, error: '', snapshot: parsed.snapshot });
    } catch (error) {
      await ctx.state.set('quota', {
        status: 'error',
        error: (error instanceof Error ? error.message : String(error)) || '额度查询失败',
        snapshot: before.snapshot,
      });
    }
  });

  on('command.run', { command: 'quota' }, async (ctx) => {
    const before = ctx.state.get('quota') as QuotaState;
    await ctx.state.set('quota', { ...before, status: 'loading', error: '' });
    try {
      const result = await ctx.mcp.call('quota', 'get_quota', { force: true });
      const parsed = parseAnswer(answerText(result.content), result.isError === true, ctx.clock.now());
      if (!parsed.ok) throw new Error(parsed.error);
      await ctx.state.set('quota', { status: parsed.status, error: '', snapshot: parsed.snapshot });
    } catch (error) {
      await ctx.state.set('quota', {
        status: 'error',
        error: (error instanceof Error ? error.message : String(error)) || '额度查询失败',
        snapshot: before.snapshot,
      });
    }
    return { text: 'MiniMax 用量：' + summaryText(ctx.state.get('quota') as QuotaState, ctx.clock.now()) };
  });

  on('ui.render', { site: 'above-prompt' }, (ctx) => {
    const quota = ctx.state.get('quota') as QuotaState;
    const now = ctx.clock.now();

    const refresh = Button({
      key: 'quota-refresh',
      label: '刷新',
      icon: 'refresh',
      variant: 'plain',
      onPress: async () => {
        const before = ctx.state.get('quota') as QuotaState;
        if (before.status === 'loading') return;
        await ctx.state.set('quota', { ...before, status: 'loading', error: '' });
        try {
          const result = await ctx.mcp.call('quota', 'get_quota', { force: true });
          const parsed = parseAnswer(
            answerText(result.content),
            result.isError === true,
            ctx.clock.now(),
          );
          if (!parsed.ok) throw new Error(parsed.error);
          await ctx.state.set('quota', {
            status: parsed.status,
            error: '',
            snapshot: parsed.snapshot,
          });
        } catch (error) {
          await ctx.state.set('quota', {
            status: 'error',
            error: (error instanceof Error ? error.message : String(error)) || '额度查询失败',
            snapshot: before.snapshot,
          });
        }
      },
    });

    const details = Button({
      key: 'quota-details',
      label: '详情',
      icon: 'info',
      variant: 'plain',
      onPress: () => ctx.ui.open({ id: 'quota', title: 'MiniMax 用量', focus: true }),
    });

    if (quota.status === 'loading' && !hasData(quota)) {
      return Box({
        direction: 'row',
        gap: '2',
        align: 'center',
        children: [Spinner({ label: 'MiniMax 用量查询中…' }), details],
      });
    }

    if (!hasData(quota)) {
      return Box({
        direction: 'row',
        wrap: true,
        gap: '2',
        align: 'center',
        children: [
          Text({ size: 'sm', weight: 'medium', children: 'MiniMax 用量' }),
          quota.status === 'error' ? Tag({ label: '查询失败', tone: 'danger' }) : undefined,
          Text({
            size: 'sm',
            tone: 'secondary',
            children: quota.status === 'error' ? shortError(quota) : '还没有额度数据',
          }),
          details,
          refresh,
        ],
      });
    }

    const main = mainWindow(quota.snapshot.windows);
    const five = windowTag('5h', main.interval);
    const week = windowTag('周', main.weekly);
    const reset =
      main.interval.status === 3 ? '5 小时窗口不设限额' : countdown(main.interval.endTime, now);

    return Box({
      direction: 'row',
      wrap: true,
      gap: '2',
      align: 'center',
      children: [
        Text({ size: 'sm', weight: 'medium', children: 'MiniMax' }),
        Tag({ label: five.label, tone: five.tone }),
        Tag({ label: week.label, tone: week.tone }),
        Text({ size: 'sm', tone: 'secondary', children: reset }),
        quota.status === 'loading' ? Tag({ label: '刷新中', tone: 'accent' }) : undefined,
        quota.status === 'error' ? Tag({ label: '更新失败', tone: 'danger' }) : undefined,
        details,
        refresh,
      ],
    });
  });

  on('ui.render', { site: 'pane', id: 'quota' }, async (ctx, e, next) => {
    const quota = ctx.state.get('quota') as QuotaState;
    const now = ctx.clock.now();
    const snapshot = quota.snapshot;
    const data = hasData(quota);

    const runLoad = async () => {
      const before = ctx.state.get('quota') as QuotaState;
      if (before.status === 'loading') return;
      await ctx.state.set('quota', { ...before, status: 'loading', error: '' });
      try {
        const result = await ctx.mcp.call('quota', 'get_quota', { force: true });
        const parsed = parseAnswer(
          answerText(result.content),
          result.isError === true,
          ctx.clock.now(),
        );
        if (!parsed.ok) throw new Error(parsed.error);
        await ctx.state.set('quota', {
          status: parsed.status,
          error: '',
          snapshot: parsed.snapshot,
        });
      } catch (error) {
        await ctx.state.set('quota', {
          status: 'error',
          error: (error instanceof Error ? error.message : String(error)) || '额度查询失败',
          snapshot: before.snapshot,
        });
      }
    };

    const group = (title: string, children: RenderTree) =>
      Box({
        direction: 'column',
        border: true,
        radius: 'md',
        padding: '4',
        gap: '3',
        children: [Text({ size: 'sm', weight: 'medium', children: title }), children],
      });

    const windowGroup = (title: string, window: QuotaWindow) => {
      const children: RenderTree[] = [];
      if (window.status === 3) {
        children.push(Tag({ label: '无限制' }));
        children.push(Text({ size: 'sm', tone: 'secondary', children: '这个窗口不设限额。' }));
      } else if (window.remainingPercent < 0) {
        children.push(Tag({ label: '未知' }));
        children.push(
          Text({ size: 'sm', tone: 'secondary', children: '接口没有返回剩余百分比。' }),
        );
      } else {
        const percent = Math.max(0, Math.min(100, Math.round(window.remainingPercent)));
        children.push(
          Progress({ label: '剩余额度', value: percent, max: 100, valueText: percent + '%' }),
        );
        if (window.status === 2) children.push(Tag({ label: '已用尽', tone: 'danger' }));
      }
      if (window.status !== 3) {
        children.push(
          Text({
            size: 'sm',
            tone: 'secondary',
            children:
              '重置：' + formatTime(window.endTime) + '（' + countdown(window.endTime, now) + '）',
          }),
        );
      }
      if (window.totalCount > 0) {
        children.push(
          Text({
            size: 'xs',
            tone: 'tertiary',
            children: '接口计数：总量 ' + window.totalCount + '，计数 ' + window.usageCount,
          }),
        );
      }
      return group(title, children);
    };

    let body: RenderTree;
    if (quota.status === 'loading' && !data) {
      body = Spinner({ label: '正在查询额度…' });
    } else if (quota.status === 'error' && !data) {
      body = [
        Tag({ label: '查询失败', tone: 'danger' }),
        Text({ size: 'base', children: quota.error || '额度查询失败' }),
        Button({ key: 'quota-retry', label: '重试', icon: 'refresh', onPress: runLoad }),
      ];
    } else if (!data || quota.status === 'empty') {
      body = [
        Text({ size: 'base', tone: 'secondary', children: '接口没有返回额度窗口。' }),
        Button({ key: 'quota-retry-empty', label: '重新查询', icon: 'refresh', onPress: runLoad }),
      ];
    } else {
      const main = mainWindow(snapshot.windows);
      const others = snapshot.windows.filter((item) => item.model !== main.model);
      const rows = others.map((item) => {
        const five = windowTag('5h', item.interval);
        const week = windowTag('周', item.weekly);
        return Box({
          key: 'model-' + item.model,
          direction: 'row',
          align: 'center',
          justify: 'between',
          padding: '2',
          radius: 'sm',
          hover: { background: 'secondary' },
          children: [
            Text({ size: 'sm', children: item.model }),
            Box({
              direction: 'row',
              gap: '2',
              align: 'center',
              children: [
                Tag({ label: five.label, tone: five.tone }),
                Tag({ label: week.label, tone: week.tone }),
              ],
            }),
          ],
        });
      });

      const meta: RenderTree[] = [];
      if (quota.status === 'error') {
        meta.push(Tag({ label: '最近一次刷新失败', tone: 'warning' }));
        meta.push(Text({ size: 'sm', children: shortError(quota) }));
      }
      meta.push(
        Text({
          size: 'sm',
          tone: 'secondary',
          children: '更新时间：' + formatTime(snapshot.fetchedAt),
        }),
      );
      meta.push(
        Text({ size: 'xs', tone: 'tertiary', children: '数据来源：' + (snapshot.source || '未知') }),
      );
      meta.push(
        Text({
          size: 'xs',
          tone: 'tertiary',
          children: '密钥来源：' + (snapshot.keySource || '未知'),
        }),
      );

      body = [
        windowGroup('5 小时窗口（' + main.model + '）', main.interval),
        windowGroup('周额度（' + main.model + '）', main.weekly),
        others.length > 0 ? group('其他模型', rows) : undefined,
        group('数据', meta),
      ];
    }

    return Box({
      direction: 'column',
      gap: '4',
      children: [
        Text({ size: 'lg', weight: 'semibold', children: 'MiniMax 用量' }),
        Text({
          size: 'sm',
          tone: 'secondary',
          children: '5 小时窗口与周额度的剩余百分比和重置时间，来自 MiniMax 官方额度接口。',
        }),
        body,
        Box({
          direction: 'row',
          wrap: true,
          gap: '2',
          children: [
            Button({ key: 'quota-pane-refresh', label: '刷新', icon: 'refresh', onPress: runLoad }),
            Button({
              key: 'quota-pane-close',
              label: '关闭面板',
              icon: 'close',
              variant: 'plain',
              onPress: () => ctx.ui.close('quota'),
            }),
          ],
        }),
        await next(),
      ],
    });
  });
};
