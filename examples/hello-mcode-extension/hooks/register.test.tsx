import { expect, find, mount, press, test } from '@minimax/mcode-plugin-extension/testing';
import { register } from './register';

test('counts presses and opens the counter panel', async () => {
  const band = await mount({ register, site: 'above-prompt' });
  expect(find(band, { text: '0 presses' })).toBeDefined();
  await press(band, { label: 'Add one' });
  expect(find(band, { text: '1 press' })).toBeDefined();
  await press(band, { label: 'Add one' });
  expect(find(band, { text: '2 presses' })).toBeDefined();
  await press(band, { label: 'Open counter panel' });
  expect(band.effects.map((effect) => effect.type)).toEqual(['ui.open']);
});

test('resets the count from the counter panel', async () => {
  const panel = await mount({ register, site: 'pane', id: 'counter', state: { count: 2 } });
  expect(find(panel, { text: '2 presses' })).toBeDefined();
  await press(panel, { label: 'Reset count' });
  expect(find(panel, { text: '0 presses' })).toBeDefined();
});
