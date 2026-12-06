// Read-only data sources. Plain functions: the code calls them for the decider,
// and the analyst can call two of them as tools.
import { CONFIG } from './config.js';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

export async function getCandles(interval = '15m', limit = 96): Promise<Candle[]> {
  const url = `https://api.binance.com/api/v3/klines?symbol=${CONFIG.marketSymbol}&interval=${interval}&limit=${limit}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Binance ${r.status}`);
  const rows = (await r.json()) as any[];
  return rows.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
}

/** Annualised realised volatility from close-to-close log returns. */
export function realizedVol(candles: Candle[], periodsPerYear: number): number {
  const r: number[] = [];
  for (let i = 1; i < candles.length; i++) r.push(Math.log(candles[i].c / candles[i - 1].c));
  if (r.length < 2) return NaN;
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const varr = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(varr * periodsPerYear);
}

export async function getMarketSnapshot() {
  const c15 = await getCandles('15m', 96); // last 24h
  const c1h = await getCandles('1h', 24 * 7); // last 7d
  const last = c15[c15.length - 1].c;
  const pct = (a: number, b: number) => +(((a - b) / b) * 100).toFixed(2);
  return {
    symbol: CONFIG.marketSymbol,
    price: last,
    change_1h_pct: pct(last, c15[c15.length - 5].c),
    change_24h_pct: pct(last, c15[0].c),
    change_7d_pct: pct(last, c1h[0].c),
    volatility_24h_annualized: +realizedVol(c15, 4 * 24 * 365).toFixed(3),
    volatility_7d_annualized: +realizedVol(c1h, 24 * 365).toFixed(3),
    // TODO: plug in your HAR/GARCH forecast from the BTC volatility project here
    volatility_forecast_annualized: null as number | null,
  };
}

export async function getWallet(accountId: string) {
  const base = `${CONFIG.mirrorNode}/api/v1/accounts/${accountId}`;
  const acc = (await (await fetch(base)).json()) as any;
  const toks = (await (await fetch(`${base}/tokens?token.id=${CONFIG.pair.quote.id}`)).json()) as any;
  const q = toks.tokens?.[0];
  return {
    account: accountId,
    hbar: acc.balance.balance / 1e8,
    usdc: q ? q.balance / 10 ** CONFIG.pair.quote.decimals : 0,
    usdc_associated: Boolean(q),
  };
}
