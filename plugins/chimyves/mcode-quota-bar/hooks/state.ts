import { defineState, type Json } from '@minimax/mcode-plugin-extension';

export const state = defineState({
  snapshot: { default: null as Json | null },
  loading: { default: false },
  lastError: { default: null as string | null },
  lastAttemptAt: { default: 0 },
  failureState: { default: { mcp: 0, providers: {} } as unknown as Json },
});

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
