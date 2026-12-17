import type { ExtensionContext, Json, McpResult, Register, RenderTree } from '@minimax/mcode-plugin-extension';
import { Box, Button, Link, Progress, Spinner, Tag, Text } from '@minimax/mcode-plugin-extension/ui';

export { state } from './state';

// 套餐用量：输入框上方两行状态栏（每家一行，点“详情”打开侧边面板）。
// 数据由本包内置的本地 MCP 服务（usage-server.mjs）读取本机凭据后查询官方接口。
// 界面语言：MCP 服务自动读取 MiniMax Code 的语言设置并在 payload.lang 中返回（zh / en），
// 状态栏、面板与提示文案据此切换；不在界面中提供手动切换。

const POLL_MS = 60 * 1000;
const MIN_GAP_MS = 15 * 1000;
const WARN_PERCENT = 80;
const DANGER_PERCENT = 100;

type Lang = 'zh' | 'en';

const STRINGS = {
  zh: {
    bandOpenCode: 'OpenCode Go',
    bandZhipu: '智谱 Coding',
    paneTitle: '套餐用量',
    cardZhipu: '智谱 Coding Plan',
    details: '详情',
    tagHigh: '偏高',
    tagExhausted: '已用尽',
    unconfiguredShort: '未配置',
    queryFailed: '查询失败',
    refreshFailed: '刷新失败',
    staleTag: '数据过期',
    staleReason: '刷新失败：',
    queryingShort: '查询中…',
    notQueried: '尚未查询',
    noWindowData: '暂无窗口数据',
    refresh: '刷新',
    refreshing: '刷新中…',
    notQueriedLong: '尚未查询；每 1 分钟自动刷新。',
    queryingLong: '正在查询套餐用量…',
    updated: '最近更新 ',
    refreshingSuffix: ' · 正在刷新…',
    autoRefreshSuffix: ' · 每 1 分钟自动刷新',
    credMissing: '未配置凭据',
    noCredentials: '未找到可用的凭据。',
    configFile: '配置文件：',
    unknownError: '未知错误',
    noUsageYet: '尚未获取用量数据。',
    queryingUsage: '正在查询用量…',
    noRecognizableWindows: '接口没有返回可识别的用量窗口。',
    resetsPrefix: '重置：',
    aboutTitle: '说明',
    aboutBody: '用量来自所添加套餐服务方的官方用量接口；凭据只在本机读取，不会经过对话，也不保存在扩展状态中。',
    linkOpenCode: 'OpenCode Go 控制台',
    linkZhipu: '智谱开放平台',
    noProviders: '未在 MiniMax Code 中添加支持用量查询的自定义模型套餐（当前支持 OpenCode Go、智谱 Coding Plan）。',
  },
  en: {
    bandOpenCode: 'OpenCode Go',
    bandZhipu: 'Zhipu Coding',
    paneTitle: 'Plan Usage',
    cardZhipu: 'Zhipu Coding Plan',
    details: 'Details',
    tagHigh: 'High',
    tagExhausted: 'Exhausted',
    unconfiguredShort: 'Not configured',
    queryFailed: 'Query failed',
    refreshFailed: 'Refresh failed',
    staleTag: 'Stale',
    staleReason: 'Refresh failed: ',
    queryingShort: 'Querying…',
    notQueried: 'Not queried',
    noWindowData: 'No window data',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    notQueriedLong: 'Not queried yet; refreshes every minute.',
    queryingLong: 'Querying plan usage…',
    updated: 'Updated ',
    refreshingSuffix: ' · refreshing…',
    autoRefreshSuffix: ' · refreshes every minute',
    credMissing: 'Credentials not found',
    noCredentials: 'No usable credentials were found.',
    configFile: 'Config file: ',
    unknownError: 'Unknown error',
    noUsageYet: 'No usage data yet.',
    queryingUsage: 'Querying usage…',
    noRecognizableWindows: 'The API returned no recognizable usage windows.',
    resetsPrefix: 'Resets: ',
    aboutTitle: 'About',
    aboutBody: 'Usage comes from the official usage endpoints of the added plan providers. Credentials are read locally and never pass through the conversation or extension state.',
    linkOpenCode: 'OpenCode Go console',
    linkZhipu: 'Zhipu Open Platform',
    noProviders: 'No supported custom model plan is added in MiniMax Code (currently supported: OpenCode Go, Zhipu Coding Plan).',
  },
};

type Strings = Record<keyof typeof STRINGS.zh, string>;

function strings(lang: Lang): Strings {
  return STRINGS[lang];
}

function normalizeLang(value: unknown): Lang {
  return value === 'en' ? 'en' : 'zh';
}

type ProviderKey = 'opencodeGo' | 'zhipu';
const PROVIDER_ORDER: ProviderKey[] = ['opencodeGo', 'zhipu'];

function activeProviderKeys(snapshot: UsageSnapshot | null): ProviderKey[] {
  const providers = snapshot ? snapshot.providers : undefined;
  if (!providers) return [];
  return PROVIDER_ORDER.filter((key) => providers[key] !== undefined);
}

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
  stale?: boolean;
  staleError?: string;
};

type UsageSnapshot = {
  fetchedAt: number;
  lang?: string;
  providers: {
    opencodeGo?: ProviderSnap;
    zhipu?: ProviderSnap;
  };
};

type FailureState = {
  mcp: number;
  providers: Record<string, number>;
};

type RefreshIo = {
  isLoading: () => boolean;
  now: () => number;
  lastAttemptAt: () => number;
  markAttempt: (value: number) => Promise<void>;
  setLoading: (value: boolean) => Promise<void>;
  callUsage: () => Promise<McpResult>;
  getSnapshot: () => UsageSnapshot | null;
  getFailureState: () => FailureState;
  setFailureState: (value: FailureState) => Promise<void>;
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

function stateTag(percent: number, s: Strings): { label: string; tone: 'warning' | 'danger' } | null {
  if (percent >= DANGER_PERCENT) return { label: s.tagExhausted, tone: 'danger' };
  if (percent >= WARN_PERCENT) return { label: s.tagHigh, tone: 'warning' };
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

function summaryText(provider: ProviderSnap, s: Strings): string {
  const windows = Array.isArray(provider.windows) ? provider.windows : [];
  const parts: string[] = [];
  for (const item of windows) {
    if (typeof item.percent === 'number' && Number.isFinite(item.percent)) {
      parts.push((item.short || item.label) + ' ' + formatPercent(item.percent));
    }
  }
  return parts.length > 0 ? parts.join(' · ') : s.noWindowData;
}

function asSnapshot(value: unknown): UsageSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as unknown as UsageSnapshot;
}

function asFailureState(value: unknown): FailureState {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const raw = value as Record<string, unknown>;
    const mcp = typeof raw.mcp === 'number' && Number.isFinite(raw.mcp) ? raw.mcp : 0;
    const providers = raw.providers && typeof raw.providers === 'object' && !Array.isArray(raw.providers)
      ? (raw.providers as unknown as Record<string, number>)
      : {};
    return { mcp, providers };
  }
  return { mcp: 0, providers: {} };
}

function mergePayload(prev: UsageSnapshot | null, payload: UsageSnapshot, failures: FailureState): { snapshot: UsageSnapshot; failures: FailureState } {
  const prevProviders = prev && prev.providers ? prev.providers : {};
  const nextProviders: { opencodeGo?: ProviderSnap; zhipu?: ProviderSnap } = {};
  const nextStreaks: Record<string, number> = {};
  for (const key of PROVIDER_ORDER) {
    const incoming = payload.providers ? payload.providers[key] : undefined;
    if (!incoming) continue;
    if (incoming.status === 'error') {
      const previous = prevProviders[key];
      const count = (typeof failures.providers[key] === 'number' ? failures.providers[key] : 0) + 1;
      nextStreaks[key] = count;
      if (previous && previous.status === 'ok') {
        nextProviders[key] = count >= 2
          ? { ...previous, stale: true, staleError: incoming.error || incoming.message || '' }
          : previous;
      } else if (count >= 2) {
        nextProviders[key] = incoming;
      } else if (previous !== undefined) {
        nextProviders[key] = previous;
      }
    } else {
      nextProviders[key] = incoming;
    }
  }
  const incomingHasOk = PROVIDER_ORDER.some((key) => {
    const incoming = payload.providers ? payload.providers[key] : undefined;
    return Boolean(incoming && incoming.status === 'ok');
  });
  const fetchedAt = incomingHasOk || !prev || typeof prev.fetchedAt !== 'number'
    ? payload.fetchedAt
    : prev.fetchedAt;
  return {
    snapshot: { fetchedAt, lang: payload.lang, providers: nextProviders },
    failures: { mcp: 0, providers: nextStreaks },
  };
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
    if (result.isError) throw new Error(text || 'usage service error');
    if (!text) throw new Error('usage service returned no data');
    const payload = JSON.parse(text) as UsageSnapshot;
    if (!payload || typeof payload !== 'object' || !payload.providers) {
      throw new Error('usage service returned an unrecognized payload');
    }
    const merged = mergePayload(io.getSnapshot(), payload, io.getFailureState());
    await io.setSnapshot(merged.snapshot);
    await io.setFailureState(merged.failures);
    await io.setLastError(null);
  } catch (error) {
    const failures = io.getFailureState();
    const mcp = failures.mcp + 1;
    await io.setFailureState({ mcp, providers: failures.providers });
    if (mcp >= 2) {
      await io.setLastError(errorText(error) || 'usage refresh failed');
    }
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
  s: Strings,
): RenderTree {
  const provider = snapshot && snapshot.providers ? snapshot.providers[key] : undefined;
  const children: RenderTree[] = [Text({ key: 'name', size: 'sm', weight: 'medium', children: name })];
  if (provider && provider.status === 'ok') {
    children.push(Text({ key: 'stats', size: 'sm', tone: 'secondary', children: summaryText(provider, s) }));
    const high = highestPercent(provider);
    const tag = high === null ? null : stateTag(high, s);
    if (tag) children.push(Tag({ key: 'state', label: tag.label, tone: tag.tone }));
    if (provider.stale) children.push(Tag({ key: 'stale', label: s.staleTag, tone: 'warning' }));
  } else if (provider && provider.status === 'unconfigured') {
    children.push(Tag({ key: 'state', label: s.unconfiguredShort, tone: 'warning' }));
  } else if (provider && provider.status === 'error') {
    children.push(Tag({ key: 'state', label: s.queryFailed, tone: 'danger' }));
  } else if (lastError) {
    children.push(Tag({ key: 'state', label: s.refreshFailed, tone: 'warning' }));
  } else {
    children.push(Text({ key: 'pending', size: 'sm', tone: 'secondary', children: loading ? s.queryingShort : s.notQueried }));
  }
  if (onDetails) {
    children.push(
      Button({
        key: 'open-details',
        label: s.details,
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

function freshnessText(snapshot: UsageSnapshot | null, loading: boolean, s: Strings): string {
  if (!snapshot || typeof snapshot.fetchedAt !== 'number') {
    return loading ? s.queryingLong : s.notQueriedLong;
  }
  const date = new Date(snapshot.fetchedAt);
  const time = pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds());
  const suffix = loading ? s.refreshingSuffix : s.autoRefreshSuffix;
  return s.updated + time + suffix;
}

function renderProviderCard(
  key: string,
  title: string,
  provider: ProviderSnap | undefined,
  loading: boolean,
  lastError: string | null,
  s: Strings,
): RenderTree {
  const head: RenderTree[] = [Text({ key: 'title', size: 'sm', weight: 'medium', children: title })];
  if (provider && provider.status === 'ok' && provider.plan) {
    head.push(Tag({ key: 'plan', label: provider.plan }));
  }
  if (provider && provider.status === 'ok' && provider.stale) {
    head.push(Tag({ key: 'stale', label: s.staleTag, tone: 'warning' }));
  }
  const children: RenderTree[] = [
    Box({ key: 'head', direction: 'row', align: 'center', justify: 'between', gap: '2', children: head }),
  ];

  if (!provider) {
    if (loading) {
      children.push(Spinner({ key: 'loading', label: s.queryingUsage }));
    } else if (lastError) {
      children.push(Tag({ key: 'failed', label: s.queryFailed, tone: 'danger' }));
      children.push(Text({ key: 'reason', size: 'sm', tone: 'secondary', maxLines: 4, children: lastError }));
    } else {
      children.push(Text({ key: 'empty', size: 'sm', tone: 'secondary', children: s.noUsageYet }));
    }
  } else if (provider.status === 'unconfigured') {
    children.push(Tag({ key: 'setup', label: s.credMissing, tone: 'warning' }));
    children.push(Text({ key: 'hint', size: 'sm', tone: 'secondary', children: provider.message || s.noCredentials }));
    if (provider.configPath) {
      children.push(Text({ key: 'path', size: 'xs', tone: 'tertiary', mono: true, children: s.configFile + provider.configPath }));
    }
  } else if (provider.status === 'error') {
    children.push(Tag({ key: 'failed', label: s.queryFailed, tone: 'danger' }));
    children.push(Text({ key: 'reason', size: 'sm', tone: 'secondary', maxLines: 4, children: provider.error || s.unknownError }));
  } else {
    const windows = Array.isArray(provider.windows) ? provider.windows : [];
    if (windows.length === 0) {
      children.push(Text({ key: 'empty', size: 'sm', tone: 'secondary', children: s.noRecognizableWindows }));
    }
    for (const item of windows) {
      const tag = stateTag(item.percent, s);
      const meta: RenderTree[] = [];
      if (tag) meta.push(Tag({ key: 'state', label: tag.label, tone: tag.tone }));
      if (item.detail) meta.push(Text({ key: 'detail', size: 'xs', tone: 'secondary', children: item.detail }));
      if (item.resetText) meta.push(Text({ key: 'reset', size: 'xs', tone: 'secondary', children: s.resetsPrefix + item.resetText }));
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
    if (provider.stale) {
      children.push(Text({
        key: 'stale-reason',
        size: 'xs',
        tone: 'secondary',
        maxLines: 4,
        children: s.staleReason + (provider.staleError || s.unknownError),
      }));
    }
  }
  return Box({ key, direction: 'column', border: true, radius: 'md', padding: '4', gap: '3', children });
}

function renderAboutCard(s: Strings, keys: ProviderKey[]): RenderTree {
  const links: RenderTree[] = [];
  if (keys.includes('opencodeGo')) {
    links.push(Link({ key: 'opencode', href: 'https://opencode.ai/console/go', label: s.linkOpenCode, size: 'sm' }));
  }
  if (keys.includes('zhipu')) {
    links.push(Link({ key: 'zhipu', href: 'https://open.bigmodel.cn/', label: s.linkZhipu, size: 'sm' }));
  }
  const children: RenderTree[] = [
    Text({ key: 'title', size: 'sm', weight: 'medium', children: s.aboutTitle }),
    Text({ key: 'desc', size: 'sm', tone: 'secondary', children: s.aboutBody }),
  ];
  if (links.length > 0) {
    children.push(Box({
      key: 'links',
      direction: 'row',
      gap: '3',
      wrap: true,
      children: links,
    }));
  }
  return Box({
    key: 'about',
    direction: 'column',
    border: true,
    radius: 'md',
    padding: '4',
    gap: '2',
    children,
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
      callUsage: () => ctx.mcp.call('mcode-quota-bar', 'get_usage', {}),
      getSnapshot: () => asSnapshot(ctx.state.get('snapshot')),
      getFailureState: () => asFailureState(ctx.state.get('failureState')),
      setFailureState: async (value) => {
        await ctx.state.set('failureState', value as unknown as Json);
      },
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
        callUsage: () => ctx.mcp.call('mcode-quota-bar', 'get_usage', {}),
        getSnapshot: () => asSnapshot(ctx.state.get('snapshot')),
        getFailureState: () => asFailureState(ctx.state.get('failureState')),
        setFailureState: async (value) => {
          await ctx.state.set('failureState', value as unknown as Json);
        },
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
    const keys = activeProviderKeys(snapshot);
    const loading = ctx.state.get('loading');
    const lastError = ctx.state.get('lastError');
    const s = strings(normalizeLang(snapshot ? snapshot.lang : undefined));
    const openDetails = async () => {
      await ctx.ui.open({ id: 'mcode-quota-bar', title: s.paneTitle, focus: true });
    };
    if (keys.length === 0) {
      if (!lastError) return undefined;
      return Box({
        direction: 'row',
        wrap: true,
        gap: '2',
        align: 'center',
        children: [
          Text({ key: 'name', size: 'sm', weight: 'medium', children: s.paneTitle }),
          Tag({ key: 'state', label: s.queryFailed, tone: 'danger' }),
          Button({ key: 'open-details', label: s.details, size: 'sm', icon: 'list', onPress: openDetails }),
        ],
      });
    }
    return Box({
      direction: 'column',
      gap: '1',
      children: keys.map((key, index) => renderProviderRow(
        key,
        key === 'opencodeGo' ? s.bandOpenCode : s.bandZhipu,
        snapshot,
        loading,
        lastError,
        index === 0 ? openDetails : null,
        s,
      )),
    });
  });

  on('ui.render', { site: 'pane', id: 'mcode-quota-bar' }, async (ctx, e, next) => {
    const snapshotValue = ctx.state.get('snapshot');
    const snapshot = snapshotValue && typeof snapshotValue === 'object' && !Array.isArray(snapshotValue)
      ? (snapshotValue as unknown as UsageSnapshot)
      : null;
    const loading = ctx.state.get('loading');
    const lastError = ctx.state.get('lastError');
    const s = strings(normalizeLang(snapshot ? snapshot.lang : undefined));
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
          callUsage: () => ctx.mcp.call('mcode-quota-bar', 'get_usage', {}),
          getSnapshot: () => asSnapshot(ctx.state.get('snapshot')),
          getFailureState: () => asFailureState(ctx.state.get('failureState')),
          setFailureState: async (value) => {
            await ctx.state.set('failureState', value as unknown as Json);
          },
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
      Text({ key: 'title', size: 'lg', weight: 'semibold', children: s.paneTitle }),
      Text({ key: 'freshness', size: 'sm', tone: 'secondary', children: freshnessText(snapshot, loading, s) }),
      Box({
        key: 'actions',
        direction: 'row',
        align: 'center',
        gap: '2',
        wrap: true,
        children: [
          Button({
            key: 'refresh',
            label: loading ? s.refreshing : s.refresh,
            size: 'sm',
            icon: 'refresh',
            disabled: loading,
            onPress: refresh,
          }),
          ...(lastError ? [Tag({ key: 'refresh-failed', label: s.refreshFailed, tone: 'warning' })] : []),
        ],
      }),
    ];
    if (lastError) {
      content.push(Text({ key: 'last-error', size: 'sm', tone: 'secondary', maxLines: 3, children: lastError }));
    }
    const keys = activeProviderKeys(snapshot);
    if (!snapshot) {
      if (loading) {
        content.push(Spinner({ key: 'loading', label: s.queryingLong }));
      } else if (lastError) {
        content.push(Tag({ key: 'failed', label: s.queryFailed, tone: 'danger' }));
        content.push(Text({ key: 'reason', size: 'sm', tone: 'secondary', maxLines: 4, children: lastError }));
      } else {
        content.push(Text({ key: 'empty', size: 'sm', tone: 'secondary', children: s.noUsageYet }));
      }
    } else if (keys.length === 0) {
      content.push(Text({ key: 'no-providers', size: 'sm', tone: 'secondary', children: s.noProviders }));
    } else {
      for (const key of keys) {
        content.push(renderProviderCard(
          'card-' + key,
          key === 'opencodeGo' ? s.bandOpenCode : s.cardZhipu,
          providers ? providers[key] : undefined,
          loading,
          lastError,
          s,
        ));
      }
    }
    content.push(renderAboutCard(s, keys));
    content.push(await next());
    return Box({ direction: 'column', gap: '4', children: content });
  });
};
