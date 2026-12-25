import { expect, find, mount, press, runCommand, test } from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';

const levels = ['low', 'medium', 'high', 'xhigh', 'max'];

function makeFake(initial: { defaultEffort: string; supported: boolean }) {
  const calls: string[] = [];
  let current = {
    exists: true,
    configPath: 'C:/tmp/config.yaml',
    defaultModel: 'minimax/MiniMax-M4',
    defaultModelOptions: levels,
    ...initial,
  };
  const mcp = async (server: string, tool: string, args?: Record<string, unknown>) => {
    calls.push(server + '/' + tool);
    if (tool === 'get_status') return { content: [{ type: 'text', text: JSON.stringify(current) }] };
    if (tool === 'set_default_effort') {
      const effort = String(args?.effort ?? '');
      current = { ...current, defaultEffort: effort, supported: levels.includes(effort) };
      return { content: [{ type: 'text', text: JSON.stringify({ ...current }) }] };
    }
    return { content: [{ type: 'text', text: JSON.stringify({ error: 'unknown tool' }) }], isError: true };
  };
  return { mcp, calls, current: () => current };
}

test('floating ball loads the saved default and persists a new level', async () => {
  const fake = makeFake({ defaultEffort: 'medium', supported: true });
  const site = await mount({ register, site: 'floating', mcp: fake.mcp });

  expect(find(site, { text: '思考档位' })).toBeDefined();
  expect(find(site, { text: '默认 medium' })).toBeDefined();
  expect(find(site, { label: '关闭悬浮球' })).toBeDefined();
  expect(find(site, { label: 'medium' })).toBeDefined();

  await press(site, { label: 'high' });

  expect(fake.calls).toEqual(['effort/get_status', 'effort/set_default_effort']);
  expect(site.state()).toEqual({ effort: 'high', model: 'minimax/MiniMax-M4', supported: true, floatVisible: true });
  expect(find(site, { text: '默认 high' })).toBeDefined();
  expect(site.effects.filter((effect) => effect.type === 'ui.toast').map((effect) => (effect.type === 'ui.toast' ? effect.text : ''))).toEqual([
    '默认思考档位已设为 high，新会话生效。',
  ]);
});

test('floating close button hides the ball and the pane can show it again', async () => {
  const fake = makeFake({ defaultEffort: 'medium', supported: true });
  const site = await mount({ register, site: 'floating', mcp: fake.mcp });

  await press(site, { label: '关闭悬浮球' });
  expect(site.state().floatVisible).toBe(false);
  expect(find(site, { key: 'float-ball' })).toBe(undefined);
});

test('pane has the level picker and toggles the floating ball', async () => {
  const fake = makeFake({ defaultEffort: 'medium', supported: true });
  const site = await mount({ register, site: 'pane', id: 'effort-panel', mcp: fake.mcp });

  expect(find(site, { text: '思考档位' })).toBeDefined();
  expect(find(site, { label: '关闭悬浮球' })).toBeDefined();
  expect(find(site, { text: '默认 medium' })).toBeDefined();

  await press(site, { label: '关闭悬浮球' });
  expect(site.state().floatVisible).toBe(false);
  expect(find(site, { label: '显示悬浮球' })).toBeDefined();

  await press(site, { label: '显示悬浮球' });
  expect(site.state().floatVisible).toBe(true);

  await press(site, { type: 'Select' }, 'max');
  expect(site.state().effort).toBe('max');
  expect(find(site, { text: '默认 max' })).toBeDefined();
  expect(site.effects.some((effect) => effect.type === 'ui.open' && effect.id === 'effort-panel')).toBe(true);
});

test('pane warns when the default model declares no effort levels', async () => {
  const fake = makeFake({ defaultEffort: 'high', supported: false });
  const site = await mount({ register, site: 'pane', id: 'effort-panel', mcp: fake.mcp });
  expect(find(site, { text: '默认模型未声明推理档位' })).toBeDefined();
});

test('floating rests as a small chip and reveals details on hover', async () => {
  const fake = makeFake({ defaultEffort: 'medium', supported: true });
  const site = await mount({ register, site: 'floating', mcp: fake.mcp });

  expect(find(site, { key: 'float-ball' })).toBeDefined();
  expect(find(site, { text: '中' })).toBeDefined();
  const details = find(site, { key: 'float-details' });
  expect(details).toBeDefined();
  if (details && details.node.type !== 'host') {
    expect(details.node.props.display).toBe('none');
    expect(details.node.props.hover).toEqual({ display: 'flex' });
  }
});

test('an unsupported high level falls back to the model highest declared level', async () => {
  const calls: string[] = [];
  let current = { exists: true, configPath: 'C:/tmp/config.yaml', defaultModel: 'teamorouter/gemini-4-carbon', defaultModelOptions: ['low', 'medium', 'high'], defaultEffort: 'medium', supported: true };
  const mcp = async (server: string, tool: string, args?: Record<string, unknown>) => {
    calls.push(server + '/' + tool);
    if (tool === 'get_status') return { content: [{ type: 'text', text: JSON.stringify(current) }] };
    const asked = String(args?.effort ?? '');
    const options = current.defaultModelOptions;
    const clamped = !options.includes(asked);
    const effective = clamped ? options[options.length - 1] : asked;
    current = { ...current, defaultEffort: effective, supported: true, requested: asked, clamped } as typeof current;
    return { content: [{ type: 'text', text: JSON.stringify({ ...current, requested: asked, clamped }) }] };
  };
  const site = await mount({ register, site: 'floating', mcp });

  await press(site, { label: 'max' });
  expect(site.state().effort).toBe('high');
  expect(find(site, { text: '默认档位 high' })).toBeDefined();
  expect(site.effects.filter((effect) => effect.type === 'ui.toast').map((effect) => (effect.type === 'ui.toast' ? effect.text : ''))).toEqual([
    '该模型最高支持 high，已设为 high（不支持 max）。',
  ]);
});

test('slash command shows and sets the default level', async () => {
  const fake = makeFake({ defaultEffort: 'medium', supported: true });
  const site = await mount({ register, site: 'floating', mcp: fake.mcp });

  const shown = await runCommand(site, 'effort', '');
  expect(shown.text).toContain('当前默认思考档位：medium');

  const changed = await runCommand(site, 'effort', 'max');
  expect(changed.text).toBe('默认思考档位已设为 max，新会话生效。');
  expect(fake.current().defaultEffort).toBe('max');

  const rejected = await runCommand(site, 'effort', 'turbo');
  expect(rejected.text).toContain('不支持的档位');
});
