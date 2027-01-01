import { expect, find, findAll, mount, press, test } from '@minimax/mcode-plugin-extension/testing';

import { estimateFormula, register, subsScopeText, tierMark, tierTokens } from './register';
import { isDefaultModel } from './state';
import { estimate, fmtMoney, priceOf } from './pricing';

const PANE = { site: 'pane', id: 'usage' } as const;
const PRINCIPLE_PANE = { site: 'pane', id: 'usage-principle' } as const;
const FAVORITES_PANE = { site: 'pane', id: 'usage-favorites' } as const;

/** The report the ledger reader hands back, cut down to the fields the drawing uses. */
function reportText(round: Record<string, unknown> = {}, top: Record<string, unknown> = {}): string {
  return JSON.stringify({
    ok: true,
    status: 'ready',
    error: '',
    total: { calls: 9, input: 1000, output: 200, cacheRead: 9000 },
    models: [
      {
        model: 'minimax/MiniMax-M3.1-Flash',
        calls: 9,
        input: 1000,
        output: 200,
        cacheRead: 9000,
      },
    ],
    // 连子会话一起算的按模型分布。
    modelsTree: [
      {
        model: 'minimax/MiniMax-M3.1-Flash',
        calls: 20,
        input: 5000,
        output: 700,
        cacheRead: 20000,
      },
    ],
    turns: [
      {
        turnId: 'turn-1',
        model: 'minimax/MiniMax-M3.1-Flash',
        calls: 3,
        input: 300,
        output: 60,
        cacheRead: 2400,
        ts: 1798448118139,
        time: '16:55',
        userText: '我需要迭代这个插件',
      },
    ],
    turnCount: 1,
    tree: { sessions: 2, calls: 9, input: 1000, output: 200, cacheRead: 9000 },
    round: {
      calls: 3,
      input: 300,
      output: 60,
      cacheRead: 2400,
      // 同一轮只算主会话的数字（不含子会话）。
      root: { calls: 2, input: 200, output: 40, cacheRead: 1600 },
      turnId: 'turn-1',
      since: 1798448118139,
      sinceLabel: '16:55',
      sessions: 1,
      models: [
        {
          model: 'minimax/MiniMax-M3.1-Flash',
          calls: 3,
          input: 300,
          output: 60,
          cacheRead: 2400,
        },
      ],
      ...round,
    },
    ...top,
  });
}

interface DrawnNode {
  type: string;
  key?: string;
  props: Record<string, unknown>;
}

/** The band's top-level node. */
function root(tree: unknown): DrawnNode {
  const first = Array.isArray(tree) ? tree[0] : tree;
  return first as DrawnNode;
}

/** Every text the drawing shows. */
function texts(site: { tree: () => unknown }): string[] {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const el = node as { type?: string; props?: Record<string, unknown>; children?: unknown };
    if (el.type === 'Text') {
      const kids = Array.isArray(el.children) ? el.children : [el.props?.children];
      for (const kid of kids) if (typeof kid === 'string') out.push(kid);
    }
    if (Array.isArray(el.children)) el.children.forEach(walk);
  };
  walk(site.tree());
  return out;
}

/** The favorites the plugin keeps, as read back from the state. */
function favs(site: { state: () => unknown }): { sessionId: string; note: string }[] {
  const raw = (site.state() as Record<string, unknown>).favs;
  const parsed = JSON.parse(String(raw ?? '[]'));
  return Array.isArray(parsed) ? parsed : [];
}

test('the band asks for a full-width line and counts the latest round', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // The width is what the band's layout layer reads to give this row a line of its own.
  const row = root(site.tree());
  expect(row.type).toBe('Box');
  expect(row.props.width).toBe('100%');

  // The headline is the round, not the whole session.
  expect(find(site, { text: '输入300 输出60 缓存 2.40k' })).toBeDefined();
  // band 那行现在是四个字段：输入、输出、缓存、预估金额。
  // 预估是整个会话的钱，与面板合计行同一个数。
  expect(find(site, { text: '预估 ¥0.0098' })).toBeDefined();
  expect(find(site, { text: '3 次调用' })).not.toBeDefined();
  // 这行是四个字段的总结，模型名不在这儿显示。
  expect(find(site, { text: 'MiniMax-M3.1-Flash' })).not.toBeDefined();

  // 用量 / 本轮 / 刷新 这些字都删了，只留数字与图标。
  expect(find(site, { text: '用量' })).not.toBeDefined();
  expect(find(site, { text: '本轮 输入300 输出60 缓存 0.0024M' })).not.toBeDefined();
});

test('a round with nothing in it says so', async () => {
  const empty = reportText({ calls: 0, input: 0, output: 0, cacheRead: 0, models: [] });
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { report: empty },
    mcp: () => ({ content: [{ type: 'text', text: empty }] }),
  });

  expect(find(site, { text: '本轮还没有消耗' })).toBeDefined();
});

test('the panel keeps the session totals and folds the round into the round list', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // The separate round card is gone: the round is a row in the list now.
  // The totals row names the session those totals belong to.
  expect(texts(site).some((t) => t.startsWith('合计（'))).toBe(true);
  expect(find(site, { text: '明细（主会话 1 次）' })).toBeDefined();
  expect(find(site, { label: '本轮' })).toBeDefined();
  expect(find(site, { text: '本轮（16:55 起）' })).not.toBeDefined();
});

test('the totals row prices the session at the public API rates', async () => {
  // 1M 输入 × ¥1 + 1M 输出 × ¥4 + 1M 缓存读 × ¥0.10 = ¥5.10
  const priced = reportText(
    {},
    {
      models: [
        {
          model: 'minimax/MiniMax-M3.1-Flash',
          calls: 9,
          input: 1000000,
          output: 1000000,
          cacheRead: 1000000,
        },
      ],
      modelsTree: [
        {
          model: 'minimax/MiniMax-M3.1-Flash',
          calls: 20,
          input: 1000000,
          output: 1000000,
          cacheRead: 1000000,
        },
      ],
    },
  );
  const site = await mount({
    register,
    ...PANE,
    state: { report: priced },
    mcp: () => ({ content: [{ type: 'text', text: priced }] }),
  });

  expect(find(site, { text: '预估 ¥5.10' })).toBeDefined();
});

test('a model without a public price is left out and said so', async () => {
  const unknownModel = reportText(
    {},
    {
      modelsTree: [
        { model: 'minimax/Some-New-Model', calls: 1, input: 1000000, output: 1000000, cacheRead: 0 },
      ],
    },
  );
  const site = await mount({
    register,
    ...PANE,
    state: { report: unknownModel },
    mcp: () => ({ content: [{ type: 'text', text: unknownModel }] }),
  });

  // 全都算不出钱的时候，不写「¥0.00」——那读起来像这次会话没花钱。
  expect(find(site, { text: '预估 无法估算（1 个模型没有公开单价）' })).toBeDefined();
  expect(find(site, { text: '预估 ¥0.00' })).not.toBeDefined();
});

test('a priced model still adds up when another one has no price', async () => {
  const mixed = reportText(
    {},
    {
      modelsTree: [
        { model: 'minimax/MiniMax-M3.1-Flash', calls: 1, input: 1000000, output: 0, cacheRead: 0 },
        { model: 'minimax/Some-New-Model', calls: 1, input: 1000000, output: 0, cacheRead: 0 },
      ],
    },
  );
  const site = await mount({
    register,
    ...PANE,
    state: { report: mixed },
    mcp: () => ({ content: [{ type: 'text', text: mixed }] }),
  });

  expect(find(site, { text: '预估 ¥1.00' })).toBeDefined();
  expect(find(site, { text: '1 个模型没有公开单价，未计入' })).toBeDefined();
});

test('every round in the panel carries the prompt that started it', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  expect(find(site, { text: '16:55 · 我需要迭代这个插件' })).toBeDefined();
});

test('the detail lists the main session only and folds child sessions into the totals', async () => {
  const withKids = reportText(
    {},
    {
      tree: { sessions: 2, calls: 20, input: 5000, output: 700, cacheRead: 20000 },
      childTurns: [
        {
          sid: 'mvs_child',
          turnId: 'turn-child',
          model: 'minimax/MiniMax-M3.1-Flash',
          calls: 2,
          input: 100,
          output: 20,
          cacheRead: 800,
          ts: 1798448118139,
          time: '16:56',
          userText: '子会话的提示词',
          title: '子会话',
        },
      ],
    },
  );
  const site = await mount({
    register,
    ...PANE,
    state: { report: withKids, includeSubs: true },
    mcp: () => ({ content: [{ type: 'text', text: withKids }] }),
  });

  // 明细只列主会话：子会话的轮次不出现。
  expect(find(site, { text: '明细（主会话 1 次）' })).toBeDefined();
  expect(find(site, { text: '16:56 · 子会话的提示词' })).not.toBeDefined();
  expect(texts(site).some((t) => t.includes('侧边对话 ·'))).toBe(false);

  // 子会话的消耗仍然进合计与按模型。
  expect(find(site, { text: '输入5.00k 输出700 缓存读 0.02M · 20 次调用' })).toBeDefined();
  expect(texts(site).some((t) => t.includes('+ 1 个子会话'))).toBe(true);

  // 明细里说清楚子会话的轮次去了哪儿。
  expect(
    find(site, { text: '子会话的 1 次发言只计入合计与按模型，不在明细里逐条列出' }),
  ).toBeDefined();
});

test('a round shows the model, its usage and the call count', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  expect(find(site, { text: '输入300 输出60 缓存 2.40k · 3 次调用' })).toBeDefined();
});

test('the row marks the model the session is running as default', async () => {
  // The session model and the ledger model can differ by a provider prefix only.
  expect(isDefaultModel('minimax/MiniMax-M3.1-Flash', 'MiniMax-M3.1-Flash')).toBe(true);
  expect(isDefaultModel('minimax/MiniMax-M3.1-Flash', 'minimax/MiniMax-M3.1-Flash')).toBe(true);
  expect(isDefaultModel('minimax/MiniMax-M3.1-Flash', 'minimax/Other-Model')).toBe(false);
  expect(isDefaultModel('', 'minimax/MiniMax-M3.1-Flash')).toBe(false);
});

test('the panel says how many rounds there are when it cannot show them all', async () => {
  const many = reportText({}, { turnCount: 37 });
  const site = await mount({
    register,
    ...PANE,
    state: { report: many },
    mcp: () => ({ content: [{ type: 'text', text: many }] }),
  });

  expect(find(site, { text: '本会话共 37 次发言，这里只列最近 1 次' })).toBeDefined();
});

test('the panel opens the principle page from its button', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  await press(site, { label: '原理' });

  const opened = site.effects.find((effect) => effect.type === 'ui.open');
  expect(opened).toBeDefined();
  expect((opened as { id: string }).id).toBe('usage-principle');
  // 打开就切到那个页签。
  expect((opened as { focus?: boolean }).focus).toBe(true);
});

test('the band opens the usage panel and switches to it', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  await press(site, { label: '明细' });

  const opened = site.effects.find((effect) => effect.type === 'ui.open');
  expect(opened).toBeDefined();
  expect((opened as { id: string }).id).toBe('usage');
  expect((opened as { focus?: boolean }).focus).toBe(true);
});

test('the principle page explains where the numbers come from', async () => {
  const site = await mount({
    register,
    ...PRINCIPLE_PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // 说明段落在原理页，不在用量页。
  expect(
    find(site, {
      text: '只读本机账本，不做估算。一轮 = 一次发言；「本轮」从用户最后一次发言起算。输入是本轮新增的内容，输出是模型的回答，缓存读是重读已有上下文的那部分——三项都是实际消耗的 token。这个扩展自己不调模型，打开它不消耗 token。',
    }),
  ).toBeDefined();

  // 流程图与核心要点都在。
  expect(find(site, { type: 'Svg' })).toBeDefined();
  // 账本路径独立成行，不再挤在正文里。
  expect(find(site, { text: /~\/\.minimax\/v2\/sqlite\/runtime-state\.sqlite/ })).toBeDefined();
  expect(find(site, { text: /local_runtime_token_usage/ })).toBeDefined();
  // 核心要点收在同一页里。
  expect(find(site, { text: /面板上的三个数/ })).toBeDefined();
  expect(find(site, { text: /合计：整个会话到此刻的总消耗/ })).toBeDefined();
  // 多余的演示按钮与悬停提示都删掉了。
  expect(find(site, { label: '试一下通知' })).not.toBeDefined();
  expect(find(site, { text: /悬停看：合计、明细、本轮三者的关系/ })).not.toBeDefined();
});

test('the principle page shows the faq from the plugin directory', async () => {
  const faq = '# 常见疑问\n\n## 这个扩展自己会消耗 token 吗？\n\n不会。';
  const site = await mount({
    register,
    ...PRINCIPLE_PANE,
    state: { report: reportText() },
    // 正文是账本读取器从插件目录的 faq.md 里读出来的那份。
    mcp: () => ({
      content: [{ type: 'text', text: JSON.stringify({ ok: true, markdown: faq }) }],
    }),
  });

  // 常见疑问那一块在，正文是 faq 里的 Markdown。
  expect(find(site, { text: '常见疑问' })).toBeDefined();
  expect(find(site, { text: /这个扩展自己会消耗 token 吗/ })).toBeDefined();
  // 改过 faq.md 之后能重新读。
  expect(find(site, { label: '重新读' })).toBeDefined();
});

test('the principle page rereads the faq when the button is pressed', async () => {
  let reads = 0;
  const site = await mount({
    register,
    ...PRINCIPLE_PANE,
    state: { report: reportText() },
    // 第一次读到旧正文，按过「重新读」之后读到新的一份。
    mcp: () => {
      reads += 1;
      const markdown =
        reads === 1 ? '# 常见疑问\n\n## 旧的问题\n\n旧答案。' : '# 常见疑问\n\n## 新的问题\n\n新答案。';
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, markdown }) }] };
    },
  });

  expect(find(site, { text: /旧的问题/ })).toBeDefined();

  await press(site, { key: 'faq-refresh' });

  const toasts = site.effects.filter((effect) => effect.type === 'ui.toast');
  expect((toasts[0] as { text: string }).text).toBe('已重新读');
  expect(find(site, { text: /新的问题/ })).toBeDefined();
});

test('the principle page keeps the faq heading when the file is missing', async () => {
  const site = await mount({
    register,
    ...PRINCIPLE_PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // 读不到 faq.md 时，标题仍在，只少一段正文。
  expect(find(site, { text: '常见疑问' })).toBeDefined();
  expect(find(site, { text: /没读到 faq\.md/ })).toBeDefined();
});

test('the principle page says the extension itself spends no token', async () => {
  const site = await mount({
    register,
    ...PRINCIPLE_PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // 结论写在原理页正文里：扩展不调模型，打开它不消耗 token。
  expect(find(site, { text: /这个扩展自己不调模型，打开它不消耗 token。/ })).toBeDefined();
  // 正文那一节也讲清「扩展不耗 token」，并给出唯一例外。
  expect(find(site, { text: /这个扩展自己耗 token 吗/ })).toBeDefined();
  expect(find(site, { text: /唯一的例外/ })).toBeDefined();
});

test('the usage panel opens the principle page and keeps the scope switch', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // 说明段落已经挪到原理页。
  expect(find(site, { text: '只读本机账本，不做估算。一轮 = 一次发言；「本轮」从用户最后一次发言起算。输入是本轮新增的内容，输出是模型的回答，缓存读是重读已有上下文的那部分——三项都是实际消耗的 token。' })).not.toBeDefined();
  expect(find(site, { type: 'Switch' })).toBeDefined();
  expect(find(site, { type: 'Progress' })).toBeDefined();
});

test('the refresh button toasts the result', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  await press(site, { label: '刷新' });

  const toasts = site.effects.filter((effect) => effect.type === 'ui.toast');
  expect(toasts.length).toBe(1);
  expect((toasts[0] as { text: string }).text).toBe('已刷新');
});

test('the totals row names the session it belongs to', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // 合计（主会话 id）
  const label = texts(site).find((t) => t.startsWith('合计（'));
  expect(label).toBeDefined();
  expect(label).toMatch(/^合计（.+）$/);
});

test('the child-session switch changes what the totals count', async () => {
  // 主会话与子会话的数字分开：合计那行跟开关走。
  const withKids = reportText(
    {},
    { tree: { sessions: 2, calls: 20, input: 5000, output: 700, cacheRead: 20000 } },
  );
  const mcp = () => ({ content: [{ type: 'text', text: withKids }] });

  const off = await mount({
    register,
    ...PANE,
    state: { report: withKids, includeSubs: false },
    mcp,
  });
  const on = await mount({
    register,
    ...PANE,
    state: { report: withKids, includeSubs: true },
    mcp,
  });

  // 关：只算主会话。
  expect(find(off, { text: '输入1.00k 输出200 缓存读 9.00k · 9 次调用' })).toBeDefined();
  expect(find(off, { text: '输入1.00k 输出200 缓存 9.00k · 9 次调用' })).toBeDefined();
  expect(find(off, { text: '输入200 输出40 缓存 1.60k · 2 次调用' })).toBeDefined();
  expect(texts(off).some((t) => t.includes('+ 1 个子会话'))).toBe(false);
  expect(find(off, { text: '未计入 1 个子会话：输入5.00k 输出700 缓存 0.02M' })).toBeDefined();

  // 开：主会话加上子会话，按模型各行也跟着变。
  expect(find(on, { text: '输入5.00k 输出700 缓存读 0.02M · 20 次调用' })).toBeDefined();
  expect(find(on, { text: '输入5.00k 输出700 缓存 0.02M · 20 次调用' })).toBeDefined();
  expect(find(on, { text: '输入300 输出60 缓存 2.40k · 3 次调用' })).toBeDefined();
  expect(texts(on).some((t) => t.includes('+ 1 个子会话'))).toBe(true);
  expect(find(on, { text: '已计入 1 个子会话（子代理与侧边对话）' })).toBeDefined();
});

test('the action buttons sit at the right end of the first row', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // 第一行：左边三个页签，右边是收藏、刷新、同步。
  const nav = find(site, { key: 'page-nav' }) as
    | { node: { props: Record<string, unknown>; children?: unknown } }
    | undefined;
  expect(nav).toBeDefined();
  expect(nav!.node.props.justify).toBe('between');

  const groups = (nav!.node.children ?? []) as { type: string; key?: string }[];
  expect(groups.some((g) => g.key === 'page-tabs')).toBe(true);

  const actions = find(site, { key: 'page-actions' }) as
    | { node: { children?: unknown } }
    | undefined;
  expect(actions).toBeDefined();
  const buttons = (actions!.node.children ?? []) as { type: string; key?: string }[];
  expect(buttons.some((b) => b.key === 'fav-toggle')).toBe(true);
  expect(buttons.some((b) => b.key === 'pane-refresh')).toBe(true);
  expect(buttons.some((b) => b.key === 'pane-sync')).toBe(true);

  // 底部那条吸底的条没有了，页面上只有一处刷新。
  expect(find(site, { key: 'usage-footer' })).not.toBeDefined();
  expect(findAll(site, { label: '刷新' }).length).toBe(1);
});

test('the memo module takes Markdown and keeps it', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // 备忘录模块在合计上面，空的时候给一个写入口。
  expect(find(site, { text: '备忘录' })).toBeDefined();
  expect(find(site, { text: '还没有备忘。' })).toBeDefined();

  // 位置：备忘录这一块在合计之前。
  const order = texts(site);
  const memoAt = order.indexOf('备忘录');
  const totalAt = order.findIndex((t) => t.startsWith('合计（'));
  expect(memoAt > -1).toBe(true);
  expect(totalAt > -1).toBe(true);
  expect(memoAt < totalAt).toBe(true);

  await press(site, { key: 'memo-edit' });
  await press(site, { type: 'Input' }, '**要点**\n- 一条备忘');

  const toasts = site.effects.filter((effect) => effect.type === 'ui.toast');
  expect(toasts.length).toBe(1);
  expect((toasts[0] as { text: string }).text).toBe('已保存');
  // 保存后按 Markdown 渲染。
  expect(find(site, { type: 'Markdown' })).toBeDefined();
});

test('the star in the totals row favorites the session', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  await press(site, { key: 'fav-toggle' });

  const toasts = site.effects.filter((effect) => effect.type === 'ui.toast');
  expect(toasts.length).toBe(1);
  expect((toasts[0] as { text: string }).text).toBe('已收藏');
  expect(favs(site).length).toBe(1);
});

test('the panel opens the favorites page from its button', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  await press(site, { key: 'pane-favorites' });

  const opened = site.effects.find((effect) => effect.type === 'ui.open');
  expect(opened).toBeDefined();
  expect((opened as { id: string }).id).toBe('usage-favorites');
  expect((opened as { focus?: boolean }).focus).toBe(true);
});

/** The favorites page's own state: one favorited session with its numbers. */
function favoritesState(): Record<string, string> {
  return {
    favs: JSON.stringify([{ sessionId: 'mvs_fav1', note: '', addedAt: 1 }]),
    favSummary: JSON.stringify({
      mvs_fav1: {
        sessionId: 'mvs_fav1',
        title: '一个重要会话',
        calls: 12,
        input: 1000,
        output: 200,
        cacheRead: 9000,
        turns: 3,
        children: 1,
        firstAt: 0,
        lastAt: 0,
        updatedAt: 0,
      },
    }),
  };
}

/** The ledger reader's answer for the summaries tool. */
function summariesText(): string {
  return JSON.stringify({ ok: true, summaries: [JSON.parse(favoritesState().favSummary).mvs_fav1] });
}

test('the favorites page lists a favorited session with its numbers', async () => {
  const site = await mount({
    register,
    ...FAVORITES_PANE,
    state: favoritesState(),
    mcp: (server, tool) => ({
      content: [{ type: 'text', text: tool === 'summaries' ? summariesText() : reportText() }],
    }),
  });

  expect(find(site, { text: '收藏（1）' })).toBeDefined();
  expect(find(site, { text: '一个重要会话' })).toBeDefined();
  expect(find(site, { text: 'mvs_fav1' })).toBeDefined();
  expect(find(site, { text: '输入1.00k 输出200 缓存 9.00k · 12 次调用 · 3 轮' })).toBeDefined();
  expect(find(site, { type: 'Input' })).toBeDefined();
});

test('the favorites page refreshes the list and the numbers', async () => {
  const site = await mount({
    register,
    ...FAVORITES_PANE,
    state: favoritesState(),
    mcp: (server, tool) => ({
      content: [{ type: 'text', text: tool === 'summaries' ? summariesText() : reportText() }],
    }),
  });

  await press(site, { key: 'fav-refresh' });

  const toasts = site.effects.filter((effect) => effect.type === 'ui.toast');
  expect(toasts.length).toBe(1);
  expect((toasts[0] as { text: string }).text).toBe('已刷新');
  expect(favs(site).length).toBe(1);
});

test('a note written on the favorites page is kept', async () => {
  const site = await mount({
    register,
    ...FAVORITES_PANE,
    state: favoritesState(),
    mcp: (server, tool) => ({
      content: [{ type: 'text', text: tool === 'summaries' ? summariesText() : reportText() }],
    }),
  });

  await press(site, { type: 'Input' }, '这条会话要接着看');

  const toasts = site.effects.filter((effect) => effect.type === 'ui.toast');
  expect(toasts.length).toBe(1);
  expect((toasts[0] as { text: string }).text).toBe('描述已保存');
  expect(favs(site)[0].note).toBe('这条会话要接着看');
});

test('the price table reads the model name without the provider prefix', () => {
  expect(priceOf('minimax/MiniMax-M3.1-Flash')).toEqual({ input: 1, output: 4, cacheRead: 0.1 });
  expect(priceOf('MiniMax-M4')).toEqual({ input: 5, output: 20, cacheRead: 0.3 });
  expect(priceOf('minimax/DeepSeek-Flash')).toEqual({ input: 2, output: 8, cacheRead: 0.04 });
  expect(priceOf('minimax/Some-New-Model') === undefined).toBe(true);
});

test('the estimate adds up what each model cost', () => {
  const priced = estimate([
    { model: 'minimax/MiniMax-M3.1-Flash', calls: 2, input: 1000000, output: 500000, cacheRead: 2000000 },
    { model: 'minimax/MiniMax-M4', calls: 1, input: 100000, output: 0, cacheRead: 0 },
  ]);

  // M3.1-Flash: 1×1 + 0.5×4 + 2×0.1 = ¥3.2；M4: 0.1×5 = ¥0.5，合计 ¥3.7。
  expect(Math.abs(priced.total - 3.7) < 1e-6).toBe(true);
  expect(priced.unknown).toEqual([]);
});

test('a model without a public price is reported, not guessed', () => {
  const priced = estimate([
    { model: 'minimax/Some-New-Model', calls: 1, input: 1000000, output: 1000000, cacheRead: 0 },
  ]);

  expect(priced.total).toBe(0);
  expect(priced.unknown).toEqual(['Some-New-Model']);
});

test('money keeps its digits when it is smaller than a cent', () => {
  expect(fmtMoney(5.1)).toBe('5.10');
  expect(fmtMoney(0.0098)).toBe('0.0098');
  expect(fmtMoney(0)).toBe('0.00');
});

test('hovering the estimate shows how the money was worked out', async () => {
  const lines = estimateFormula([
    {
      model: 'minimax/MiniMax-M3.1-Flash',
      calls: 1,
      input: 1000000,
      output: 500000,
      cacheRead: 2000000,
    },
  ]).map((line) => line.text);

  expect(lines[0]).toBe('预估怎么算的');
  expect(lines.includes('MiniMax-M3.1-Flash')).toBe(true);
  expect(lines.includes('输入 1.00M × ¥1.00 = ¥1.00')).toBe(true);
  expect(lines.includes('输出 0.50M × ¥4.00 = ¥2.00')).toBe(true);
  expect(lines.includes('缓存读 2.00M × ¥0.10 = ¥0.20')).toBe(true);
  expect(lines.includes('合计 ¥3.20')).toBe(true);
  expect(lines.includes('按公开价折算的等价成本，不是账单')).toBe(true);
});

test('the formula names the models it could not price', () => {
  const lines = estimateFormula([
    { model: 'minimax/Some-New-Model', calls: 1, input: 1000000, output: 0, cacheRead: 0 },
  ]).map((line) => line.text);

  expect(lines.includes('没有公开单价：Some-New-Model')).toBe(true);
  expect(lines.includes('合计 ¥3.20')).toBe(false);
});

test('the line above the composer says what the estimate covers', () => {
  // 开着「含子会话」：主会话 + 子会话 = 合计，一行算式。
  expect(subsScopeText(true, 3, 239230000, 130120000)).toBe(
    '主239.23M+3子130.12M=369.35M',
  );
  // 原始值四舍五入后合计会变 369.36M，但算式要按显示值算平，仍是 369.35M。
  expect(subsScopeText(true, 3, 239234000, 130124000)).toBe(
    '主239.23M+3子130.12M=369.35M',
  );
  // 关掉：只覆盖主会话，不写等号，也不写「含 0 条」。
  expect(subsScopeText(false, 3, 239230000, 130120000)).toBe('主239.23M（不含3子）');
  // 本来就没有子会话：只写主会话。
  expect(subsScopeText(true, 0, 239230000, 0)).toBe('主239.23M');
  expect(subsScopeText(false, 0, 239230000, 0)).toBe('主239.23M');
});

test('a report saved by an older version still renders', async () => {
  // 老版本存进 state 的 report 可能缺 round 里的字段：兜底补齐，别让 band 崩。
  const old = JSON.parse(reportText());
  delete old.round.models;
  const oldText = JSON.stringify(old);
  const site = await mount({
    register,
    site: 'above-prompt',
    state: { report: oldText },
    mcp: () => ({ content: [{ type: 'text', text: oldText }] }),
  });

  expect(find(site, { text: '输入300 输出60 缓存 2.40k' })).toBeDefined();
  expect(find(site, { text: '预估 ¥0.0098' })).toBeDefined();
});

test('off-peak rows cost half and the formula marks the 0.5', () => {
  const rows = [
    {
      model: 'minimax/MiniMax-M3.1-Flash',
      calls: 1,
      input: 1000000,
      output: 0,
      cacheRead: 0,
      offpeak: false,
    },
    {
      model: 'minimax/MiniMax-M3.1-Flash',
      calls: 1,
      input: 1000000,
      output: 0,
      cacheRead: 0,
      offpeak: true,
    },
  ];
  // 忙时 1M × ¥1.00 = ¥1.00；闲时那一档再 ×0.5 = ¥0.50。
  const priced = estimate(rows);
  expect(Math.abs(priced.total - 1.5) < 1e-6).toBe(true);

  const lines = estimateFormula(rows).map((line) => line.text);
  expect(lines.includes('MiniMax-M3.1-Flash')).toBe(true);
  expect(lines.includes('MiniMax-M3.1-Flash · 闲时 ×0.5')).toBe(true);
  expect(lines.includes('输入 1.00M × ¥1.00 = ¥1.00')).toBe(true);
  expect(lines.includes('输入 1.00M × ¥1.00 × 0.5 = ¥0.50')).toBe(true);
  expect(lines.includes('合计 ¥1.50')).toBe(true);
});

test('the panel prices the tier rows and tags the session', async () => {
  const tiers = [
    {
      model: 'minimax/MiniMax-M3.1-Flash',
      calls: 2,
      input: 1000000,
      output: 0,
      cacheRead: 0,
      offpeak: true,
    },
  ];
  const text = reportText({}, { tiers, tiersTree: tiers });
  const site = await mount({
    register,
    ...PANE,
    state: { report: text },
    mcp: () => ({ content: [{ type: 'text', text }] }),
  });

  // 1M 输入 × ¥1.00 × 0.5 = ¥0.50，不是按原价的 ¥1.00。
  expect(find(site, { text: '预估 ¥0.50' })).toBeDefined();
  expect(find(site, { text: '闲时 100%' })).toBeDefined();
});

test('a session is marked off-peak or busy by which side owns more than half', () => {
  expect(tierMark(0, 0)).toBe(null);
  expect(tierMark(600, 1000)).toEqual({ label: '闲时 60%', offpeak: true });
  // 正好一半不算闲时。
  expect(tierMark(500, 1000)).toEqual({ label: '忙时 50%', offpeak: false });
  expect(tierMark(300, 1000)).toEqual({ label: '忙时 70%', offpeak: false });
});

test('tier tokens add up only the off-peak rows', () => {
  const totals = tierTokens([
    { model: 'minimax/MiniMax-M4', calls: 1, input: 100, output: 50, cacheRead: 850, offpeak: true },
    { model: 'minimax/MiniMax-M4', calls: 1, input: 1000, output: 0, cacheRead: 0, offpeak: false },
  ]);
  expect(totals).toEqual({ offPeak: 1000, all: 2000, known: true });
  // 按模型的行没有 offpeak：这条不是分过档的数据，不能当成全是忙时。
  const unknown = tierTokens([
    { model: 'minimax/MiniMax-M4', calls: 1, input: 1000, output: 0, cacheRead: 0 },
  ]);
  expect(unknown.known).toBe(false);
});

test('a report without tier rows shows no off-peak or busy tag', async () => {
  const site = await mount({
    register,
    ...PANE,
    state: { report: reportText() },
    mcp: () => ({ content: [{ type: 'text', text: reportText() }] }),
  });

  // reportText 没有 tiers，只能回落到按模型的行；没有分档就不标闲/忙。
  expect(find(site, { text: '忙时 100%' })).not.toBeDefined();
  expect(find(site, { text: '闲时 100%' })).not.toBeDefined();
});

test('the favorites page tags each session as off-peak or busy', async () => {
  const base = favoritesState();
  const summary = JSON.parse(base.favSummary).mvs_fav1;
  const state = {
    ...base,
    favSummary: JSON.stringify({
      mvs_fav1: { ...summary, offPeakTokens: 7000, allTokens: 10000 },
    }),
  };
  const site = await mount({
    register,
    ...FAVORITES_PANE,
    state,
    mcp: () => ({ content: [{ type: 'text', text: summariesText() }] }),
  });

  expect(find(site, { text: '闲时 70%' })).toBeDefined();
});
