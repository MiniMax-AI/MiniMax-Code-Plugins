import { defineState } from '@minimax/mcode-plugin-extension';
import type { ServerForm, Snap, TestResult } from './types';

export const state = defineState({
  snap: { default: null as Snap | null },
  loading: { default: true },
  error: { default: '' },
  revealed: { default: {} as Record<string, string> },
  form: { default: null as ServerForm | null },
  formMsg: { default: '' },
  formMsgTone: { default: 'secondary' },
  busy: { default: '' },
  confirmDelete: { default: 0 },
  testResult: { default: null as TestResult | null },
  cardLevel: { default: 3 },
  fastServers: { default: [] as number[] },
});

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
