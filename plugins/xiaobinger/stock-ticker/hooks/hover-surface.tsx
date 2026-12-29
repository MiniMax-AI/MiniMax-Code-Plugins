import type { IslandSurface, Json } from '@minimax/mcode-plugin-extension';
import { Box, Text } from '@minimax/mcode-plugin-extension/ui';

const HOVER_REVEAL_MS = 5000;
const TICK_MS = 100;
/** While still hidden after a reveal request, ask again at most once a second. */
const REPOST_MS = 1000;

/**
 * The small label docked above the message box while the band is hidden.
 * It stands still until the pointer has rested on it for five whole seconds,
 * then posts `reveal` so the plugin can show the band again.
 */
export default function HoverReveal(
  _props: Readonly<Record<string, Json>>,
  surface: IslandSurface<{ ready: true }>,
) {
  if (surface.state === undefined) {
    let hovered = false;
    let elapsed = 0;
    surface.onPointer((event) => {
      if (event.type === 'leave') {
        hovered = false;
        elapsed = 0;
      } else {
        hovered = true;
      }
    });
    surface.every(TICK_MS, () => {
      if (!hovered) return;
      elapsed += TICK_MS;
      if (elapsed >= HOVER_REVEAL_MS) {
        surface.post('reveal');
        elapsed = HOVER_REVEAL_MS - REPOST_MS;
      }
    });
    surface.setState({ ready: true });
  }
  return Box({
    direction: 'row',
    align: 'center',
    height: '100%',
    children: Text({ size: 'xs', tone: 'tertiary', children: '股票行情' }),
  });
}
