/** @jsxImportSource @minimax/mcode-plugin-extension */
import { defineState, type Register } from '@minimax/mcode-plugin-extension';
import { Box, Button, Text } from '@minimax/mcode-plugin-extension/ui';
import { countLabel } from './state';

export const state = defineState({ count: { default: 0 } });

declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}

export const register: Register = (on) => {
  on('ui.render', { site: 'above-prompt' }, (ctx) => (
    <Box direction="row" align="center" gap="2">
      <Text size="sm">{countLabel(ctx.state.get('count'))}</Text>
      <Button key="increment" icon="plus" label="Add one"
        onPress={() => ctx.state.update('count', (count) => count + 1)} />
      <Button key="open-counter" label="Open counter panel"
        onPress={() => ctx.ui.open({ id: 'counter', title: 'Counter', focus: true })} />
    </Box>
  ));

  on('ui.render', { site: 'pane', id: 'counter' }, (ctx) => (
    <Box direction="column" gap="2">
      <Text>{countLabel(ctx.state.get('count'))}</Text>
      <Button key="reset" label="Reset count"
        onPress={() => ctx.state.set('count', state.spec.count.default)} />
    </Box>
  ));
};
