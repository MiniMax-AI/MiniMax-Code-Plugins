import { defineState } from '@minimax/mcode-plugin-extension';

export const state = defineState({
  // Timestamp of an automatic wipe request (real context compaction).
  request: { default: -1 },
  // Last measured context token count, used to detect a real compaction drop.
  lastTokens: { default: -1 },
  // 'spring' | 'summer' | 'autumn' | 'winter'; empty means "follow the calendar month".
  season: { default: '' },
  // Gesture -> action mapping, e.g. "single=play,double=clear,right=season".
  bindings: { default: 'single=play,double=clear,right=season' },
});

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
