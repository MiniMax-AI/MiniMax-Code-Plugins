import type { ExtensionContext, Json, McpResult, Register, RenderTree } from '@minimax/mcode-plugin-extension';
import { Box, Button, Link, Progress, Spinner, Tag, Text } from '@minimax/mcode-plugin-extension/ui';

export { state } from './state';

// 套餐用量：输入框上方两行状态栏（每家一行，点“详情”打开侧边面板）。
// 数据由本包内置的本地 MCP 服务（usage-server.mjs）读取本机凭据后查询官方接口。

const POLL_MS = 60 * 1000;
const MIN_GAP_MS = 15 * 1000;
const WARN_PERCENT = 80;
const DANGER_PERCENT = 100;

type WindowSnap = {
  key: string;
  label: string;
  short: string;
  percent: number;
  resetAt?: number | null;
  resetText?: string | null;
  status?: string;
  detail?: string;
};

type ProviderSnap = {
  status: 'ok' | 'unconfigured' | 'error';
  source?: string;
  plan?: string;
  windows?: WindowSnap[];
  message?: string;
  error?: string;
  configPath?: string;
};

type UsageSnapshot = {
  fetchedAt: number;
  providers: {
    opencodeGo?: ProviderSnap;
    zhipu?: ProviderSnap;
  };
};

// Passing these callbacks (built inside a hook) keeps ctx calls in full form for the validator.
type RefreshIo = {
  isLoading: () => boolean;
  now: () => number;
  lastAttemptAt: () => number;
  markAttempt: (value: number) => Promise<void>;
  setLoading: (value: boolean) => Promise<void>;
  callUsage: () => Promise<McpResult>;
  setSnapshot: (value: UsageSnapshot) => Promise<void>;
  setLastError: (value: string | null) => Promise<void>;
};

function errorText(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

function formatPercent(percent: number): string {
  const rounded = Math.round(percent * 10) / 10;
  return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + '%';
}

function stateTag(percent: number): { label: string; tone: 'warning' | 'danger' } | null {
  if (percent >= DANGER_PERCENT) return { label: '已用尽', tone: 'danger' };
  if (percent >= WARN_PERCENT) return { label: '偏高', tone: 'warning' };
  return null;
}

function highestPercent(provider: ProviderSnap | undefined): number | null {
  if (!provider || provider.status !== 'ok' || !Array.isArray(provider.windows)) return null;
  let highest: number | null = null;
  for (const item of provider.windows) {
    if (typeof item.percent === 'number' && Number.isFinite(item.percent)) {
      highest = highest === null ? item.percent : Math.max(highest, item.percent);
    }
  }
  return highest;
}

function summaryText(provider: ProviderSnap): string {
  const windows = Array.isArray(provider.windows) ? provider.windows : [];
  const parts: string[] = [];
  for (const item of windows) {
    if (typeof item.percent === 'number' && Number.isFinite(item.percent)) {
      parts.push((item.short || item.label) + ' ' + formatPercent(item.percent));
    }
  }
  return parts.length > 0 ? parts.join(' · ') : '暂无窗口数据';
}

async function refreshUsage(io: RefreshIo, force: boolean): Promise<void> {
  if (io.isLoading()) return;
  const now = io.now();
  if (!force && now - io.lastAttemptAt() < MIN_GAP_MS) return;
  await io.markAttempt(now);
  await io.setLoading(true);
  try {
    const result = await io.callUsage();
    const text = result.content
      .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text.trim() : ''))
      .filter(Boolean)
      .join('\n');
    if (result.isError) throw new Error(text || '用量服务返回错误');
    if (!text) throw new Error('用量服务没有返回数据');
    const payload = JSON.parse(text) as UsageSnapshot;
    if (!payload || typeof payload !== 'object' || !payload.providers) {
      throw new Error('用量服务返回的数据格式无法识别');
    }
    await io.setSnapshot(payload);
    await io.setLastError(null);
  } catch (error) {
    await io.setLastError(errorText(error) || '用量刷新失败');
  } finally {
    await io.setLoading(false);
  }
}

function renderProviderRow(
  key: 'opencodeGo' | 'zhipu',
  name: string,
  snapshot: UsageSnapshot | null,
  loading: boolean,
  lastError: string | null,
  onDetails: (() => Promise<void>) | null,
): RenderTree {
  const provider = snapshot && snapshot.providers ? snapshot.providers[key] : undefined;
  const children: RenderTree[] = [Text({ key: 'name', size: 'sm', weight: 'medium', children: name })];
  if (provider && provider.status === 'ok') {
    children.push(Text({ key: 'stats', size: 'sm', tone: 'secondary', children: summaryText(provider) }));
    const high = highestPercent(provider);
    const tag = high === null ? null : stateTag(high);
    if (tag) children.push(Tag({ key: 'state', label: tag.label, tone: tag.tone }));
  } else if (provider && provider.status === 'unconfigured') {
    children.push(Tag({ key: 'state', label: '未配置', tone: 'warning' }));
  } else if (provider && provider.status === 'error') {
    children.push(Tag({ key: 'state', label: '查询失败', tone: 'danger' }));
  } else if (lastError) {
    children.push(Tag({ key: 'state', label: '刷新失败', tone: 'warning' }));
  } else {
    children.push(Text({ key: 'pending', size: 'sm', tone: 'secondary', children: loading ? '查询中…' : '尚未查询' }));
  }
  if (onDetails) {
    children.push(
      Button({
        key: 'open-details',
        label: '详情',
        size: 'sm',
        icon: 'list',
        onPress: onDetails,
      }),
    );
  }
  return Box({ key, direction: 'row', wrap: true, gap: '2', align: 'center', children });
}

function pad2(value: number): string {
  return value < 10 ? '0' + value : String(value);
}

function freshnessText(snapshot: UsageSnapshot | null, loading: boolean): string {
  if (!snapshot || typeof snapshot.fetchedAt !== 'number') {
    return loading ? '正在查询套餐用量…' : '尚未查询；每 1 分钟自动刷新。';
  }
  const date = new Date(snapshot.fetchedAt);
  const time = pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds());
  const suffix = loading ? ' · 正在刷新…' : ' · 每 1 分钟自动刷新';
  return '最近更新 ' + time + suffix;
}

function renderProviderCard(
  key: string,
  title: string,
  provider: ProviderSnap | undefined,
  loading: boolean,
  lastError: string | null,
): RenderTree {
  const head: RenderTree[] = [Text({ key: 'title', size: 'sm', weight: 'medium', children: title })];
  if (provider && provider.status === 'ok' && provider.plan) {
    head.push(Tag({ key: 'plan', label: provider.plan }));
  }
  const children: RenderTree[] = [
    Box({ key: 'head', direction: 'row', align: 'center', justify: 'between', gap: '2', children: head }),
  ];

  if (!provider) {
    if (loading) {
      children.push(Spinner({ key: 'loading', label: '正在查询用量…' }));
    } else if (lastError) {
      children.push(Tag({ key: 'failed', label: '查询失败', tone: 'danger' }));
      children.push(Text({ key: 'reason', size: 'sm', tone: 'secondary', maxLines: 4, children: lastError }));
    } else {
      children.push(Text({ key: 'empty', size: 'sm', tone: 'secondary', children: '尚未获取用量数据。' }));
    }
  } else if (provider.status === 'unconfigured') {
    children.push(Tag({ key: 'setup', label: '未配置凭据', tone: 'warning' }));
    children.push(Text({ key: 'hint', size: 'sm', tone: 'secondary', children: provider.message || '未找到可用的凭据。' }));
    if (provider.configPath) {
      children.push(Text({ key: 'path', size: 'xs', tone: 'tertiary', mono: true, children: '配置文件：' + provider.configPath }));
    }
  } else if (provider.status === 'error') {
    children.push(Tag({ key: 'failed', label: '查询失败', tone: 'danger' }));
    children.push(Text({ key: 'reason', size: 'sm', tone: 'secondary', maxLines: 4, children: provider.error || '未知错误' }));
  } else {
    const windows = Array.isArray(provider.windows) ? provider.windows : [];
    if (windows.length === 0) {
      children.push(Text({ key: 'empty', size: 'sm', tone: 'secondary', children: '接口没有返回可识别的用量窗口。' }));
    }
    for (const item of windows) {
      const tag = stateTag(item.percent);
      const meta: RenderTree[] = [];
      if (tag) meta.push(Tag({ key: 'state', label: tag.label, tone: tag.tone }));
      if (item.detail) meta.push(Text({ key: 'detail', size: 'xs', tone: 'secondary', children: item.detail }));
      if (item.resetText) meta.push(Text({ key: 'reset', size: 'xs', tone: 'secondary', children: '重置：' + item.resetText }));
      const windowChildren: RenderTree[] = [
        Progress({
          key: 'bar',
          label: item.label,
          value: Math.min(100, Math.max(0, item.percent)),
          max: 100,
          valueText: formatPercent(item.percent),
        }),
      ];
      if (meta.length > 0) {
        windowChildren.push(Box({ key: 'meta', direction: 'row', align: 'center', gap: '2', wrap: true, children: meta }));
      }
      children.push(Box({ key: 'window-' + item.key, direction: 'column', gap: '1', children: windowChildren }));
    }
  }
  return Box({ key, direction: 'column', border: true, radius: 'md', padding: '4', gap: '3', children });
}

function renderAboutCard(): RenderTree {
  return Box({
    key: 'about',
    direction: 'column',
    border: true,
    radius: 'md',
    padding: '4',
    gap: '2',
    children: [
      Text({ key: 'title', size: 'sm', weight: 'medium', children: '说明' }),
      Text({
        key: 'desc',
        size: 'sm',
        tone: 'secondary',
        children: '用量来自 OpenCode 与智谱的官方用量接口；凭据只在本机读取，不会经过对话，也不保存在扩展状态中。',
      }),
      Box({
        key: 'links',
        direction: 'row',
        gap: '3',
        wrap: true,
        children: [
          Link({ key: 'opencode', href: 'https://opencode.ai/console/go', label: 'OpenCode Go 控制台', size: 'sm' }),
          Link({ key: 'zhipu', href: 'https://open.bigmodel.cn/', label: '智谱开放平台', size: 'sm' }),
        ],
      }),
    ],
  });
}

export const register: Register = (on) => {
  on('session.start', async (ctx) => {
    const io: RefreshIo = {
      isLoading: () => ctx.state.get('loading'),
      now: () => ctx.clock.now(),
      lastAttemptAt: () => ctx.state.get('lastAttemptAt'),
      markAttempt: async (value) => {
        await ctx.state.set('lastAttemptAt', value);
      },
      setLoading: async (value) => {
        await ctx.state.set('loading', value);
      },
      callUsage: () => ctx.mcp.call('plan-usage', 'get_usage', {}),
      setSnapshot: async (value) => {
        await ctx.state.set('snapshot', value as unknown as Json);
      },
      setLastError: async (value) => {
        await ctx.state.set('lastError', value);
      },
    };
    await refreshUsage(io, true);
    ctx.clock.every(POLL_MS, async () => {
      await refreshUsage(io, false);
    });
  });

  on('turn.complete', async (ctx) => {
    await refreshUsage(
      {
        isLoading: () => ctx.state.get('loading'),
        now: () => ctx.clock.now(),
        lastAttemptAt: () => ctx.state.get('lastAttemptAt'),
        markAttempt: async (value) => {
          await ctx.state.set('lastAttemptAt', value);
        },
        setLoading: async (value) => {
          await ctx.state.set('loading', value);
        },
        callUsage: () => ctx.mcp.call('plan-usage', 'get_usage', {}),
        setSnapshot: async (value) => {
          await ctx.state.set('snapshot', value as unknown as Json);
        },
        setLastError: async (value) => {
          await ctx.state.set('lastError', value);
        },
      },
      false,
    );
  });

  on('ui.render', { site: 'above-prompt' }, (ctx) => {
const snapshotValue = ctx.state.get('snapshot');
    const snapshot = snapshotValue && typeof snapshotValue === 'object' && !Array.isArray(snapshotValue)
      ? (snapshotValue as unknown as UsageSnapshot)
      : null;
    const loading = ctx.state.get('loading');
    const lastError = ctx.state.get('lastError');
    const openDetails = async () => {
      await ctx.ui.open({ id: 'plan-usage', title: '套餐用量', focus: true });
    };
    return Box({
      direction: 'column',
      gap: '1',
      children: [
        renderProviderRow('opencodeGo', 'OpenCode Go', snapshot, loading, lastError, openDetails),
        renderProviderRow('zhipu', '智谱 Coding', snapshot, loading, lastError, null),
      ],
    });
  });

  on('ui.render', { site: 'pane', id: 'plan-usage' }, async (ctx, e, next) => {
const snapshotValue = ctx.state.get('snapshot');
    const snapshot = snapshotValue && typeof snapshotValue === 'object' && !Array.isArray(snapshotValue)
      ? (snapshotValue as unknown as UsageSnapshot)
      : null;
    const loading = ctx.state.get('loading');
    const lastError = ctx.state.get('lastError');
    const providers = snapshot ? snapshot.providers : undefined;
    const refresh = async () => {
      await refreshUsage(
        {
          isLoading: () => ctx.state.get('loading'),
          now: () => ctx.clock.now(),
          lastAttemptAt: () => ctx.state.get('lastAttemptAt'),
          markAttempt: async (value) => {
            await ctx.state.set('lastAttemptAt', value);
          },
          setLoading: async (value) => {
            await ctx.state.set('loading', value);
          },
          callUsage: () => ctx.mcp.call('plan-usage', 'get_usage', {}),
          setSnapshot: async (value) => {
            await ctx.state.set('snapshot', value as unknown as Json);
          },
          setLastError: async (value) => {
            await ctx.state.set('lastError', value);
          },
        },
        true,
      );
    };
    const content: RenderTree[] = [
      Text({ key: 'title', size: 'lg', weight: 'semibold', children: '套餐用量' }),
      Text({ key: 'freshness', size: 'sm', tone: 'secondary', children: freshnessText(snapshot, loading) }),
      Box({
        key: 'actions',
        direction: 'row',
        align: 'center',
        gap: '2',
        children: [
          Button({
            key: 'refresh',
            label: loading ? '刷新中…' : '刷新',
            size: 'sm',
            icon: 'refresh',
            disabled: loading,
            onPress: refresh,
          }),
          ...(lastError ? [Tag({ key: 'refresh-failed', label: '刷新失败', tone: 'warning' })] : []),
        ],
      }),
    ];
    if (lastError) {
      content.push(Text({ key: 'last-error', size: 'sm', tone: 'secondary', maxLines: 3, children: lastError }));
    }
    content.push(renderProviderCard('card-opencode', 'OpenCode Go', providers ? providers.opencodeGo : undefined, loading, lastError));
    content.push(renderProviderCard('card-zhipu', '智谱 Coding Plan', providers ? providers.zhipu : undefined, loading, lastError));
    content.push(renderAboutCard());
    content.push(await next());
    return Box({ direction: 'column', gap: '4', children: content });
  });
};
