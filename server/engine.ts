import { FACTOR_KEYS, normalizeWeights, type Weights } from '../shared/toplo-config';
import type { DirectionSnapshot, FundamentalSnapshot, ScanMeta, ScanResponse, SourceStatus } from '../shared/types';
import { round } from './math';
import {
  fetchStockBars,
  fetchStockSnapshots,
  fetchTickerChain,
  hasAlpacaKeys,
  type DailyBarLite,
  type StockSnapshotLite,
} from './providers/alpaca';
import { fetchFinnhubEnrichment, hasFinnhubKey, type FinnhubResult } from './providers/finnhub';
import { fetchSecFundamentals } from './providers/sec';
import { buildSampleDataset } from './sample';
import {
  buildDirectionSnapshot,
  buildFlowAggregates,
  emptyFundamentals,
  pickAtmIv,
  pickSkew,
  rankDataset,
  type MarketDataset,
  type RankResult,
  type RawContract,
  type TickerContext,
} from './scoring';
import { UNIVERSE, UNIVERSE_BY_TICKER, UNIVERSE_TICKERS } from './universe';
import { daysUntil, errorMessage, mapLimit, nowISO, todayISO } from './util';

const CACHE_TTL_MS = Math.max(15000, Number(process.env.SCAN_CACHE_MS) || 180000);

let datasetCache: { dataset: MarketDataset; at: number } | null = null;
let inflight: Promise<MarketDataset> | null = null;

export function clearDatasetCache(): void {
  datasetCache = null;
}

/** Parse `?weights=theta:0.2,outcomes:0.25,...`; unknown keys are ignored. */
export function parseWeightsQuery(raw: unknown): Partial<Weights> | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const out: Partial<Weights> = {};
  for (const part of raw.split(',')) {
    const [rawKey, rawValue] = part.split(':');
    const key = rawKey?.trim() as (typeof FACTOR_KEYS)[number];
    const value = Number(rawValue);
    if (FACTOR_KEYS.includes(key) && Number.isFinite(value) && value >= 0) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function latestIso(values: Array<string | null | undefined>): string | null {
  let latest: string | null = null;
  let latestMs = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const ms = Date.parse(value);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latest = new Date(ms).toISOString();
    }
  }
  return latest;
}

export async function fetchLiveDataset(): Promise<MarketDataset> {
  const today = todayISO();
  const warnings: string[] = [];
  const errors: string[] = [];

  // Kick off enrichment while the option chains download.
  const secPromise = fetchSecFundamentals(UNIVERSE_TICKERS).catch((error) => ({
    data: {} as Record<string, FundamentalSnapshot>, attempted: true, errors: [errorMessage(error)], okCount: 0,
  }));
  const finnhubPromise: Promise<FinnhubResult> = hasFinnhubKey()
    ? fetchFinnhubEnrichment(UNIVERSE_TICKERS).catch((error): FinnhubResult => ({
        news: {}, earnings: {}, errors: [errorMessage(error)], attempted: true, ok: false, newsOkCount: 0, earningsOk: false,
      }))
    : Promise.resolve<FinnhubResult>({ news: {}, earnings: {}, errors: [], attempted: false, ok: false, newsOkCount: 0, earningsOk: false });

  let snapshots: Record<string, StockSnapshotLite>;
  try {
    snapshots = await fetchStockSnapshots(UNIVERSE_TICKERS);
  } catch (error) {
    throw new Error(`Alpaca stock snapshots failed: ${errorMessage(error)}`);
  }
  const snapshotTickers = Object.keys(snapshots);
  if (snapshotTickers.length === 0) throw new Error('Alpaca returned no stock snapshots');

  const barsPromise: Promise<Record<string, DailyBarLite[]>> = fetchStockBars(UNIVERSE_TICKERS).catch((error) => {
    errors.push(`Bars: ${errorMessage(error)}`);
    return {} as Record<string, DailyBarLite[]>;
  });

  const chainResults = await mapLimit(UNIVERSE_TICKERS, 4, async (ticker) => {
    const snapshot = snapshots[ticker];
    if (!snapshot) return { ticker, raws: [] as RawContract[], openInterestDate: null as string | null, expirations: [] as string[], error: 'No stock snapshot' };
    try {
      const result = await fetchTickerChain(ticker, snapshot.price, today);
      return { ticker, ...result, error: null as string | null };
    } catch (error) {
      return { ticker, raws: [] as RawContract[], openInterestDate: null as string | null, expirations: [] as string[], error: errorMessage(error) };
    }
  });

  const rawContracts = chainResults.flatMap((result) => result.raws);
  const failedChains = chainResults.filter((result) => result.error && snapshots[result.ticker]);
  if (failedChains.length > 0) {
    errors.push(...failedChains.map((result) => `${result.ticker}: ${result.error}`));
    warnings.push(`Option chains failed for ${failedChains.map((result) => result.ticker).join(', ')}. Those tickers are missing from this scan.`);
  }
  if (rawContracts.length === 0) {
    throw new Error(`Alpaca returned no usable option contracts.${errors[0] ? ` First error: ${errors[0]}` : ''}`);
  }

  const [bars, sec, finnhub] = await Promise.all([barsPromise, secPromise, finnhubPromise]);
  const fetchedAt = nowISO();
  const openInterestDate = latestIso(chainResults.map((result) => result.openInterestDate));
  const marketDataAt = latestIso(rawContracts.map((contract) => contract.quoteTime)) ?? fetchedAt;

  const contexts: Record<string, TickerContext> = {};
  for (const ticker of UNIVERSE_TICKERS) {
    const entry = UNIVERSE_BY_TICKER[ticker];
    const snapshot = snapshots[ticker];
    if (!entry || !snapshot) continue;
    const raws = rawContracts.filter((contract) => contract.ticker === ticker);
    const flow = buildFlowAggregates(raws);
    const atmIv = pickAtmIv(raws);
    const skew = pickSkew(raws);
    const closes = (bars[ticker] || []).map((bar) => bar.c).filter((value) => value > 0);
    let momentum5dPct: number | null = null;
    if (closes.length >= 6) {
      const last = closes[closes.length - 1];
      const base = closes[closes.length - 6];
      if (base > 0) momentum5dPct = round((last / base - 1) * 100, 2);
    }
    const newsInfo = finnhub.news[ticker];
    const news = newsInfo?.items ?? [];
    const newsAvailable = Boolean(newsInfo?.available);
    const earningsDate = finnhub.earnings[ticker] ?? null;
    const earningsDays = earningsDate ? daysUntil(earningsDate, today) : null;
    const fundamentals: FundamentalSnapshot = sec.data[ticker] ?? emptyFundamentals(
      sec.errors.length > 0
        ? `EBITDA could not be loaded from SEC EDGAR (${sec.errors[0]}). Neutral 50 used.`
        : 'No operating-company EBITDA facts were found in SEC EDGAR (ETFs often have none). Neutral 50 used.',
    );
    const direction: DirectionSnapshot = buildDirectionSnapshot({
      ticker,
      company: entry.company,
      sector: entry.sector,
      price: snapshot.price,
      changePct: snapshot.changePct,
      momentum5dPct,
      news,
      newsAvailable,
      fundamentals,
      earningsDate,
      earningsDays,
      flow,
      atmIv,
      skew,
      rawCount: raws.length,
    });
    contexts[ticker] = {
      ticker,
      company: entry.company,
      sector: entry.sector,
      price: snapshot.price,
      changePct: snapshot.changePct,
      momentum5dPct,
      direction,
      fundamentals,
      earningsDate,
      earningsDays,
      atmIv,
      skew,
      rawCount: raws.length,
    };
  }

  const missingSnapshots = UNIVERSE_TICKERS.filter((ticker) => !snapshots[ticker]);
  if (missingSnapshots.length > 0) warnings.push(`No stock snapshot for ${missingSnapshots.join(', ')}.`);
  if (!finnhub.attempted) {
    warnings.push('Finnhub key is not set. News tone and earnings dates are unavailable, so those inputs stay neutral. Add FINNHUB_API_KEY for them.');
  } else if (finnhub.errors.length > 0) {
    warnings.push(`Finnhub returned partial data: ${finnhub.errors[0]}`);
  }
  if (sec.okCount === 0) {
    warnings.push(`SEC EDGAR EBITDA is unavailable for this scan, so the fundamentals factor is neutral for every ticker.${sec.errors[0] ? ` ${sec.errors[0]}` : ''}`);
  } else if (sec.errors.length > 0) {
    warnings.push(`SEC EDGAR EBITDA loaded for ${sec.okCount} tickers; some failed (${sec.errors[0]}).`);
  }
  warnings.push(`The option feed is indicative and delayed (about 15 minutes); open interest is an end-of-day figure${openInterestDate ? ` from ${openInterestDate}` : ''}.`);

  const sources: SourceStatus[] = [
    {
      key: 'alpaca',
      label: 'Alpaca options',
      status: 'active',
      detail: `Indicative chains for ${chainResults.filter((r) => r.raws.length > 0).length}/${UNIVERSE.length} tickers · trades delayed ~15 min · stock quotes IEX-only.`,
    },
    finnhub.attempted
      ? {
          key: 'finnhub',
          label: 'Finnhub news & earnings',
          status: finnhub.ok ? 'active' : 'error',
          detail: finnhub.ok
            ? `News loaded for ${finnhub.newsOkCount} tickers; earnings calendar ${finnhub.earningsOk ? 'loaded' : 'unavailable'}.`
            : `Requests failed${finnhub.errors[0] ? `: ${finnhub.errors[0]}` : ''}.`,
        }
      : { key: 'finnhub', label: 'Finnhub news & earnings', status: 'not_configured', detail: 'Add FINNHUB_API_KEY to unlock news tone and earnings dates.' },
    {
      key: 'sec',
      label: 'SEC EDGAR EBITDA',
      status: sec.okCount > 0 ? 'active' : 'error',
      detail: sec.okCount > 0
        ? `EBITDA from reported XBRL facts for ${sec.okCount}/${UNIVERSE.length} tickers (ETFs often have none).`
        : `No EBITDA facts returned${sec.errors[0] ? `: ${sec.errors[0]}` : '; ETFs and some financials are not covered'}.`,
    },
  ];

  return {
    mode: 'live',
    feed: 'alpaca_indicative',
    fetchedAt,
    marketDataAt,
    openInterestDate,
    universeSize: UNIVERSE.length,
    tickersCovered: Object.keys(contexts).length,
    scannedContracts: rawContracts.length,
    contracts: rawContracts,
    contexts,
    sources,
    warnings,
    errors: errors.slice(0, 12),
  };
}

async function buildDataset(): Promise<MarketDataset> {
  if (!hasAlpacaKeys()) {
    return buildSampleDataset('No Alpaca keys found (ALPACA_API_KEY_ID / ALPACA_API_SECRET_KEY). Showing synthetic sample data.');
  }
  try {
    return await fetchLiveDataset();
  } catch (error) {
    const detail = errorMessage(error);
    const reason = `Live data request failed: ${detail}. Showing synthetic sample data instead.`;
    const sample = buildSampleDataset(reason, detail);
    sample.errors.push(detail);
    return sample;
  }
}

/** Return a cached dataset or fetch a new one. Sample mode is instant; live mode can take 20–60s. */
export async function getDataset(force = false): Promise<MarketDataset> {
  if (!force && datasetCache && Date.now() - datasetCache.at < CACHE_TTL_MS) return datasetCache.dataset;
  if (inflight) return inflight;
  inflight = (async () => {
    const dataset = await buildDataset();
    datasetCache = { dataset, at: Date.now() };
    return dataset;
  })();
  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

export function datasetAgeMs(): number | null {
  return datasetCache ? Date.now() - datasetCache.at : null;
}

/** Build the public metadata block for a scan response. */
export function buildScanMeta(dataset: MarketDataset, rank: RankResult, nowMs = Date.now()): ScanMeta {
  const age = dataset.marketDataAt ? Math.max(0, Math.round((nowMs - Date.parse(dataset.marketDataAt)) / 1000)) : null;
  const warnings = [...dataset.warnings];
  if (rank.stats.relaxedFilters) {
    warnings.push('Strict liquidity filters returned fewer than 100 contracts, so relaxed filters were used to fill the list.');
  }
  return {
    mode: dataset.mode,
    feed: dataset.feed,
    delayed: dataset.mode === 'live',
    asOf: dataset.fetchedAt,
    marketDataAt: dataset.marketDataAt,
    openInterestDate: dataset.openInterestDate,
    fetchedAt: dataset.fetchedAt,
    dataAgeSeconds: age,
    universeSize: dataset.universeSize,
    tickersCovered: dataset.tickersCovered,
    scannedContracts: rank.stats.scannedContracts,
    strictEligible: rank.stats.strictEligible,
    eligibleContracts: rank.stats.eligibleContracts,
    returned: rank.rows.length,
    calls: rank.stats.calls,
    puts: rank.stats.puts,
    unusualCount: rank.stats.unusualCount,
    avgScore: rank.stats.avgScore,
    relaxedFilters: rank.stats.relaxedFilters,
    weights: rank.weights,
    sources: dataset.sources,
    warnings,
    errors: dataset.errors,
    periodLabel: dataset.mode === 'sample' ? 'Simulated snapshot' : 'Free-feed snapshot',
  };
}

/** `/api/scan`: get the cached dataset, rank it with the requested weights, return the top 100. */
export async function scan(rawWeights?: Partial<Weights> | null, force = false): Promise<ScanResponse> {
  const dataset = await getDataset(force);
  const weights = normalizeWeights(rawWeights ?? null);
  const rank = rankDataset(dataset, weights);
  return {
    meta: buildScanMeta(dataset, rank),
    contracts: rank.rows,
    tickers: rank.tickers,
  };
}
