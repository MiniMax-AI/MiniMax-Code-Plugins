import { expect, find, mount, pointer, press, test } from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';

const QUOTE_PAYLOAD = {
  rc: 0,
  data: {
    total: 2,
    diff: [
      {
        f1: 2,
        f2: 153150,
        f3: 23,
        f4: 350,
        f12: '600519',
        f13: 1,
        f14: '贵州茅台',
      },
      {
        f1: 2,
        f2: 1215,
        f3: 58,
        f4: 7,
        f12: '000001',
        f13: 0,
        f14: '平安银行',
      },
    ],
  },
};

const SEARCH_PAYLOAD = {
  QuotationCodeTable: {
    Data: [
      {
        Code: '600519',
        Name: '贵州茅台',
        QuoteID: '1.600519',
        Classify: 'AStock',
      },
    ],
  },
};

const WATCHLIST = {
  stocks: [
    { secid: '1.600519', code: '600519', name: '贵州茅台' },
    { secid: '0.000001', code: '000001', name: '平安银行' },
  ],
  indicators: ['price', 'changePct'],
  colorScheme: 'redUp',
  refreshSec: 10,
};

test('the band shows every configured stock with its price and change', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { config: WATCHLIST, quotes: [] },
    http: async () => ({ status: 200, text: JSON.stringify(QUOTE_PAYLOAD) }),
  });

  expect(find(site, { text: '贵州茅台' })).toBeDefined();
  expect(find(site, { text: '平安银行' })).toBeDefined();
});

test('the band asks for the watchlist before it can draw quotes', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { config: { ...WATCHLIST, stocks: [] }, quotes: [] },
    http: async () => ({ status: 200, text: JSON.stringify(QUOTE_PAYLOAD) }),
  });

  expect(find(site, { text: '行情条：还没有添加股票' })).toBeDefined();
  expect(find(site, { label: '添加股票' })).toBeDefined();
});

test('the panel lists the watchlist and the indicator controls', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'stock-ticker',
    state: { config: WATCHLIST, quotes: [] },
    http: async () => ({ status: 200, text: JSON.stringify(QUOTE_PAYLOAD) }),
  });

  expect(find(site, { text: '贵州茅台 600519' })).toBeDefined();
  expect(find(site, { text: '实时行情' })).toBeDefined();
  expect(find(site, { text: '显示指标' })).toBeDefined();
});

test('adding a stock resolves the code and stores it', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'stock-ticker',
    state: { config: { ...WATCHLIST, stocks: [] }, quotes: [] },
    http: async (request) =>
      request.url.includes('suggest')
        ? { status: 200, text: JSON.stringify(SEARCH_PAYLOAD) }
        : { status: 200, text: JSON.stringify(QUOTE_PAYLOAD) },
  });

  await press(site, { type: 'Input' }, '600519');

  const config = site.state().config as typeof WATCHLIST;
  expect(config.stocks.map((stock) => stock.secid)).toEqual(['1.600519']);
  expect(site.state().notice).toBe('已添加 贵州茅台');
  expect(find(site, { text: /添加失败/ })).toBe(undefined);
});

test('the band refresh and settings buttons are icon-only and a hide control sits at the end', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { config: WATCHLIST, quotes: [] },
    http: async () => ({ status: 200, text: JSON.stringify(QUOTE_PAYLOAD) }),
  });

  const refresh = find(site, { key: 'stock-ticker-refresh' });
  const settings = find(site, { key: 'stock-ticker-open' });
  const hide = find(site, { key: 'stock-ticker-hide' });
  expect(refresh).toBeDefined();
  expect(settings).toBeDefined();
  expect(hide).toBeDefined();
  expect((refresh!.node as { props: { label: string; icon: string } }).props.label).toBe('');
  expect((refresh!.node as { props: { label: string; icon: string } }).props.icon).toBe('refresh');
  expect((settings!.node as { props: { label: string; icon: string } }).props.label).toBe('');
  expect((settings!.node as { props: { label: string; icon: string } }).props.icon).toBe(
    'settings',
  );
  expect((hide!.node as { props: { role: string; label: string } }).props.role).toBe('dismiss');
});

test('hiding the band leaves only a small label that reveals it after five seconds', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { config: WATCHLIST, quotes: [] },
    http: async () => ({ status: 200, text: JSON.stringify(QUOTE_PAYLOAD) }),
  });

  await press(site, { key: 'stock-ticker-hide' });
  expect(site.state().hidden).toBe(true);
  expect(find(site, { text: '贵州茅台' })).toBe(undefined);
  expect(find(site, { text: '股票行情' })).toBeDefined();

  await pointer(site, 'stock-ticker-hover', { type: 'enter', x: 0, y: 0 });
  await site.advance(4000);
  expect(site.state().hidden).toBe(true);

  await site.advance(1200);
  expect(site.state().hidden).toBe(false);
  expect(find(site, { text: '贵州茅台' })).toBeDefined();
  expect(find(site, { text: '股票行情' })).toBe(undefined);
});

test('leaving the hidden label resets the five-second count', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { config: WATCHLIST, quotes: [], hidden: true },
    http: async () => ({ status: 200, text: JSON.stringify(QUOTE_PAYLOAD) }),
  });

  await pointer(site, 'stock-ticker-hover', { type: 'enter', x: 0, y: 0 });
  await site.advance(3000);
  await pointer(site, 'stock-ticker-hover', { type: 'leave', x: 0, y: 0 });
  await pointer(site, 'stock-ticker-hover', { type: 'enter', x: 0, y: 0 });
  await site.advance(3000);
  expect(site.state().hidden).toBe(true);

  await site.advance(2200);
  expect(site.state().hidden).toBe(false);
});

test('the band draws the parsed price and change of each quote', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { config: WATCHLIST, quotes: [] },
    http: async () => ({ status: 200, text: JSON.stringify(QUOTE_PAYLOAD) }),
  });

  await site.advance(1500);

  expect(find(site, { text: '1531.50' })).toBeDefined();
  expect(find(site, { text: '+0.23%' })).toBeDefined();
  expect(find(site, { text: '12.15' })).toBeDefined();
  expect(find(site, { text: '+0.58%' })).toBeDefined();
});
