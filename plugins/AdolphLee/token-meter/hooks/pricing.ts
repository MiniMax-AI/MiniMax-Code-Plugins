// 公开 API 单价，换算这个会话花了多少钱。
//
// 单价出处：MiniMax 开放平台定价页
// https://platform.minimax.cn/docs/pricing/overview
// 取价日期：2026-12-31。官方价变了就改这一张表，别的地方不用动。
//
// 闲时那一档 ×0.5：时段由服务端（usage-server.mjs 的 offpeakSql）按每次调用的时间判好，
// 插件只认行上的 offpeak 标记，不重算时段。优先服务 1.5 倍、缓存写入仍不计。
//
// 这个数是「按公开价折算的等价成本」，不是账单：MiniMax Code 走订阅，
// 不按 token 结算。

import type { ModelRow } from './state';

// 元 / 百万 tokens。
export type Price = {
  input: number;
  output: number;
  cacheRead: number;
};

// 键是模型短名：小写、不带 provider 前缀。
export const PRICES: Record<string, Price> = {
  'minimax-m4': { input: 5, output: 20, cacheRead: 0.3 },
  'minimax-m4-highspeed': { input: 10, output: 40, cacheRead: 0.6 },
  'minimax-internal-model': { input: 5, output: 20, cacheRead: 0.3 },
  'minimax-m3.1-flash': { input: 1, output: 4, cacheRead: 0.1 },
  // MiniMax-M3 分两档：输入 ≤ 512k 与 > 512k。账本只有汇总数，分不开，
  // 这里一律按低档算。
  'minimax-m3': { input: 2.1, output: 8.4, cacheRead: 0.42 },
  'deepseek-flash': { input: 2, output: 8, cacheRead: 0.04 },
};

// 模型名去掉 provider 前缀：minimax/MiniMax-M4 → MiniMax-M4。
export function shortModel(model: string): string {
  const parts = String(model ?? '').split('/');
  return parts[parts.length - 1] || '';
}

// 这个模型的公开单价。没有就说明官方价目表里没有它。
export function priceOf(model: string): Price | undefined {
  return PRICES[shortModel(model).toLowerCase()];
}

export type Estimate = {
  // 元。
  total: number;
  // 没有公开单价的模型（短名）。
  unknown: string[];
};

// 闲时那一档的折扣：半价。只有服务端打了 offpeak 标记的行才打这个折。
const OFFPEAK_FACTOR = 0.5;

function factorOf(row: ModelRow): number {
  return row.offpeak === true ? OFFPEAK_FACTOR : 1;
}

// 一组按模型（或模型 × 时段）的用量 → 折成钱。
export function estimate(rows: ModelRow[]): Estimate {
  let total = 0;
  const unknown: string[] = [];
  for (const row of rows) {
    const price = priceOf(row.model);
    if (!price) {
      const name = shortModel(row.model);
      if (name && !unknown.includes(name)) unknown.push(name);
      continue;
    }
    const unit =
      (row.input / 1e6) * price.input +
      (row.output / 1e6) * price.output +
      (row.cacheRead / 1e6) * price.cacheRead;
    total += unit * factorOf(row);
  }
  return { total, unknown };
}

// 一个模型（或模型 × 时段）这一行算出来的账：三项 token 各多少、各花了多少钱。
// inputCost 等三项已经乘过折扣，加起来就是这个模型这一行要算的钱。
export type CostLine = {
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  price: Price;
  // 这一行是不是闲时档（×0.5）。
  offpeak: boolean;
  inputCost: number;
  outputCost: number;
  cacheCost: number;
};

// 逐行拆开算，给悬浮气泡按行展示用。
export function breakdown(rows: ModelRow[]): CostLine[] {
  const out: CostLine[] = [];
  for (const row of rows) {
    const price = priceOf(row.model);
    if (!price) continue;
    const factor = factorOf(row);
    out.push({
      model: shortModel(row.model),
      input: row.input,
      output: row.output,
      cacheRead: row.cacheRead,
      price,
      offpeak: factor !== 1,
      inputCost: (row.input / 1e6) * price.input * factor,
      outputCost: (row.output / 1e6) * price.output * factor,
      cacheCost: (row.cacheRead / 1e6) * price.cacheRead * factor,
    });
  }
  return out;
}

// 钱的写法：够一分的给两位小数，不够的给四位，别让它显示成 0.00。
export function fmtMoney(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0.00';
  if (value >= 0.01) return value.toFixed(2);
  return value.toFixed(4);
}
