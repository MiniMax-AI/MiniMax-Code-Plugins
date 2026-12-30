import { defineState } from '@minimax/mcode-plugin-extension';

export const state = defineState({
  input: { default: '' },
  status: { default: 'idle' },
  original: { default: '' },
  versions: { default: [] },
  currentIndex: { default: 0 },
  supplements: { default: [] },
  pendingOriginal: { default: '' },
  pendingSupplements: { default: [] },
  error: { default: '' },
  paneOpen: { default: false },
  runSeq: { default: 0 },
  inputRev: { default: 0 },
  expanded: { default: false },
});

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
