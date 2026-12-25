import type { NewsItem } from '../../shared/types';
import { buildNewsItems, type RawNewsArticle } from '../news';
import { addDaysISO, errorMessage, mapLimit, sleep, todayISO } from '../util';

/**
 * Finnhub free-tier adapter.
 *
 * Free plan used here (no paid endpoints):
 *   - GET /company-news   (1 year of history and new updates)
 *   - GET /calendar/earnings (1 month of history and new updates)
 * Limit: 60 API calls/minute. Sentiment is computed locally by server/news.ts.
 */

const BASE = 'https://finnhub.io/api/v1';
const NEWS_TTL_MS = 30 * 60 * 1000;
const EARNINGS_TTL_MS = 6 * 60 * 60 * 1000;

export function hasFinnhubKey(): boolean {
  return Boolean(process.env.FINNHUB_API_KEY?.trim());
}

interface NewsCacheValue {
  items: NewsItem[];
  available: boolean;
}

const newsCache = new Map<string, { value: NewsCacheValue; expires: number }>();
let earningsCache: { value: { dates: Record<string, string>; ok: boolean }; expires: number } | null = null;

async function finnhubGet<T>(path: string, params: Record<string, string>, timeoutMs = 12000): Promise<T> {
  const token = process.env.FINNHUB_API_KEY?.trim();
  if (!token) throw new Error('FINNHUB_API_KEY is not set');
  const search = new URLSearchParams({ ...params, token });
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(`${BASE}${path}?${search.toString()}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 429 && attempt === 0) {
        await sleep(1500);
        continue;
      }
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        const error = new Error(`Finnhub HTTP ${response.status}${body ? `: ${body.slice(0, 140)}` : ''}`);
        (error as Error & { status?: number }).status = response.status;
        throw error;
      }
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number }).status;
      if (status === 401 || status === 403 || status === 404) break;
      if (attempt === 0) {
        await sleep(700);
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Finnhub request failed');
}

export interface FinnhubResult {
  news: Record<string, NewsCacheValue>;
  earnings: Record<string, string>;
  errors: string[];
  attempted: boolean;
  ok: boolean;
  newsOkCount: number;
  earningsOk: boolean;
}

async function fetchEarnings(tickers: string[], today: string): Promise<{ dates: Record<string, string>; ok: boolean; error?: string }> {
  if (earningsCache && earningsCache.expires > Date.now()) return earningsCache.value;
  const wanted = new Set(tickers);
  try {
    const json = await finnhubGet<{ earningsCalendar?: any[] }>('/calendar/earnings', {
      from: today,
      to: addDaysISO(today, 60),
    });
    const dates: Record<string, string> = {};
    if (Array.isArray(json?.earningsCalendar)) {
      for (const row of json.earningsCalendar) {
        const symbol = typeof row?.symbol === 'string' ? row.symbol.toUpperCase() : '';
        const date = typeof row?.date === 'string' ? row.date : '';
        if (!symbol || !date || !wanted.has(symbol)) continue;
        if (date < today) continue;
        if (!dates[symbol] || date < dates[symbol]) dates[symbol] = date;
      }
    }
    const value = { dates, ok: true };
    earningsCache = { value, expires: Date.now() + EARNINGS_TTL_MS };
    return value;
  } catch (error) {
    return { dates: {}, ok: false, error: `Earnings calendar: ${errorMessage(error)}` };
  }
}

async function fetchNewsForTicker(ticker: string, today: string): Promise<{ value: NewsCacheValue; error?: string }> {
  const cached = newsCache.get(ticker);
  if (cached && cached.expires > Date.now()) return { value: cached.value };
  try {
    const json = await finnhubGet<RawNewsArticle[]>('/company-news', {
      symbol: ticker,
      from: addDaysISO(today, -10),
      to: today,
    });
    if (!Array.isArray(json)) throw new Error('Unexpected news response');
    const items = buildNewsItems(json, Date.now(), 10, 8);
    const value: NewsCacheValue = { items, available: true };
    newsCache.set(ticker, { value, expires: Date.now() + NEWS_TTL_MS });
    return { value };
  } catch (error) {
    return { value: { items: [], available: false }, error: `${ticker} news: ${errorMessage(error)}` };
  }
}

/** News and earnings dates for the universe. Never throws; errors are reported in the result. */
export async function fetchFinnhubEnrichment(tickers: string[]): Promise<FinnhubResult> {
  if (!hasFinnhubKey()) {
    return { news: {}, earnings: {}, errors: [], attempted: false, ok: false, newsOkCount: 0, earningsOk: false };
  }
  const today = todayISO();
  const errors: string[] = [];
  const news: Record<string, NewsCacheValue> = {};
  const [earnings, newsResults] = await Promise.all([
    fetchEarnings(tickers, today),
    mapLimit(tickers, 2, async (ticker) => ({ ticker, result: await fetchNewsForTicker(ticker, today) })),
  ]);
  if (earnings.error) errors.push(earnings.error);
  let newsOkCount = 0;
  for (const { ticker, result } of newsResults) {
    news[ticker] = result.value;
    if (result.value.available) newsOkCount += 1;
    if (result.error) errors.push(result.error);
  }
  return {
    news,
    earnings: earnings.dates,
    errors: errors.slice(0, 6),
    attempted: true,
    ok: newsOkCount > 0 || earnings.ok,
    newsOkCount,
    earningsOk: earnings.ok,
  };
}
