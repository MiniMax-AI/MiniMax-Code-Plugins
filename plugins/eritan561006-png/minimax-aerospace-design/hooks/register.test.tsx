import { expect, find, mount, press, test } from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';

test('the band shows the designer button', async () => {
  const site = await mount({ register, site: 'above-prompt' });
  expect(find(site, { label: '生成设计提示词' })).toBeDefined();
});

test('the pane calls the aerospace prompt tool and fills the composer draft', async () => {
  const calls: Array<{ server: string; tool: string }> = [];
  const site = await mount({
    register,
    site: 'pane',
    id: 'minimax-aerospace-design',
    mcp: async (server, tool) => {
      calls.push({ server, tool });
      return { content: [{ type: 'text', text: '# MiniMaxCode 航空航天科研与工程设计任务' }] };
    },
  });

  expect(find(site, { label: '任务与已知约束' })).toBeDefined();

  await press(site, { label: '任务与已知约束' }, '为小型民用无人机设计巡航段机翼');
  await press(site, { label: '生成并填入草稿' });

  expect(calls.length).toBe(1);
  expect(calls[0].server).toBe('minimax-aerospace-design');
  expect(calls[0].tool).toBe('minimax_aerospace_design_prompt');
  expect(site.effects.some((effect) => effect.type === 'prompt.fill')).toBe(true);
});
