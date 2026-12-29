// Minimal dependency-free MCP stdio server exposing real-time quote tools.
// Protocol: newline-delimited JSON-RPC 2.0 over stdin/stdout.
import { createInterface } from 'node:readline';

const SERVER_NAME = 'stock-quote';
const SERVER_VERSION = '0.1.0';
const PROTOCOL_VERSION = '2024-11-05';

const QUOTE_FIELDS = [
  'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10',
  'f12', 'f13', 'f14', 'f15', 'f16', 'f17', 'f18', 'f20', 'f21', 'f23', 'f24', 'f25',
].join(',');

const MARKET_LABEL = {
  0: 'SZ',
  1: 'SH',
  105: 'US-NASDAQ',
  106: 'US-NYSE',
  107: 'US-AMEX',
  116: 'HK',
  128: 'SH-HK',
  153: 'SZ-HK',
  100: 'GLOBAL',
};

const MARKET_PREFIX = {
  sh: 1,
  ss: 1,
  sz: 0,
  bj: 0,
  hk: 116,
  us: 105,
};

async function httpGet(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    headers: { 'User-Agent': 'Mozilla/5.0 (stock-ticker plugin)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function guessSecid(code) {
  const digits = String(code).trim();
  if (!/^\d{4,6}$/.test(digits)) return null;
  // Hong Kong tickers are 4-5 digits and start with 0 (00700, 09988).
  if (digits.length < 6) return /^0\d{3,4}$/.test(digits) ? `116.${digits}` : null;
  if (/^(60|68|51|58|11|13|9[05])/.test(digits)) return `1.${digits}`;
  if (/^(00|30|12|15|16|18|20)/.test(digits)) return `0.${digits}`;
  if (/^(4|8|9)/.test(digits)) return `0.${digits}`;
  return null;
}

function pickStock(hits) {
  if (!hits.length) return null;
  const preferred = hits.find((h) => /stock/i.test(h.Classify || '') && !/index|fund|bond/i.test(h.Classify || ''));
  return preferred || hits[0];
}

async function searchStock(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(q)}&type=14&count=12`;
  const data = await httpGet(url);
  const table = data && data.QuotationCodeTable && data.QuotationCodeTable.Data;
  return Array.isArray(table) ? table : [];
}

async function resolveSecids(queries) {
  const resolved = [];
  for (const raw of queries) {
    const input = String(raw || '').trim();
    if (!input) continue;

    const prefixed = /^(sh|ss|sz|bj|hk|us)[\s.-]*(.+)$/i.exec(input);
    if (prefixed) {
      const market = MARKET_PREFIX[prefixed[1].toLowerCase()];
      const rest = prefixed[2].trim();
      // "us" needs the exchange, which only the search index knows.
      if (market !== undefined && prefixed[1].toLowerCase() !== 'us' && /^\d{4,6}$/.test(rest)) {
        resolved.push({ input, secid: `${market}.${rest}`, source: 'prefix' });
        continue;
      }
      const hit = pickStock(await searchStock(rest));
      if (hit && hit.QuoteID) {
        resolved.push({
          input,
          secid: hit.QuoteID,
          name: hit.Name,
          code: hit.Code,
          classify: hit.Classify,
          source: 'search',
        });
      } else {
        resolved.push({ input, secid: null, error: 'no match' });
      }
      continue;
    }

    const guessed = guessSecid(input);
    if (guessed) {
      resolved.push({ input, secid: guessed, source: 'pattern' });
      continue;
    }

    const hit = pickStock(await searchStock(input));
    if (hit && hit.QuoteID) {
      resolved.push({
        input,
        secid: hit.QuoteID,
        name: hit.Name,
        code: hit.Code,
        classify: hit.Classify,
        source: 'search',
      });
    } else {
      resolved.push({ input, secid: null, error: 'no match' });
    }
  }
  return resolved;
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function scale(value, decimals) {
  const v = num(value);
  if (v === null) return null;
  return v / Math.pow(10, decimals);
}

function formatQuote(row) {
  const d = num(row.f1) === null ? 2 : num(row.f1);
  const price = scale(row.f2, d);
  const pct = num(row.f3) === null ? null : num(row.f3) / 100;
  const change = scale(row.f4, d);
  const market = num(row.f13);
  return {
    code: row.f12 || null,
    name: row.f14 || null,
    market: market === null ? null : MARKET_LABEL[market] || String(market),
    price,
    change,
    changePct: pct,
    open: scale(row.f17, d),
    high: scale(row.f15, d),
    low: scale(row.f16, d),
    prevClose: scale(row.f18, d),
    volumeLots: num(row.f5),
    turnover: num(row.f6),
    amplitude: num(row.f7) === null ? null : num(row.f7) / 100,
    turnoverRate: num(row.f8) === null ? null : num(row.f8) / 100,
    peRatio: num(row.f9) === null ? null : num(row.f9) / 100,
    pbRatio: num(row.f23) === null ? null : num(row.f23) / 100,
    volumeRatio: num(row.f10) === null ? null : num(row.f10) / 100,
    totalMarketCap: num(row.f20),
    floatMarketCap: num(row.f21),
    change60d: num(row.f24) === null ? null : num(row.f24) / 100,
    changeYtd: num(row.f25) === null ? null : num(row.f25) / 100,
  };
}

async function fetchQuotes(secids) {
  if (!secids.length) return [];
  const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fields=${QUOTE_FIELDS}&secids=${secids.join(',')}`;
  const data = await httpGet(url);
  const diff = data && data.data && data.data.diff;
  if (!Array.isArray(diff)) return [];
  return diff.map(formatQuote);
}

function renderQuote(q) {
  const sign = (q.changePct ?? 0) > 0 ? '+' : '';
  const pct = q.changePct === null ? 'n/a' : `${sign}${q.changePct.toFixed(2)}%`;
  const price = q.price === null ? 'n/a' : q.price.toFixed(2);
  const chg = q.change === null ? 'n/a' : `${q.change > 0 ? '+' : ''}${q.change.toFixed(2)}`;
  const lines = [
    `${q.name} (${q.code}) ${price}  ${chg}  ${pct}`,
    `open ${q.open ?? 'n/a'}  high ${q.high ?? 'n/a'}  low ${q.low ?? 'n/a'}  prev ${q.prevClose ?? 'n/a'}`,
    `volume ${q.volumeLots ?? 'n/a'}  turnover ${q.turnover ?? 'n/a'}`,
  ];
  const extra = [];
  if (q.turnoverRate !== null) extra.push(`turnover rate ${q.turnoverRate.toFixed(2)}%`);
  if (q.amplitude !== null) extra.push(`amplitude ${q.amplitude.toFixed(2)}%`);
  if (q.peRatio !== null) extra.push(`P/E ${q.peRatio.toFixed(2)}`);
  if (q.pbRatio !== null) extra.push(`P/B ${q.pbRatio.toFixed(2)}`);
  if (q.volumeRatio !== null) extra.push(`volume ratio ${q.volumeRatio.toFixed(2)}`);
  if (q.totalMarketCap !== null) extra.push(`market cap ${q.totalMarketCap.toLocaleString('en-US')}`);
  if (q.change60d !== null) extra.push(`60d ${q.change60d.toFixed(2)}%`);
  if (q.changeYtd !== null) extra.push(`YTD ${q.changeYtd.toFixed(2)}%`);
  if (extra.length) lines.push(extra.join('  '));
  return lines.join('\n');
}

const TOOLS = [
  {
    name: 'get_quote',
    description:
      'Fetch real-time stock quotes for one or more tickers. Accepts plain codes (600519, 000001, 00700, AAPL), prefixed codes (sh600519, sz000001, hk00700, usAAPL), or Chinese names (贵州茅台, 中国平安). Returns price, change, change percentage, open, high, low, previous close, volume, turnover, amplitude, turnover rate, P/E, P/B, volume ratio, market cap, 60-day and year-to-date change.',
    inputSchema: {
      type: 'object',
      properties: {
        codes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ticker codes or names to look up.',
        },
      },
      required: ['codes'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_stock',
    description:
      'Search securities by code or Chinese name and return the matching tickers with their market identifier, so an ambiguous code such as 000001 can be resolved before quoting.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Stock code or Chinese name to search for.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
];

async function callTool(name, args) {
  if (name === 'get_quote') {
    const codes = Array.isArray(args.codes) ? args.codes : [args.codes].filter(Boolean);
    if (!codes.length) throw new Error('codes must contain at least one ticker');
    const resolved = await resolveSecids(codes);
    const usable = resolved.filter((r) => r.secid);
    const quotes = usable.length ? await fetchQuotes(usable.map((r) => r.secid)) : [];
    const byCode = new Map();
    for (const r of usable) {
      const code = r.secid.split('.').slice(1).join('.');
      if (!byCode.has(code)) byCode.set(code, r);
    }
    const blocks = [];
    for (const q of quotes) {
      const meta = byCode.get(q.code);
      const label = meta && meta.name && meta.name !== q.name ? `${q.name} (${meta.name})` : q.name;
      blocks.push(renderQuote({ ...q, name: label }));
    }
    const missing = resolved.filter((r) => !r.secid).map((r) => `${r.input}: not found`);
    if (missing.length) blocks.push(`unresolved: ${missing.join(', ')}`);
    if (!blocks.length) throw new Error('no quote returned');
    return blocks.join('\n\n');
  }

  if (name === 'search_stock') {
    const hits = await searchStock(args.query);
    if (!hits.length) return `No match for "${args.query}".`;
    return hits
      .map(
        (h) =>
          `${h.Name} (${h.Code})  quoteId=${h.QuoteID}  classify=${h.Classify || 'unknown'}  market=${h.MktNum !== undefined ? h.MktNum : '-'}`,
      )
      .join('\n');
  }

  throw new Error(`unknown tool: ${name}`);
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function result(id, value) {
  send({ jsonrpc: '2.0', id, result: value });
}

function failure(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handle(message) {
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;

  switch (method) {
    case 'initialize':
      result(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      });
      return;
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return;
    case 'ping':
      if (!isNotification) result(id, {});
      return;
    case 'tools/list':
      result(id, { tools: TOOLS });
      return;
    case 'tools/call': {
      try {
        const text = await callTool(params.name, params.arguments || {});
        result(id, { content: [{ type: 'text', text }], isError: false });
      } catch (err) {
        result(id, {
          content: [{ type: 'text', text: `Error: ${err && err.message ? err.message : String(err)}` }],
          isError: true,
        });
      }
      return;
    }
    default:
      if (!isNotification) failure(id, -32601, `method not found: ${method}`);
  }
}

const rl = createInterface({ input: process.stdin });
let queue = Promise.resolve();
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    failure(null, -32700, 'parse error');
    return;
  }
  queue = queue.then(() => handle(message)).catch((err) => {
    if (message && message.id !== undefined) failure(message.id, -32603, err && err.message ? err.message : String(err));
  });
});
rl.on('close', () => process.exit(0));
