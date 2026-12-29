import { defineState } from '@minimax/mcode-plugin-extension';

/** One watched instrument. `secid` is the Eastmoney market.code id (1.600519, 116.00700, 105.AAPL). */
export type StockItem = {
  secid: string;
  code: string;
  name: string;
};

export type Config = {
  stocks: StockItem[];
  indicators: string[];
  colorScheme: string;
  refreshSec: number;
};

export type Quote = {
  secid: string;
  code: string;
  name: string;
  market: number;
  decimals: number;
  price: number;
  changePct: number;
  changeAmt: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  volume: number;
  amount: number;
  amplitude: number;
  turnover: number;
  pe: number;
  pb: number;
  volumeRatio: number;
  pct60: number;
  marketCap: number;
};

export type StockTickerState = {
  config: { default: Config };
  quotes: { default: Quote[] };
  error: { default: string };
  updatedAt: { default: number };
  lastAttempt: { default: number };
  loading: { default: boolean };
  manualRefresh: { default: boolean };
  resolving: { default: boolean };
  notice: { default: string };
  hidden: { default: boolean };
};

export const state = defineState<StockTickerState>({
  config: {
    default: {
      stocks: [
        { secid: '1.600519', code: '600519', name: '贵州茅台' },
        { secid: '0.000001', code: '000001', name: '平安银行' },
        { secid: '1.000300', code: '000300', name: '沪深300' },
      ],
      indicators: ['price', 'changePct'],
      colorScheme: 'redUp',
      refreshSec: 10,
    },
  },
  quotes: { default: [] },
  error: { default: '' },
  updatedAt: { default: 0 },
  lastAttempt: { default: 0 },
  loading: { default: false },
  manualRefresh: { default: false },
  resolving: { default: false },
  notice: { default: '' },
  hidden: { default: false },
});

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: StockTickerState;
  }
}
