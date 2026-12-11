import { defineState } from '@minimax/mcode-plugin-extension';

export const state = defineState({
  task: { default: '' },
  cadTool: { default: '' },
  deliverables: { default: '' },
  status: { default: 'idle' },
  error: { default: '' },
});

declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
