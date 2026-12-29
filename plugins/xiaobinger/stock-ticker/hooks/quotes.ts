import type { Quote } from './state';

export type IndicatorKey =
  | 'price'
  | 'changePct'
  | 'changeAmt'
  | 'open'
  | 'high'
  | 'low'
  | 'prevClose'
  | 'volume'
  | 'amount'
  | 'turnover'
  | 'amplitude'
  | 'volumeRatio'
  | 'pe'
  | 'pb'
  | 'marketCap';

/** Always visible in the band: the price and the move. */
export const CORE_INDICATORS: IndicatorKey[] = ['price', 'changePct'];

export const EXTRA_INDICATORS: { key: IndicatorKey; label: string; short: string }[] = [
  { key: 'open', label: '今开', short: '今开' },
  { key: 'high', label: '最高', short: '最高' },
  { key: 'low', label: '最低', short: '最低' },
  { key: 'prevClose', label: '昨收', short: '昨收' },
  { key: 'volume', label: '成交量', short: '量' },
  { key: 'amount', label: '成交额', short: '额' },
  { key: 'turnover', label: '换手率', short: '换手' },
  { key: 'amplitude', label: '振幅', short: '振幅' },
  { key: 'volumeRatio', label: '量比', short: '量比' },
  { key: 'pe', label: '市盈率', short: '市盈' },
  { key: 'pb', label: '市净率', short: '市净' },
  { key: 'marketCap', label: '总市值', short: '市值' },
];

const QUOTE_FIELDS = [
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
  'f8',
  'f9',
  'f10',
  'f12',
  'f13',
  'f14',
  'f15',
  'f16',
  'f17',
  'f18',
  'f20',
  'f21',
  'f23',
  'f24',
  'f25',
].join(',');

export function buildQuoteUrl(secids: string[]): string {
  return (
    'https://push2.eastmoney.com/api/qt/ulist.np/get?fields=' +
    QUOTE_FIELDS +
    '&secids=' +
    secids.map((id) => encodeURIComponent(id)).join(',')
  );
}

export function buildSearchUrl(input: string): string {
  return (
    'https://searchapi.eastmoney.com/api/suggest/get?input=' +
    encodeURIComponent(input) +
    '&type=14&count=12'
  );
}

type RawRow = Record<string, unknown>;

function num(row: RawRow, key: string): number {
  const value = row[key];
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function parseQuotes(payload: unknown): Quote[] {
  const table = payload as { data?: { diff?: unknown } } | null;
  const diff = table?.data?.diff;
  const rows: RawRow[] = Array.isArray(diff)
    ? (diff as RawRow[])
    : diff && typeof diff === 'object'
      ? [diff as RawRow]
      : [];
  const out: Quote[] = [];
  for (const row of rows) {
    const code = String(row.f12 ?? '');
    const market = num(row, 'f13');
    if (!code) continue;
    const decimals = Math.min(3, Math.max(0, num(row, 'f1')));
    const scale = Math.pow(10, decimals);
    out.push({
      secid: `${market}.${code}`,
      code,
      name: String(row.f14 ?? code),
      market,
      decimals,
      price: num(row, 'f2') / scale,
      changePct: num(row, 'f3') / 100,
      changeAmt: num(row, 'f4') / scale,
      open: num(row, 'f17') / scale,
      high: num(row, 'f15') / scale,
      low: num(row, 'f16') / scale,
      prevClose: num(row, 'f18') / scale,
      volume: num(row, 'f5'),
      amount: num(row, 'f6'),
      amplitude: num(row, 'f7') / 100,
      turnover: num(row, 'f8') / 100,
      pe: num(row, 'f9') / 100,
      pb: num(row, 'f23') / 100,
      volumeRatio: num(row, 'f10') / 100,
      pct60: num(row, 'f24') / 100,
      marketCap: num(row, 'f20'),
    });
  }
  return out;
}

export type SearchHit = {
  secid: string;
  code: string;
  name: string;
  marketHint: string;
};

const REJECTED_CLASSES = ['LSE', 'OTCFUND', 'KRX', 'Bond', 'HKSTOCKF', 'BK', 'Moneymkt'];

const CLASS_PRIORITY: Record<string, number> = {
  AStock: 0,
  '23': 1,
  Index: 2,
  HK: 3,
  UsStock: 4,
  NEEQ: 5,
  Fund: 6,
};

const MARKET_BY_PREFIX: Record<string, string> = {
  sh: '1',
  ss: '1',
  sz: '0',
  bj: '0',
  hk: '116',
  us: '105',
};

/** `sh600519` / `hk00700` / `usAAPL` -> a market hint plus the bare code. */
export function splitInput(input: string): { code: string; marketHint: string } {
  const trimmed = input.trim();
  const match = /^(sh|ss|sz|bj|hk|us)[.\-_ ]?(.+)$/i.exec(trimmed);
  if (match) {
    return {
      code: match[2].trim(),
      marketHint: MARKET_BY_PREFIX[match[1].toLowerCase()],
    };
  }
  return { code: trimmed, marketHint: '' };
}

/** Picks the best match out of an Eastmoney suggest payload. */
export function chooseSearchHit(payload: unknown, input: string): SearchHit | null {
  const table = payload as { QuotationCodeTable?: { Data?: unknown } } | null;
  const data = table?.QuotationCodeTable?.Data;
  if (!Array.isArray(data)) return null;
  const { code, marketHint } = splitInput(input);
  const wanted = code.toUpperCase();
  const candidates: { hit: SearchHit; classRank: number; exact: boolean }[] = [];
  for (const item of data as Record<string, unknown>[]) {
    const classify = String(item.Classify ?? '');
    if (REJECTED_CLASSES.includes(classify)) continue;
    const secid = String(item.QuoteID ?? '');
    if (!secid) continue;
    const itemCode = String(item.Code ?? '');
    candidates.push({
      hit: {
        secid,
        code: itemCode,
        name: String(item.Name ?? itemCode),
        marketHint: secid.split('.')[0] ?? '',
      },
      classRank: CLASS_PRIORITY[classify] ?? 5,
      exact: itemCode.toUpperCase() === wanted,
    });
  }
  if (!candidates.length) return null;
  const ranked = candidates.slice().sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    const aHint = marketHint && a.hit.marketHint === marketHint ? 0 : 1;
    const bHint = marketHint && b.hit.marketHint === marketHint ? 0 : 1;
    if (aHint !== bHint) return aHint - bHint;
    return a.classRank - b.classRank;
  });
  return ranked[0].hit;
}

/** Last-resort mapping for a bare numeric code that the search missed. */
export function guessSecid(code: string): string | null {
  const digits = code.trim();
  if (/^\d{6}$/.test(digits)) {
    if (/^[69]/.test(digits)) return `1.${digits}`;
    if (/^[45]/.test(digits)) return `0.${digits}`;
    return `0.${digits}`;
  }
  if (/^\d{5}$/.test(digits)) return `116.${digits}`;
  return null;
}

function signed(value: number, decimals: number): string {
  const text = Math.abs(value).toFixed(decimals);
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${text}`;
}

function compact(value: number, unit: string): string {
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿${unit}`;
  if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万${unit}`;
  return `${value.toFixed(0)}${unit}`;
}

export function formatVolume(quote: Quote): string {
  const unit = quote.market === 0 || quote.market === 1 ? '手' : '股';
  return compact(quote.volume, unit);
}

export function formatAmount(quote: Quote): string {
  return compact(quote.amount, '元');
}

export function formatMarketCap(quote: Quote): string {
  const abs = Math.abs(quote.marketCap);
  if (abs >= 1e12) return `${(quote.marketCap / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${(quote.marketCap / 1e8).toFixed(2)}亿`;
  return `${(quote.marketCap / 1e4).toFixed(2)}万`;
}

export const INDICATOR_LABELS: Record<string, string> = {
  price: '最新价',
  changePct: '涨跌幅',
  changeAmt: '涨跌额',
  open: '今开',
  high: '最高',
  low: '最低',
  prevClose: '昨收',
  volume: '成交量',
  amount: '成交额',
  turnover: '换手率',
  amplitude: '振幅',
  volumeRatio: '量比',
  pe: '市盈率',
  pb: '市净率',
  marketCap: '总市值',
};

export function formatIndicator(quote: Quote, key: string): string {
  switch (key) {
    case 'price':
      return quote.price.toFixed(quote.decimals);
    case 'changePct':
      return `${signed(quote.changePct, 2)}%`;
    case 'changeAmt':
      return signed(quote.changeAmt, quote.decimals);
    case 'open':
      return quote.open.toFixed(quote.decimals);
    case 'high':
      return quote.high.toFixed(quote.decimals);
    case 'low':
      return quote.low.toFixed(quote.decimals);
    case 'prevClose':
      return quote.prevClose.toFixed(quote.decimals);
    case 'volume':
      return formatVolume(quote);
    case 'amount':
      return formatAmount(quote);
    case 'turnover':
      return `${quote.turnover.toFixed(2)}%`;
    case 'amplitude':
      return `${quote.amplitude.toFixed(2)}%`;
    case 'volumeRatio':
      return quote.volumeRatio.toFixed(2);
    case 'pe':
      return quote.pe > 0 ? quote.pe.toFixed(2) : '—';
    case 'pb':
      return quote.pb > 0 ? quote.pb.toFixed(2) : '—';
    case 'marketCap':
      return formatMarketCap(quote);
    default:
      return '—';
  }
}
