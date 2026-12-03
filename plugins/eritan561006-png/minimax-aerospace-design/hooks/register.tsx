import type { Register } from '@minimax/mcode-plugin-extension';
import { Box, Button, Input, Spinner, Tag, Text } from '@minimax/mcode-plugin-extension/ui';

export { state } from './state';

export const register: Register = (on) => {
  // The band row above the message box: the plugin name, the current state, and the one button
  // that opens the designer pane.
  on('ui.render', { site: 'above-prompt' }, (ctx) => {
    const status = ctx.state.get('status');
    return Box({
      direction: 'row',
      wrap: true,
      gap: '2',
      align: 'center',
      children: [
        Text({ size: 'sm', weight: 'medium', children: '航空航天设计' }),
        status === 'running' ? Tag({ label: '生成中', tone: 'accent' }) : undefined,
        status === 'done' ? Tag({ label: '已生成', tone: 'success' }) : undefined,
        status === 'error' ? Tag({ label: '生成失败', tone: 'danger' }) : undefined,
        Button({
          key: 'open-designer',
          label: '生成设计提示词',
          icon: 'edit',
          onPress: async () => {
            await ctx.ui.open({ id: 'minimax-aerospace-design', title: '航空航天设计提示词' });
          },
        }),
      ],
    });
  });

  // The designer pane: the task form, the generate action, and the failure state.
  on('ui.render', { site: 'pane', id: 'minimax-aerospace-design' }, async (ctx, e, next) => {
    const task = ctx.state.get('task');
    const cadTool = ctx.state.get('cadTool');
    const deliverables = ctx.state.get('deliverables');
    const status = ctx.state.get('status');
    const error = ctx.state.get('error');
    const running = status === 'running';

    return Box({
      direction: 'column',
      gap: '4',
      children: [
        Text({ size: 'lg', weight: 'semibold', children: '航空航天设计提示词' }),
        Text({
          size: 'sm',
          tone: 'secondary',
          children: '生成一段可直接复制使用的非武器航空航天科研与工程设计提示词。',
        }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '任务输入' }),
            Input({
              key: 'task',
              label: '任务与已知约束',
              rows: 4,
              value: task,
              placeholder: '例如：为小型民用无人机设计巡航段机翼并给出外形优化方案',
              onInput: async (value) => {
                await ctx.state.set('task', value);
              },
            }),
            Input({
              key: 'cad-tool',
              label: 'CAD / 分析工具（留空则由助手推荐）',
              value: cadTool,
              placeholder: '例如 SolidWorks 2025，或 recommend one',
              onInput: async (value) => {
                await ctx.state.set('cadTool', value);
              },
            }),
            Input({
              key: 'deliverables',
              label: '期望交付物（留空则自动选择）',
              value: deliverables,
              placeholder: '例如：参数化模型、CFD 网格方案、结果图表',
              onInput: async (value) => {
                await ctx.state.set('deliverables', value);
              },
            }),
          ],
        }),
        Box({
          direction: 'row',
          gap: '2',
          align: 'center',
          children: [
            Button({
              key: 'generate',
              label: running ? '生成中…' : '生成并填入草稿',
              tone: 'primary',
              disabled: running,
              onPress: async () => {
                const current = ctx.state.get('task');
                if (!current.trim()) {
                  await ctx.state.set('status', 'error');
                  await ctx.state.set('error', '请先填写任务与已知约束。');
                  return;
                }

                await ctx.state.set('status', 'running');
                await ctx.state.set('error', '');
                try {
                  const result = await ctx.mcp.call(
                    'minimax-aerospace-design',
                    'minimax_aerospace_design_prompt',
                    {
                      task: current,
                      cad_tool: ctx.state.get('cadTool'),
                      deliverables: ctx.state.get('deliverables'),
                    },
                  );
                  const text = result.content
                    .map((part) =>
                      part.type === 'text' && typeof part.text === 'string' ? part.text.trim() : '',
                    )
                    .filter(Boolean)
                    .join('\n');
                  if (result.isError) throw new Error(text || '提示词工具返回错误。');
                  if (!text) throw new Error('提示词工具没有返回内容。');

                  const filled = await ctx.prompt.fill({ text, mode: 'append' });
                  await ctx.state.set('status', 'done');
                  await ctx.ui.toast(
                    filled.written ? '设计提示词已填入草稿' : '草稿未写入：' + filled.reason,
                    { tone: filled.written ? 'success' : 'warning' },
                  );
                } catch (failure) {
                  const reason =
                    (failure instanceof Error ? failure.message : String(failure)) || '未知错误';
                  await ctx.state.set('status', 'error');
                  await ctx.state.set('error', reason);
                  await ctx.ui.toast('提示词生成失败', { tone: 'danger' });
                }
              },
            }),
            running ? Spinner({ label: '正在生成' }) : undefined,
          ],
        }),
        status === 'error'
          ? Box({
              direction: 'column',
              border: true,
              radius: 'md',
              padding: '3',
              gap: '2',
              children: [
                Tag({ label: '生成失败', tone: 'danger' }),
                Text({ size: 'sm', tone: 'secondary', children: error }),
              ],
            })
          : undefined,
        await next(),
      ],
    });
  });
};
