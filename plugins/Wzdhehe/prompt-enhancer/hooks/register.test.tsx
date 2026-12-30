import { expect, findAll, find, mount, press, test } from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';

type CapturedRequest = {
  model: string;
  prompt: string;
  system?: string;
  maxTokens?: number;
  timeoutMs?: number;
};

type VersionView = { text: string; supplements: string[] };

const versionsOf = (state: Record<string, unknown>): VersionView[] =>
  state.versions as VersionView[];

test('增强：读输入条文本、调用当前会话模型、保存第 1 版并打开面板', async () => {
  const requests: CapturedRequest[] = [];
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { input: '帮我写个脚本把桌面截图自动归档' },
    model: async (request) => {
      requests.push(request);
      return {
        isAnswered: true,
        text: '## 目标\n把桌面截图自动归档。\n\n## 验收标准\n- 新截图自动移入归档目录。',
      };
    },
  });
  await press(site, { key: 'enhance' });
  expect(requests.length).toBe(1);
  expect(requests[0].system ?? '').toContain('结构化任务说明');
  expect(requests[0].prompt).toContain('帮我写个脚本把桌面截图自动归档');
  expect(requests[0].prompt).not.toContain('上一版增强结果');
  expect(requests[0].maxTokens).toBe(16000);
  expect(requests[0].timeoutMs).toBe(180000);
  expect(site.state().status).toBe('done');
  const versions = versionsOf(site.state());
  expect(versions.length).toBe(1);
  expect(versions[0].text).toContain('## 目标');
  expect(versions[0].supplements.length).toBe(0);
  expect(site.state().currentIndex).toBe(0);
  expect(site.state().paneOpen).toBe(true);
  expect(site.effects.some((effect) => effect.type === 'ui.open')).toBe(true);
  expect(find(site, { key: 'enhance' })).toBeDefined();
  expect(find(site, { key: 'open-pane' })).toBeDefined();
  expect(find(site, { key: 'retry' })).not.toBeDefined();
  expect(find(site, { key: 'adopt' })).not.toBeDefined();
  expect(find(site, { key: 'close-pane' })).not.toBeDefined();
});

test('再次增强：把上一版增强结果全文一起发给模型，并新增版本', async () => {
  const requests: CapturedRequest[] = [];
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { input: '整理一下本周周报' },
    model: async (request) => {
      requests.push(request);
      return { isAnswered: true, text: requests.length === 1 ? '## 目标\n第一版增强' : '## 目标\n第二版增强' };
    },
  });
  await press(site, { key: 'enhance' });
  await press(site, { key: 'enhance' });
  expect(requests.length).toBe(2);
  expect(requests[1].prompt).toContain('上一版增强结果');
  expect(requests[1].prompt).toContain('第一版增强');
  expect(requests[1].prompt).toContain('明显不同的新版提示词');
  const versions = versionsOf(site.state());
  expect(versions.length).toBe(2);
  expect(site.state().currentIndex).toBe(1);
  expect(versions[1].text).toBe('## 目标\n第二版增强');
});

test('再次增强：会带上补充信息条目', async () => {
  const requests: CapturedRequest[] = [];
  const site = await mount({
    register,
    site: 'above-prompt',
    state: {
      input: '做一个动画介绍中国古代史',
      original: '做一个动画介绍中国古代史',
      status: 'done',
      versions: [{ text: '## 目标\n第一版', supplements: [] }],
      currentIndex: 0,
      supplements: ['加入分辨率要求', '  ', '面向中小学生'],
    },
    model: async (request) => {
      requests.push(request);
      return { isAnswered: true, text: '## 目标\n第二版' };
    },
  });
  await press(site, { key: 'enhance' });
  expect(requests.length).toBe(1);
  expect(requests[0].prompt).toContain('上一版增强结果');
  expect(requests[0].prompt).toContain('第一版');
  expect(requests[0].prompt).toContain('1. 加入分辨率要求');
  expect(requests[0].prompt).toContain('2. 面向中小学生');
  const versions = versionsOf(site.state());
  expect(versions.length).toBe(2);
  expect(versions[1].supplements).toEqual(['加入分辨率要求', '面向中小学生']);
});

test('填入输入框：把当前查看的版本写入默认输入框并提示成功', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'done',
      original: '写一个旅行清单',
      input: '写一个旅行清单',
      versions: [{ text: '## 目标\n生成旅行清单', supplements: [] }],
      currentIndex: 0,
    },
  });
  await press(site, { key: 'pane-adopt' });
  const fill = site.effects.find((effect) => effect.type === 'prompt.fill');
  expect(fill).toBeDefined();
  if (fill && fill.type === 'prompt.fill') {
    expect(fill.text).toBe('## 目标\n生成旅行清单');
    expect(fill.mode).toBe('replace');
  }
  const toasts = site.effects.filter((effect) => effect.type === 'ui.toast');
  expect(
    toasts.some((effect) => effect.type === 'ui.toast' && effect.text.includes('已填入默认输入框')),
  ).toBe(true);
});

test('编辑输入条：输入内容保存在 state.input，不触发模型请求', async () => {
  let called = 0;
  const site = await mount({
    register,
    site: 'above-prompt',
    model: async () => {
      called += 1;
      return { isAnswered: true, text: '不应该出现' };
    },
  });
  expect(find(site, { key: 'source-0' })).toBeDefined();
  await press(site, { key: 'source-0' }, '把会议纪要整理成行动项');
  expect(site.state().input).toBe('把会议纪要整理成行动项');
  expect(called).toBe(0);
  expect(find(site, { key: 'enhance' })).toBeDefined();
});

test('输入条换成新任务：不带上旧版本、旧补充，成功后重置版本历史', async () => {
  const requests: CapturedRequest[] = [];
  const site = await mount({
    register,
    site: 'above-prompt',
    state: {
      input: '新需求',
      status: 'done',
      original: '旧需求',
      versions: [{ text: '旧结果', supplements: ['旧补充'] }],
      currentIndex: 0,
      supplements: ['旧草稿'],
    },
    model: async (request) => {
      requests.push(request);
      return { isAnswered: true, text: '新结果' };
    },
  });
  expect(find(site, { key: 'enhance' })).toBeDefined();
  await press(site, { key: 'enhance' });
  expect(requests.length).toBe(1);
  expect(requests[0].prompt).toContain('新需求');
  expect(requests[0].prompt).not.toContain('旧结果');
  expect(requests[0].prompt).not.toContain('旧补充');
  expect(requests[0].prompt).not.toContain('旧草稿');
  const versions = versionsOf(site.state());
  expect(versions.length).toBe(1);
  expect(versions[0].text).toBe('新结果');
  expect(versions[0].supplements.length).toBe(0);
  expect(site.state().currentIndex).toBe(0);
  expect((site.state().supplements as string[]).length).toBe(0);
  expect(site.state().original).toBe('新需求');
});

test('空输入：不发模型请求并给出警告', async () => {
  let called = 0;
  const site = await mount({
    register,
    site: 'above-prompt',
    model: async () => {
      called += 1;
      return { isAnswered: true, text: '不应该出现' };
    },
  });
  await press(site, { key: 'enhance' });
  expect(called).toBe(0);
  expect(site.state().status).toBe('idle');
  const toast = site.effects.find((effect) => effect.type === 'ui.toast');
  expect(toast).toBeDefined();
  if (toast && toast.type === 'ui.toast') expect(toast.text).toContain('先在输入条里写一句提示词');
});

test('模型失败：进入 error 状态、提示原因并在面板显示失败', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { input: '帮我做周报' },
    model: async () => ({ isAnswered: false, reason: 'timeout' }),
  });
  await press(site, { key: 'enhance' });
  expect(site.state().status).toBe('error');
  expect(String(site.state().error)).toContain('超时');
  expect(site.effects.some((effect) => effect.type === 'ui.toast' && effect.text.includes('超时'))).toBe(true);
  expect(find(site, { key: 'failed' })).not.toBeDefined();
  const pane = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: { status: 'error', error: '模型响应超时，请重试。', input: '帮我做周报', versions: [] },
  });
  expect(find(pane, { key: 'pane-failed' })).toBeDefined();
  expect(find(pane, { key: 'pane-error' })).toBeDefined();
});

test('面板开关：输入条可打开面板，侧边面板可关闭', async () => {
  const band = await mount({ register, site: 'above-prompt' });
  expect(find(band, { key: 'open-pane' })).toBeDefined();
  await press(band, { key: 'open-pane' });
  expect(band.state().paneOpen).toBe(true);
  expect(band.effects.some((effect) => effect.type === 'ui.open')).toBe(true);
  const pane = await mount({ register, site: 'pane', id: 'enhancer', state: { paneOpen: true } });
  expect(find(pane, { key: 'close-pane' })).toBeDefined();
  await press(pane, { key: 'close-pane' });
  expect(pane.state().paneOpen).toBe(false);
  expect(pane.effects.some((effect) => effect.type === 'ui.close')).toBe(true);
});

test('结果面板：可切回历史版本并填入，顶部显示该版本用过的补充信息，且只有一个重试按钮', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'done',
      original: '原始需求',
      input: '原始需求',
      currentIndex: 1,
      versions: [
        { text: '## 目标\n第一版', supplements: [] },
        { text: '## 目标\n第二版', supplements: ['加入分辨率要求'] },
      ],
      supplements: [],
    },
  });
  expect(find(site, { key: 'pane-markdown' })).toBeDefined();
  expect(find(site, { text: '加入分辨率要求' })).toBeDefined();
  expect(find(site, { key: 'version-0' })).toBeDefined();
  expect(find(site, { key: 'version-1' })).toBeDefined();
  expect(findAll(site, { label: '重试' }).length).toBe(1);
  expect(findAll(site, { label: '换一版' }).length).toBe(0);
  expect(findAll(site, { label: '带补充信息重试' }).length).toBe(0);
  await press(site, { key: 'version-0' });
  expect(site.state().currentIndex).toBe(0);
  expect(find(site, { text: '加入分辨率要求' })).not.toBeDefined();
  await press(site, { key: 'pane-adopt' });
  let fills = site.effects.filter((effect) => effect.type === 'prompt.fill');
  expect(fills.length).toBe(1);
  if (fills[0] && fills[0].type === 'prompt.fill') expect(fills[0].text).toBe('## 目标\n第一版');
  await press(site, { key: 'version-1' });
  expect(site.state().currentIndex).toBe(1);
  expect(find(site, { text: '加入分辨率要求' })).toBeDefined();
  await press(site, { key: 'pane-adopt' });
  fills = site.effects.filter((effect) => effect.type === 'prompt.fill');
  expect(fills.length).toBe(2);
  if (fills[1] && fills[1].type === 'prompt.fill') expect(fills[1].text).toBe('## 目标\n第二版');
});

test('结果面板：底部可添加/编辑/删除补充条目，点唯一的重试按钮生成新版并带上上一版', async () => {
  const requests: CapturedRequest[] = [];
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'done',
      original: '做一个动画介绍中国古代史',
      input: '做一个动画介绍中国古代史',
      currentIndex: 0,
      versions: [{ text: '## 目标\n第一版', supplements: [] }],
      supplements: ['旧条目'],
    },
    model: async (request) => {
      requests.push(request);
      return { isAnswered: true, text: '## 目标\n第二版' };
    },
  });
  expect(find(site, { key: 'supplement-0' })).toBeDefined();
  expect(find(site, { key: 'supplement-remove-0' })).toBeDefined();
  expect(find(site, { key: 'supplement-add' })).toBeDefined();
  expect(find(site, { key: 'regenerate' })).toBeDefined();
  await press(site, { key: 'supplement-add' });
  expect((site.state().supplements as string[]).length).toBe(2);
  await press(site, { key: 'supplement-1' }, '加入分辨率要求');
  expect(site.state().supplements).toEqual(['旧条目', '加入分辨率要求']);
  await press(site, { key: 'supplement-remove-0' });
  expect(site.state().supplements).toEqual(['加入分辨率要求']);
  await press(site, { key: 'regenerate' });
  expect(requests.length).toBe(1);
  expect(requests[0].prompt).toContain('上一版增强结果');
  expect(requests[0].prompt).toContain('## 目标\n第一版');
  expect(requests[0].prompt).toContain('1. 加入分辨率要求');
  expect(requests[0].prompt).not.toContain('旧条目');
  const versions = versionsOf(site.state());
  expect(versions.length).toBe(2);
  expect(versions[1].text).toBe('## 目标\n第二版');
  expect(versions[1].supplements).toEqual(['加入分辨率要求']);
  expect(site.state().currentIndex).toBe(1);
  expect(site.state().status).toBe('done');
  expect(find(site, { text: '加入分辨率要求' })).toBeDefined();
});

test('结果面板：重试失败时保留旧版本可查看，且仍只有一个重试按钮', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'done',
      original: '需求',
      input: '需求',
      currentIndex: 0,
      versions: [{ text: '## 目标\n第一版', supplements: [] }],
      supplements: [],
    },
    model: async () => ({ isAnswered: false, reason: 'provider-error' }),
  });
  await press(site, { key: 'regenerate' });
  expect(site.state().status).toBe('error');
  expect(versionsOf(site.state()).length).toBe(1);
  expect(find(site, { key: 'pane-markdown' })).toBeDefined();
  expect(find(site, { key: 'pane-error' })).toBeDefined();
  expect(findAll(site, { label: '重试' }).length).toBe(1);
});

test('结果面板：首次失败时也可添加补充条目并重试成功', async () => {
  const requests: CapturedRequest[] = [];
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'error',
      error: '模型服务返回了错误，请稍后重试。',
      original: '原始需求',
      input: '原始需求',
      versions: [],
      supplements: [],
    },
    model: async (request) => {
      requests.push(request);
      return { isAnswered: true, text: '## 目标\n重试成功' };
    },
  });
  expect(find(site, { key: 'regenerate' })).toBeDefined();
  expect(findAll(site, { label: '重试' }).length).toBe(1);
  await press(site, { key: 'supplement-add' });
  await press(site, { key: 'supplement-0' }, '补充 A');
  await press(site, { key: 'regenerate' });
  expect(requests.length).toBe(1);
  expect(requests[0].prompt).toContain('补充 A');
  expect(site.state().status).toBe('done');
  const versions = versionsOf(site.state());
  expect(versions.length).toBe(1);
  expect(versions[0].text).toBe('## 目标\n重试成功');
  expect(site.state().currentIndex).toBe(0);
});

test('激活时发现残留 running 状态：重置为 error 并保留旧版本可查看', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'running',
      original: '旧原始需求',
      input: '旧原始需求',
      currentIndex: 0,
      versions: [{ text: '## 目标\n第一版', supplements: [] }],
      supplements: ['加入分辨率要求'],
      pendingOriginal: '现在为什么还不发第十七卷',
      pendingSupplements: ['加入分辨率要求'],
    },
  });
  expect(site.state().status).toBe('error');
  expect(String(site.state().error)).toContain('上一次增强被中断了');
  expect(find(site, { key: 'pane-markdown' })).toBeDefined();
  expect(find(site, { key: 'supplement-0' })).toBeDefined();
  expect(findAll(site, { label: '重试' }).length).toBe(1);
});

test('点击重试：运行中状态记录 pending 原始提示词与补充条目，成功后清空', async () => {
  let capturedStatus = '';
  let capturedOriginal = '';
  let capturedPending: string[] = [];
  let live: { state(): Readonly<Record<string, unknown>> } | undefined;
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'done',
      original: '做一个动画介绍中国古代史',
      input: '做一个动画介绍中国古代史',
      currentIndex: 0,
      versions: [{ text: '## 目标\n第一版', supplements: [] }],
      supplements: ['加入分辨率要求'],
    },
    model: async () => {
      const snapshot = live ? live.state() : {};
      capturedStatus = String(snapshot.status);
      capturedOriginal = String(snapshot.pendingOriginal);
      capturedPending = (snapshot.pendingSupplements as string[]) ?? [];
      return { isAnswered: true, text: '## 目标\n第二版' };
    },
  });
  live = site;
  await press(site, { key: 'regenerate' });
  expect(capturedStatus).toBe('running');
  expect(capturedOriginal).toBe('做一个动画介绍中国古代史');
  expect(capturedPending).toEqual(['加入分辨率要求']);
  expect((site.state().pendingSupplements as string[]).length).toBe(0);
  expect(site.state().pendingOriginal).toBe('');
  expect(site.state().status).toBe('done');
});

test('清空按钮：有内容时出现在侧边面板，点击后清空输入并自动隐藏', async () => {
  const idle = await mount({ register, site: 'pane', id: 'enhancer' });
  expect(find(idle, { key: 'clear-input' })).not.toBeDefined();
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: { input: '写一个日记' },
  });
  expect(find(site, { key: 'clear-input' })).toBeDefined();
  await press(site, { key: 'clear-input' });
  expect(site.state().input).toBe('');
  expect(find(site, { key: 'clear-input' })).not.toBeDefined();
  const fresh = find(site, { key: 'pane-input' });
  expect(fresh).toBeDefined();
  if (fresh && fresh.node.type === 'Input') {
    expect(fresh.node.props.value).toBe('');
  }
});

test('清空：同时清空原始提示词、右侧结果、补充条目并回到空闲状态', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      input: '写一个日记',
      status: 'done',
      original: '写一个日记',
      versions: [{ text: '## 目标\n写日记', supplements: ['补充 A'] }],
      currentIndex: 0,
      supplements: ['补充 A'],
      error: '旧错误',
      paneOpen: true,
      expanded: true,
    },
  });
  expect(find(site, { key: 'collapse-input' })).toBeDefined();
  expect(find(site, { key: 'pane-adopt' })).toBeDefined();
  await press(site, { key: 'clear-input' });
  expect(site.state().expanded).toBe(false);
  expect(find(site, { key: 'collapse-input' })).not.toBeDefined();
  expect(site.state().input).toBe('');
  expect(site.state().status).toBe('idle');
  expect(site.state().original).toBe('');
  expect(versionsOf(site.state()).length).toBe(0);
  expect(site.state().currentIndex).toBe(0);
  expect(site.state().supplements).toEqual([]);
  expect(site.state().error).toBe('');
  expect(find(site, { key: 'pane-adopt' })).not.toBeDefined();
  expect(find(site, { key: 'pane-idle' })).toBeDefined();
  const fresh = find(site, { key: 'pane-input' });
  expect(fresh).toBeDefined();
  if (fresh && fresh.node.type === 'Input') {
    expect(fresh.node.props.value).toBe('');
  }
});

test('输入条只保留输入框、增强与打开面板；其余功能都在侧边面板', async () => {
  const band = await mount({
    register,
    site: 'above-prompt',
    state: {
      input: '写一个日记',
      status: 'done',
      original: '写一个日记',
      versions: [{ text: 'x', supplements: [] }],
      currentIndex: 0,
      paneOpen: false,
      expanded: false,
    },
  });
  expect(find(band, { key: 'source-0' })).toBeDefined();
  expect(find(band, { key: 'enhance' })).toBeDefined();
  expect(find(band, { key: 'open-pane' })).toBeDefined();
  expect(find(band, { key: 'clear-input' })).not.toBeDefined();
  expect(find(band, { key: 'expand-input' })).not.toBeDefined();
  expect(find(band, { key: 'adopt' })).not.toBeDefined();
  expect(find(band, { key: 'retry' })).not.toBeDefined();
  expect(find(band, { key: 'close-pane' })).not.toBeDefined();
  const pane = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      input: '写一个日记',
      status: 'done',
      original: '写一个日记',
      versions: [{ text: 'x', supplements: [] }],
      currentIndex: 0,
      paneOpen: true,
    },
  });
  expect(find(pane, { key: 'clear-input' })).toBeDefined();
  expect(find(pane, { key: 'pane-adopt' })).toBeDefined();
  expect(find(pane, { key: 'regenerate' })).toBeDefined();
  expect(find(pane, { key: 'close-pane' })).toBeDefined();
});

test('原始提示词：侧边面板可修改并与输入条共享同一份 input 状态', async () => {
  const pane = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: { input: '旧提示词' },
  });
  const field = find(pane, { key: 'pane-input' });
  expect(field).toBeDefined();
  if (field && field.node.type === 'Input') expect(field.node.props.value).toBe('旧提示词');
  await press(pane, { key: 'pane-input' }, '新的长提示词');
  expect(pane.state().input).toBe('新的长提示词');
  const band = await mount({
    register,
    site: 'above-prompt',
    state: { input: '新的长提示词' },
  });
  const source = find(band, { key: 'source-0' });
  expect(source).toBeDefined();
  if (source && source.node.type === 'Input') expect(source.node.props.value).toBe('新的长提示词');
  await press(band, { key: 'source-0' }, '从输入条修改');
  expect(band.state().input).toBe('从输入条修改');
});

test('大段输入：侧边面板显示展开/收起按钮，展开后输入框切成多行', async () => {
  const long = '把下面这段需求整理成结构化任务说明：' + '收集并对比三个方案的优缺点、成本与风险。'.repeat(4);
  const short = await mount({ register, site: 'pane', id: 'enhancer', state: { input: '写一个日记' } });
  expect(find(short, { key: 'expand-input' })).not.toBeDefined();
  const site = await mount({ register, site: 'pane', id: 'enhancer', state: { input: long } });
  expect(find(site, { key: 'expand-input' })).toBeDefined();
  expect(find(site, { key: 'collapse-input' })).not.toBeDefined();
  const compact = find(site, { key: 'pane-input' });
  if (compact && compact.node.type === 'Input') expect(compact.node.props.rows).toBe(3);
  await press(site, { key: 'expand-input' });
  expect(site.state().expanded).toBe(true);
  const multi = find(site, { key: 'pane-input' });
  if (multi && multi.node.type === 'Input') expect(multi.node.props.rows).toBe(10);
  expect(find(site, { key: 'expand-input' })).not.toBeDefined();
  expect(find(site, { key: 'collapse-input' })).toBeDefined();
  await press(site, { key: 'collapse-input' });
  expect(site.state().expanded).toBe(false);
  expect(find(site, { key: 'expand-input' })).toBeDefined();
  const collapsed = find(site, { key: 'pane-input' });
  if (collapsed && collapsed.node.type === 'Input') expect(collapsed.node.props.rows).toBe(3);
});

test('模型只返回思考没有正文：提示输出长度用尽并保留失败状态', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { input: '把这段超长需求补全' },
    model: async () => ({ isAnswered: false, reason: 'empty-reply' }),
  });
  await press(site, { key: 'enhance' });
  expect(site.state().status).toBe('error');
  expect(String(site.state().error)).toContain('输出长度用尽');
  expect(site.effects.some((effect) => effect.type === 'ui.toast' && effect.text.includes('输出长度用尽'))).toBe(true);
  const pane = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: { status: 'error', error: String(site.state().error), input: '把这段超长需求补全', versions: [] },
  });
  expect(find(pane, { key: 'pane-failed' })).toBeDefined();
});

test('结果面板：底部显示如何停用这个功能的提示', async () => {
  const idle = await mount({ register, site: 'pane', id: 'enhancer' });
  expect(find(idle, { key: 'pane-disable-hint' })).toBeDefined();
  expect(find(idle, { text: /停用「提示词增强」/ })).toBeDefined();
  const done = await mount({
    register,
    site: 'pane',
    id: 'enhancer',
    state: {
      status: 'done',
      original: '原始需求',
      input: '原始需求',
      versions: [{ text: '## 目标\n第一版', supplements: [] }],
      currentIndex: 0,
    },
  });
  expect(find(done, { key: 'pane-disable-hint' })).toBeDefined();
});

