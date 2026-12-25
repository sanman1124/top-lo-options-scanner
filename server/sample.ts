import { RISK_FREE_RATE } from '../shared/toplo-config';
import type { FundamentalSnapshot, NewsItem } from '../shared/types';
import { bsGreeks, bsPrice, clamp, round } from './math';
import { analyzeTone } from './news';
import {
  buildDirectionSnapshot,
  buildFlowAggregates,
  pickAtmIv,
  pickSkew,
  type MarketDataset,
  type RawContract,
  type TickerContext,
} from './scoring';
import { UNIVERSE, type UniverseEntry } from './universe';
import { addDaysISO, daysUntil, todayISO } from './util';

/**
 * Deterministic sample market. It is synthetic, but it is generated through
 * the same scoring and direction code as live data so every screen and number
 * can be explored before any API keys exist.
 */

interface SampleProfile {
  price: number;
  iv: number;
  margin: number | null;
  trend: number | null;
  revenueB: number | null;
  earningsIn: number | null;
  newsTone: number;
  ret5d: number;
  dayRet: number;
  liq: number;
}

const P = (price: number, iv: number, margin: number | null, trend: number | null, revenueB: number | null, earningsIn: number | null, newsTone: number, ret5d: number, dayRet: number, liq = 0.85): SampleProfile => ({
  price, iv, margin, trend, revenueB, earningsIn, newsTone, ret5d, dayRet, liq,
});

const PROFILES: Record<string, SampleProfile> = {
  AAPL: P(274.8, 0.27, 0.31, 0.07, 405, 24, 0.35, 0.018, 0.004, 1.5),
  MSFT: P(486.2, 0.29, 0.45, 0.11, 280, 18, 0.45, 0.021, 0.006, 1.3),
  NVDA: P(187.4, 0.48, 0.52, 0.22, 135, 6, 0.75, 0.064, 0.024, 1.9),
  AMZN: P(232.6, 0.35, 0.18, 0.14, 670, 12, 0.25, 0.028, 0.008, 1.3),
  GOOGL: P(208.9, 0.33, 0.34, 0.12, 360, 30, 0.4, 0.031, 0.011, 1.1),
  META: P(655.3, 0.37, 0.41, 0.09, 175, 21, 0.2, 0.012, -0.005, 1.1),
  TSLA: P(421.7, 0.57, 0.09, -0.08, 98, 9, -0.45, -0.072, -0.026, 1.7),
  AVGO: P(352.1, 0.45, 0.49, 0.24, 62, 15, 0.55, 0.047, 0.015, 1.0),
  AMD: P(214.3, 0.52, 0.17, 0.19, 32, 27, 0.15, 0.016, -0.003, 1.1),
  NFLX: P(1086.5, 0.36, 0.29, 0.13, 45, 33, 0.3, 0.022, 0.007, 0.9),
  MU: P(192.8, 0.54, 0.28, 0.34, 38, 11, 0.6, 0.058, 0.019, 1.1),
  PLTR: P(168.4, 0.63, 0.14, 0.27, 4.2, 17, -0.2, -0.038, -0.012, 1.2),
  COIN: P(318.6, 0.68, 0.16, -0.12, 6.5, 7, -0.55, -0.091, -0.031, 1.0),
  MSTR: P(276.9, 0.85, 0.04, -0.25, 0.5, 19, -0.65, -0.112, -0.042, 1.0),
  UBER: P(96.3, 0.39, 0.09, 0.17, 48, 26, 0.2, 0.014, 0.002, 0.9),
  JPM: P(304.2, 0.23, 0.36, 0.05, 175, 13, 0.15, 0.024, 0.005, 0.9),
  XOM: P(119.7, 0.28, 0.22, -0.04, 335, 39, -0.1, 0.009, 0.003, 0.8),
  LLY: P(962.5, 0.42, 0.39, 0.31, 62, 8, 0.5, 0.036, 0.012, 0.9),
  UNH: P(331.4, 0.44, 0.07, -0.16, 410, 16, -0.5, -0.062, -0.018, 0.9),
  WMT: P(118.2, 0.25, 0.05, 0.04, 705, 29, 0.25, 0.017, 0.004, 0.8),
  COST: P(931.8, 0.22, 0.04, 0.03, 275, 44, 0.1, 0.011, 0.001, 0.7),
  HD: P(386.5, 0.27, 0.12, 0.02, 158, 20, -0.05, -0.012, -0.004, 0.7),
  DIS: P(126.7, 0.34, 0.13, 0.06, 93, 23, 0.3, 0.026, 0.007, 0.8),
  ORCL: P(224.6, 0.47, 0.33, 0.15, 62, 14, 0.35, 0.041, 0.013, 0.9),
  BA: P(221.8, 0.49, 0.04, -0.18, 77, 34, -0.35, -0.044, -0.011, 0.8),
  QQQ: P(612.4, 0.19, null, null, null, null, 0.3, 0.022, 0.006, 2.0),
  SPY: P(684.2, 0.16, null, null, null, null, 0.25, 0.016, 0.004, 2.3),
  IWM: P(247.8, 0.25, null, null, null, null, -0.1, -0.008, -0.003, 1.2),
};

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function strikeIncrement(price: number): number {
  if (price < 30) return 0.5;
  if (price < 90) return 1;
  if (price < 250) return 2.5;
  if (price < 600) return 5;
  return 10;
}

function roundStrike(value: number, increment: number): number {
  return Math.max(increment, Math.round(value / increment) * increment);
}

function occSymbol(ticker: string, expiry: string, type: 'call' | 'put', strike: number): string {
  const yymmdd = expiry.slice(2, 4) + expiry.slice(5, 7) + expiry.slice(8, 10);
  const right = type === 'call' ? 'C' : 'P';
  return `${ticker}${yymmdd}${right}${String(Math.round(strike * 1000)).padStart(8, '0')}`;
}

const POSITIVE_HEADLINES = [
  (c: string) => `${c} beats quarterly estimates as margins expand`,
  (c: string) => `${c} raises full-year outlook on strong demand`,
  (c: string) => `Analysts upgrade ${c} after record revenue`,
  (c: string) => `${c} announces new buyback and dividend increase`,
  (c: string) => `${c} wins major contract, shares gain`,
];
const NEGATIVE_HEADLINES = [
  (c: string) => `${c} misses estimates as demand slows`,
  (c: string) => `Analysts downgrade ${c} on margin concerns`,
  (c: string) => `${c} warns of weak outlook, shares fall`,
  (c: string) => `${c} faces probe over accounting practices`,
  (c: string) => `${c} cuts jobs after revenue warning`,
];
const NEUTRAL_HEADLINES = [
  (c: string) => `${c} schedules earnings call`,
  (c: string) => `${c} names new board member`,
  (c: string) => `${c} files annual report`,
];

function sampleNews(company: string, ticker: string, tone: number, rand: () => number, nowMs: number): NewsItem[] {
  const picks: Array<{ text: string; weight: number }> = [];
  const first = Math.floor(rand() * POSITIVE_HEADLINES.length);
  const second = (first + 1 + Math.floor(rand() * (POSITIVE_HEADLINES.length - 1))) % POSITIVE_HEADLINES.length;
  const negFirst = Math.floor(rand() * NEGATIVE_HEADLINES.length);
  const negSecond = (negFirst + 1 + Math.floor(rand() * (NEGATIVE_HEADLINES.length - 1))) % NEGATIVE_HEADLINES.length;
  if (tone > 0.15) {
    picks.push({ text: POSITIVE_HEADLINES[first](company), weight: 1 }, { text: POSITIVE_HEADLINES[second](company), weight: 0.65 }, { text: NEUTRAL_HEADLINES[Math.floor(rand() * 3)](company), weight: 0.35 });
  } else if (tone < -0.15) {
    picks.push({ text: NEGATIVE_HEADLINES[negFirst](company), weight: 1 }, { text: NEGATIVE_HEADLINES[negSecond](company), weight: 0.65 }, { text: NEUTRAL_HEADLINES[Math.floor(rand() * 3)](company), weight: 0.35 });
  } else {
    picks.push({ text: POSITIVE_HEADLINES[first](company), weight: 0.8 }, { text: NEGATIVE_HEADLINES[negFirst](company), weight: 0.75 }, { text: NEUTRAL_HEADLINES[Math.floor(rand() * 3)](company), weight: 0.4 });
  }
  const items: NewsItem[] = picks.map((pick, index) => {
    const ageDays = 0.35 + rand() * 4.5 + index * 0.6;
    const toneResult = analyzeTone(pick.text);
    return {
      headline: pick.text,
      source: 'Sample wire',
      url: null,
      publishedAt: new Date(nowMs - ageDays * 86400000).toISOString(),
      tone: toneResult.label,
      toneScore: round(toneResult.score, 3),
      sample: true,
    };
  });
  void ticker;
  return items.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

function sampleFundamentals(ticker: string, p: SampleProfile): FundamentalSnapshot {
  if (p.margin == null || p.revenueB == null) {
    return {
      ebitda: null, ebitdaMargin: null, ebitdaTrend: null, revenue: null, source: 'Not applicable (sample ETF)',
      available: false, note: 'ETFs do not report company EBITDA. The factor stays neutral at 50.',
    };
  }
  const revenue = p.revenueB * 1e9;
  return {
    ebitda: Math.round(revenue * p.margin),
    ebitdaMargin: p.margin,
    ebitdaTrend: p.trend,
    revenue: Math.round(revenue),
    source: 'Sample fundamentals',
    available: true,
    note: 'Synthetic revenue, EBITDA margin and trend for the demo. Live mode uses SEC EDGAR XBRL.',
  };
}

function generateContracts(entry: UniverseEntry, profile: SampleProfile, today: string, rand: () => number, nowMs: number): RawContract[] {
  const { ticker } = entry;
  const spot = round(profile.price * (1 + profile.dayRet), 2);
  const nearestPool = [3, 4, 5, 6, 8];
  const midPool = [14, 17, 21, 24];
  const farPool = [30, 35, 42, 45];
  const nearest = nearestPool[Math.floor(rand() * nearestPool.length)];
  const mid = midPool[Math.floor(rand() * midPool.length)];
  const far = farPool[Math.floor(rand() * farPool.length)];
  const increment = strikeIncrement(spot);
  const shapes: Array<{ dte: number; expiryIndex: number; callOffset: number; putOffset: number }> = [
    { dte: nearest, expiryIndex: 0, callOffset: 0, putOffset: 0 },
    { dte: mid, expiryIndex: 1, callOffset: 0.022 + rand() * 0.02, putOffset: -(0.022 + rand() * 0.02) },
    { dte: far, expiryIndex: 2, callOffset: 0.045 + rand() * 0.035, putOffset: -(0.045 + rand() * 0.035) },
    { dte: nearest, expiryIndex: 0, callOffset: 0.085 + rand() * 0.03, putOffset: -(0.085 + rand() * 0.03) },
  ];

  const contracts: RawContract[] = [];
  for (const shape of shapes) {
    for (const type of ['call', 'put'] as const) {
      const offset = type === 'call' ? shape.callOffset : shape.putOffset;
      const strike = roundStrike(spot * (1 + offset), increment);
      const expiry = addDaysISO(today, shape.dte);
      let baseIv = profile.iv * (1 + 0.03 * shape.expiryIndex) + (rand() - 0.5) * 0.03;
      if (type === 'call') baseIv += -0.016 - Math.max(0, profile.newsTone) * 0.015 + Math.abs(offset) * 0.25;
      else baseIv += 0.026 + Math.max(0, -profile.newsTone) * 0.03 + Math.abs(offset) * 0.35;
      const iv = clamp(baseIv, 0.1, 1.9);
      const years = shape.dte / 365;
      const fair = bsPrice(type, spot, strike, years, iv, RISK_FREE_RATE);
      if (!(fair >= 0.16)) continue;
      const halfSpread = 0.014 + rand() * 0.028 + (Math.abs(offset) > 0.06 ? 0.012 : 0);
      const bid = round(Math.max(0.01, fair * (1 - halfSpread)), 2);
      const ask = round(Math.max(bid + 0.01, fair * (1 + halfSpread)), 2);
      const midPrice = (bid + ask) / 2;
      const oi = Math.max(40, Math.round((140 + Math.pow(rand(), 1.7) * 5200) * profile.liq * (shape.expiryIndex === 2 ? 1.1 : 1)));
      const roll = rand();
      let volumeFactor = 0.14 + rand() * 0.55;
      if (roll < 0.055) volumeFactor = 3.4 + rand() * 5.2;
      else if (roll < 0.2) volumeFactor = 1.05 + rand() * 2.2;
      const volume = Math.max(1, Math.round(oi * volumeFactor));
      const greeks = bsGreeks(type, spot, strike, years, iv, RISK_FREE_RATE);
      const last = round(Math.max(0.01, midPrice * (1 + (rand() - 0.5) * 0.04)), 2);
      contracts.push({
        id: occSymbol(ticker, expiry, type, strike),
        ticker,
        type,
        strike,
        expiry,
        dte: daysUntil(expiry, today),
        bid,
        ask,
        last,
        volume,
        openInterest: oi,
        iv: round(iv, 4),
        delta: round(greeks.delta, 4),
        gamma: round(greeks.gamma, 5),
        theta: round(greeks.theta, 5),
        vega: round(greeks.vega, 4),
        underlyingPrice: spot,
        quoteTime: new Date(nowMs - (0.5 + rand() * 3.5) * 60000).toISOString(),
        openInterestDate: addDaysISO(today, -1),
      });
    }
  }
  return contracts;
}

/** Build a fresh, deterministic-for-today sample dataset. */
export function buildSampleDataset(reason?: string, liveError?: string | null): MarketDataset {
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const today = todayISO();
  const dateKey = today;
  const allRaws: RawContract[] = [];
  const contexts: Record<string, TickerContext> = {};

  UNIVERSE.forEach((entry, index) => {
    const profile = PROFILES[entry.ticker];
    if (!profile) return;
    const rand = mulberry32(hashSeed(`${entry.ticker}|${dateKey}|${index}`));
    const raws = generateContracts(entry, profile, today, rand, nowMs);
    allRaws.push(...raws);
    const flow = buildFlowAggregates(raws);
    const atmIv = pickAtmIv(raws) ?? profile.iv;
    const skew = pickSkew(raws);
    const fundamentals = sampleFundamentals(entry.ticker, profile);
    const news = sampleNews(entry.company, entry.ticker, profile.newsTone, rand, nowMs);
    const earningsDate = profile.earningsIn != null ? addDaysISO(today, profile.earningsIn) : null;
    const earningsDays = earningsDate ? daysUntil(earningsDate, today) : null;
    const price = round(profile.price * (1 + profile.dayRet), 2);
    const direction = buildDirectionSnapshot({
      ticker: entry.ticker,
      company: entry.company,
      sector: entry.sector,
      price,
      changePct: round(profile.dayRet * 100, 2),
      momentum5dPct: round(profile.ret5d * 100, 2),
      news,
      newsAvailable: true,
      fundamentals,
      earningsDate,
      earningsDays,
      flow,
      atmIv,
      skew,
      rawCount: raws.length,
    }, nowMs);
    contexts[entry.ticker] = {
      ticker: entry.ticker,
      company: entry.company,
      sector: entry.sector,
      price,
      changePct: round(profile.dayRet * 100, 2),
      momentum5dPct: round(profile.ret5d * 100, 2),
      direction,
      fundamentals,
      earningsDate,
      earningsDays,
      atmIv,
      skew,
      rawCount: raws.length,
    };
  });

  return {
    mode: 'sample',
    feed: 'sample',
    fetchedAt: now,
    marketDataAt: null,
    openInterestDate: null,
    universeSize: UNIVERSE.length,
    tickersCovered: Object.keys(contexts).length,
    scannedContracts: allRaws.length,
    contracts: allRaws,
    contexts,
    sources: [
      { key: 'alpaca', label: 'Alpaca options', status: liveError ? 'error' : 'simulated', detail: liveError ? `Live fetch failed (${liveError}) — sample contracts are shown instead.` : 'Not configured — sample contracts are used instead.' },
      { key: 'finnhub', label: 'Finnhub news & earnings', status: 'simulated', detail: 'Not configured — sample headlines and dates are used instead.' },
      { key: 'sec', label: 'SEC EDGAR EBITDA', status: 'simulated', detail: 'Not used — sample fundamentals are used instead.' },
      { key: 'sample', label: 'Sample generator', status: 'simulated', detail: 'Synthetic prices, volumes, headlines, earnings dates and fundamentals.' },
    ],
    warnings: [reason || 'No live data keys found. Showing synthetic sample data.', 'Sample mode: every price, volume, headline, earnings date and fundamental is synthetic.'],
    errors: [],
  };
}
