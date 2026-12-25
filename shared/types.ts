import type { FactorKey, Weights } from './toplo-config';

export type { FactorKey, Weights };

export type ContractType = 'call' | 'put';

export type DirectionBias =
  | 'Bullish'
  | 'Lean bullish'
  | 'Neutral'
  | 'Lean bearish'
  | 'Bearish';

export type BiasKey = 'bullish' | 'lean-bullish' | 'neutral' | 'lean-bearish' | 'bearish';

export interface NewsItem {
  headline: string;
  source: string;
  url: string | null;
  publishedAt: string;
  tone: 'positive' | 'negative' | 'neutral';
  toneScore: number;
  sample?: boolean;
}

export interface FundamentalSnapshot {
  ebitda: number | null;
  ebitdaMargin: number | null;
  ebitdaTrend: number | null;
  revenue: number | null;
  source: string;
  available: boolean;
  note: string;
}

export interface DirectionFactor {
  key: 'news' | 'momentum' | 'flow' | 'skew' | 'fundamentals';
  label: string;
  value: string;
  bias: number | null;
  points: number;
  maxPoints: number;
  available: boolean;
  detail: string;
}

export interface DirectionSnapshot {
  ticker: string;
  company: string;
  sector: string;
  price: number;
  changePct: number;
  momentum5dPct: number | null;
  directionScore: number;
  bias: DirectionBias;
  biasKey: BiasKey;
  expectedMove7dPct: number | null;
  atmIv: number | null;
  flowCallShare: number | null;
  skewVolPts: number | null;
  factors: DirectionFactor[];
  news: NewsItem[];
  earningsDate: string | null;
  earningsDays: number | null;
  fundamentals: FundamentalSnapshot;
  dataCoverage: number;
  conviction: number;
}

export interface ScoreComponent {
  key: FactorKey;
  label: string;
  short: string;
  weight: number;
  factorScore: number;
  points: number;
  detail: string;
  color: string;
}

export interface OutcomeBin {
  price: number;
  pnl: number;
  prob: number;
}

export interface Outcomes {
  model: string;
  pop: number;
  pDouble: number;
  pZero: number;
  breakeven: number;
  expectedValue: number;
  expectedValuePct: number;
  p10: number;
  p50: number;
  p90: number;
  histogram: OutcomeBin[];
  thetaDaily: number;
  thetaPctDaily: number;
  valueAfter7d: number;
  theta7dLossPct: number;
  horizonDays: number;
  maxLossPerContract: number;
  daysToExpiry: number;
}

export interface ContractRow {
  id: string;
  rank: number;
  ticker: string;
  company: string;
  sector: string;
  type: ContractType;
  strike: number;
  expiry: string;
  dte: number;
  bid: number;
  ask: number;
  last: number;
  mid: number;
  volume: number;
  openInterest: number;
  iv: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  underlyingPrice: number;
  underlyingChangePct: number;
  spreadPct: number;
  volumeOiRatio: number;
  premiumSpent: number;
  unusual: boolean;
  flags: string[];
  score: number;
  components: ScoreComponent[];
  outcomes: Outcomes;
  earningsDate: string | null;
  earningsDays: number | null;
  earningsTiming: 'before-expiry' | 'after-expiry' | 'none' | 'unknown';
  fundamentals: FundamentalSnapshot;
  source: 'alpaca' | 'sample';
}

export interface SourceStatus {
  key: 'alpaca' | 'finnhub' | 'sec' | 'sample';
  label: string;
  status: 'active' | 'not_configured' | 'error' | 'simulated';
  detail: string;
}

export interface ScanMeta {
  mode: 'live' | 'sample';
  feed: string;
  delayed: boolean;
  asOf: string;
  marketDataAt: string | null;
  openInterestDate: string | null;
  fetchedAt: string;
  dataAgeSeconds: number | null;
  universeSize: number;
  tickersCovered: number;
  scannedContracts: number;
  strictEligible: number;
  eligibleContracts: number;
  returned: number;
  calls: number;
  puts: number;
  unusualCount: number;
  avgScore: number;
  relaxedFilters: boolean;
  weights: Weights;
  sources: SourceStatus[];
  warnings: string[];
  errors: string[];
  periodLabel: string;
}

export interface ScanResponse {
  meta: ScanMeta;
  contracts: ContractRow[];
  tickers: DirectionSnapshot[];
}
