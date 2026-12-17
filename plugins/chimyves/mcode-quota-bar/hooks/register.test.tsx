import { expect, findAll, find, mount, press, test, waitFor } from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';

function snapshot(providers: Record<string, unknown>, lang = 'zh', fetchedAt = 1765860000000) {
  return { fetchedAt, lang, providers };
}

const opencodeOk = {
  status: 'ok',
  windows: [
    { key: 'rolling', label: '5 小时', short: '5h', percent: 4, resetAt: null, resetText: '2 小时 13 分钟后（14:09）' },
    { key: 'weekly', label: '每周', short: '周', percent: 29, resetAt: null, resetText: '4 天后（12/20 00:00）' },
    { key: 'monthly', label: '每月', short: '月', percent: 14, resetAt: null, resetText: '29 天后（1/14 13:53）' },
  ],
};

const zhipuOk = {
  status: 'ok',
  plan: 'pro',
  windows: [
    { key: '5h', label: '5 小时 Token', short: '5h', percent: 40, resetAt: null, resetText: '3 小时 30 分钟后（16:30）' },
    { key: 'weekly', label: '每周 Token', short: '周', percent: 52, resetAt: null, resetText: '5 天后（12/21 00:00）' },
    { key: 'mcp', label: 'MCP 月度额度', short: 'MCP', percent: 12, resetAt: null, resetText: null, detail: '123 / 1000' },
  ],
};

const opencodeOkEn = {
  status: 'ok',
  windows: [
    { key: 'rolling', label: '5-hour', short: '5h', percent: 4, resetAt: null, resetText: 'in 2h 13m (14:09)' },
    { key: 'weekly', label: 'Weekly', short: 'wk', percent: 29, resetAt: null, resetText: 'in 4d (12/20 00:00)' },
    { key: 'monthly', label: 'Monthly', short: 'mo', percent: 14, resetAt: null, resetText: 'in 29d (1/14 13:53)' },
  ],
};

const zhipuOkEn = {
  status: 'ok',
  plan: 'pro',
  windows: [
    { key: '5h', label: '5-hour tokens', short: '5h', percent: 40, resetAt: null, resetText: 'in 3h 30m (16:30)' },
    { key: 'weekly', label: 'Weekly tokens', short: 'wk', percent: 52, resetAt: null, resetText: 'in 5d (12/21 00:00)' },
    { key: 'mcp', label: 'Monthly MCP quota', short: 'MCP', percent: 12, resetAt: null, resetText: null, detail: '123 / 1000' },
  ],
};

function okSnapshot() {
  return snapshot({ opencodeGo: opencodeOk, zhipu: zhipuOk });
}

function okSnapshotEn() {
  return snapshot({ opencodeGo: opencodeOkEn, zhipu: zhipuOkEn }, 'en');
}

function reply(payload: unknown) {
  return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
}

test('band shows both providers usage from the bundled MCP server', async () => {
  const calls: string[] = [];
  const site = await mount({
    register,
    site: 'above-prompt',
    mcp: async (server, tool) => {
      calls.push(server + '/' + tool);
      return reply(okSnapshot());
    },
  });
  await waitFor(() => expect(find(site, { text: 'OpenCode Go' })).toBeDefined());
  expect(find(site, { text: '5h 4% · 周 29% · 月 14%' })).toBeDefined();
  expect(find(site, { text: '智谱 Coding' })).toBeDefined();
  expect(find(site, { text: '5h 40% · 周 52% · MCP 12%' })).toBeDefined();
  expect(find(site, { label: '详情' })).toBeDefined();
  expect(calls).toEqual(['mcode-quota-bar/get_usage']);
});

test('details button opens the mcode-quota-bar pane', async () => {
  const site = await mount({ register, site: 'above-prompt', mcp: async () => reply(okSnapshot()) });
  await waitFor(() => expect(find(site, { label: '详情' })).toBeDefined());
  await press(site, { label: '详情' });
  const opened = site.effects.filter((effect) => effect.type === 'ui.open');
  expect(opened.length).toBe(1);
  const effect = opened[0];
  expect(effect.type === 'ui.open' ? effect.id : '').toBe('mcode-quota-bar');
  expect(effect.type === 'ui.open' ? effect.title : '').toBe('套餐用量');
  expect(effect.type === 'ui.open' ? effect.focus : undefined).toBe(true);
});

test('band flags windows near or over the limit', async () => {
  const payload = snapshot({
    opencodeGo: {
      status: 'ok',
      windows: [{ key: 'rolling', label: '5 小时', short: '5h', percent: 85, resetAt: null, resetText: null }],
    },
    zhipu: {
      status: 'ok',
      windows: [{ key: '5h', label: '5 小时 Token', short: '5h', percent: 104, resetAt: null, resetText: null }],
    },
  });
  const site = await mount({ register, site: 'above-prompt', mcp: async () => reply(payload) });
  await waitFor(() => expect(find(site, { text: '5h 85%' })).toBeDefined());
  expect(find(site, { text: '偏高' })).toBeDefined();
  expect(find(site, { text: '已用尽' })).toBeDefined();
});

test('pane shows quota windows, plan and refreshes on demand', async () => {
  let calls = 0;
  const site = await mount({
    register,
    site: 'pane',
    id: 'mcode-quota-bar',
    mcp: async () => {
      calls += 1;
      return reply(okSnapshot());
    },
  });
  await waitFor(() => expect(findAll(site, { type: 'Progress' }).length).toBe(6));
  expect(find(site, { text: '套餐用量' })).toBeDefined();
  expect(find(site, { text: 'OpenCode Go' })).toBeDefined();
  expect(find(site, { text: '智谱 Coding Plan' })).toBeDefined();
  expect(find(site, { text: 'pro' })).toBeDefined();
  expect(find(site, { text: '123 / 1000' })).toBeDefined();
  expect(find(site, { text: '用量来自所添加套餐服务方的官方用量接口；凭据只在本机读取，不会经过对话，也不保存在扩展状态中。' })).toBeDefined();
  expect(findAll(site, { type: 'Link' }).length).toBe(2);
  expect(calls).toBe(1);
  await press(site, { label: '刷新' });
  await waitFor(() => expect(calls).toBe(2));
});

test('band and pane show setup hints and errors after repeated failures', async () => {
  const payload = snapshot({
    opencodeGo: {
      status: 'unconfigured',
      message: '未找到 OpenCode Go 凭据。',
      configPath: '/home/me/.config/mcode-quota-bar/config.json',
    },
    zhipu: { status: 'error', error: 'HTTP 401（凭据被拒绝）' },
  });
  const band = await mount({ register, site: 'above-prompt', mcp: async () => reply(payload) });
  await waitFor(() => expect(find(band, { text: '未配置' })).toBeDefined());
  expect(find(band, { text: '查询失败' })).toBe(undefined);
  await band.advance(60 * 1000);
  await waitFor(() => expect(find(band, { text: '查询失败' })).toBeDefined());

  const pane = await mount({ register, site: 'pane', id: 'mcode-quota-bar', mcp: async () => reply(payload) });
  await waitFor(() => expect(find(pane, { text: '未配置凭据' })).toBeDefined());
  expect(find(pane, { text: '未找到 OpenCode Go 凭据。' })).toBeDefined();
  expect(find(pane, { text: '查询失败' })).toBe(undefined);
  await pane.advance(60 * 1000);
  await waitFor(() => expect(find(pane, { text: 'HTTP 401（凭据被拒绝）' })).toBeDefined());
  expect(find(pane, { text: '查询失败' })).toBeDefined();
});

test('timer refresh and failures keep the last snapshot visible', async () => {
  let calls = 0;
  let fail = false;
  const site = await mount({
    register,
    site: 'pane',
    id: 'mcode-quota-bar',
    mcp: async () => {
      calls += 1;
      if (fail) throw new Error('boom');
      return reply(okSnapshot());
    },
  });
  await waitFor(() => expect(findAll(site, { type: 'Progress' }).length).toBe(6));
  expect(calls).toBe(1);
  await site.advance(60 * 1000);
  await waitFor(() => expect(calls).toBe(2));
  fail = true;
  await press(site, { label: '刷新' });
  await waitFor(() => expect(site.state().loading).toBe(false));
  expect(find(site, { text: '刷新失败' })).toBe(undefined);
  expect(findAll(site, { type: 'Progress' }).length).toBe(6);
  await press(site, { label: '刷新' });
  await waitFor(() => expect(find(site, { text: '刷新失败' })).toBeDefined());
  expect(find(site, { text: /boom/ })).toBeDefined();
  expect(findAll(site, { type: 'Progress' }).length).toBe(6);
  fail = false;
  await press(site, { label: '刷新' });
  await waitFor(() => expect(find(site, { text: '刷新失败' })).toBe(undefined));
  expect(findAll(site, { type: 'Progress' }).length).toBe(6);
});

test('only providers added in MiniMax Code are shown', async () => {
  const single = snapshot({ opencodeGo: opencodeOk });
  const band = await mount({ register, site: 'above-prompt', mcp: async () => reply(single) });
  await waitFor(() => expect(find(band, { text: 'OpenCode Go' })).toBeDefined());
  expect(find(band, { text: '智谱 Coding' })).toBe(undefined);
  expect(find(band, { label: '详情' })).toBeDefined();

  const pane = await mount({ register, site: 'pane', id: 'mcode-quota-bar', mcp: async () => reply(single) });
  await waitFor(() => expect(findAll(pane, { type: 'Progress' }).length).toBe(3));
  expect(find(pane, { text: 'OpenCode Go' })).toBeDefined();
  expect(find(pane, { text: '智谱 Coding Plan' })).toBe(undefined);
  expect(findAll(pane, { type: 'Link' }).length).toBe(1);

  const empty = snapshot({});
  let emptyCalls = 0;
  const hidden = await mount({ register, site: 'above-prompt', mcp: async () => {
    emptyCalls += 1;
    return reply(empty);
  } });
  await waitFor(() => expect(emptyCalls).toBe(1));
  await waitFor(() => expect(hidden.state().snapshot).toBeDefined());
  expect(find(hidden, { label: '详情' })).toBe(undefined);
  expect(find(hidden, { text: 'OpenCode Go' })).toBe(undefined);
  expect(find(hidden, { text: '智谱 Coding' })).toBe(undefined);

  const emptyPane = await mount({ register, site: 'pane', id: 'mcode-quota-bar', mcp: async () => reply(empty) });
  await waitFor(() => expect(find(emptyPane, { text: /未在 MiniMax Code 中添加/ })).toBeDefined());
  expect(findAll(emptyPane, { type: 'Link' }).length).toBe(0);
});

test('interface follows the language reported by the usage server', async () => {
  const calls: Array<{ server: string; tool: string; args: unknown }> = [];
  const site = await mount({
    register,
    site: 'pane',
    id: 'mcode-quota-bar',
    mcp: async (server, tool, args) => {
      calls.push({ server, tool, args });
      return reply(okSnapshotEn());
    },
  });
  await waitFor(() => expect(findAll(site, { type: 'Progress' }).length).toBe(6));
  expect(find(site, { text: 'Plan Usage' })).toBeDefined();
  expect(find(site, { label: 'Refresh' })).toBeDefined();
  expect(find(site, { text: '5-hour' })).toBeDefined();
  expect(find(site, { text: 'Monthly MCP quota' })).toBeDefined();
  expect(find(site, { text: 'Usage comes from the official usage endpoints of the added plan providers. Credentials are read locally and never pass through the conversation or extension state.' })).toBeDefined();
  expect(calls[calls.length - 1]).toEqual({ server: 'mcode-quota-bar', tool: 'get_usage', args: {} });

  const band = await mount({ register, site: 'above-prompt', mcp: async () => reply(okSnapshotEn()) });
  await waitFor(() => expect(find(band, { text: 'Zhipu Coding' })).toBeDefined());
  expect(find(band, { text: '5h 4% · wk 29% · mo 14%' })).toBeDefined();
  expect(find(band, { label: 'Details' })).toBeDefined();
});

test('provider errors keep the last data and mark it stale after two consecutive failures', async () => {
  let calls = 0;
  const withZhipuError = snapshot({
    opencodeGo: opencodeOk,
    zhipu: { status: 'error', error: 'HTTP 500（上游错误）' },
  }, 'zh', 1765860120000);
  const site = await mount({
    register,
    site: 'pane',
    id: 'mcode-quota-bar',
    mcp: async () => {
      calls += 1;
      return reply(calls === 1 ? okSnapshot() : withZhipuError);
    },
  });
  await waitFor(() => expect(findAll(site, { type: 'Progress' }).length).toBe(6));
  await site.advance(60 * 1000);
  await waitFor(() => expect(calls).toBe(2));
  await waitFor(() => expect(site.state().loading).toBe(false));
  expect(find(site, { text: '数据过期' })).toBe(undefined);
  expect(find(site, { text: '查询失败' })).toBe(undefined);
  expect(find(site, { text: '智谱 Coding Plan' })).toBeDefined();
  expect(findAll(site, { type: 'Progress' }).length).toBe(6);
  await site.advance(60 * 1000);
  await waitFor(() => expect(calls).toBe(3));
  await waitFor(() => expect(find(site, { text: '数据过期' })).toBeDefined());
  expect(find(site, { text: '查询失败' })).toBe(undefined);
  expect(find(site, { text: /HTTP 500/ })).toBeDefined();
  expect(find(site, { text: '智谱 Coding Plan' })).toBeDefined();
  expect(findAll(site, { type: 'Progress' }).length).toBe(6);

  let allCalls = 0;
  const bothError = snapshot({
    opencodeGo: { status: 'error', error: 'HTTP 503' },
    zhipu: { status: 'error', error: 'HTTP 503' },
  }, 'zh', 1765860120000);
  const allFail = await mount({
    register,
    site: 'pane',
    id: 'mcode-quota-bar',
    mcp: async () => {
      allCalls += 1;
      return reply(allCalls === 1 ? okSnapshot() : bothError);
    },
  });
  await waitFor(() => expect(findAll(allFail, { type: 'Progress' }).length).toBe(6));
  await allFail.advance(60 * 1000);
  await waitFor(() => expect(allCalls).toBe(2));
  await waitFor(() => expect(allFail.state().loading).toBe(false));
  expect((allFail.state().snapshot as { fetchedAt?: number }).fetchedAt).toBe(1765860000000);
  await allFail.advance(60 * 1000);
  await waitFor(() => expect(allCalls).toBe(3));
  await waitFor(() => expect(find(allFail, { text: '数据过期' })).toBeDefined());
  expect((allFail.state().snapshot as { fetchedAt?: number }).fetchedAt).toBe(1765860000000);
  expect(findAll(allFail, { type: 'Progress' }).length).toBe(6);
});

test('stale band data stays visible and recovers after a successful refresh', async () => {
  let calls = 0;
  const withZhipuError = snapshot({
    opencodeGo: opencodeOk,
    zhipu: { status: 'error', error: 'HTTP 500（上游错误）' },
  });
  const band = await mount({
    register,
    site: 'above-prompt',
    mcp: async () => {
      calls += 1;
      return reply(calls === 1 || calls >= 4 ? okSnapshot() : withZhipuError);
    },
  });
  await waitFor(() => expect(find(band, { text: '智谱 Coding' })).toBeDefined());
  await band.advance(60 * 1000);
  await waitFor(() => expect(calls).toBe(2));
  await waitFor(() => expect(band.state().loading).toBe(false));
  expect(find(band, { text: '数据过期' })).toBe(undefined);
  await band.advance(60 * 1000);
  await waitFor(() => expect(calls).toBe(3));
  await waitFor(() => expect(find(band, { text: '数据过期' })).toBeDefined());
  expect(find(band, { text: '查询失败' })).toBe(undefined);
  expect(find(band, { text: '智谱 Coding' })).toBeDefined();
  expect(find(band, { text: '5h 40% · 周 52% · MCP 12%' })).toBeDefined();
  expect(find(band, { label: '详情' })).toBeDefined();
  await band.advance(60 * 1000);
  await waitFor(() => expect(calls).toBe(4));
  await waitFor(() => expect(find(band, { text: '数据过期' })).toBe(undefined));
  expect(find(band, { text: '查询失败' })).toBe(undefined);
});

test('an initial failure stays hidden until the second consecutive failure', async () => {
  let calls = 0;
  const site = await mount({
    register,
    site: 'above-prompt',
    mcp: async () => {
      calls += 1;
      throw new Error('network down');
    },
  });
  await waitFor(() => expect(calls).toBe(1));
  await waitFor(() => expect(site.state().loading).toBe(false));
  expect(site.state().lastError).toBe(null);
  expect(find(site, { text: '查询失败' })).toBe(undefined);
  await site.advance(60 * 1000);
  await waitFor(() => expect(calls).toBe(2));
  await waitFor(() => expect(find(site, { text: '查询失败' })).toBeDefined());
  expect(find(site, { label: '详情' })).toBeDefined();
  expect(find(site, { text: 'network down' })).toBe(undefined);
});
