import { defineState } from '@minimax/mcode-plugin-extension';

import type { MonthlyHistory } from './trend';

export type WindowRow = {
  key: string;
  short: string;
  label: string;
  percent: number;
  status: string;
  resetsAt: string;
};

export type Snapshot = {
  phase: string;
  refreshing: boolean;
  windows: WindowRow[];
  fetchedAt: number;
  stale: boolean;
  errorCode: string;
  errorMessage: string;
};

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}

export const state = defineState({
  snapshot: {
    default: {
      phase: 'idle',
      refreshing: false,
      windows: [] as WindowRow[],
      fetchedAt: 0,
      stale: false,
      errorCode: '',
      errorMessage: '',
    },
  },
  // Monthly percentage samples for the current reset cycle, mirrored to ctx.store.
  history: {
    default: { resetsAt: '', points: [] } as MonthlyHistory,
  },
  // Hides the status band for this conversation only; reset in a new conversation or by /opencode-go show.
  bandHidden: {
    default: false,
  },
});
