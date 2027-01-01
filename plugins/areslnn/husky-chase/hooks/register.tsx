import type { Register } from '@minimax/mcode-plugin-extension';
import { Box, Island } from '@minimax/mcode-plugin-extension/ui';

import { STRIP_H } from './scene';

export { state } from './state';

export const register: Register = (on) => {
  on('session.start', async (ctx) => {
    try {
      await ctx.command.register({ name: 'husky', description: '在当前会话收起或放出输入框上沿的哈士奇追咬动画' });
    } catch {
      // 命令名被占用时保持静默：装饰照常显示，只是不能靠命令收起
    }
  });

  on('ui.fault', async (ctx) => {
    await ctx.state.set('faulted', true);
  });

  // 开关只记在当前会话：每个新会话都自动显示
  on('command.run', { command: 'husky' }, async (ctx) => {
    if (ctx.state.get('faulted')) return { text: '哈士奇动画出了点问题，已停止显示。' };
    const hide = !ctx.state.get('hidden');
    await ctx.state.set('hidden', hide);
    return { text: hide ? '哈士奇已在本会话收起。' : '哈士奇已放出。' };
  });

  // 输入框上沿的装饰行：透明背景、不占位、不拦截鼠标
  on('ui.render', { site: 'above-prompt', frameless: true, overlay: true }, (ctx) => {
    if (ctx.state.get('faulted') || ctx.state.get('hidden')) return undefined;
    return Box({
      width: '100%',
      height: STRIP_H,
      position: 'relative',
      children: Box({
        position: 'absolute',
        bottom: 0,
        left: 0,
        width: '100%',
        height: STRIP_H,
        children: Island({ key: 'art', module: './scene.island.tsx', width: '100%', height: '100%' }),
      }),
    });
  });
};
