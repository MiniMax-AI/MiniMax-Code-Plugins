import type { Register, RenderNode } from '@minimax/mcode-plugin-extension';
import { Box, Button, Input, Island, Select, Spinner, Switch, Tag, Text } from '@minimax/mcode-plugin-extension/ui';

import { state } from './state';
import type { Config, Quote } from './state';
import {
  CORE_INDICATORS,
  EXTRA_INDICATORS,
  INDICATOR_LABELS,
  buildQuoteUrl,
  buildSearchUrl,
  chooseSearchHit,
  formatIndicator,
  guessSecid,
  parseQuotes,
  splitInput,
} from './quotes';
import type { SearchHit } from './quotes';

export { state };

// Store keys only accept [A-Za-z0-9._-]; a colon is rejected by the host.
const CONFIG_KEY = 'stock-ticker.config';
/** A data colour: the up/down tint of a price, never a UI state. */
type DataColor = `#${string}`;
const UP_RED: DataColor = '#E5484D';
const DOWN_GREEN: DataColor = '#30A46C';
const FLAT_GREY: DataColor = '#8B8D98';

function toneFor(quote: Quote, scheme: string): DataColor {
  if (quote.changePct > 0) return scheme === 'greenUp' ? DOWN_GREEN : UP_RED;
  if (quote.changePct < 0) return scheme === 'greenUp' ? UP_RED : DOWN_GREEN;
  return FLAT_GREY;
}

function sanitizeConfig(value: unknown): Config | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.stocks)) return null;
  const stocks = raw.stocks
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      secid: String(item.secid ?? ''),
      code: String(item.code ?? ''),
      name: String(item.name ?? ''),
    }))
    .filter((item) => item.secid.length > 0);
  const indicators = Array.isArray(raw.indicators)
    ? raw.indicators.map((item) => String(item)).filter((item) => item in INDICATOR_LABELS)
    : [...CORE_INDICATORS];
  const refreshSec = Number(raw.refreshSec);
  return {
    stocks,
    indicators,
    colorScheme: raw.colorScheme === 'greenUp' ? 'greenUp' : 'redUp',
    refreshSec: [5, 10, 30, 60].includes(refreshSec) ? refreshSec : 10,
  };
}

export const register: Register = (on) => {
  // Restore the saved watchlist, then poll the quote API on the configured interval.
  on('session.start', async (ctx) => {
    try {
      const saved = await ctx.store.get(CONFIG_KEY);
      const stored = sanitizeConfig(saved);
      if (stored) await ctx.state.set('config', stored);
    } catch {
      // A missing or unreadable store simply means the default watchlist.
    }

    // A one-second tick drives every refresh interval, so changing the
    // interval in the panel takes effect without re-registering a timer.
    ctx.clock.every(1000, async () => {
      try {
        const config = ctx.state.get('config');
        if (!config.stocks.length) return;
        const manual = ctx.state.get('manualRefresh');
        const last = ctx.state.get('lastAttempt');
        const now = ctx.clock.now();
        if (!manual && last !== 0 && now - last < config.refreshSec * 1000) return;
        await ctx.state.set('lastAttempt', now);
        try {
          const secids = config.stocks.map((stock) => stock.secid);
          const response = await ctx.http.fetch(buildQuoteUrl(secids));
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          await ctx.state.set('quotes', parseQuotes(JSON.parse(response.text)));
          await ctx.state.set('error', '');
          await ctx.state.set('updatedAt', now);
        } catch (failure) {
          await ctx.state.set(
            'error',
            failure instanceof Error ? failure.message : String(failure),
          );
        } finally {
          await ctx.state.set('manualRefresh', false);
        }
      } catch {
        // Never let a failing tick pause the plugin.
      }
    });
  });

  // The hidden row listens for a long hover, then asks the plugin to show the band again.
  on('ui.message', { element: 'stock-ticker-hover' }, async (ctx, e) => {
    if (e.data === 'reveal') await ctx.state.set('hidden', false);
  });

  // The band above the message box: one compact group per watched stock.
  // It draws its own card (frameless) so the hidden state can collapse to a bare hover strip.
  on('ui.render', { site: 'above-prompt', frameless: true }, (ctx) => {
    const hidden = ctx.state.get('hidden');
    if (hidden) {
      return (
        <Island
          key="stock-ticker-hover"
          module="./hover-surface.tsx"
          props={{}}
          width={12}
          height={1}
        />
      );
    }

    const config = ctx.state.get('config');
    const quotes = ctx.state.get('quotes');
    const error = ctx.state.get('error');

    if (!config.stocks.length) {
      return Box({
        direction: 'row',
        gap: '2',
        align: 'center',
        border: true,
        radius: 'md',
        padding: '2',
        children: [
          Text({ size: 'sm', tone: 'secondary', children: '行情条：还没有添加股票' }),
          Button({
            key: 'stock-ticker-open-empty',
            label: '添加股票',
            icon: 'plus',
            onPress: () => ctx.ui.open({ id: 'stock-ticker', title: '股票行情', focus: true }),
          }),
        ],
      });
    }

    const byId = new Map(quotes.map((quote) => [quote.secid, quote]));
    const groups: RenderNode[] = [];
    for (const stock of config.stocks) {
      const quote = byId.get(stock.secid);
      const name = quote?.name ?? stock.name ?? stock.code;
      const pieces: RenderNode[] = [Text({ size: 'sm', weight: 'medium', children: name })];
      if (!quote) {
        pieces.push(Text({ size: 'sm', tone: 'tertiary', children: '加载中…' }));
      } else {
        for (const key of config.indicators) {
          pieces.push(
            Text({
              size: 'sm',
              tabular: true,
              tone:
                key === 'changePct' ? toneFor(quote, config.colorScheme) : ('secondary' as const),
              children: formatIndicator(quote, key),
            }),
          );
        }
      }
      groups.push(
        Box({
          key: stock.secid,
          direction: 'row',
          gap: '2',
          align: 'center',
          children: pieces,
        }),
      );
    }

    return Box({
      direction: 'row',
      gap: '2',
      align: 'center',
      border: true,
      radius: 'md',
      padding: '2',
      children: [
        Box({
          direction: 'row',
          wrap: true,
          gap: '3',
          align: 'center',
          grow: true,
          children: [
            ...groups,
            error ? Tag({ label: '数据获取失败', tone: 'danger' }) : undefined,
          ],
        }),
        Box({
          direction: 'row',
          gap: '1',
          align: 'center',
          shrink: false,
          children: [
            Button({
              key: 'stock-ticker-refresh',
              label: '',
              icon: 'refresh',
              variant: 'plain',
              onPress: async () => {
                await ctx.state.set('manualRefresh', true);
              },
            }),
            Button({
              key: 'stock-ticker-open',
              label: '',
              icon: 'settings',
              variant: 'plain',
              onPress: () => ctx.ui.open({ id: 'stock-ticker', title: '股票行情', focus: true }),
            }),
            Button({
              key: 'stock-ticker-hide',
              role: 'dismiss',
              label: '隐藏行情条',
              onPress: async () => {
                await ctx.state.set('hidden', true);
              },
            }),
          ],
        }),
      ],
    });
  });

  // The side panel: the watchlist, the indicators to show, and the live table.
  on('ui.render', { site: 'pane', id: 'stock-ticker' }, async (ctx, e, next) => {
    const config = ctx.state.get('config');
    const quotes = ctx.state.get('quotes');
    const error = ctx.state.get('error');
    const resolving = ctx.state.get('resolving');
    const notice = ctx.state.get('notice');
    const byId = new Map(quotes.map((quote) => [quote.secid, quote]));

    // Persisting the watchlist must not change whether the add itself succeeded:
    // the live state already holds it for this session.
    const saveConfig = async (next: Config) => {
      try {
        await ctx.store.set(CONFIG_KEY, next);
      } catch {
        // Keep the in-memory settings for this session if the store refuses the write.
      }
    };

    const addStock = async (raw: string) => {
      const input = raw.trim();
      if (!input) return;
      await ctx.state.set('resolving', true);
      await ctx.state.set('notice', '');
      try {
        let hit: SearchHit | null = null;
        try {
          const response = await ctx.http.fetch(buildSearchUrl(input));
          if (response.ok) hit = chooseSearchHit(JSON.parse(response.text), input);
        } catch {
          // An unreachable suggest endpoint falls through to the numeric guess below.
        }
        if (!hit) {
          const parts = splitInput(input);
          const guessed = guessSecid(parts.code);
          if (guessed) hit = { secid: guessed, code: parts.code, name: '', marketHint: '' };
        }
        if (!hit) {
          await ctx.state.set('notice', `没有找到「${input}」对应的标的`);
          return;
        }
        const chosen = hit;
        const current = ctx.state.get('config');
        if (current.stocks.some((stock) => stock.secid === chosen.secid)) {
          await ctx.state.set('notice', '该标的已经在列表里了');
          return;
        }
        const name = chosen.name || chosen.code;
        const next: Config = {
          ...current,
          stocks: [...current.stocks, { secid: chosen.secid, code: chosen.code, name }],
        };
        await ctx.state.set('config', next);
        await ctx.state.set('manualRefresh', true);
        await saveConfig(next);
        await ctx.state.set('notice', `已添加 ${name}`);
      } catch (failure) {
        await ctx.state.set(
          'notice',
          `添加失败：${failure instanceof Error ? failure.message : String(failure)}`,
        );
      } finally {
        await ctx.state.set('resolving', false);
      }
    };

    const quoteRows: RenderNode[] = config.stocks.length
      ? config.stocks.map((stock) => {
          const quote = byId.get(stock.secid);
          const name = quote?.name ?? stock.name ?? stock.code;
          const cells: RenderNode[] = [
            Text({ size: 'sm', weight: 'medium', children: `${name} ${stock.code}` }),
          ];
          for (const key of config.indicators) {
            cells.push(
              Text({
                size: 'sm',
                tabular: true,
                tone:
                  key === 'changePct' && quote
                    ? toneFor(quote, config.colorScheme)
                    : ('secondary' as const),
                children: quote ? formatIndicator(quote, key) : '—',
              }),
            );
          }
          return Box({
            key: `row-${stock.secid}`,
            direction: 'row',
            gap: '3',
            align: 'center',
            justify: 'between',
            padding: '2',
            radius: 'sm',
            hover: { background: 'secondary' },
            children: cells,
          });
        })
      : [
          Text({
            size: 'sm',
            tone: 'secondary',
            children: '还没有添加股票。在下方输入代码或名称即可添加。',
          }),
        ];

    const stockRows: RenderNode[] = config.stocks.map((stock) => {
      const remove = async () => {
        const current = ctx.state.get('config');
        const next: Config = {
          ...current,
          stocks: current.stocks.filter((item) => item.secid !== stock.secid),
        };
        await ctx.state.set('config', next);
        await saveConfig(next);
      };
      return Box({
        key: `stock-${stock.secid}`,
        direction: 'row',
        align: 'center',
        justify: 'between',
        padding: '1',
        children: [
          Text({ size: 'sm', children: `${stock.name || stock.code} ${stock.code}` }),
          Button({
            label: '移除',
            icon: 'trash',
            variant: 'plain',
            size: 'sm',
            onPress: remove,
          }),
        ],
      });
    });

    const togglePrice = async (checked: boolean) => {
      const current = ctx.state.get('config');
      const next: Config = {
        ...current,
        indicators: checked
          ? [...new Set([...current.indicators, 'price'])]
          : current.indicators.filter((item) => item !== 'price'),
      };
      await ctx.state.set('config', next);
      await saveConfig(next);
    };

    const toggleChangePct = async (checked: boolean) => {
      const current = ctx.state.get('config');
      const next: Config = {
        ...current,
        indicators: checked
          ? [...new Set([...current.indicators, 'changePct'])]
          : current.indicators.filter((item) => item !== 'changePct'),
      };
      await ctx.state.set('config', next);
      await saveConfig(next);
    };

    const extraSwitches: RenderNode[] = EXTRA_INDICATORS.map((item) => {
      const toggle = async (checked: boolean) => {
        const current = ctx.state.get('config');
        const next: Config = {
          ...current,
          indicators: checked
            ? [...new Set([...current.indicators, item.key])]
            : current.indicators.filter((key) => key !== item.key),
        };
        await ctx.state.set('config', next);
        await saveConfig(next);
      };
      return Switch({
        key: `ind-switch-${item.key}`,
        label: item.label,
        checked: config.indicators.includes(item.key),
        onChange: toggle,
      });
    });

    const setInterval = async (value: string) => {
      const current = ctx.state.get('config');
      const next: Config = { ...current, refreshSec: Number(value) };
      await ctx.state.set('config', next);
      await saveConfig(next);
    };

    const setScheme = async (value: string) => {
      const current = ctx.state.get('config');
      const next: Config = {
        ...current,
        colorScheme: value === 'greenUp' ? 'greenUp' : 'redUp',
      };
      await ctx.state.set('config', next);
      await saveConfig(next);
    };

    return Box({
      direction: 'column',
      gap: '4',
      children: [
        Text({ size: 'lg', weight: 'semibold', children: '股票行情' }),
        Text({
          size: 'sm',
          tone: 'secondary',
          children: '在聊天输入框上方显示实时股价与涨跌。支持沪深、港股、美股及指数。',
        }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '实时行情' }),
            error
              ? Box({
                  direction: 'row',
                  gap: '2',
                  align: 'center',
                  children: [
                    Tag({ label: '获取失败', tone: 'danger' }),
                    Text({ size: 'sm', tone: 'secondary', children: error }),
                  ],
                })
              : undefined,
            ...quoteRows,
          ],
        }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '添加标的' }),
            Input({
              key: 'stock-ticker-input',
              label: '代码或名称',
              placeholder: '例如 600519 / 00700 / AAPL / 贵州茅台',
              submitLabel: '添加',
              onSubmit: addStock,
            }),
            resolving ? Spinner({ label: '正在解析…' }) : undefined,
            notice ? Text({ size: 'sm', tone: 'secondary', children: notice }) : undefined,
            ...stockRows,
          ],
        }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '显示指标' }),
            Box({
              direction: 'row',
              wrap: true,
              gap: '3',
              align: 'center',
              children: [
                Switch({
                  key: 'ind-switch-price',
                  label: '最新价',
                  checked: config.indicators.includes('price'),
                  onChange: togglePrice,
                }),
                Switch({
                  key: 'ind-switch-changePct',
                  label: '涨跌幅',
                  checked: config.indicators.includes('changePct'),
                  onChange: toggleChangePct,
                }),
                ...extraSwitches,
              ],
            }),
          ],
        }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '刷新与配色' }),
            Select({
              key: 'stock-ticker-interval',
              label: '刷新间隔',
              value: String(config.refreshSec),
              options: [
                { value: '5', label: '每 5 秒' },
                { value: '10', label: '每 10 秒' },
                { value: '30', label: '每 30 秒' },
                { value: '60', label: '每 60 秒' },
              ],
              onSelect: setInterval,
            }),
            Select({
              key: 'stock-ticker-scheme',
              label: '涨跌配色',
              value: config.colorScheme,
              options: [
                { value: 'redUp', label: '红涨绿跌' },
                { value: 'greenUp', label: '绿涨红跌' },
              ],
              onSelect: setScheme,
            }),
          ],
        }),
        await next(),
      ],
    });
  });
};
