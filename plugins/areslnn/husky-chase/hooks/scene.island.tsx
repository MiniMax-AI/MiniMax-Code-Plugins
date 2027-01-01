import type { IslandSurface, Json } from '@minimax/mcode-plugin-extension';
import { Svg } from '@minimax/mcode-plugin-extension/ui';

import { STRIP_DUR, STRIP_H, strip, toSvg } from './scene';

const STEP_MS = 80;

interface Local {
  t: number;
}

// 装饰层：按输入框实际宽度画透明背景的像素动画。不注册指针事件，透明区域不会挡住消息里的链接。
export default function Strip(_props: Readonly<Record<string, Json>>, surface: IslandSurface<Local>) {
  if (surface.state === undefined) {
    surface.setState({ t: 0 });
    surface.every(STEP_MS, () => {
      const s = surface.state;
      if (s) surface.setState({ t: (s.t + STEP_MS / 1000) % STRIP_DUR });
    });
  }
  const t = surface.state?.t ?? 0;
  const width = surface.columns > 0 ? surface.columns * 8 + 4 : 720;
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return Svg({
    key: 'art',
    source: toSvg(strip(still ? 8.6 : t, width)),
    width: '100%',
    height: STRIP_H,
    alt: '',
  });
}
