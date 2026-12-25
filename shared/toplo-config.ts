/**
 * TOP-LO — single source of truth for the ranking model.
 *
 * Edit DEFAULT_WEIGHTS to change the default ranking. Weights are normalised
 * automatically, so they do not have to add up to exactly 1.
 * The Method drawer in the UI reads this file through /api/scan, and the
 * server uses the same definitions when it scores contracts.
 */

export type FactorKey =
  | 'theta'
  | 'outcomes'
  | 'unusual'
  | 'earnings'
  | 'sentiment'
  | 'fundamentals';

export type Weights = Record<FactorKey, number>;

export interface FactorDefinition {
  key: FactorKey;
  label: string;
  short: string;
  color: string;
  weight: number;
  description: string;
  formula: string;
}

/** Default weights (normalised: they sum to 1.00). */
export const DEFAULT_WEIGHTS: Weights = {
  theta: 0.18,
  outcomes: 0.2,
  unusual: 0.22,
  earnings: 0.1,
  sentiment: 0.15,
  fundamentals: 0.15,
};

export const FACTORS: FactorDefinition[] = [
  {
    key: 'theta',
    label: 'Theta decay',
    short: 'Theta',
    color: '#8fb8ff',
    weight: DEFAULT_WEIGHTS.theta,
    description:
      'How fast the contract loses value to time, relative to the premium paid. Slower decay scores higher.',
    formula:
      '100 × (1 − min(1, (|theta| ÷ mid) ÷ 0.08)). 0.5% of premium lost per day ≈ 94; 4% ≈ 50; 8%+ = 0.',
  },
  {
    key: 'outcomes',
    label: 'Outcomes & probability',
    short: 'Outcomes',
    color: '#b8a1ff',
    weight: DEFAULT_WEIGHTS.outcomes,
    description:
      'Model odds at expiry: probability of profit, chance of a 2× payoff and chance of losing the full premium.',
    formula:
      '100 × (0.65 × probability of profit + 0.25 × min(1, P(2×) ÷ 0.30) + 0.10 × (1 − P(total loss))). Lognormal model, risk-neutral drift.',
  },
  {
    key: 'unusual',
    label: 'Unusual activity',
    short: 'Unusual',
    color: '#c9f25c',
    weight: DEFAULT_WEIGHTS.unusual,
    description:
      'A free-data proxy for unusual options activity: volume versus open interest, premium spent and total volume. True sweep detection needs a paid trade tape.',
    formula:
      '100 × (0.45 × volume/open-interest score + 0.35 × premium score + 0.20 × volume score). Vol/OI score = 1 − e^(−ratio ÷ 0.8); premium score is log-scaled from $10k to $5M.',
  },
  {
    key: 'earnings',
    label: 'Earnings proximity',
    short: 'Earnings',
    color: '#ffc057',
    weight: DEFAULT_WEIGHTS.earnings,
    description:
      'Scores whether a known earnings date falls inside the contract’s life and how close it is. Unknown dates get a neutral 50.',
    formula:
      'Known date inside expiry: 96 (≤7 days), 86 (≤14), 68 (≤30), 52 (further out). 30 when earnings fall after expiry; 50 when unknown.',
  },
  {
    key: 'sentiment',
    label: 'News & direction',
    short: 'Sentiment',
    color: '#63d7c3',
    weight: DEFAULT_WEIGHTS.sentiment,
    description:
      'How well the contract’s call or put bias lines up with the ticker’s estimated direction (news tone, momentum, options flow, IV skew and EBITDA).',
    formula:
      '50 + ((direction score − 50) × contract bias), where contract bias is +1 for a call and −1 for a put. Direction score runs 0–100.',
  },
  {
    key: 'fundamentals',
    label: 'EBITDA quality',
    short: 'EBITDA',
    color: '#ff9a6e',
    weight: DEFAULT_WEIGHTS.fundamentals,
    description:
      'EBITDA margin and EBITDA trend, aligned with the contract’s bias. Strong EBITDA helps calls and weak EBITDA helps puts. Neutral 50 when data is unavailable.',
    formula:
      '50 + clamp(margin × 100 × 0.9, −35, +35) + clamp(trend × 100 × 0.5, −25, +25). For a put, the result is mirrored around 50.',
  },
];

export const FACTOR_MAP: Record<FactorKey, FactorDefinition> = Object.fromEntries(
  FACTORS.map((factor) => [factor.key, factor]),
) as Record<FactorKey, FactorDefinition>;

export const FACTOR_KEYS: FactorKey[] = FACTORS.map((factor) => factor.key);

/** Weights used by the underlying direction model. They are points on a 0–100 score, base 50. */
export const DIRECTION_CONTRIBUTIONS = {
  news: 18,
  momentum: 12,
  flow: 12,
  skew: 8,
  fundamentals: 6,
} as const;

export const DIRECTION_BASE = 50;

/** Annual risk-free rate used for Black-Scholes and the risk-neutral drift. */
export const RISK_FREE_RATE = 0.04;

/** How many days ahead to model the direction "expected move". */
export const EXPECTED_MOVE_DAYS = 7;

export const DISCLAIMER =
  'Top-Lo is a research and screening tool, not financial, investment or tax advice. It does not predict prices. Options are risky and you can lose the full premium. Scores come from historical and delayed data that may be wrong or incomplete. Do your own research and talk to a licensed adviser before trading.';

export const SAMPLE_DISCLAIMER =
  'SAMPLE MODE: prices, volumes, headlines, earnings dates and fundamentals are synthetic and generated for demonstration. They are not quotes for any real security.';

export const DELAY_NOTE =
  'Alpaca’s free Basic feed is indicative: option quotes are modified and option trades are delayed about 15 minutes. Stock quotes are IEX-only, not the consolidated tape. Open interest is reported once per day.';

/** Clamp raw weight overrides, fill missing keys from defaults and normalise to 1. */
export function normalizeWeights(input?: Partial<Weights> | null): Weights {
  const raw = {} as Weights;
  let sum = 0;
  for (const key of FACTOR_KEYS) {
    const fallback = DEFAULT_WEIGHTS[key];
    const candidate = input ? input[key] : undefined;
    const value =
      typeof candidate === 'number' && Number.isFinite(candidate)
        ? Math.min(Math.max(candidate, 0), 5)
        : fallback;
    raw[key] = value;
    sum += value;
  }
  if (sum <= 0) return { ...DEFAULT_WEIGHTS };
  const out = {} as Weights;
  for (const key of FACTOR_KEYS) out[key] = raw[key] / sum;
  return out;
}

/** Human-friendly factor names used in the mini legend. */
export const FACTOR_SHORT_LABELS: Record<FactorKey, string> = {
  theta: 'Theta',
  outcomes: 'Outcomes',
  unusual: 'Unusual',
  earnings: 'Earnings',
  sentiment: 'Sentiment',
  fundamentals: 'EBITDA',
};
