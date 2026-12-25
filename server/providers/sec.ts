import type { FundamentalSnapshot } from '../../shared/types';
import { round } from '../math';
import { errorMessage, mapLimit, todayISO } from '../util';

/**
 * SEC EDGAR adapter — no API key, no account.
 *
 * Uses the official XBRL `companyfacts` API on data.sec.gov. EBITDA is not a
 * tagged US GAAP line item, so it is derived as:
 *
 *     EBITDA = OperatingIncomeLoss + |Depreciation & Amortization|
 *
 * Prefers a trailing-twelve-month view built from four consecutive quarterly
 * facts and falls back to the latest annual fact when quarterly data is not
 * available. The SEC asks clients to stay under 10 requests/second and to send
 * an identifying User-Agent; set SEC_USER_AGENT to your name and email.
 */

const TICKER_MAP_URL = 'https://www.sec.gov/files/company_tickers.json';
const FACTS_URL = 'https://data.sec.gov/api/xbrl/companyfacts/';
const POSITIVE_TTL_MS = 12 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 60 * 60 * 1000;

const OP_TAGS = ['OperatingIncomeLoss'];
const DA_TAGS = [
  'DepreciationDepletionAndAmortization',
  'DepreciationAmortizationAndAccretionNet',
  'DepreciationAndAmortization',
  'Depreciation',
];
const REVENUE_TAGS = [
  'RevenueFromContractWithCustomerExcludingAssessedTax',
  'Revenues',
  'RevenueFromContractWithCustomerIncludingAssessedTax',
  'SalesRevenueNet',
];

let cikCache: { map: Record<string, number>; expires: number } | null = null;
const fundamentalsCache = new Map<string, { value: FundamentalSnapshot | null; expires: number }>();

function secHeaders(): Record<string, string> {
  return {
    'User-Agent': process.env.SEC_USER_AGENT?.trim() || 'TopLoScanner/1.0 (local research; set SEC_USER_AGENT)',
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
  };
}

async function secGet<T>(url: string, timeoutMs = 20000): Promise<T> {
  const response = await fetch(url, { headers: secHeaders(), signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`SEC HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function getCikMap(): Promise<Record<string, number>> {
  if (cikCache && cikCache.expires > Date.now()) return cikCache.map;
  const json = await secGet<Record<string, { cik_str?: number; ticker?: string }>>(TICKER_MAP_URL);
  const map: Record<string, number> = {};
  for (const row of Object.values(json || {})) {
    if (row && typeof row.ticker === 'string' && typeof row.cik_str === 'number') map[row.ticker.toUpperCase()] = row.cik_str;
  }
  cikCache = { map, expires: Date.now() + 24 * 60 * 60 * 1000 };
  return map;
}

interface Fact {
  start?: string;
  end?: string;
  val?: number;
  filed?: string;
}

interface Period {
  start: string;
  end: string;
  val: number;
  filed: string;
}

function dayGap(startIso: string, endIso: string): number {
  return Math.round((Date.parse(`${endIso}T00:00:00Z`) - Date.parse(`${startIso}T00:00:00Z`)) / 86400000);
}

function periodDays(fact: { start: string; end: string }): number {
  return dayGap(fact.start, fact.end);
}

/** Keep USD facts with a duration in the window, de-duplicate by end date (latest filing wins). */
function cleanPeriods(units: Fact[], minDays: number, maxDays: number): Period[] {
  const byEnd = new Map<string, Period>();
  for (const fact of units) {
    if (typeof fact.start !== 'string' || typeof fact.end !== 'string' || typeof fact.val !== 'number' || !Number.isFinite(fact.val)) continue;
    const days = dayGap(fact.start, fact.end);
    if (days < minDays || days > maxDays) continue;
    const filed = typeof fact.filed === 'string' ? fact.filed : '';
    const prev = byEnd.get(fact.end);
    if (!prev || filed >= prev.filed) byEnd.set(fact.end, { start: fact.start, end: fact.end, val: fact.val, filed });
  }
  return [...byEnd.values()].sort((a, b) => a.end.localeCompare(b.end));
}

function firstSeries(gaap: Record<string, any>, tags: string[]): Fact[] {
  for (const tag of tags) {
    const units = gaap?.[tag]?.units?.USD;
    if (Array.isArray(units) && units.length > 0) return units as Fact[];
  }
  return [];
}

function isConsecutive(block: Period[]): boolean {
  for (let i = 1; i < block.length; i += 1) {
    const gap = dayGap(block[i - 1].end, block[i].end);
    if (gap < 75 || gap > 100) return false;
  }
  return true;
}

function sumEbitda(block: Period[], daByEnd: Map<string, Period>): number {
  return block.reduce((sum, period) => sum + period.val + Math.abs(daByEnd.get(period.end)?.val ?? 0), 0);
}

/**
 * Derive EBITDA, margin and YoY trend from a companyfacts JSON payload.
 * Exported for unit tests and for anyone who wants to reuse the parser.
 */
export function extractEbitdaFromFacts(json: any): FundamentalSnapshot | null {
  const gaap = json?.facts?.['us-gaap'];
  if (!gaap || typeof gaap !== 'object') return null;

  const qOp = cleanPeriods(firstSeries(gaap, OP_TAGS), 75, 105);
  const qDa = cleanPeriods(firstSeries(gaap, DA_TAGS), 75, 105);
  const qRev = cleanPeriods(firstSeries(gaap, REVENUE_TAGS), 75, 105);

  const qDaByEnd = new Map(qDa.map((p) => [p.end, p]));
  const qRevByEnd = new Map(qRev.map((p) => [p.end, p]));

  // Prefer a TTM view when four consecutive quarters carry both operating income and D&A.
  const qCommon = qOp.filter((p) => qDaByEnd.has(p.end));
  const blocks: Period[][] = [];
  for (let i = 0; i + 4 <= qCommon.length; i += 1) {
    const block = qCommon.slice(i, i + 4);
    if (isConsecutive(block)) blocks.push(block);
  }
  if (blocks.length > 0) {
    const latest = blocks[blocks.length - 1];
    const ebitda = sumEbitda(latest, qDaByEnd);
    const revPeriods = latest.map((p) => qRevByEnd.get(p.end));
    const revenue = revPeriods.every((p): p is Period => Boolean(p)) ? revPeriods.reduce((sum, p) => sum + p.val, 0) : null;
    const margin = revenue && revenue > 0 ? ebitda / revenue : null;
    let trend: number | null = null;
    const previous = [...blocks].reverse().find((block) => {
      const prevEnd = block[block.length - 1].end;
      const gapToLatestStart = dayGap(prevEnd, latest[0].start);
      return prevEnd < latest[0].start && gapToLatestStart >= -5 && gapToLatestStart <= 25;
    });
    if (previous) {
      const prevEbitda = sumEbitda(previous, qDaByEnd);
      if (Math.abs(prevEbitda) > 1) trend = (ebitda - prevEbitda) / Math.abs(prevEbitda);
    }
    return {
      ebitda: round(ebitda, 0),
      ebitdaMargin: margin != null ? round(margin, 4) : null,
      ebitdaTrend: trend != null ? round(trend, 4) : null,
      revenue: revenue != null ? round(revenue, 0) : null,
      source: 'SEC EDGAR XBRL (TTM)',
      available: true,
      note: 'Operating income plus D&A from the latest four consecutive reported quarters; trend compares the prior four quarters.',
    };
  }

  // Fall back to the latest annual figures.
  const aOp = cleanPeriods(firstSeries(gaap, OP_TAGS), 330, 385);
  const aDa = cleanPeriods(firstSeries(gaap, DA_TAGS), 330, 385);
  const aRev = cleanPeriods(firstSeries(gaap, REVENUE_TAGS), 330, 385);
  if (aOp.length === 0) return null;
  const aDaByEnd = new Map(aDa.map((p) => [p.end, p]));
  const aRevByEnd = new Map(aRev.map((p) => [p.end, p]));
  const annual = aOp.filter((p) => aDaByEnd.has(p.end));
  if (annual.length === 0) return null;
  const latest = annual[annual.length - 1];
  const ebitda = latest.val + Math.abs(aDaByEnd.get(latest.end)?.val ?? 0);
  const revenuePeriod = aRevByEnd.get(latest.end);
  const revenue = revenuePeriod ? revenuePeriod.val : null;
  const margin = revenue && revenue > 0 ? ebitda / revenue : null;
  let trend: number | null = null;
  if (annual.length >= 2) {
    const prev = annual[annual.length - 2];
    const prevRevenuePeriod = aRevByEnd.get(prev.end);
    // Only report a trend for the same reporting series (normally 12 months apart).
    if (prevRevenuePeriod || Math.abs(dayGap(prev.end, latest.end) - 365) <= 20) {
      const prevEbitda = prev.val + Math.abs(aDaByEnd.get(prev.end)?.val ?? 0);
      if (Math.abs(prevEbitda) > 1) trend = (ebitda - prevEbitda) / Math.abs(prevEbitda);
    }
  }
  return {
    ebitda: round(ebitda, 0),
    ebitdaMargin: margin != null ? round(margin, 4) : null,
    ebitdaTrend: trend != null ? round(trend, 4) : null,
    revenue: revenue != null ? round(revenue, 0) : null,
    source: 'SEC EDGAR XBRL (latest FY)',
    available: true,
    note: 'Operating income plus D&A from the latest annual filing; quarterly data was not available for a TTM view.',
  };
}

async function fetchOne(ticker: string, cik: number | undefined, today: string): Promise<FundamentalSnapshot | null> {
  if (cik == null) return null;
  const json = await secGet<any>(`${FACTS_URL}CIK${String(cik).padStart(10, '0')}.json`, 25000);
  if (json?.entityName && json.entityName.length > 0) {
    // Keep the payload referenced so the parser gets the complete facts block.
    void today;
  }
  return extractEbitdaFromFacts(json);
}

export interface SecResult {
  data: Record<string, FundamentalSnapshot>;
  attempted: boolean;
  errors: string[];
  okCount: number;
}

/** EBITDA snapshots for the universe. Never throws; failures are listed in `errors`. */
export async function fetchSecFundamentals(tickers: string[]): Promise<SecResult> {
  const errors: string[] = [];
  let cikMap: Record<string, number>;
  try {
    cikMap = await getCikMap();
  } catch (error) {
    return { data: {}, attempted: true, errors: [`SEC ticker map: ${errorMessage(error)}`], okCount: 0 };
  }
  const today = todayISO();
  const data: Record<string, FundamentalSnapshot> = {};
  const results = await mapLimit(tickers, 3, async (ticker) => {
    const cached = fundamentalsCache.get(ticker);
    if (cached && cached.expires > Date.now()) return { ticker, value: cached.value, error: null as string | null };
    try {
      const value = await fetchOne(ticker, cikMap[ticker], today);
      fundamentalsCache.set(ticker, { value, expires: Date.now() + (value ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS) });
      return { ticker, value, error: null as string | null };
    } catch (error) {
      return { ticker, value: null, error: `${ticker}: ${errorMessage(error)}` };
    }
  });
  for (const result of results) {
    if (result.value) data[result.ticker] = result.value;
    if (result.error) errors.push(result.error);
  }
  return { data, attempted: true, errors: errors.slice(0, 6), okCount: Object.keys(data).length };
}
