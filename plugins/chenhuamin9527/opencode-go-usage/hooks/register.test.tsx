import {
  expect,
  findAll,
  find,
  listCommands,
  mount,
  press,
  runCommand,
  test,
  unmount,
  waitFor,
} from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';
import { buildMonthlyTrendSvg, computeForecast, recordSample } from './trend';

const OK_USAGE = {
  ok: true,
  fetchedAt: 1,
  usage: {
    rolling: { status: 'ok', percent: 62, resetsAt: '2031-01-01T00:00:00Z' },
    weekly: { status: 'ok', percent: 31, resetsAt: '2031-01-05T00:00:00Z' },
    monthly: { status: 'ok', percent: 44, resetsAt: '2031-01-20T00:00:00Z' },
  },
};

function okResult() {
  return { content: [{ type: 'text', text: JSON.stringify(OK_USAGE) }] };
}

function okResultWith(monthlyPercent: number) {
  const usage = {
    ...OK_USAGE,
    usage: { ...OK_USAGE.usage, monthly: { ...OK_USAGE.usage.monthly, percent: monthlyPercent } },
  };
  return { content: [{ type: 'text', text: JSON.stringify(usage) }] };
}

function errorResult(code: string, message = '') {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ ok: false, error: { code, message } }) }],
  };
}

test('band shows the three quota percentages and opens the detail pane', async () => {
  const site = await mount({ register, site: 'above-prompt', mcp: () => okResult() });
  expect(find(site, { text: 'OpenCode Go' })).toBeDefined();
  expect(find(site, { text: '5h 62% · 周 31% · 月 44%' })).toBeDefined();
  expect(find(site, { label: '用量偏高' })).not.toBeDefined();
  expect(find(site, { text: '额度充足' })).not.toBeDefined();
  expect(find(site, { label: '刷新' })).toBeDefined();
  expect(find(site, { label: '展开' })).not.toBeDefined();
  expect(find(site, { label: '收起' })).not.toBeDefined();
  await press(site, { label: '详情' });
  expect(site.effects.some((effect) => effect.type === 'ui.open' && effect.id === 'opencode-go')).toBe(true);
  unmount(site);
});

test('the band can be dismissed and restored with /opencode-go show', async () => {
  const site = await mount({ register, site: 'above-prompt', mcp: () => okResult() });
  expect(find(site, { text: 'OpenCode Go' })).toBeDefined();
  await press(site, { label: '隐藏 OpenCode Go 状态栏' });
  expect(find(site, { text: 'OpenCode Go' })).not.toBeDefined();
  const shown = await runCommand(site, 'opencode-go', 'show');
  expect(shown.text).toMatch(/恢复显示/);
  expect(find(site, { text: 'OpenCode Go' })).toBeDefined();
  const hidden = await runCommand(site, 'opencode-go', 'hide');
  expect(hidden.text).toMatch(/已隐藏/);
  expect(find(site, { text: 'OpenCode Go' })).not.toBeDefined();
  unmount(site);
});

test('/opencode-go advertises refresh, hide and show in its argument hint', async () => {
  const site = await mount({ register, site: 'above-prompt', mcp: () => okResult() });
  const commands = await listCommands(site);
  const command = commands.find((item) => item.name === 'opencode-go');
  expect(command).toBeDefined();
  expect(command?.argumentHint).toBe('[refresh|hide|show]');
  unmount(site);
});

test('pane lists the three windows with percentages', async () => {
  const site = await mount({ register, site: 'pane', id: 'opencode-go', mcp: () => okResult() });
  expect(find(site, { text: 'OpenCode Go 用量' })).toBeDefined();
  expect(findAll(site, { type: 'Progress' }).length).toBe(3);
  expect(find(site, { label: '5 小时滚动窗口' })).toBeDefined();
  expect(find(site, { label: '每月额度' })).toBeDefined();
  unmount(site);
});

test('the pane draws the monthly trend chart and forecast summary', async () => {
  const site = await mount({ register, site: 'pane', id: 'opencode-go', mcp: () => okResult() });
  expect(find(site, { text: '月度额度已用 44%' })).toBeDefined();
  expect(find(site, { text: /Go 用量 · 2031年1月20日续费/ })).toBeDefined();
  expect(findAll(site, { type: 'Svg' }).length).toBe(1);
  expect(find(site, { text: '当前状态' })).not.toBeDefined();
  expect(find(site, { text: '状态与刷新' })).not.toBeDefined();
  expect(find(site, { text: '额度充足' })).not.toBeDefined();
  unmount(site);
});

test('successful refreshes append the monthly reading to local history', async () => {
  let calls = 0;
  const site = await mount({
    register,
    site: 'pane',
    id: 'opencode-go',
    mcp: () => {
      calls += 1;
      return okResultWith(calls === 1 ? 10 : 12);
    },
  });
  await press(site, { label: '刷新' });
  expect(calls).toBe(2);
  const mounted = site.state() as { history: { points: { p: number }[] } };
  expect(mounted.history.points.length).toBe(2);
  expect(mounted.history.points[0].p).toBe(10);
  expect(mounted.history.points[1].p).toBe(12);
  unmount(site);
});

test('a nearly exhausted window still shows a warning tag in the band', async () => {
  const usage = {
    ...OK_USAGE,
    usage: { ...OK_USAGE.usage, monthly: { ...OK_USAGE.usage.monthly, percent: 92 } },
  };
  const site = await mount({
    register,
    site: 'above-prompt',
    mcp: () => ({ content: [{ type: 'text', text: JSON.stringify(usage) }] }),
  });
  expect(find(site, { label: '接近上限' })).toBeDefined();
  unmount(site);
});

test('a rejected key shows a failure state instead of zeros', async () => {
  const site = await mount({ register, site: 'above-prompt', mcp: () => errorResult('invalid_key') });
  expect(find(site, { label: '读取失败' })).toBeDefined();
  expect(find(site, { text: /Key 无效或已过期/ })).toBeDefined();
  expect(find(site, { text: /0%/ })).not.toBeDefined();
  unmount(site);
});

test('an expired key gets its own actionable message', async () => {
  const site = await mount({ register, site: 'above-prompt', mcp: () => errorResult('key_expired') });
  expect(find(site, { text: /API Key 已过期/ })).toBeDefined();
  expect(find(site, { text: /重新登录不会续期/ })).toBeDefined();
  unmount(site);
});

test('keeps the last good reading marked stale when a later refresh fails', async () => {
  let calls = 0;
  const site = await mount({
    register,
    site: 'above-prompt',
    mcp: () => {
      calls += 1;
      return calls === 1 ? okResult() : errorResult('network', '无法连接 opencode.ai');
    },
  });
  expect(find(site, { text: '5h 62% · 周 31% · 月 44%' })).toBeDefined();
  await site.advance(5 * 60 * 1000);
  await waitFor(() => expect(find(site, { label: '数据过期' })).toBeDefined());
  expect(find(site, { text: '5h 62% · 周 31% · 月 44%' })).toBeDefined();
  expect(calls).toBe(2);
  unmount(site);
});

test('the /opencode-go command reports usage and refreshes on demand', async () => {
  let calls = 0;
  const site = await mount({
    register,
    site: 'above-prompt',
    mcp: () => {
      calls += 1;
      return okResult();
    },
  });
  const report = await runCommand(site, 'opencode-go');
  expect(report.text).toMatch(/5h 62%/);
  expect(report.text).toMatch(/月 44%/);
  const refreshed = await runCommand(site, 'opencode-go', 'refresh');
  expect(refreshed.text).toMatch(/周 31%/);
  expect(calls).toBe(2);
  unmount(site);
});

test('forecast extrapolates linearly from the cycle start', () => {
  const now = Date.UTC(2026, 11, 31, 3, 0, 0);
  const f = computeForecast(
    { percent: 23, resetsAt: new Date(Date.UTC(2027, 0, 12, 3, 7, 58)).toISOString() },
    now,
  );
  expect(f.valid).toBe(true);
  expect(f.dailyAvg).toBeDefined();
  expect(Math.round(f.predicted as number)).toBe(38);
  expect((f.dailyAvg as number).toFixed(1)).toBe('1.2');
});

test('monthly series starts over on a new reset and ignores unchanged readings', () => {
  const a = recordSample(undefined, 'cycle-1', 1000, 10);
  expect(a.points.length).toBe(1);
  const b = recordSample(a, 'cycle-1', 2000, 10);
  expect(b).toBe(a);
  const c = recordSample(a, 'cycle-1', 3000, 12);
  expect(c.points.length).toBe(2);
  const d = recordSample(c, 'cycle-2', 4000, 1);
  expect(d.points).toEqual([{ t: 4000, p: 1 }]);
});

test('the trend chart SVG marks the limit, forecast endpoint and estimate', () => {
  const now = Date.UTC(2026, 11, 31, 3, 0, 0);
  const monthly = { percent: 23, resetsAt: new Date(Date.UTC(2027, 0, 12, 3, 7, 58)).toISOString() };
  const trend = buildMonthlyTrendSvg({ now, monthly, points: [{ t: Date.UTC(2026, 11, 20, 3, 0, 0), p: 10 }] });
  const svg = trend ? trend.svg : '';
  expect(svg).toContain('38%');
  expect(svg).toContain('月度上限');
  expect(svg).toContain('<polyline');
  expect(trend ? trend.estimated : false).toBe(true);
});
