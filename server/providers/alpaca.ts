import { RISK_FREE_RATE } from '../../shared/toplo-config';
import type { ContractType } from '../../shared/types';
import { bsGreeks, impliedVol, round, yearsFromDte } from '../math';
import type { RawContract } from '../scoring';
import { addDaysISO, daysUntil, sleep } from '../util';

/**
 * Alpaca free-tier adapter.
 *
 * - Market Data API: stock snapshots (IEX), daily bars (IEX), option-chain
 *   snapshots (`feed=indicative` on the free Basic plan; quotes are modified,
 *   trades are delayed about 15 minutes, Greeks and IV are included).
 * - Trading API (paper): option contract records, used only for open interest
 *   and contract metadata. Open interest is an end-of-day figure.
 */

const dataBase = () => (process.env.ALPACA_DATA_BASE_URL || 'https://data.alpaca.markets').replace(/\/$/, '');
const tradingBase = () => (process.env.ALPACA_TRADING_BASE_URL || 'https://paper-api.alpaca.markets').replace(/\/$/, '');

export function hasAlpacaKeys(): boolean {
  return Boolean(process.env.ALPACA_API_KEY_ID?.trim() && process.env.ALPACA_API_SECRET_KEY?.trim());
}

function alpacaHeaders(): Record<string, string> {
  return {
    Accept: 'application/json',
    'APCA-API-KEY-ID': process.env.ALPACA_API_KEY_ID?.trim() || '',
    'APCA-API-SECRET-KEY': process.env.ALPACA_API_SECRET_KEY?.trim() || '',
  };
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function alpacaGet<T = any>(url: string, timeoutMs = 20000): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, { headers: alpacaHeaders(), signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 429 && attempt < 2) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        const plain = /<html|<title|<!doctype/i.test(body) ? '' : body.replace(/\s+/g, ' ').trim();
        const hint = response.status === 401 || response.status === 403 ? ' (check API keys and plan access)' : '';
        const error = new Error(`Alpaca HTTP ${response.status}${plain ? `: ${plain.slice(0, 140)}` : ''}${hint}`);
        (error as Error & { status?: number }).status = response.status;
        throw error;
      }
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number }).status;
      if (status === 400 || status === 401 || status === 403 || status === 404) break;
      if (attempt < 2) {
        await sleep(500 * (attempt + 1));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Alpaca request failed');
}

export interface StockSnapshotLite {
  ticker: string;
  price: number;
  changePct: number;
  volume: number;
  quoteTime: string | null;
}

export interface DailyBarLite {
  c: number;
  t: string;
}

/** Latest stock snapshot for each ticker. Uses the free IEX feed explicitly. */
export async function fetchStockSnapshots(tickers: string[]): Promise<Record<string, StockSnapshotLite>> {
  const url = `${dataBase()}/v2/stocks/snapshots?symbols=${encodeURIComponent(tickers.join(','))}&feed=iex`;
  const json = await alpacaGet<Record<string, any>>(url, 25000);
  const out: Record<string, StockSnapshotLite> = {};
  for (const ticker of tickers) {
    const snap = json?.[ticker] ?? json?.[ticker.toUpperCase()];
    if (!snap) continue;
    const tradePrice = asNumber(snap.latestTrade?.p);
    const bid = asNumber(snap.latestQuote?.bp);
    const ask = asNumber(snap.latestQuote?.ap);
    const quoteMid = bid != null && ask != null && bid > 0 && ask > 0 ? (bid + ask) / 2 : null;
    const price = tradePrice ?? asNumber(snap.dailyBar?.c) ?? quoteMid;
    if (price == null || !(price > 0)) continue;
    const prevClose = asNumber(snap.prevDailyBar?.c);
    const changePct = prevClose != null && prevClose > 0 ? (price / prevClose - 1) * 100 : 0;
    out[ticker] = {
      ticker,
      price: round(price, 4),
      changePct: round(changePct, 3),
      volume: Math.max(0, Math.round(asNumber(snap.dailyBar?.v) ?? 0)),
      quoteTime: typeof snap.latestQuote?.t === 'string' ? snap.latestQuote.t : typeof snap.latestTrade?.t === 'string' ? snap.latestTrade.t : null,
    };
  }
  return out;
}

/** Daily bars for the last ~3 weeks, used for 5-session momentum. */
export async function fetchStockBars(tickers: string[]): Promise<Record<string, DailyBarLite[]>> {
  const start = `${addDaysISO(new Date().toISOString().slice(0, 10), -18)}T00:00:00Z`;
  const query = new URLSearchParams({
    symbols: tickers.join(','),
    timeframe: '1Day',
    start,
    limit: '1000',
    adjustment: 'all',
    feed: 'iex',
  });
  const json = await alpacaGet<{ bars?: Record<string, any[]> }>(`${dataBase()}/v2/stocks/bars?${query.toString()}`, 25000);
  const out: Record<string, DailyBarLite[]> = {};
  for (const [ticker, rows] of Object.entries(json?.bars || {})) {
    if (!Array.isArray(rows)) continue;
    out[ticker] = rows
      .map((bar) => ({ c: asNumber(bar.c) ?? 0, t: String(bar.t || '') }))
      .filter((bar) => bar.c > 0)
      .sort((a, b) => a.t.localeCompare(b.t));
  }
  return out;
}

export interface ContractMeta {
  symbol: string;
  expiry: string;
  type: ContractType;
  strike: number;
  openInterest: number;
  openInterestDate: string | null;
}

/** Active option contracts (metadata + end-of-day open interest) from the paper Trading API. */
export async function fetchOptionContracts(ticker: string, spot: number, today: string): Promise<ContractMeta[]> {
  const params = new URLSearchParams({
    underlying_symbols: ticker,
    status: 'active',
    expiration_date_gte: addDaysISO(today, 1),
    expiration_date_lte: addDaysISO(today, 60),
    strike_price_gte: (spot * 0.8).toFixed(2),
    strike_price_lte: (spot * 1.2).toFixed(2),
    limit: '10000',
  });
  let url = `${tradingBase()}/v2/options/contracts?${params.toString()}`;
  const contracts: any[] = [];
  for (let page = 0; page < 3; page += 1) {
    const json = await alpacaGet<{ option_contracts?: any[]; next_page_token?: string | null }>(url, 25000);
    if (Array.isArray(json?.option_contracts)) contracts.push(...json.option_contracts);
    if (!json?.next_page_token) break;
    const next = new URL(url);
    next.searchParams.set('page_token', json.next_page_token);
    url = next.toString();
  }
  const seen = new Set<string>();
  const out: ContractMeta[] = [];
  for (const c of contracts) {
    const symbol = typeof c?.symbol === 'string' ? c.symbol : '';
    const expiry = typeof c?.expiration_date === 'string' ? c.expiration_date : '';
    const type = c?.type === 'call' || c?.type === 'put' ? (c.type as ContractType) : null;
    const strike = asNumber(c?.strike_price);
    if (!symbol || !expiry || !type || strike == null || strike <= 0 || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push({
      symbol,
      expiry,
      type,
      strike,
      openInterest: Math.max(0, Math.floor(asNumber(c?.open_interest) ?? 0)),
      openInterestDate: typeof c?.open_interest_date === 'string' ? c.open_interest_date : null,
    });
  }
  return out;
}

/** Pick up to three expirations: nearest, around 21 days, around 42 days. */
export function pickExpirations(contracts: ContractMeta[], today: string): string[] {
  const counts = new Map<string, number>();
  for (const c of contracts) {
    const dte = daysUntil(c.expiry, today);
    if (dte >= 1 && dte <= 60) counts.set(c.expiry, (counts.get(c.expiry) ?? 0) + 1);
  }
  const dates = [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([date]) => date)
    .sort();
  if (dates.length === 0) return [];
  const selected: string[] = [dates[0]];
  for (const target of [21, 42]) {
    let best: string | null = null;
    let bestDistance = Infinity;
    for (const date of dates) {
      if (selected.includes(date)) continue;
      const distance = Math.abs(daysUntil(date, today) - target);
      if (distance < bestDistance) {
        best = date;
        bestDistance = distance;
      }
    }
    if (best) selected.push(best);
  }
  return selected.sort();
}

/** Snapshots for one expiration. `feed=indicative` is the free Basic options feed. */
export async function fetchChainSnapshots(
  ticker: string,
  expiry: string,
  strikeLow: number,
  strikeHigh: number,
): Promise<Record<string, any>> {
  const params = new URLSearchParams({
    feed: 'indicative',
    expiration_date: expiry,
    limit: '1000',
    strike_price_gte: strikeLow.toFixed(2),
    strike_price_lte: strikeHigh.toFixed(2),
  });
  let url = `${dataBase()}/v1beta1/options/snapshots/${encodeURIComponent(ticker)}?${params.toString()}`;
  const out: Record<string, any> = {};
  for (let page = 0; page < 3; page += 1) {
    const json = await alpacaGet<{ snapshots?: Record<string, any>; next_page_token?: string | null }>(url, 25000);
    if (json?.snapshots && typeof json.snapshots === 'object') Object.assign(out, json.snapshots);
    if (!json?.next_page_token) break;
    const next = new URL(url);
    next.searchParams.set('page_token', json.next_page_token);
    url = next.toString();
  }
  return out;
}

export interface TickerChainResult {
  raws: RawContract[];
  openInterestDate: string | null;
  expirations: string[];
}

/**
 * Fetch metadata, choose expirations, then merge chain snapshots into raw
 * contracts. Missing Greeks/IV are solved from the mid with Black-Scholes.
 */
export async function fetchTickerChain(ticker: string, spot: number, today: string): Promise<TickerChainResult> {
  const contracts = await fetchOptionContracts(ticker, spot, today);
  const expirations = pickExpirations(contracts, today);
  const metaBySymbol = new Map(contracts.map((c) => [c.symbol, c]));
  let openInterestDate: string | null = null;
  for (const c of contracts) {
    if (c.openInterestDate && (!openInterestDate || c.openInterestDate > openInterestDate)) openInterestDate = c.openInterestDate;
  }
  const bySymbol = new Map<string, RawContract>();
  const errors: string[] = [];

  for (const expiry of expirations) {
    let snapshots: Record<string, any>;
    try {
      snapshots = await fetchChainSnapshots(ticker, expiry, spot * 0.8, spot * 1.2);
    } catch (error) {
      errors.push(`${ticker} ${expiry}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    for (const [symbol, snap] of Object.entries(snapshots)) {
      const meta = metaBySymbol.get(symbol);
      if (!meta) continue;
      const quote = snap?.latestQuote || {};
      const trade = snap?.latestTrade || {};
      const daily = snap?.dailyBar || {};
      const bid = asNumber(quote.bp) ?? 0;
      const ask = asNumber(quote.ap) ?? 0;
      if (!(bid > 0) || !(ask > 0) || ask < bid) continue;
      const mid = (bid + ask) / 2;
      const volume = Math.max(0, Math.round(asNumber(daily.v) ?? 0));
      const last = asNumber(trade.p) ?? asNumber(daily.c) ?? mid;
      const dte = daysUntil(meta.expiry, today);
      const years = yearsFromDte(dte);
      const rawIv = asNumber(snap?.impliedVolatility);
      let iv = rawIv != null && rawIv > 0.01 && rawIv < 5 ? rawIv : 0;
      if (!iv) {
        const solved = impliedVol(meta.type, mid, spot, meta.strike, years, RISK_FREE_RATE);
        iv = Number.isFinite(solved) ? solved : 0.5;
      }
      const greeks = snap?.greeks || {};
      let delta = asNumber(greeks.delta);
      let gamma = asNumber(greeks.gamma);
      let theta = asNumber(greeks.theta);
      let vega = asNumber(greeks.vega);
      if (delta == null || gamma == null || theta == null || vega == null) {
        const calc = bsGreeks(meta.type, spot, meta.strike, years, iv, RISK_FREE_RATE);
        delta ??= calc.delta;
        gamma ??= calc.gamma;
        theta ??= calc.theta;
        vega ??= calc.vega;
      }
      bySymbol.set(symbol, {
        id: symbol,
        ticker,
        type: meta.type,
        strike: meta.strike,
        expiry: meta.expiry,
        dte,
        bid: round(bid, 4),
        ask: round(ask, 4),
        last: round(Math.max(last, 0), 4),
        volume,
        openInterest: meta.openInterest,
        iv: round(iv, 5),
        delta: round(delta, 4),
        gamma: round(gamma, 5),
        theta: round(theta, 5),
        vega: round(vega, 4),
        underlyingPrice: spot,
        quoteTime: typeof quote.t === 'string' ? quote.t : typeof trade.t === 'string' ? trade.t : null,
        openInterestDate: meta.openInterestDate,
      });
    }
  }
  // If expirations exist but every chain request failed, surface the first error.
  if (errors.length > 0 && bySymbol.size === 0 && expirations.length > 0) {
    throw new Error(errors[0]);
  }
  return { raws: [...bySymbol.values()], openInterestDate, expirations };
}
