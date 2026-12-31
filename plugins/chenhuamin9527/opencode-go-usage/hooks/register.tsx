import type { Json, McpResult, Register, RenderCatalogElement } from '@minimax/mcode-plugin-extension';
import { Box, Button, Link, Progress, Spinner, Svg, Tag, Text } from '@minimax/mcode-plugin-extension/ui';

import type { Snapshot, WindowRow } from './state';
import type { Forecast, MonthlyHistory, TrendPoint } from './trend';
import { buildMonthlyTrendSvg, parseHistory, recordSample, renewalDate } from './trend';

export { state } from './state';

const REFRESH_MS = 5 * 60 * 1000;
const HISTORY_STORE_KEY = 'monthly-history.v1';

const WINDOW_META: { key: string; short: string; label: string }[] = [
  { key: 'rolling', short: '5h', label: '5 小时滚动窗口' },
  { key: 'weekly', short: '周', label: '每周额度' },
  { key: 'monthly', short: '月', label: '每月额度' },
];

// Data colours for the per-window series, readable on both light and dark surfaces.
const WINDOW_COLORS: Record<string, string> = {
  rolling: '#3B82F6',
  weekly: '#8B5CF6',
  monthly: '#14B8A6',
};

const STATE_COLORS = { success: '#16A34A', warning: '#D97706', danger: '#DC2626' } as const;

type ParsedResult =
  | { ok: true; windows: WindowRow[]; fetchedAt: number }
  | { ok: false; code: string; message: string };

function friendlyError(code: string, serverMessage: string): string {
  switch (code) {
    case 'missing_key':
      return '未找到 OpenCode Go API Key：请先在 OpenCode 登录，或设置环境变量 OPENCODE_GO_API_KEY';
    case 'invalid_key':
      return 'Key 无效或已过期，或该工作区未订阅 Go 套餐（HTTP 401）；请在 OpenCode Console 检查 Key 或订阅状态';
    case 'key_expired':
      return '本机保存的 OpenCode API Key 已过期：请在 OpenCode Console 创建新 Key 并替换 auth.json 中的值（重新登录不会续期）';
    case 'forbidden':
      return '无权访问（HTTP 403）：Key 无效或该工作区未订阅 Go 套餐';
    case 'rate_limited':
      return '请求过于频繁（HTTP 429），请稍后再试';
    case 'network':
      return serverMessage || '无法连接 opencode.ai，请检查网络';
    case 'bad_response':
      return 'opencode.ai 响应格式无法识别，接口可能已变更';
    case 'http_error':
      return `opencode.ai 返回异常状态（${serverMessage || 'HTTP error'}）`;
    case 'key_read_failed':
      return '读取本机 OpenCode 凭据文件失败';
    default:
      return serverMessage || `读取失败（${code || 'unknown'}）`;
  }
}

function mcpErrorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/PERMISSION_DENIED|permission|denied/i.test(raw)) return '未授权调用内置工具 opencode-go-usage/get_usage';
  if (/INVOCATION_SETTLED/.test(raw)) return '刷新未完成，请重试';
  if (/MCP_CALL_RATE_LIMITED/.test(raw)) return 'MCP 调用过于频繁，请稍后再试';
  return `内置工具调用失败：${raw.slice(0, 160)}`;
}

function parseServerResult(result: McpResult): ParsedResult {
  const text = result.content
    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return {
      ok: false,
      code: 'mcp_error',
      message: result.isError
        ? `内置工具返回错误：${text.slice(0, 120) || '无详情'}`
        : '内置工具返回了无法解析的内容',
    };
  }
  if (!payload || typeof payload !== 'object') {
    return { ok: false, code: 'bad_response', message: friendlyError('bad_response', '') };
  }
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) {
    const error = (record.error && typeof record.error === 'object' ? record.error : {}) as Record<string, unknown>;
    const code = typeof error.code === 'string' ? error.code : 'unknown';
    const message = typeof error.message === 'string' ? error.message : '';
    return { ok: false, code, message: friendlyError(code, message) };
  }
  const usage = (record.usage && typeof record.usage === 'object' ? record.usage : {}) as Record<string, unknown>;
  const windows: WindowRow[] = [];
  for (const meta of WINDOW_META) {
    const raw = usage[meta.key];
    if (!raw || typeof raw !== 'object') {
      return { ok: false, code: 'bad_response', message: friendlyError('bad_response', '') };
    }
    const item = raw as Record<string, unknown>;
    const percent = Number(item.percent);
    if (!Number.isFinite(percent)) {
      return { ok: false, code: 'bad_response', message: friendlyError('bad_response', '') };
    }
    windows.push({
      key: meta.key,
      short: meta.short,
      label: meta.label,
      percent: Math.max(0, Math.min(100, percent)),
      status: typeof item.status === 'string' ? item.status : 'ok',
      resetsAt: typeof item.resetsAt === 'string' ? item.resetsAt : '',
    });
  }
  const fetchedAt = Number(record.fetchedAt);
  return { ok: true, windows, fetchedAt: Number.isFinite(fetchedAt) && fetchedAt > 0 ? fetchedAt : 0 };
}

function isSpent(w: WindowRow): boolean {
  return w.percent >= 100 || (w.status !== '' && w.status !== 'ok');
}

function pct(w: WindowRow): string {
  return Number.isInteger(w.percent) ? `${w.percent}%` : `${w.percent.toFixed(1)}%`;
}

function summaryLine(windows: WindowRow[]): string {
  return windows.map((w) => `${w.short} ${pct(w)}`).join(' · ');
}

function worstOf(windows: WindowRow[]): WindowRow | undefined {
  return windows.reduce<WindowRow | undefined>(
    (worst, w) => (!worst || w.percent > worst.percent ? w : worst),
    undefined,
  );
}

function monthlyOf(windows: WindowRow[]): WindowRow | undefined {
  return windows.find((w) => w.key === 'monthly');
}

function stateTone(w: WindowRow | undefined): 'success' | 'warning' | 'danger' {
  if (!w) return 'success';
  if (isSpent(w) || w.percent >= 90) return 'danger';
  if (w.percent >= 70) return 'warning';
  return 'success';
}

function stateLabel(w: WindowRow | undefined): string {
  if (!w) return '';
  if (isSpent(w)) return `${w.short} 已用尽`;
  if (w.percent >= 90) return '接近上限';
  if (w.percent >= 70) return '用量偏高';
  return '';
}

function stateColor(w: WindowRow | undefined): string {
  return STATE_COLORS[stateTone(w)];
}

function ringSvg(percent: number, size: number, strokeWidth: number, color: string): string {
  const half = size / 2;
  const radius = half - strokeWidth / 2 - 1;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const dash = (clamped / 100) * circumference;
  const track = `<circle cx="${half}" cy="${half}" r="${radius}" fill="none" stroke="#94A3B8" stroke-opacity="0.28" stroke-width="${strokeWidth}"/>`;
  const arc =
    clamped <= 0
      ? ''
      : `<circle cx="${half}" cy="${half}" r="${radius}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}" transform="rotate(-90 ${half} ${half})"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${track}${arc}</svg>`;
}

function formatReset(resetsAt: string, now: number): string {
  if (!resetsAt) return '';
  const at = Date.parse(resetsAt);
  if (!Number.isFinite(at)) return '';
  const ms = at - now;
  if (ms <= 0) return '即将重置';
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return '不到 1 分钟后重置';
  if (totalMin < 60) return `${totalMin} 分钟后重置`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h < 24) return m ? `${h} 小时 ${m} 分钟后重置` : `${h} 小时后重置`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh ? `${d} 天 ${rh} 小时后重置` : `${d} 天后重置`;
}

function formatAbsoluteReset(resetsAt: string, now: number): string {
  const at = Date.parse(resetsAt);
  if (!Number.isFinite(at)) return '';
  const date = new Date(at);
  const today = new Date(now);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(date) - startOfDay(today)) / 86400000);
  if (dayDiff === 0) return `今天 ${clock}`;
  if (dayDiff === 1) return `明天 ${clock}`;
  if (date.getFullYear() === today.getFullYear()) return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${clock}`;
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 ${clock}`;
}

function resetLine(resetsAt: string, now: number): string {
  const rel = formatReset(resetsAt, now);
  const abs = formatAbsoluteReset(resetsAt, now);
  if (rel && abs) return `${rel} · ${abs}`;
  return rel || abs || '重置时间未知';
}

function formatAge(ms: number): string {
  if (ms < 60000) return '刚刚';
  if (ms < 3600000) return `${Math.floor(ms / 60000)} 分钟前`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)} 小时前`;
  return `${Math.floor(ms / 86400000)} 天前`;
}

function forecastLine(f: Forecast): string {
  if (!f.valid) return '重置时间未知';
  if (f.ended) return '本周期已到重置时间';
  if (f.predicted == null) return '刚开始统计，暂无法预测';
  const p = Math.round(f.predicted);
  return p > 100 ? `按当前速度，将超出上限（约 ${p}%）` : `按当前速度，将达到 ${p}%`;
}

function forecastAlt(f: Forecast): string {
  return f.predicted == null || f.ended ? '暂无到期预测' : `预计到期 ${Math.round(f.predicted)}%`;
}

function formatReport(s: Snapshot, now: number): string {
  if (s.windows.length === 0) {
    return s.errorMessage
      ? `OpenCode Go 用量读取失败：${s.errorMessage}`.slice(0, 500)
      : 'OpenCode Go 用量尚未读取，请运行 /opencode-go refresh。';
  }
  const parts = [`OpenCode Go 用量：${summaryLine(s.windows)}`];
  const spent = s.windows.filter(isSpent).map((w) => w.short);
  if (spent.length > 0) parts.push(`${spent.join('、')}窗口已用尽`);
  if (s.errorCode) {
    parts.push(`上次刷新失败（${s.errorMessage || s.errorCode}），显示的是旧数据`);
  } else if (s.fetchedAt > 0) {
    parts.push(`最后更新：${formatAge(now - s.fetchedAt)}，每 5 分钟自动刷新`);
  } else {
    parts.push('每 5 分钟自动刷新');
  }
  return parts.join('；').slice(0, 500);
}

function startRefresh(s: Snapshot): Snapshot {
  return { ...s, refreshing: true, phase: s.windows.length > 0 ? 'ready' : 'loading' };
}

function finishSuccess(s: Snapshot, windows: WindowRow[], fetchedAt: number): Snapshot {
  return { ...s, phase: 'ready', refreshing: false, windows, fetchedAt, stale: false, errorCode: '', errorMessage: '' };
}

function finishError(s: Snapshot, code: string, message: string): Snapshot {
  if (s.windows.length > 0) {
    return { ...s, phase: 'ready', refreshing: false, stale: true, errorCode: code, errorMessage: message };
  }
  return { ...s, phase: 'error', refreshing: false, windows: [], stale: false, errorCode: code, errorMessage: message };
}

export const register: Register = (on) => {
  on('session.start', async (ctx) => {
    const refresh = async (manual: boolean) => {
      if (ctx.state.get('snapshot').refreshing) return;
      await ctx.state.set('snapshot', startRefresh(ctx.state.get('snapshot')));
      try {
        const result = await ctx.mcp.call('opencode-go-usage', 'get_usage', {});
        const parsed = parseServerResult(result);
        const current = ctx.state.get('snapshot');
        if (parsed.ok) {
          const now = ctx.clock.now();
          const monthly = monthlyOf(parsed.windows);
          if (monthly && monthly.resetsAt) {
            const prev: MonthlyHistory = parseHistory(ctx.state.get('history')) ?? { resetsAt: '', points: [] };
            const next = recordSample(prev, monthly.resetsAt, now, monthly.percent);
            if (next !== prev) {
              await ctx.state.set('history', next);
              try {
                await ctx.store.set(HISTORY_STORE_KEY, next as unknown as Json);
              } catch (error) {
                console.warn(`OpenCode Go history save failed: ${String(error)}`);
              }
            }
          }
          await ctx.state.set('snapshot', finishSuccess(current, parsed.windows, now));
        } else {
          await ctx.state.set('snapshot', finishError(current, parsed.code, parsed.message));
        }
      } catch (error) {
        await ctx.state.set('snapshot', finishError(ctx.state.get('snapshot'), 'mcp_failed', mcpErrorText(error)));
      }
      if (manual) {
        const done = ctx.state.get('snapshot');
        if (done.errorCode) {
          await ctx.ui.toast(`刷新失败：${done.errorMessage}`, { tone: 'danger' });
        } else {
          await ctx.ui.toast('OpenCode Go 用量已刷新', { tone: 'success' });
        }
      }
    };
    const saved = ctx.state.get('snapshot');
    if (saved.phase === 'loading' || saved.refreshing) {
      await ctx.state.set('snapshot', {
        ...saved,
        refreshing: false,
        phase: saved.windows.length > 0 ? 'ready' : 'idle',
        stale: saved.windows.length > 0 ? true : saved.stale,
      });
    }
    try {
      const stored = parseHistory(await ctx.store.get(HISTORY_STORE_KEY));
      if (stored) await ctx.state.set('history', stored);
    } catch (error) {
      console.warn(`OpenCode Go history load failed: ${String(error)}`);
    }
    try {
      await ctx.command.register({
        name: 'opencode-go',
        description: '查看 OpenCode Go 套餐额度；可刷新、隐藏或恢复状态栏',
        argumentHint: '[refresh|hide|show]',
      });
    } catch (error) {
      console.warn(String(error));
    }
    ctx.clock.every(REFRESH_MS, () => refresh(false));
    await refresh(false);
  });

  on('ui.render', { site: 'above-prompt' }, (ctx) => {
    if (ctx.state.get('bandHidden') === true) return undefined;
    const snapshot = ctx.state.get('snapshot');
    const rows = snapshot.windows;
    const worstRow = worstOf(rows);
    const children: RenderCatalogElement[] = [
      Text({ key: 'name', size: 'sm', weight: 'medium', children: 'OpenCode Go' }),
    ];
    if (rows.length > 0 && worstRow) {
      children.push(
        Svg({
          key: 'gauge',
          source: ringSvg(worstRow.percent, 16, 3.2, stateColor(worstRow)),
          alt: '',
          width: 16,
          height: 16,
        }),
      );
      children.push(
        Text({ key: 'summary', size: 'sm', tone: 'secondary', tabular: true, children: summaryLine(rows) }),
      );
      const stateTag = stateLabel(worstRow);
      if (stateTag) {
        children.push(Tag({ key: 'state', label: stateTag, tone: stateTone(worstRow) }));
      }
      if (snapshot.stale) {
        children.push(Tag({ key: 'stale', label: '数据过期', tone: 'warning' }));
      }
    } else if (snapshot.phase === 'error') {
      children.push(Tag({ key: 'state', label: '读取失败', tone: 'danger' }));
      children.push(
        Text({
          key: 'reason',
          size: 'sm',
          tone: 'secondary',
          truncate: true,
          children: snapshot.errorMessage || '未知错误',
        }),
      );
    } else {
      children.push(
        Text({
          key: 'summary',
          size: 'sm',
          tone: 'secondary',
          children: snapshot.refreshing || snapshot.phase === 'loading' ? '正在读取…' : '尚未刷新',
        }),
      );
    }
    children.push(
      Button({
        key: 'open',
        label: '详情',
        icon: 'info',
        variant: 'plain',
        onPress: async () => {
          await ctx.ui.open({ id: 'opencode-go', title: 'OpenCode Go 用量', focus: true });
        },
      }),
    );
    children.push(
      Button({
        key: 'refresh',
        label: '刷新',
        icon: 'refresh',
        variant: 'plain',
        disabled: snapshot.refreshing,
        onPress: async () => {
          if (ctx.state.get('snapshot').refreshing) return;
          await ctx.state.set('snapshot', startRefresh(ctx.state.get('snapshot')));
          try {
            const result = await ctx.mcp.call('opencode-go-usage', 'get_usage', {});
            const parsed = parseServerResult(result);
            const current = ctx.state.get('snapshot');
            if (parsed.ok) {
              const now = ctx.clock.now();
              const monthly = monthlyOf(parsed.windows);
              if (monthly && monthly.resetsAt) {
                const prev: MonthlyHistory = parseHistory(ctx.state.get('history')) ?? { resetsAt: '', points: [] };
                const next = recordSample(prev, monthly.resetsAt, now, monthly.percent);
                if (next !== prev) {
                  await ctx.state.set('history', next);
                  try {
                    await ctx.store.set(HISTORY_STORE_KEY, next as unknown as Json);
                  } catch (error) {
                    console.warn(`OpenCode Go history save failed: ${String(error)}`);
                  }
                }
              }
              await ctx.state.set('snapshot', finishSuccess(current, parsed.windows, now));
            } else {
              await ctx.state.set('snapshot', finishError(current, parsed.code, parsed.message));
            }
          } catch (error) {
            await ctx.state.set('snapshot', finishError(ctx.state.get('snapshot'), 'mcp_failed', mcpErrorText(error)));
          }
          const done = ctx.state.get('snapshot');
          if (done.errorCode) {
            await ctx.ui.toast(`刷新失败：${done.errorMessage}`, { tone: 'danger' });
          } else {
            await ctx.ui.toast('OpenCode Go 用量已刷新', { tone: 'success' });
          }
        },
      }),
    );
    children.push(
      Button({
        key: 'hide',
        role: 'dismiss',
        label: '隐藏 OpenCode Go 状态栏',
        onPress: async () => {
          await ctx.state.set('bandHidden', true);
        },
      }),
    );
    return Box({ direction: 'row', wrap: true, gap: '2', align: 'center', children });
  });

  on('ui.render', { site: 'pane', id: 'opencode-go' }, async (ctx, e, next) => {
    const snapshot = ctx.state.get('snapshot');
    const now = ctx.clock.now();
    const monthly = monthlyOf(snapshot.windows);
    const history: MonthlyHistory = parseHistory(ctx.state.get('history')) ?? { resetsAt: '', points: [] };
    const points: TrendPoint[] = monthly && history.resetsAt === monthly.resetsAt ? history.points : [];
    const trend = monthly ? buildMonthlyTrendSvg({ now, monthly, points }) : undefined;
    const page: RenderCatalogElement[] = [
      Text({ key: 'title', size: 'lg', weight: 'semibold', children: 'OpenCode Go 用量' }),
      Text({ key: 'sub', size: 'sm', tone: 'secondary', children: '来自 opencode.ai · 每 5 分钟自动刷新' }),
    ];
    if (snapshot.windows.length === 0) {
      if (snapshot.phase === 'error') {
        page.push(
          Box({
            key: 'error-card',
            direction: 'column',
            border: true,
            radius: 'md',
            padding: '4',
            gap: '3',
            children: [
              Box({
                direction: 'row',
                wrap: true,
                align: 'center',
                gap: '2',
                children: [
                  Tag({ label: '读取失败', tone: 'danger' }),
                  Text({ size: 'sm', tone: 'secondary', children: snapshot.errorMessage || '未知错误' }),
                ],
              }),
              Box({
                direction: 'row',
                wrap: true,
                align: 'center',
                gap: '2',
                children: [
                  Button({
                    key: 'retry',
                    label: snapshot.refreshing ? '刷新中…' : '重试',
                    icon: 'refresh',
                    disabled: snapshot.refreshing,
                    onPress: async () => {
                      if (ctx.state.get('snapshot').refreshing) return;
                      await ctx.state.set('snapshot', startRefresh(ctx.state.get('snapshot')));
                      try {
                        const result = await ctx.mcp.call('opencode-go-usage', 'get_usage', {});
                        const parsed = parseServerResult(result);
                        const current = ctx.state.get('snapshot');
                        if (parsed.ok) {
                          const now = ctx.clock.now();
                          const monthly = monthlyOf(parsed.windows);
                          if (monthly && monthly.resetsAt) {
                            const prev: MonthlyHistory = parseHistory(ctx.state.get('history')) ?? { resetsAt: '', points: [] };
                            const next = recordSample(prev, monthly.resetsAt, now, monthly.percent);
                            if (next !== prev) {
                              await ctx.state.set('history', next);
                              try {
                                await ctx.store.set(HISTORY_STORE_KEY, next as unknown as Json);
                              } catch (error) {
                                console.warn(`OpenCode Go history save failed: ${String(error)}`);
                              }
                            }
                          }
                          await ctx.state.set('snapshot', finishSuccess(current, parsed.windows, now));
                        } else {
                          await ctx.state.set('snapshot', finishError(current, parsed.code, parsed.message));
                        }
                      } catch (error) {
                        await ctx.state.set('snapshot', finishError(ctx.state.get('snapshot'), 'mcp_failed', mcpErrorText(error)));
                      }
                      const done = ctx.state.get('snapshot');
                      if (done.errorCode) {
                        await ctx.ui.toast(`刷新失败：${done.errorMessage}`, { tone: 'danger' });
                      } else {
                        await ctx.ui.toast('OpenCode Go 用量已刷新', { tone: 'success' });
                      }
                    },
                  }),
                  Link({ key: 'console', href: 'https://opencode.ai/console', label: 'OpenCode Console', size: 'sm' }),
                ],
              }),
            ],
          }),
        );
      } else {
        page.push(
          snapshot.refreshing || snapshot.phase === 'loading'
            ? Spinner({ key: 'loading', label: '正在读取 OpenCode Go 用量…' })
            : Text({ key: 'empty', size: 'sm', tone: 'secondary', children: '尚未读取额度信息。' }),
        );
      }
      page.push(await next());
      return Box({ direction: 'column', gap: '4', children: page });
    }

    const trendNodes: RenderCatalogElement[] = [];
    if (monthly && trend) {
      const forecast = trend.forecast;
      trendNodes.push(Text({ key: 'headline', size: 'base', weight: 'medium', children: `月度额度已用 ${pct(monthly)}` }));
      trendNodes.push(
        Text({
          key: 'subline',
          size: 'sm',
          tone: 'secondary',
          children: `Go 用量 · ${renewalDate(Date.parse(monthly.resetsAt))}续费 · ${forecastLine(forecast)}`,
        }),
      );
      trendNodes.push(
        Svg({
          key: 'trend',
          source: trend.svg,
          alt: `月度用量趋势与预测折线图：已用 ${pct(monthly)}，${forecastAlt(forecast)}`,
          width: '100%',
        }),
      );
      const trendFooter: RenderCatalogElement[] = [
        Text({
          key: 'daily',
          size: 'sm',
          tabular: true,
          children: forecast.dailyAvg != null ? `日均 ${forecast.dailyAvg.toFixed(1)}%` : '日均 —',
        }),
      ];
      if (trend.estimated) {
        trendFooter.push(Text({ key: 'estimate-note', size: 'xs', tone: 'secondary', children: '虚线前段为估算（此前尚未记录）' }));
      } else if (forecast.ended) {
        trendFooter.push(Text({ key: 'ended-note', size: 'xs', tone: 'secondary', children: '本周期已到重置时间，刷新后进入下一周期' }));
      }
      trendNodes.push(
        Box({ key: 'trend-footer', direction: 'row', wrap: true, align: 'center', justify: 'between', gap: '2', children: trendFooter }),
      );
    } else {
      trendNodes.push(Text({ key: 'no-trend', size: 'sm', tone: 'secondary', children: '月度重置时间未知，暂时无法绘制趋势图。' }));
    }
    page.push(
      Box({
        key: 'trend-card',
        direction: 'column',
        border: true,
        radius: 'md',
        padding: '4',
        gap: '3',
        children: [Text({ key: 'trend-title', size: 'sm', weight: 'medium', children: '月度趋势与预测' }), ...trendNodes],
      }),
    );

    const windowNodes: RenderCatalogElement[] = [];
    for (const w of snapshot.windows) {
      const spent = isSpent(w);
      windowNodes.push(
        Box({
          key: w.key,
          direction: 'column',
          gap: '1',
          children: [
            Progress({
              label: w.label,
              value: w.percent,
              max: 100,
              valueText: pct(w),
              tone: WINDOW_COLORS[w.key] || 'accent',
            }),
            Box({
              direction: 'row',
              wrap: true,
              gap: '2',
              align: 'center',
              children: [
                Text({ size: 'xs', tone: 'secondary', children: resetLine(w.resetsAt, now) }),
                ...(spent ? [Tag({ label: w.percent >= 100 ? '已用尽' : `状态：${w.status}`, tone: 'danger' as const })] : []),
              ],
            }),
          ],
        }),
      );
    }
    page.push(
      Box({
        key: 'windows-card',
        direction: 'column',
        border: true,
        radius: 'md',
        padding: '4',
        gap: '3',
        children: [Text({ key: 'windows-title', size: 'sm', weight: 'medium', children: '额度窗口' }), ...windowNodes],
      }),
    );

    if (snapshot.errorMessage) {
      page.push(
        Box({
          key: 'stale-error',
          direction: 'row',
          wrap: true,
          align: 'center',
          gap: '2',
          children: [
            Tag({ label: '上次刷新失败', tone: 'danger' }),
            Text({ size: 'sm', tone: 'secondary', children: snapshot.errorMessage }),
          ],
        }),
      );
    }
    const footerActions: RenderCatalogElement[] = [
      Button({
        key: 'refresh',
        label: snapshot.refreshing ? '刷新中…' : '刷新',
        icon: 'refresh',
        disabled: snapshot.refreshing,
        onPress: async () => {
          if (ctx.state.get('snapshot').refreshing) return;
          await ctx.state.set('snapshot', startRefresh(ctx.state.get('snapshot')));
          try {
            const result = await ctx.mcp.call('opencode-go-usage', 'get_usage', {});
            const parsed = parseServerResult(result);
            const current = ctx.state.get('snapshot');
            if (parsed.ok) {
              const now = ctx.clock.now();
              const monthly = monthlyOf(parsed.windows);
              if (monthly && monthly.resetsAt) {
                const prev: MonthlyHistory = parseHistory(ctx.state.get('history')) ?? { resetsAt: '', points: [] };
                const next = recordSample(prev, monthly.resetsAt, now, monthly.percent);
                if (next !== prev) {
                  await ctx.state.set('history', next);
                  try {
                    await ctx.store.set(HISTORY_STORE_KEY, next as unknown as Json);
                  } catch (error) {
                    console.warn(`OpenCode Go history save failed: ${String(error)}`);
                  }
                }
              }
              await ctx.state.set('snapshot', finishSuccess(current, parsed.windows, now));
            } else {
              await ctx.state.set('snapshot', finishError(current, parsed.code, parsed.message));
            }
          } catch (error) {
            await ctx.state.set('snapshot', finishError(ctx.state.get('snapshot'), 'mcp_failed', mcpErrorText(error)));
          }
          const done = ctx.state.get('snapshot');
          if (done.errorCode) {
            await ctx.ui.toast(`刷新失败：${done.errorMessage}`, { tone: 'danger' });
          } else {
            await ctx.ui.toast('OpenCode Go 用量已刷新', { tone: 'success' });
          }
        },
      }),
      Link({ key: 'console', href: 'https://opencode.ai/console', label: 'OpenCode Console', size: 'sm' }),
    ];
    if (snapshot.stale) {
      footerActions.push(Tag({ key: 'stale', label: '数据过期', tone: 'warning' }));
    }
    page.push(
      Box({
        key: 'footer',
        direction: 'row',
        wrap: true,
        align: 'center',
        justify: 'between',
        gap: '2',
        children: [
          Box({ direction: 'row', wrap: true, align: 'center', gap: '2', children: footerActions }),
          Text({
            key: 'updated',
            size: 'xs',
            tone: 'secondary',
            tabular: true,
            children: snapshot.fetchedAt > 0 ? `更新于 ${formatAge(now - snapshot.fetchedAt)}` : '尚未更新',
          }),
        ],
      }),
    );
    page.push(await next());
    return Box({ direction: 'column', gap: '4', children: page });
  });

  on('command.run', { command: 'opencode-go' }, async (ctx, e) => {
    const refresh = async (manual: boolean) => {
      if (ctx.state.get('snapshot').refreshing) return;
      await ctx.state.set('snapshot', startRefresh(ctx.state.get('snapshot')));
      try {
        const result = await ctx.mcp.call('opencode-go-usage', 'get_usage', {});
        const parsed = parseServerResult(result);
        const current = ctx.state.get('snapshot');
        if (parsed.ok) {
          const now = ctx.clock.now();
          const monthly = monthlyOf(parsed.windows);
          if (monthly && monthly.resetsAt) {
            const prev: MonthlyHistory = parseHistory(ctx.state.get('history')) ?? { resetsAt: '', points: [] };
            const next = recordSample(prev, monthly.resetsAt, now, monthly.percent);
            if (next !== prev) {
              await ctx.state.set('history', next);
              try {
                await ctx.store.set(HISTORY_STORE_KEY, next as unknown as Json);
              } catch (error) {
                console.warn(`OpenCode Go history save failed: ${String(error)}`);
              }
            }
          }
          await ctx.state.set('snapshot', finishSuccess(current, parsed.windows, now));
        } else {
          await ctx.state.set('snapshot', finishError(current, parsed.code, parsed.message));
        }
      } catch (error) {
        await ctx.state.set('snapshot', finishError(ctx.state.get('snapshot'), 'mcp_failed', mcpErrorText(error)));
      }
      if (manual) {
        const done = ctx.state.get('snapshot');
        if (done.errorCode) {
          await ctx.ui.toast(`刷新失败：${done.errorMessage}`, { tone: 'danger' });
        } else {
          await ctx.ui.toast('OpenCode Go 用量已刷新', { tone: 'success' });
        }
      }
    };
    const args = e.args.trim().toLowerCase();
    if (args === 'help' || args === '--help' || args === '-h') {
      return { text: '用法：/opencode-go 查看额度；/opencode-go refresh 立即刷新；/opencode-go hide 隐藏状态栏；/opencode-go show 恢复状态栏。' };
    }
    if (args === 'hide' || args === 'off') {
      await ctx.state.set('bandHidden', true);
      return { text: 'OpenCode Go 状态栏已隐藏；发送 /opencode-go show 可恢复显示。' };
    }
    if (args === 'show' || args === 'on') {
      await ctx.state.set('bandHidden', false);
      return { text: 'OpenCode Go 状态栏已恢复显示。' };
    }
    const force = args === 'refresh' || args === '--refresh' || args === '-r';
    if (args !== '' && args !== 'status' && !force) {
      return { text: '未知参数。用法：/opencode-go [refresh|hide|show]' };
    }
    const before = ctx.state.get('snapshot');
    const now = ctx.clock.now();
    const needsRefresh =
      force || before.windows.length === 0 || before.errorCode !== '' || now - before.fetchedAt >= REFRESH_MS;
    if (needsRefresh) await refresh(false);
    return { text: formatReport(ctx.state.get('snapshot'), ctx.clock.now()) };
  });
};
