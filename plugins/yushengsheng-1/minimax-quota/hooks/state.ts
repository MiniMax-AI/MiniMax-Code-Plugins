import { defineState } from '@minimax/mcode-plugin-extension';

export type QuotaWindow = {
  startTime: number;
  endTime: number;
  remainsMs: number;
  totalCount: number;
  usageCount: number;
  status: number;
  remainingPercent: number;
};

export type QuotaModel = {
  model: string;
  interval: QuotaWindow;
  weekly: QuotaWindow;
};

export type QuotaSnapshot = {
  fetchedAt: number;
  source: string;
  keySource: string;
  summary: string;
  windows: QuotaModel[];
};

export type QuotaState = {
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
  error: string;
  snapshot: QuotaSnapshot;
};

const EMPTY_WINDOW: QuotaWindow = {
  startTime: 0,
  endTime: 0,
  remainsMs: 0,
  totalCount: 0,
  usageCount: 0,
  status: 0,
  remainingPercent: -1,
};

export const EMPTY_MODEL: QuotaModel = {
  model: '',
  interval: { ...EMPTY_WINDOW },
  weekly: { ...EMPTY_WINDOW },
};

export const state = defineState({
  quota: {
    default: {
      status: 'idle',
      error: '',
      snapshot: {
        fetchedAt: 0,
        source: '',
        keySource: '',
        summary: '',
        windows: [
          {
            model: '',
            interval: {
              startTime: 0,
              endTime: 0,
              remainsMs: 0,
              totalCount: 0,
              usageCount: 0,
              status: 0,
              remainingPercent: -1,
            },
            weekly: {
              startTime: 0,
              endTime: 0,
              remainsMs: 0,
              totalCount: 0,
              usageCount: 0,
              status: 0,
              remainingPercent: -1,
            },
          },
        ],
      },
    },
  },
});

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
