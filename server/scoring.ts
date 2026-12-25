import {
  DIRECTION_BASE,
  DIRECTION_CONTRIBUTIONS,
  EXPECTED_MOVE_DAYS,
  FACTOR_MAP,
  FACTORS,
  normalizeWeights,
  RISK_FREE_RATE,
  type FactorKey,
  type Weights,
} from '../shared/toplo-config';
import type {
  BiasKey,
  ContractRow,
  ContractType,
  DirectionBias,
  DirectionFactor,
  DirectionSnapshot,
  FundamentalSnapshot,
  NewsItem,
  ScoreComponent,
  SourceStatus,
} from '../shared/types';
import { clamp, impliedVol, median, round, yearsFromDte } from './math';
import { aggregateNewsBias } from './news';
import { computeOutcomes } from './outcomes';
import { compactUsd, signedPct } from './util';

export interface RawContract {
  id: string;
  ticker: string;
  type: ContractType;
  strike: number;
  expiry: string;
  dte: number;
  bid: number;
  ask: number;
  last: number;
  volume: number;
  openInterest: number;
  iv: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  underlyingPrice: number;
  quoteTime: string | null;
  openInterestDate?: string | null;
}

export interface FlowAggregates {
  callVolume: number;
  putVolume: number;
  callPremium: number;
  putPremium: number;
  callOpenInterest: number;
  putOpenInterest: number;
  count: number;
}

export interface TickerContext {
  ticker: string;
  company: string;
  sector: string;
  price: number;
  changePct: number;
  momentum5dPct: number | null;
  direction: DirectionSnapshot;
  fundamentals: FundamentalSnapshot;
  earningsDate: string | null;
  earningsDays: number | null;
  atmIv: number | null;
  skew: number | null;
  rawCount: number;
}

export interface MarketDataset {
  mode: 'live' | 'sample';
  feed: string;
  fetchedAt: string;
  marketDataAt: string | null;
  openInterestDate: string | null;
  universeSize: number;
  tickersCovered: number;
  scannedContracts: number;
  contracts: RawContract[];
  contexts: Record<string, TickerContext>;
  sources: SourceStatus[];
  warnings: string[];
  errors: string[];
}

export interface RankResult {
  rows: ContractRow[];
  tickers: DirectionSnapshot[];
  weights: Weights;
  stats: {
    scannedContracts: number;
    strictEligible: number;
    eligibleContracts: number;
    relaxedFilters: boolean;
    calls: number;
    puts: number;
    unusualCount: number;
    avgScore: number;
  };
}

export function emptyFundamentals(note = 'EBITDA data is not available for this ticker.'): FundamentalSnapshot {
  return { ebitda: null, ebitdaMargin: null, ebitdaTrend: null, revenue: null, source: 'Unavailable', available: false, note };
}

function midOf(raw: Pick<RawContract, 'bid' | 'ask'>): number {
  return (raw.bid + raw.ask) / 2;
}

export function buildFlowAggregates(contracts: RawContract[]): FlowAggregates {
  const flow: FlowAggregates = {
    callVolume: 0, putVolume: 0, callPremium: 0, putPremium: 0, callOpenInterest: 0, putOpenInterest: 0, count: contracts.length,
  };
  for (const c of contracts) {
    const premium = Math.max(c.volume, 0) * Math.max(midOf(c), 0) * 100;
    if (c.type === 'call') {
      flow.callVolume += c.volume;
      flow.callPremium += premium;
      flow.callOpenInterest += c.openInterest;
    } else {
      flow.putVolume += c.volume;
      flow.putPremium += premium;
      flow.putOpenInterest += c.openInterest;
    }
  }
  return flow;
}

/** Median IV of near-the-money contracts with 7–60 days to expiry. */
export function pickAtmIv(contracts: RawContract[]): number | null {
  const usable = contracts.filter((c) => c.iv > 0.02 && c.iv < 5 && c.dte >= 5 && c.dte <= 65);
  const bands: Array<(c: RawContract) => boolean> = [
    (c) => Math.abs(c.delta) >= 0.35 && Math.abs(c.delta) <= 0.65,
    (c) => Math.abs(c.delta) >= 0.2 && Math.abs(c.delta) <= 0.8,
    (c) => Math.abs(c.strike / c.underlyingPrice - 1) <= 0.10,
  ];
  for (const band of bands) {
    const picked = median(usable.filter(band).map((c) => c.iv));
    if (picked != null) return picked;
  }
  return median(usable.map((c) => c.iv));
}

/** OTM put IV minus OTM call IV (decimal vol points). Positive means defensive demand. */
export function pickSkew(contracts: RawContract[]): number | null {
  const window = contracts.filter((c) => c.iv > 0.02 && c.iv < 5 && c.dte >= 7 && c.dte <= 60);
  const puts = median(window.filter((c) => c.type === 'put' && c.delta <= -0.08 && c.delta >= -0.45).map((c) => c.iv));
  const calls = median(window.filter((c) => c.type === 'call' && c.delta >= 0.08 && c.delta <= 0.45).map((c) => c.iv));
  if (puts != null && calls != null) return puts - calls;
  const atmPuts = median(window.filter((c) => c.type === 'put' && Math.abs(c.delta) >= 0.2 && Math.abs(c.delta) <= 0.8).map((c) => c.iv));
  const atmCalls = median(window.filter((c) => c.type === 'call' && Math.abs(c.delta) >= 0.2 && Math.abs(c.delta) <= 0.8).map((c) => c.iv));
  if (atmPuts != null && atmCalls != null) return atmPuts - atmCalls;
  return null;
}

/** EBITDA score in 0–100 from margin and trend (both decimals). */
export function fundamentalScore(f: Pick<FundamentalSnapshot, 'ebitdaMargin' | 'ebitdaTrend'>): number {
  let score = 50;
  if (f.ebitdaMargin != null && Number.isFinite(f.ebitdaMargin)) {
    score += clamp(f.ebitdaMargin * 100 * 0.9, -35, 35);
  }
  if (f.ebitdaTrend != null && Number.isFinite(f.ebitdaTrend)) {
    score += clamp(f.ebitdaTrend * 100 * 0.5, -25, 25);
  }
  return clamp(score, 0, 100);
}

function biasFor(score: number): { bias: DirectionBias; key: BiasKey } {
  if (score >= 57) return { bias: 'Bullish', key: 'bullish' };
  if (score >= 53) return { bias: 'Lean bullish', key: 'lean-bullish' };
  if (score > 47) return { bias: 'Neutral', key: 'neutral' };
  if (score > 43) return { bias: 'Lean bearish', key: 'lean-bearish' };
  return { bias: 'Bearish', key: 'bearish' };
}

export interface DirectionInput {
  ticker: string;
  company: string;
  sector: string;
  price: number;
  changePct: number;
  momentum5dPct: number | null;
  news: NewsItem[];
  newsAvailable: boolean;
  fundamentals: FundamentalSnapshot;
  earningsDate: string | null;
  earningsDays: number | null;
  flow: FlowAggregates;
  atmIv: number | null;
  skew: number | null;
  rawCount: number;
}

/** Build the ticker-direction view: base 50 + five transparent contributions. */
export function buildDirectionSnapshot(input: DirectionInput, nowMs = Date.now()): DirectionSnapshot {
  const factors: DirectionFactor[] = [];

  // 1. News tone (lexicon, recency weighted).
  const newsBias = aggregateNewsBias(input.news, nowMs);
  const newsOk = input.newsAvailable && newsBias != null && input.news.length > 0;
  const newsPoints = newsOk ? (newsBias as number) * DIRECTION_CONTRIBUTIONS.news : 0;
  factors.push({
    key: 'news',
    label: 'News tone',
    value: newsOk ? `${newsBias! > 0.12 ? 'Positive' : newsBias! < -0.12 ? 'Negative' : 'Mixed'} (${newsBias! >= 0 ? '+' : ''}${newsBias!.toFixed(2)})` : 'No recent news',
    bias: newsOk ? newsBias : null,
    points: round(newsPoints, 2),
    maxPoints: DIRECTION_CONTRIBUTIONS.news,
    available: newsOk,
    detail: newsOk
      ? `Recency-weighted tone of ${input.news.length} headline${input.news.length === 1 ? '' : 's'} from the last 10 days.`
      : input.newsAvailable
        ? 'Finnhub returned no headlines for this ticker in the last 10 days.'
        : 'Finnhub news is not configured (or the request failed).',
  });

  // 2. Price momentum (5-day and 1-day returns).
  const r1 = input.changePct / 100;
  const r5 = input.momentum5dPct != null ? input.momentum5dPct / 100 : null;
  const momentumBias = r5 != null
    ? clamp(0.7 * Math.tanh(r5 / 0.06) + 0.3 * Math.tanh(r1 / 0.025), -1, 1)
    : clamp(0.6 * Math.tanh(r1 / 0.025), -1, 1);
  factors.push({
    key: 'momentum',
    label: 'Price momentum',
    value: r5 != null ? `${r5 >= 0 ? '+' : ''}${(r5 * 100).toFixed(1)}% over 5 sessions` : `${r1 >= 0 ? '+' : ''}${(r1 * 100).toFixed(1)}% today`,
    bias: momentumBias,
    points: round(momentumBias * DIRECTION_CONTRIBUTIONS.momentum, 2),
    maxPoints: DIRECTION_CONTRIBUTIONS.momentum,
    available: true,
    detail: r5 != null
      ? `5-session return and today’s move (${(r1 * 100).toFixed(2)}%), scaled with tanh so one huge day cannot dominate.`
      : 'Only today’s move was available; 5-session bars could not be loaded.',
  });

  // 3. Options flow: where the premium and volume are going.
  const totalPremium = input.flow.callPremium + input.flow.putPremium;
  const totalVolume = input.flow.callVolume + input.flow.putVolume;
  const flowOk = totalPremium > 0 && totalVolume > 0;
  const callShare = flowOk ? input.flow.callPremium / totalPremium : null;
  const volShare = flowOk ? input.flow.callVolume / totalVolume : null;
  const flowBias = flowOk && callShare != null && volShare != null
    ? clamp(0.6 * (2 * callShare - 1) + 0.4 * (2 * volShare - 1), -1, 1)
    : null;
  factors.push({
    key: 'flow',
    label: 'Options flow',
    value: flowOk && callShare != null ? `${Math.round(callShare * 100)}% of premium on calls` : 'No flow data',
    bias: flowBias,
    points: flowBias != null ? round(flowBias * DIRECTION_CONTRIBUTIONS.flow, 2) : 0,
    maxPoints: DIRECTION_CONTRIBUTIONS.flow,
    available: flowOk,
    detail: flowOk
      ? `Call ${compactUsd(input.flow.callPremium)} vs put ${compactUsd(input.flow.putPremium)} premium; ${Math.round(input.flow.callVolume).toLocaleString('en-US')} calls vs ${Math.round(input.flow.putVolume).toLocaleString('en-US')} puts traded in this scan.`
      : 'No option volume or premium was available for this ticker.',
  });

  // 4. IV skew: expensive puts vs expensive calls.
  const skewBias = input.skew != null ? clamp(-input.skew / 0.10, -1, 1) : null;
  factors.push({
    key: 'skew',
    label: 'IV skew',
    value: input.skew != null ? `${input.skew >= 0 ? '+' : ''}${(input.skew * 100).toFixed(1)} put-minus-call vol pts` : 'No skew data',
    bias: skewBias,
    points: skewBias != null ? round(skewBias * DIRECTION_CONTRIBUTIONS.skew, 2) : 0,
    maxPoints: DIRECTION_CONTRIBUTIONS.skew,
    available: input.skew != null,
    detail: input.skew != null
      ? 'Median out-of-the-money put IV minus call IV (7–60 DTE). Positive skew means downside protection costs more, a defensive signal.'
      : 'Too few matched puts and calls to measure skew.',
  });

  // 5. EBITDA: margin level and trend.
  const fundAvailable = input.fundamentals.available;
  const fundScore = fundAvailable ? fundamentalScore(input.fundamentals) : 50;
  const fundBias = fundAvailable ? (fundScore - 50) / 50 : 0;
  const margin = input.fundamentals.ebitdaMargin;
  const trend = input.fundamentals.ebitdaTrend;
  let fundValue = 'Unavailable';
  if (margin != null && trend != null) fundValue = `Margin ${(margin * 100).toFixed(1)}% · trend ${signedPct(trend)}`;
  else if (margin != null) fundValue = `Margin ${(margin * 100).toFixed(1)}%`;
  else if (trend != null) fundValue = `EBITDA trend ${signedPct(trend)}`;
  factors.push({
    key: 'fundamentals',
    label: 'EBITDA trend',
    value: fundValue,
    bias: fundAvailable ? fundBias : null,
    points: fundAvailable ? round(fundBias * DIRECTION_CONTRIBUTIONS.fundamentals, 2) : 0,
    maxPoints: DIRECTION_CONTRIBUTIONS.fundamentals,
    available: fundAvailable,
    detail: fundAvailable
      ? `${input.fundamentals.note} Source: ${input.fundamentals.source}.`
      : input.fundamentals.note,
  });

  const rawScore = DIRECTION_BASE + factors.reduce((sum, f) => sum + f.points, 0);
  const directionScore = round(clamp(rawScore, 0, 100), 1);
  const { bias, key } = biasFor(directionScore);
  const coverage = factors.filter((f) => f.available).length;
  const expectedMove7dPct = input.atmIv != null ? round(input.atmIv * Math.sqrt(EXPECTED_MOVE_DAYS / 365) * 100, 2) : null;

  return {
    ticker: input.ticker,
    company: input.company,
    sector: input.sector,
    price: input.price,
    changePct: input.changePct,
    momentum5dPct: input.momentum5dPct,
    directionScore,
    bias,
    biasKey: key,
    expectedMove7dPct,
    atmIv: input.atmIv,
    flowCallShare: callShare,
    skewVolPts: input.skew != null ? round(input.skew * 100, 2) : null,
    factors,
    news: input.news.slice(0, 8),
    earningsDate: input.earningsDate,
    earningsDays: input.earningsDays,
    fundamentals: input.fundamentals,
    dataCoverage: coverage,
    conviction: round(Math.abs(directionScore - DIRECTION_BASE) + 0.5 * coverage, 2),
  };
}

function earningsFactor(days: number | null, dte: number): { score: number; detail: string; timing: ContractRow['earningsTiming'] } {
  if (days == null) {
    return { score: 50, detail: 'Earnings date unavailable — neutral 50.', timing: 'unknown' };
  }
  if (days < 0) {
    return { score: 40, detail: 'Earnings date has already passed — neutral-low 40.', timing: 'none' };
  }
  if (days > dte) {
    return { score: 30, detail: `Earnings in ${days} day${days === 1 ? '' : 's'} — after this contract expires.`, timing: 'after-expiry' };
  }
  if (days === 0) {
    return { score: 72, detail: 'Earnings are today (or tonight) — event is live, IV crush risk is high.', timing: 'before-expiry' };
  }
  const score = days <= 7 ? 96 : days <= 14 ? 86 : days <= 30 ? 68 : 52;
  return {
    score,
    detail: `Earnings in ${days} day${days === 1 ? '' : 's'} — inside this contract’s life.`,
    timing: 'before-expiry',
  };
}

/** Score one contract with already-normalised weights. */
export function scoreContract(raw: RawContract, ctx: TickerContext, weights: Weights): ContractRow {
  const mid = midOf(raw);
  const spreadPct = mid > 0 ? (raw.ask - raw.bid) / mid : 1;
  const years = yearsFromDte(raw.dte);
  let iv = raw.iv;
  if (!(iv > 0.01) || !Number.isFinite(iv)) {
    const solved = impliedVol(raw.type, mid, raw.underlyingPrice, raw.strike, years, RISK_FREE_RATE);
    iv = Number.isFinite(solved) ? solved : 0.5;
  }
  iv = clamp(iv, 0.01, 5);

  const outcomes = computeOutcomes({
    type: raw.type, spot: raw.underlyingPrice, strike: raw.strike, dte: raw.dte, mid, ask: raw.ask, iv, rawTheta: raw.theta,
  });
  const volumeOiRatio = raw.openInterest > 0 ? raw.volume / raw.openInterest : raw.volume > 0 ? 99 : 0;
  const premiumSpent = raw.volume * mid * 100;

  const thetaScore = 100 * (1 - clamp(outcomes.thetaPctDaily / 0.08, 0, 1));
  const outcomesScore = 100 * (0.65 * outcomes.pop + 0.25 * Math.min(1, outcomes.pDouble / 0.3) + 0.1 * (1 - outcomes.pZero));
  const volOiScore = 100 * (1 - Math.exp(-volumeOiRatio / 0.8));
  const premiumScore = 100 * clamp((Math.log10(Math.max(premiumSpent, 1)) - 4) / (Math.log10(5_000_000) - 4), 0, 1);
  const volumeScore = 100 * clamp((Math.log10(Math.max(raw.volume, 1)) - 1.5) / (Math.log10(50_000) - 1.5), 0, 1);
  const unusualScore = 0.45 * volOiScore + 0.35 * premiumScore + 0.2 * volumeScore;

  const earnings = earningsFactor(ctx.earningsDays, raw.dte);
  const contractBias = raw.type === 'call' ? 1 : -1;
  const sentimentScore = clamp(50 + (ctx.direction.directionScore - 50) * contractBias, 0, 100);
  const fundScore = ctx.fundamentals.available ? fundamentalScore(ctx.fundamentals) : 50;
  const fundamentalsScore = clamp(50 + (fundScore - 50) * contractBias, 0, 100);

  const margin = ctx.fundamentals.ebitdaMargin;
  const trend = ctx.fundamentals.ebitdaTrend;
  const fundValue = margin != null && trend != null
    ? `EBITDA margin ${(margin * 100).toFixed(1)}%, trend ${signedPct(trend)} YoY`
    : margin != null
      ? `EBITDA margin ${(margin * 100).toFixed(1)}%`
      : trend != null
        ? `EBITDA trend ${signedPct(trend)} YoY`
        : 'EBITDA data unavailable — neutral 50 after alignment.';
  const aligned = raw.type === 'call' ? fundScore >= 50 : fundScore <= 50;
  const directionAligned = raw.type === 'call' ? ctx.direction.directionScore >= 50 : ctx.direction.directionScore <= 50;

  const rawFactors: Record<FactorKey, { score: number; detail: string }> = {
    theta: {
      score: thetaScore,
      detail: `About ${(outcomes.thetaPctDaily * 100).toFixed(2)}% of premium decays per day (theta $${Math.abs(outcomes.thetaDaily).toFixed(3)} per share/day).`,
    },
    outcomes: {
      score: outcomesScore,
      detail: `${Math.round(outcomes.pop * 100)}% modelled probability of profit; ${Math.round(outcomes.pDouble * 100)}% chance of a 2× payoff; ${Math.round(outcomes.pZero * 100)}% chance of total loss.`,
    },
    unusual: {
      score: unusualScore,
      detail: `Volume is ${volumeOiRatio.toFixed(2)}× open interest; ${compactUsd(premiumSpent)} premium traded; ${raw.volume.toLocaleString('en-US')} contracts.`,
    },
    earnings: {
      score: earnings.score,
      detail: earnings.detail,
    },
    sentiment: {
      score: sentimentScore,
      detail: `Underlying direction is ${ctx.direction.bias.toLowerCase()} (${ctx.direction.directionScore.toFixed(1)}/100). This contract’s ${raw.type} bias is ${directionAligned ? 'aligned with' : 'opposed to'} that signal.`,
    },
    fundamentals: {
      score: fundamentalsScore,
      detail: `${fundValue} ${ctx.fundamentals.available ? (aligned ? 'Supports' : 'Works against') + ` the ${raw.type} bias.` : ''}`.trim(),
    },
  };

  const components: ScoreComponent[] = FACTORS.map((definition) => {
    const factorScore = round(clamp(rawFactors[definition.key].score, 0, 100), 1);
    const weight = weights[definition.key];
    return {
      key: definition.key,
      label: definition.label,
      short: definition.short,
      weight: round(weight, 4),
      factorScore,
      points: round(factorScore * weight, 1),
      detail: rawFactors[definition.key].detail,
      color: definition.color,
    };
  });
  const score = round(components.reduce((sum, c) => sum + c.points, 0), 1);

  const flags: string[] = [];
  if (volumeOiRatio >= 2) flags.push('Volume ≥ 2× OI');
  else if (volumeOiRatio >= 1) flags.push('Volume > OI');
  if (premiumSpent >= 5_000_000) flags.push('Premium > $5M');
  else if (premiumSpent >= 1_000_000) flags.push('Premium > $1M');
  if (earnings.timing === 'before-expiry' && ctx.earningsDays != null && ctx.earningsDays >= 0) {
    flags.push(`Earnings in ${ctx.earningsDays}d`);
  }
  if (spreadPct <= 0.05) flags.push('Tight spread');
  if (iv >= 0.8) flags.push('IV > 80%');

  return {
    id: raw.id,
    rank: 0,
    ticker: raw.ticker,
    company: ctx.company,
    sector: ctx.sector,
    type: raw.type,
    strike: raw.strike,
    expiry: raw.expiry,
    dte: raw.dte,
    bid: raw.bid,
    ask: raw.ask,
    last: raw.last,
    mid: round(mid, 4),
    volume: raw.volume,
    openInterest: raw.openInterest,
    iv: round(iv, 4),
    delta: raw.delta,
    gamma: raw.gamma,
    theta: raw.theta,
    vega: raw.vega,
    underlyingPrice: raw.underlyingPrice,
    underlyingChangePct: ctx.changePct,
    spreadPct: round(spreadPct, 4),
    volumeOiRatio: round(volumeOiRatio, 3),
    premiumSpent: round(premiumSpent, 2),
    unusual: volumeOiRatio >= 1 || premiumSpent >= 1_000_000,
    flags: flags.slice(0, 4),
    score,
    components,
    outcomes,
    earningsDate: ctx.earningsDate,
    earningsDays: ctx.earningsDays,
    earningsTiming: earnings.timing,
    fundamentals: ctx.fundamentals,
    source: 'alpaca',
  };
}

function baseValid(raw: RawContract): boolean {
  const mid = midOf(raw);
  return (
    raw.dte >= 1 && raw.dte <= 60 && raw.underlyingPrice > 0 && mid > 0 &&
    raw.bid > 0 && raw.ask >= raw.bid && raw.openInterest > 0 && raw.volume >= 0
  );
}

function passStrict(raw: RawContract): boolean {
  if (!baseValid(raw)) return false;
  const mid = midOf(raw);
  const spread = (raw.ask - raw.bid) / mid;
  return raw.bid >= 0.05 && spread <= 0.35 && mid >= 0.1 && raw.volume >= 10 && raw.openInterest >= 25;
}

function passRelaxed(raw: RawContract): boolean {
  if (!baseValid(raw)) return false;
  const mid = midOf(raw);
  return mid >= 0.05 && (raw.ask - raw.bid) / mid <= 0.6 && raw.volume >= 1 && raw.openInterest >= 1;
}

/** Apply liquidity filters, score, sort and keep the top 100. */
export function rankDataset(dataset: MarketDataset, rawWeights?: Partial<Weights> | null, limit = 100): RankResult {
  const weights = normalizeWeights(rawWeights ?? null);
  const scannable = dataset.contracts.filter((c) => dataset.contexts[c.ticker]);
  const strict = scannable.filter(passStrict);
  let pool = strict;
  let relaxedUsed = false;
  let eligible = strict.length;

  if (strict.length < limit) {
    const strictIds = new Set(strict.map((c) => c.id));
    const extras = scannable.filter((c) => !strictIds.has(c.id) && passRelaxed(c));
    pool = [...strict, ...extras];
    eligible = pool.length;
    relaxedUsed = extras.length > 0;
  }

  const rows = pool.map((raw) => {
    const row = scoreContract(raw, dataset.contexts[raw.ticker], weights);
    row.source = dataset.mode === 'sample' ? 'sample' : 'alpaca';
    return row;
  });
  rows.sort((a, b) => b.score - a.score || b.volume - a.volume || a.ticker.localeCompare(b.ticker) || a.strike - b.strike);
  const top = rows.slice(0, limit).map((row, index) => ({ ...row, rank: index + 1 }));
  const tickers = Object.values(dataset.contexts)
    .map((ctx) => ctx.direction)
    .sort((a, b) => b.conviction - a.conviction || a.ticker.localeCompare(b.ticker));

  return {
    rows: top,
    tickers,
    weights,
    stats: {
      scannedContracts: scannable.length,
      strictEligible: strict.length,
      eligibleContracts: eligible,
      relaxedFilters: relaxedUsed,
      calls: top.filter((r) => r.type === 'call').length,
      puts: top.filter((r) => r.type === 'put').length,
      unusualCount: top.filter((r) => r.unusual).length,
      avgScore: top.length ? round(top.reduce((sum, r) => sum + r.score, 0) / top.length, 1) : 0,
    },
  };
}

export { FACTOR_MAP };
