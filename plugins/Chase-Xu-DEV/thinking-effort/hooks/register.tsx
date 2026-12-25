import type { Register } from '@minimax/mcode-plugin-extension';
import { Box, Button, Select, Tag, Text, createPortal } from '@minimax/mcode-plugin-extension/ui';

export { state } from './state';

const LEVELS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: 'low', label: 'low · 轻量' },
  { value: 'medium', label: 'medium · 均衡' },
  { value: 'high', label: 'high · 标准' },
  { value: 'xhigh', label: 'xhigh · 深度' },
  { value: 'max', label: 'max · 极限' },
];
const VALUES = LEVELS.map((level) => level.value);
const USAGE = VALUES.join('|');
const PANE_TITLE = '思考档位';

function parseStatus(text: string): { defaultModel?: string; defaultEffort?: string; supported?: boolean; clamped?: boolean } | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as { defaultModel?: string; defaultEffort?: string; supported?: boolean; clamped?: boolean }) : null;
  } catch {
    return null;
  }
}

function say(status: { supported?: boolean; defaultEffort?: string; clamped?: boolean } | null, value: string): string {
  const effective = typeof status?.defaultEffort === 'string' && status.defaultEffort ? status.defaultEffort : value;
  if (status?.clamped === true) {
    return `该模型最高支持 ${effective}，已设为 ${effective}（不支持 ${value}）。`;
  }
  return status?.supported === true
    ? `默认思考档位已设为 ${effective}，新会话生效。`
    : `默认思考档位已保存为 ${effective}；当前默认模型未声明推理档位，切换到支持档位的模型后生效。`;
}

function failureText(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string') {
      return (parsed as { error: string }).error;
    }
  } catch {
    // keep the raw message
  }
  return body || '未知错误';
}

export const register: Register = (on) => {
  // Floating ball: the block itself is only a small chip showing the current level. Its details
  // live in a portalled popover above it, so they never reserve space in the card and are not
  // clipped by it. Five real buttons replace the old Select (whose dropdown could not open inside
  // the floating card), and share the pane's state and config write.
  on('ui.render', { site: 'floating' }, (ctx) => {
    if (!ctx.state.get('floatVisible')) return undefined;
    const effort = ctx.state.get('effort');
    const supported = ctx.state.get('supported');
    const statusTag = !effort
      ? Tag({ key: 'float-status', label: '未设置' })
      : supported
        ? Tag({ key: 'float-status', label: `默认 ${effort}`, tone: 'success' })
        : Tag({ key: 'float-status', label: '档位不生效', tone: 'warning' });
    const ballText = !effort
      ? '思'
      : effort === 'low'
        ? '低'
        : effort === 'medium'
          ? '中'
          : effort === 'high'
            ? '高'
            : effort === 'xhigh'
              ? '超'
              : effort === 'max'
                ? '极'
                : '档';

    const popover = Box({
      key: 'float-details',
      position: 'absolute',
      left: 0,
      bottom: '100%',
      width: 320,
      display: 'none',
      hover: { display: 'flex' },
      zIndex: 10,
      direction: 'column',
      gap: '2',
      padding: '2',
      background: 'secondary',
      border: true,
      radius: 'md',
      children: [
        Box({
          direction: 'row',
          gap: '2',
          align: 'center',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '思考档位' }),
            statusTag,
            Button({
              key: 'float-open-pane',
              variant: 'plain',
              icon: 'settings',
              label: '面板',
              onPress: async () => {
                try {
                  await ctx.ui.open({ id: 'effort-panel', title: PANE_TITLE, focus: true });
                } catch {
                  await ctx.ui.toast('打开面板失败', { tone: 'warning' });
                }
              },
            }),
            Button({
              key: 'float-close',
              role: 'dismiss',
              label: '关闭悬浮球',
              onPress: async () => {
                await ctx.state.set('floatVisible', false);
                await ctx.store.set('floatVisible', false);
              },
            }),
          ],
        }),
        Box({
          direction: 'row',
          gap: '1.5',
          align: 'center',
          wrap: true,
          children: LEVELS.map((level) =>
            Button({
              key: 'float-set-' + level.value,
              label: level.value,
              size: 'sm',
              ...(effort === level.value ? { icon: 'check' as const } : {}),
              onPress: async () => {
                const value = level.value;
                try {
                  const result = await ctx.mcp.call('effort', 'set_default_effort', { effort: value });
                  const first = result.content.find((part) => part.type === 'text');
                  const body = first && typeof first.text === 'string' ? first.text : '';
                  if (result.isError) {
                    await ctx.ui.toast(`保存失败：${failureText(body)}`, { tone: 'danger' });
                    return;
                  }
                  const status = parseStatus(body);
                  const ok = status?.supported === true;
                  const applied = typeof status?.defaultEffort === 'string' && status.defaultEffort ? status.defaultEffort : value;
                  await ctx.state.set('effort', applied);
                  await ctx.state.set('model', typeof status?.defaultModel === 'string' ? status.defaultModel : ctx.state.get('model'));
                  await ctx.state.set('supported', ok);
                  await ctx.store.set('effort', applied);
                  await ctx.ui.toast(say(status, value), { tone: ok ? 'success' : 'warning' });
                } catch (error) {
                  const message = error instanceof Error ? error.message : String(error);
                  await ctx.ui.toast(`保存失败：${message}`, { tone: 'danger' });
                }
              },
            }),
          ),
        }),
      ],
    });

    return Box({
      position: 'relative',
      direction: 'row',
      gap: '2',
      align: 'center',
      width: '100%',
      children: [
        Box({
          key: 'float-ball',
          radius: 'full',
          border: true,
          background: 'secondary',
          paddingX: '1.5',
          paddingY: '1',
          align: 'center',
          justify: 'center',
          children: [Text({ size: 'sm', weight: 'medium', children: ballText })],
        }),
        Text({ key: 'float-summary', size: 'sm', tone: 'secondary', truncate: true, children: `默认档位 ${effort || '未设置'}` }),
        createPortal(popover),
      ],
    });
  });

  // Side-panel page: same level picker plus the switch that shows/hides the floating ball.
  on('ui.render', { site: 'pane', id: 'effort-panel' }, async (ctx, e, next) => {
    const effort = ctx.state.get('effort');
    const model = ctx.state.get('model');
    const supported = ctx.state.get('supported');
    const visible = ctx.state.get('floatVisible');
    const statusTag = !effort
      ? Tag({ key: 'pane-status', label: '未设置' })
      : supported
        ? Tag({ key: 'pane-status', label: `默认 ${effort}`, tone: 'success' })
        : Tag({ key: 'pane-status', label: '默认模型未声明推理档位', tone: 'warning' });

    return Box({
      direction: 'column',
      gap: '4',
      padding: '4',
      children: [
        Text({ size: 'lg', weight: 'semibold', children: PANE_TITLE }),
        Text({ size: 'sm', tone: 'secondary', children: '这里和对话区悬浮球共用同一份选择；改动会写入默认配置，新会话生效。' }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '默认档位' }),
            Box({
              direction: 'row',
              gap: '2',
              align: 'center',
              wrap: true,
              children: [
                Select({
                  key: 'pane-effort',
                  value: effort || undefined,
                  options: LEVELS,
                  label: '默认思考档位',
                  onSelect: async (value) => {
                    const chosen = value.trim().toLowerCase();
                    if (!VALUES.includes(chosen)) {
                      await ctx.ui.toast(`不支持的档位「${value.trim()}」，可选：${VALUES.join(' / ')}。`, { tone: 'warning' });
                      return;
                    }
                    try {
                      const result = await ctx.mcp.call('effort', 'set_default_effort', { effort: chosen });
                      const first = result.content.find((part) => part.type === 'text');
                      const body = first && typeof first.text === 'string' ? first.text : '';
                      if (result.isError) {
                        await ctx.ui.toast(`保存失败：${failureText(body)}`, { tone: 'danger' });
                        return;
                      }
                      const status = parseStatus(body);
                      const ok = status?.supported === true;
                      const applied = typeof status?.defaultEffort === 'string' && status.defaultEffort ? status.defaultEffort : chosen;
                      await ctx.state.set('effort', applied);
                      await ctx.state.set('model', typeof status?.defaultModel === 'string' ? status.defaultModel : ctx.state.get('model'));
                      await ctx.state.set('supported', ok);
                      await ctx.store.set('effort', applied);
                      await ctx.ui.toast(say(status, chosen), { tone: ok ? 'success' : 'warning' });
                    } catch (error) {
                      const message = error instanceof Error ? error.message : String(error);
                      await ctx.ui.toast(`保存失败：${message}`, { tone: 'danger' });
                    }
                  },
                }),
                statusTag,
              ],
            }),
            Text({
              size: 'sm',
              tone: 'secondary',
              children: supported
                ? `默认模型使用 ${effort} 档思考。`
                : `默认模型：${model || '未知'}${effort ? '；未声明推理档位，可能不生效' : ''}`,
            }),
          ],
        }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Text({ size: 'sm', weight: 'medium', children: '悬浮球' }),
            Box({
              direction: 'row',
              align: 'center',
              justify: 'between',
              gap: '2',
              children: [
                Text({ size: 'sm', tone: 'secondary', children: visible ? '正在对话区上方显示，可拖动。' : '已关闭，可在这里重新显示。' }),
                Button({
                  key: 'pane-float-toggle',
                  label: visible ? '关闭悬浮球' : '显示悬浮球',
                  icon: visible ? 'close' : 'plus',
                  onPress: async () => {
                    const nextVisible = !visible;
                    await ctx.state.set('floatVisible', nextVisible);
                    await ctx.store.set('floatVisible', nextVisible);
                  },
                }),
              ],
            }),
          ],
        }),
        await next(),
      ],
    });
  });

  on('session.start', async (ctx) => {
    try {
      await ctx.command.register({
        name: 'effort',
        description: '查看或设置默认思考档位（low / medium / high / xhigh / max）',
        argumentHint: USAGE,
      });
    } catch {
      // A built-in, a skill or another plugin already holds this name.
    }
    try {
      await ctx.ui.open({ id: 'effort-panel', title: PANE_TITLE });
    } catch {
      // Pane limit reached or unavailable; the floating ball still works.
    }
    try {
      const saved = await ctx.store.get('floatVisible');
      if (typeof saved === 'boolean') await ctx.state.set('floatVisible', saved);
    } catch {
      // Keep the default (visible).
    }
    try {
      const result = await ctx.mcp.call('effort', 'get_status', {});
      const first = result.content.find((part) => part.type === 'text');
      const body = first && typeof first.text === 'string' ? first.text : '';
      const status = parseStatus(body);
      if (!status) return;
      const effort = typeof status.defaultEffort === 'string' ? status.defaultEffort : '';
      await ctx.state.set('effort', effort);
      await ctx.state.set('model', typeof status.defaultModel === 'string' ? status.defaultModel : '');
      await ctx.state.set('supported', status.supported === true);
      if (VALUES.includes(effort)) await ctx.store.set('effort', effort);
    } catch {
      // The bundled server is not reachable; keep the last known value.
    }
  });

  on('command.run', { command: 'effort' }, async (ctx, e) => {
    const arg = e.args.trim();
    if (!arg) {
      const effort = ctx.state.get('effort');
      const supported = ctx.state.get('supported');
      if (!effort) return { text: `尚未设置默认思考档位。用法：/effort ${USAGE}` };
      return {
        text: supported
          ? `当前默认思考档位：${effort}。用法：/effort ${USAGE}`
          : `当前默认思考档位：${effort}（默认模型未声明推理档位，可能不生效）。用法：/effort ${USAGE}`,
      };
    }
    const chosen = arg.toLowerCase();
    if (!VALUES.includes(chosen)) {
      return { text: `不支持的档位「${arg}」，可选：${VALUES.join(' / ')}。` };
    }
    try {
      const result = await ctx.mcp.call('effort', 'set_default_effort', { effort: chosen });
      const first = result.content.find((part) => part.type === 'text');
      const body = first && typeof first.text === 'string' ? first.text : '';
      if (result.isError) {
        const text = `保存失败：${failureText(body)}`;
        await ctx.ui.toast(text, { tone: 'danger' });
        return { text };
      }
      const status = parseStatus(body);
      const ok = status?.supported === true;
      const applied = typeof status?.defaultEffort === 'string' && status.defaultEffort ? status.defaultEffort : chosen;
      await ctx.state.set('effort', applied);
      await ctx.state.set('model', typeof status?.defaultModel === 'string' ? status.defaultModel : ctx.state.get('model'));
      await ctx.state.set('supported', ok);
      await ctx.store.set('effort', applied);
      const text = say(status, chosen);
      await ctx.ui.toast(text, { tone: ok ? 'success' : 'warning' });
      return { text };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const text = `保存失败：${message}`;
      await ctx.ui.toast(text, { tone: 'danger' });
      return { text };
    }
  });
};
