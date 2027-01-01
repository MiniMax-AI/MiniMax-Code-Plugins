import { expect, find, mount, runCommand, test, unmount } from '@minimax/mcode-plugin-extension/testing';

import { register } from './register';
import { DUR, H, STRIP_DUR, STRIP_H, W, render, strip, toSvg } from './scene';

test('strip has a transparent background and the mascot ends up in crumbs', () => {
  expect(render(0).length).toBe(W * H);
  const frame = strip(8.6, 480);
  expect(frame.length).toBe(480 * STRIP_H);
  expect(frame[0]).toBe(0);
  expect(frame[10]).toBe(0);
  for (let t = 0; t < STRIP_DUR; t += 0.25) expect(toSvg(strip(t, 720)).length < 20000).toBe(true);
  for (let t = 0; t < DUR; t += 0.5) expect(toSvg(render(t)).length < 60000).toBe(true);
  const orange = (t: number): number => strip(t, 480).filter((c) => c === 23).length;
  expect(orange(0.5) > 100).toBe(true);
  expect(orange(9) < orange(0.5)).toBe(true);
});

test('band animates, the command hides it for this conversation only, a new one starts shown', async () => {
  const site = await mount({ register, site: 'above-prompt' });
  const source = (): string => {
    const found = find(site, { type: 'Svg' });
    const props = found && found.node.type === 'Svg' ? found.node.props : undefined;
    return props && typeof props.source === 'string' ? props.source : '';
  };
  const first = source();
  expect(first.length > 500).toBe(true);
  await site.advance(1000);
  expect(source() !== first).toBe(true);
  expect(site.diagnostics).toEqual([]);

  const hidden = await runCommand(site, 'husky');
  expect(typeof hidden.text === 'string' && hidden.text.includes('收起')).toBe(true);
  expect(site.tree()).toEqual([]);
  expect(site.state()).toEqual({ hidden: true, faulted: false });
  const shown = await runCommand(site, 'husky');
  expect(typeof shown.text === 'string' && shown.text.includes('放出')).toBe(true);
  expect(find(site, { type: 'Island' })).toBeDefined();
  await unmount(site);

  const other = await mount({ register, site: 'above-prompt' });
  expect(find(other, { type: 'Island' })).toBeDefined();
  expect(other.state()).toEqual({ hidden: false, faulted: false });
  await unmount(other);
});
