import { expect, find, mount, press, test, waitFor } from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';

const now = Date.now();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const window = (over: Record<string, number>) => ({
  startTime: now - HOUR,
  endTime: now + 49 * 60 * 1000,
  remainsMs: 49 * 60 * 1000,
  totalCount: 0,
  usageCount: 0,
  status: 1,
  remainingPercent: 94,
  ...over,
});

const payload = () =>
  JSON.stringify({
    ok: true,
    fetchedAt: now,
    source: 'https://api.minimax.cn/v1/api/openplatform/coding_plan/remains',
    keySource: 'MiniMax Code config',
    summary: '5-hour window 94% left',
    windows: [
      {
        model: 'general',
        interval: window({}),
        weekly: window({ startTime: now - DAY, endTime: now + 6 * DAY, status: 3, remainingPercent: 100 }),
      },
      {
        model: 'video',
        interval: window({ totalCount: 3, usageCount: 3, remainingPercent: 100 }),
        weekly: window({ startTime: now - DAY, endTime: now + 6 * DAY, totalCount: 21, usageCount: 21, remainingPercent: 100 }),
      },
    ],
  });

const okMcp = async () => ({ content: [{ type: 'text', text: payload() }] });

test('the band shows the 5-hour and the weekly quota and refreshes on demand', async () => {
  const calls: string[] = [];
  const site = await mount({
    register,
    site: 'above-prompt',
    mcp: async (server, tool) => {
      calls.push(server + '/' + tool);
      return okMcp();
    },
  });

  await waitFor(() => expect(find(site, { text: '5h 剩 94%' })).toBeDefined());
  expect(find(site, { text: '周 无限制' })).toBeDefined();

  await press(site, { label: '刷新' });
  expect(calls).toEqual(['quota/get_quota', 'quota/get_quota']);
});

test('the details button opens the pane', async () => {
  const site = await mount({ register, site: 'above-prompt', mcp: okMcp });
  await press(site, { label: '详情' });
  expect(
    site.effects.some((effect) => effect.type === 'ui.open' && effect.id === 'quota'),
  ).toBe(true);
});

test('a failed query shows the reason and the retry button loads the quota', async () => {
  let attempt = 0;
  const site = await mount({
    register,
    site: 'above-prompt',
    mcp: async () => {
      attempt += 1;
      if (attempt === 1) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'HTTP 401' }) }],
          isError: true,
        };
      }
      return okMcp();
    },
  });

  await waitFor(() => expect(find(site, { text: '查询失败' })).toBeDefined());
  await press(site, { label: '刷新' });
  expect(find(site, { text: '5h 剩 94%' })).toBeDefined();
});

test('the pane lists both windows and the other models', async () => {
  const site = await mount({ register, site: 'pane', id: 'quota', mcp: okMcp });

  await waitFor(() => expect(find(site, { text: '5 小时窗口（general）' })).toBeDefined());
  expect(find(site, { text: '周额度（general）' })).toBeDefined();
  expect(find(site, { text: 'video' })).toBeDefined();
});
