import type { Register, RenderTree } from '@minimax/mcode-plugin-extension';
import {
  Box,
  Button,
  Input,
  Markdown,
  Spinner,
  Tag,
  Text,
} from '@minimax/mcode-plugin-extension/ui';

export { state } from './state';

const PANE_ID = 'enhancer';

// Output budget for one enhance call. The host caps maxTokens at the model's own limit.
const MODEL_MAX_TOKENS = 16000;
const MODEL_TIMEOUT_MS = 180000;
// Show the expand toggle once the prompt no longer fits comfortably on one line.
const LONG_INPUT_LENGTH = 40;
const EXPANDED_ROWS = 6;

const ENHANCE_SYSTEM = [
  '你是一个提示词增强助手：把用户给出的简短、口语化需求补全成结构化任务说明，交给 AI 助手直接执行。',
  '',
  '要求：',
  '1. 用 Markdown 小节组织，例如「目标」「背景与约束」「交付物」「验收标准」「注意事项」；只保留与原需求相关的小节，不要空凑。',
  '2. 忠实于原意：只补全完成任务所需的合理细节。原文没有提到、也无法合理推断的关键信息（具体数值、路径、技术栈、账号、截止时间等），写成「【待确认：…】」，不要擅自编造。',
  '3. 原文包含多个需求时，拆成清晰的编号步骤或清单。',
  '4. 如果用户给了补充信息，必须把补充信息纳入增强结果，并以其为准。',
  '5. 使用与原文相同的语言输出。',
  '6. 输出结构清晰、精炼，不要重复。',
  '7. 只输出增强后的提示词正文；不要解释你做了什么，不要用代码块包裹整个答案。',
].join('\n');

const REASON_TEXT: Record<string, string> = {
  'empty-reply':
    '模型只输出了思考过程、没给出正文（输出长度用尽），请重试；输入较长时可以先精简再试。',
  timeout: `模型响应超时（已等待 ${MODEL_TIMEOUT_MS / 60000} 分钟），请重试。`,
  aborted: '增强请求已取消。',
  'model-unavailable': '当前会话的模型暂不可用，暂时无法增强。',
  'provider-error': '模型服务返回了错误，请稍后重试。',
};

type VersionRecord = { readonly text: string; readonly supplements: string[] };

function buildPrompt(source: string, previous: string, supplements: string[]): string {
  const parts = [`原始提示词：\n${source}`];
  const prev = previous.trim();
  if (prev) {
    parts.push(`上一版增强结果（请在此基础上修改，保留未被补充信息改变的内容）：\n${prev}`);
  }
  if (supplements.length > 0) {
    parts.push(
      `用户补充信息（必须全部纳入）：\n${supplements
        .map((item, index) => `${index + 1}. ${item}`)
        .join('\n')}`,
    );
  }
  if (prev) {
    if (supplements.length > 0) {
      parts.push(
        '请把补充信息融入上一版增强结果，生成完整的新版提示词；保留上一版中未被补充信息改变的内容。只输出增强后的提示词正文。',
      );
    } else {
      parts.push(
        '请生成一个与上一版在措辞、组织方式和侧重点上明显不同的新版提示词，仍然忠实原意。只输出增强后的提示词正文。',
      );
    }
  } else {
    parts.push('请把它补全成结构化任务说明，只输出增强后的提示词正文。');
  }
  return parts.join('\n\n');
}

export const register: Register = (on) => {
  on('session.start', async (ctx) => {
    if (ctx.state.get('status') === 'running') {
      await ctx.state.set('status', 'error');
      await ctx.state.set('error', '上一次增强被中断了，请重试。');
    }
  });

  on('ui.close', { id: 'enhancer' }, async (ctx) => {
    await ctx.state.set('paneOpen', false);
  });

  on('ui.render', { site: 'above-prompt' }, (ctx) => {
    const input = ctx.state.get('input');
    const status = ctx.state.get('status');
    const original = ctx.state.get('original');
    const versions = ctx.state.get('versions') as VersionRecord[];
    const paneOpen = ctx.state.get('paneOpen');
    const inputRev = Number(ctx.state.get('inputRev')) || 0;
    const expanded = ctx.state.get('expanded');
    const longInput = input.length > LONG_INPUT_LENGTH || /[\r\n]/.test(input);
    const canExpand = longInput || expanded;
    const hasVersions = versions.length > 0;
    const retrying = input.trim() === original && hasVersions;
    const done = status === 'done' && hasVersions;
    const mainKey = retrying ? 'retry' : 'enhance';
    const mainLabel = retrying
      ? status === 'done'
        ? '换一版'
        : status === 'error'
          ? '重试'
          : '增强'
      : '增强';
    const mainIcon = retrying ? 'refresh' : 'star';

    return Box({
      direction: 'column',
      align: 'stretch',
      gap: '2',
      children: [
        Input({
          key: `source-${inputRev}`,
          value: input,
          width: '100%',
          rows: expanded ? EXPANDED_ROWS : 1,
          placeholder: '输入简单提示词，点「增强」补全成结构化任务说明',
          onInput: (value) => ctx.state.set('input', value),
        }),
        Box({
          direction: 'row',
          wrap: true,
          gap: '2',
          align: 'center',
          justify: 'between',
          children: [
            Box({
              key: 'band-label',
              direction: 'row',
              gap: '2',
              align: 'center',
              children: [
                Text({ size: 'sm', weight: 'medium', children: '提示词增强' }),
                status === 'error' ? Tag({ key: 'failed', label: '失败', tone: 'danger' }) : undefined,
              ],
            }),
            Box({
              key: 'band-actions',
              direction: 'row',
              wrap: true,
              gap: '2',
              align: 'center',
              children: [
                input.length > 0
                  ? Button({
                      key: 'clear-input',
                      label: '清空',
                      icon: 'close',
                      variant: 'plain',
                      onPress: async () => {
                        const seq = Number(ctx.state.get('runSeq')) || 0;
                        const rev = Number(ctx.state.get('inputRev')) || 0;
                        await ctx.state.set('runSeq', seq + 1);
                        await ctx.state.set('input', '');
                        await ctx.state.set('inputRev', rev + 1);
                        await ctx.state.set('expanded', false);
                        await ctx.state.set('status', 'idle');
                        await ctx.state.set('original', '');
                        await ctx.state.set('versions', [] as VersionRecord[]);
                        await ctx.state.set('currentIndex', 0);
                        await ctx.state.set('supplements', [] as string[]);
                        await ctx.state.set('pendingOriginal', '');
                        await ctx.state.set('pendingSupplements', [] as string[]);
                        await ctx.state.set('error', '');
                      },
                    })
                  : undefined,
                canExpand
                  ? Button({
                      key: expanded ? 'collapse-input' : 'expand-input',
                      label: expanded ? '收起' : '展开',
                      icon: expanded ? 'chevron-down' : 'chevron-right',
                      variant: 'plain',
                      onPress: async () => {
                        await ctx.state.set('expanded', !ctx.state.get('expanded'));
                      },
                    })
                  : undefined,
                retrying
                  ? Button({
                      key: 'adopt',
                      label: '填入输入框',
                      icon: 'check',
                      onPress: async () => {
                        const list = ctx.state.get('versions') as VersionRecord[];
                        const index = ctx.state.get('currentIndex');
                        const chosen = list[Math.min(Math.max(index, 0), list.length - 1)];
                        const text = chosen ? chosen.text : '';
                        if (!text) {
                          await ctx.ui.toast('还没有增强结果', { tone: 'warning' });
                          return;
                        }
                        const filled = await ctx.prompt.fill({ text });
                        if (filled.written) {
                          await ctx.ui.toast('已填入默认输入框，确认后回车发送', { tone: 'success' });
                        } else if (filled.reason === 'draft') {
                          await ctx.ui.toast('默认输入框已有内容，请先清空再填入', { tone: 'warning' });
                        } else if (filled.reason === 'modal') {
                          await ctx.ui.toast('当前有弹窗打开，关闭后再试', { tone: 'warning' });
                        } else {
                          await ctx.ui.toast('没有可用的默认输入框', { tone: 'warning' });
                        }
                      },
                    })
                  : undefined,
                Button({
                  key: paneOpen ? 'close-pane' : 'open-pane',
                  label: paneOpen ? '关闭面板' : '打开面板',
                  icon: paneOpen ? 'close' : 'list',
                  variant: 'plain',
                  onPress: async () => {
                    if (ctx.state.get('paneOpen')) {
                      await ctx.state.set('paneOpen', false);
                      try {
                        await ctx.ui.close(PANE_ID);
                      } catch (error) {
                        console.warn(`提示词增强：关闭结果面板失败 ${String(error)}`);
                      }
                    } else {
                      try {
                        await ctx.ui.open({ id: PANE_ID, title: '提示词增强', focus: true });
                        await ctx.state.set('paneOpen', true);
                      } catch (error) {
                        console.warn(`提示词增强：打开结果面板失败 ${String(error)}`);
                      }
                    }
                  },
                }),
                status === 'running'
                  ? Spinner({ key: 'enhancing', label: '增强中…' })
                  : Button({
                      key: mainKey,
                      label: mainLabel,
                      icon: mainIcon,
                      variant: done ? 'plain' : 'default',
                      onPress: async () => {
                        const source = ctx.state.get('input').trim();
                        if (!source) {
                          await ctx.ui.toast('先在输入条里写一句提示词', { tone: 'warning' });
                          return;
                        }
                        const existing = ctx.state.get('versions') as VersionRecord[];
                        const sameTask = ctx.state.get('original') === source && existing.length > 0;
                        const previous = sameTask ? existing[existing.length - 1].text : '';
                        const supplements = sameTask
                          ? (ctx.state.get('supplements') as string[])
                              .map((item) => item.trim())
                              .filter(Boolean)
                          : [];
                        const token = (Number(ctx.state.get('runSeq')) || 0) + 1;
                        await ctx.state.set('runSeq', token);
                        await ctx.state.set('pendingOriginal', source);
                        await ctx.state.set('pendingSupplements', supplements);
                        await ctx.state.set('status', 'running');
                        await ctx.state.set('error', '');
                        try {
                          await ctx.ui.open({ id: PANE_ID, title: '提示词增强', focus: true });
                          await ctx.state.set('paneOpen', true);
                        } catch (error) {
                          console.warn(`提示词增强：打开结果面板失败 ${String(error)}`);
                        }
                        let result;
                        try {
                          result = await ctx.model.complete({
                            model: ctx.session.model,
                            system: ENHANCE_SYSTEM,
                            prompt: buildPrompt(source, previous, supplements),
                            maxTokens: MODEL_MAX_TOKENS,
                            timeoutMs: MODEL_TIMEOUT_MS,
                          });
                        } catch (error) {
                          if (ctx.state.get('runSeq') !== token) return;
                          const message = error instanceof Error ? error.message : String(error);
                          const reason = `增强失败：${message || '未知错误'}`;
                          await ctx.state.set('status', 'error');
                          await ctx.state.set('error', reason);
                          await ctx.ui.toast(reason, { tone: 'danger' });
                          return;
                        }
                        if (ctx.state.get('runSeq') !== token) return;
                        if (!result.isAnswered) {
                          const reason = REASON_TEXT[result.reason] ?? '模型暂时不可用，请重试。';
                          await ctx.state.set('status', 'error');
                          await ctx.state.set('error', reason);
                          await ctx.ui.toast(reason, { tone: 'danger' });
                          return;
                        }
                        const enhancedText = result.text.trim();
                        if (!enhancedText) {
                          const reason = REASON_TEXT['empty-reply'];
                          await ctx.state.set('status', 'error');
                          await ctx.state.set('error', reason);
                          await ctx.ui.toast(reason, { tone: 'danger' });
                          return;
                        }
                        const nextVersions = sameTask
                          ? [...existing, { text: enhancedText, supplements }]
                          : [{ text: enhancedText, supplements: [] as string[] }];
                        await ctx.state.set('original', source);
                        await ctx.state.set('versions', nextVersions);
                        await ctx.state.set('currentIndex', nextVersions.length - 1);
                        if (!sameTask) await ctx.state.set('supplements', []);
                        await ctx.state.set('pendingOriginal', '');
                        await ctx.state.set('pendingSupplements', []);
                        await ctx.state.set('status', 'done');
                      },
                    }),
              ],
            }),
          ],
        }),
      ],
    });
  });

  on('ui.render', { site: 'pane', id: 'enhancer' }, async (ctx, e, next) => {
    const status = ctx.state.get('status');
    const original = ctx.state.get('original');
    const versions = ctx.state.get('versions') as VersionRecord[];
    const currentIndex = ctx.state.get('currentIndex');
    const error = ctx.state.get('error');
    const supplements = ctx.state.get('supplements') as string[];
    const hasVersions = versions.length > 0;
    const safeIndex = hasVersions ? Math.min(Math.max(currentIndex, 0), versions.length - 1) : 0;
    const viewed = hasVersions ? versions[safeIndex] : undefined;
    const pendingOriginal = ctx.state.get('pendingOriginal');
    const pendingSupplements = ctx.state.get('pendingSupplements') as string[];
    const running = status === 'running';
    const topOriginal = running && pendingOriginal ? pendingOriginal : original;
    const topSupplements = running ? pendingSupplements : viewed ? viewed.supplements : [];

    const regenerate = async () => {
      const source = (ctx.state.get('original') || ctx.state.get('input')).trim();
      if (!source) {
        await ctx.ui.toast('先在输入条里写一句提示词', { tone: 'warning' });
        return;
      }
      const existing = ctx.state.get('versions') as VersionRecord[];
      const previous = existing.length > 0 ? existing[existing.length - 1].text : '';
      const items = (ctx.state.get('supplements') as string[])
        .map((item) => item.trim())
        .filter(Boolean);
      const token = (Number(ctx.state.get('runSeq')) || 0) + 1;
      await ctx.state.set('runSeq', token);
      await ctx.state.set('pendingOriginal', source);
      await ctx.state.set('pendingSupplements', items);
      await ctx.state.set('status', 'running');
      await ctx.state.set('error', '');
      let result;
      try {
        result = await ctx.model.complete({
          model: ctx.session.model,
          system: ENHANCE_SYSTEM,
          prompt: buildPrompt(source, previous, items),
          maxTokens: MODEL_MAX_TOKENS,
          timeoutMs: MODEL_TIMEOUT_MS,
        });
      } catch (caught) {
        if (ctx.state.get('runSeq') !== token) return;
        const message = caught instanceof Error ? caught.message : String(caught);
        const reason = `增强失败：${message || '未知错误'}`;
        await ctx.state.set('status', 'error');
        await ctx.state.set('error', reason);
        await ctx.ui.toast(reason, { tone: 'danger' });
        return;
      }
      if (ctx.state.get('runSeq') !== token) return;
      if (!result.isAnswered) {
        const reason = REASON_TEXT[result.reason] ?? '模型暂时不可用，请重试。';
        await ctx.state.set('status', 'error');
        await ctx.state.set('error', reason);
        await ctx.ui.toast(reason, { tone: 'danger' });
        return;
      }
      const enhancedText = result.text.trim();
      if (!enhancedText) {
        const reason = REASON_TEXT['empty-reply'];
        await ctx.state.set('status', 'error');
        await ctx.state.set('error', reason);
        await ctx.ui.toast(reason, { tone: 'danger' });
        return;
      }
      const nextVersions = [...existing, { text: enhancedText, supplements: items }];
      await ctx.state.set('original', source);
      await ctx.state.set('versions', nextVersions);
      await ctx.state.set('currentIndex', nextVersions.length - 1);
      await ctx.state.set('pendingOriginal', '');
      await ctx.state.set('pendingSupplements', []);
      await ctx.state.set('status', 'done');
    };

    const adopt = async () => {
      const list = ctx.state.get('versions') as VersionRecord[];
      const index = ctx.state.get('currentIndex');
      const chosen = list[Math.min(Math.max(index, 0), list.length - 1)];
      const text = chosen ? chosen.text : '';
      if (!text) {
        await ctx.ui.toast('还没有增强结果', { tone: 'warning' });
        return;
      }
      const filled = await ctx.prompt.fill({ text });
      if (filled.written) {
        await ctx.ui.toast('已填入默认输入框，确认后回车发送', { tone: 'success' });
      } else if (filled.reason === 'draft') {
        await ctx.ui.toast('默认输入框已有内容，请先清空再填入', { tone: 'warning' });
      } else if (filled.reason === 'modal') {
        await ctx.ui.toast('当前有弹窗打开，关闭后再试', { tone: 'warning' });
      } else {
        await ctx.ui.toast('没有可用的默认输入框', { tone: 'warning' });
      }
    };

    let content: RenderTree;
    if (status === 'running') {
      content = Spinner({
        key: 'pane-spinner',
        label: '正在增强提示词…（模型可能思考较久，请稍候）',
      });
    } else if (hasVersions && viewed) {
      const parts: RenderTree[] = [
        Box({
          direction: 'row',
          gap: '2',
          align: 'center',
          wrap: true,
          children: versions.map((_, index) =>
            Button({
              key: `version-${index}`,
              label: `第 ${index + 1} 版`,
              icon: index === safeIndex ? 'check' : undefined,
              variant: index === safeIndex ? 'default' : 'plain',
              onPress: async () => {
                await ctx.state.set('currentIndex', index);
              },
            }),
          ),
        }),
      ];
      if (status === 'error') {
        parts.push(Tag({ key: 'pane-failed', label: '增强失败', tone: 'danger' }));
        parts.push(Text({ key: 'pane-error', size: 'base', children: error || '模型暂时不可用，请重试。' }));
      }
      parts.push(Markdown({ key: 'pane-markdown', text: viewed.text }));
      parts.push(
        Box({
          direction: 'row',
          gap: '2',
          align: 'center',
          wrap: true,
          children: [
            Button({ key: 'pane-adopt', label: '填入输入框', icon: 'check', onPress: adopt }),
            Text({
              size: 'sm',
              tone: 'secondary',
              children: `第 ${safeIndex + 1} 版 · ${viewed.text.length} 字`,
            }),
          ],
        }),
      );
      content = parts;
    } else if (status === 'error') {
      content = [
        Tag({ key: 'pane-failed', label: '增强失败', tone: 'danger' }),
        Text({ key: 'pane-error', size: 'base', children: error || '模型暂时不可用，请重试。' }),
      ];
    } else {
      content = Text({
        key: 'pane-idle',
        size: 'base',
        tone: 'secondary',
        children: '先在输入条里写一句简单提示词，点「增强」后结果会显示在这里。',
      });
    }

    const supplementGroup =
      status !== 'idle' || hasVersions
        ? Box({
            direction: 'column',
            border: true,
            radius: 'md',
            padding: '4',
            gap: '3',
            children: [
              Text({ size: 'sm', weight: 'medium', children: '补充信息' }),
              ...supplements.map((item, index) =>
                Box({
                  key: `supplement-row-${index}`,
                  direction: 'row',
                  gap: '2',
                  align: 'center',
                  children: [
                    Input({
                      key: `supplement-${index}`,
                      value: item,
                      grow: true,
                      placeholder: '补充要求，例如：加入分辨率要求',
                      onInput: (value) => {
                        const next = [...(ctx.state.get('supplements') as string[])];
                        next[index] = value;
                        return ctx.state.set('supplements', next);
                      },
                    }),
                    Button({
                      key: `supplement-remove-${index}`,
                      label: '删除',
                      icon: 'trash',
                      variant: 'plain',
                      onPress: async () => {
                        const next = (ctx.state.get('supplements') as string[]).filter(
                          (_, itemIndex) => itemIndex !== index,
                        );
                        await ctx.state.set('supplements', next);
                      },
                    }),
                  ],
                }),
              ),
              Text({
                size: 'sm',
                tone: 'secondary',
                children:
                  '添加条目后可删除；点「重试」会把条目融入上一版增强结果，生成新版本。',
              }),
              Box({
                direction: 'row',
                gap: '2',
                align: 'center',
                wrap: true,
                children: [
                  Button({
                    key: 'supplement-add',
                    label: '添加条目',
                    icon: 'plus',
                    variant: 'plain',
                    onPress: async () => {
                      const current = ctx.state.get('supplements') as string[];
                      await ctx.state.set('supplements', [...current, '']);
                    },
                  }),
                  Button({
                    key: 'regenerate',
                    label: '重试',
                    icon: 'refresh',
                    disabled: status === 'running',
                    onPress: regenerate,
                  }),
                ],
              }),
            ],
          })
        : undefined;

    return Box({
      direction: 'column',
      gap: '4',
      children: [
        Text({ size: 'lg', weight: 'semibold', children: '提示词增强' }),
        Text({
          size: 'sm',
          tone: 'secondary',
          children:
            '把简短提示词补全成结构化任务说明；可切换历史版本并填入输入框，也可在下方「补充信息」里添加条目后点「重试」生成新版。',
        }),
        topOriginal
          ? Box({
              direction: 'column',
              border: true,
              radius: 'md',
              padding: '4',
              gap: '2',
              children: [
                Text({ size: 'sm', weight: 'medium', children: '原始提示词' }),
                Text({ size: 'base', tone: 'secondary', children: topOriginal }),
                topSupplements.length > 0
                  ? Box({
                      direction: 'column',
                      gap: '1',
                      children: [
                        Text({ size: 'sm', weight: 'medium', children: '补充信息' }),
                        Text({
                          size: 'base',
                          tone: 'secondary',
                          children: topSupplements.join('\n'),
                        }),
                      ],
                    })
                  : undefined,
              ],
            })
          : undefined,
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [Text({ size: 'sm', weight: 'medium', children: '增强结果' }), content],
        }),
        supplementGroup,
        Text({
          key: 'pane-disable-hint',
          size: 'xs',
          tone: 'secondary',
          children:
            '不想用这个功能时，可以在插件列表里停用「提示词增强」，或直接告诉助手「关闭提示词增强插件」。',
        }),
        await next(),
      ],
    });
  });
};
