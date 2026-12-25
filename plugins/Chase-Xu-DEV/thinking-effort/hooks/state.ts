import { defineState } from '@minimax/mcode-plugin-extension';

export const state = defineState({
  effort: { default: '' },
  model: { default: '' },
  supported: { default: false },
  floatVisible: { default: true },
});

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
