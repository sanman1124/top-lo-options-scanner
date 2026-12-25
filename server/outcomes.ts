import { RISK_FREE_RATE } from '../shared/toplo-config';
import type { ContractType, OutcomeBin, Outcomes } from '../shared/types';
import {
  bsGreeks,
  bsPrice,
  clamp,
  impliedVol,
  lognormalQuantile,
  probBelow,
  round,
  yearsFromDte,
} from './math';

export interface OutcomeInput {
  type: ContractType;
  spot: number;
  strike: number;
  dte: number;
  mid: number;
  ask: number;
  iv: number;
  rawTheta?: number | null;
  rate?: number;
}

function payoffAt(type: ContractType, spot: number, strike: number): number {
  return type === 'call' ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);
}

/**
 * Possible outcomes at expiry from a lognormal model (risk-neutral drift).
 * No Monte Carlo noise: every probability is a closed-form lognormal value.
 */
export function computeOutcomes(input: OutcomeInput): Outcomes {
  const { type, spot, strike, dte, mid, ask } = input;
  const rate = input.rate ?? RISK_FREE_RATE;
  const years = yearsFromDte(dte);
  let iv = input.iv;
  if (!(iv > 0.01) || !Number.isFinite(iv)) {
    const solved = impliedVol(type, mid, spot, strike, years, rate);
    iv = Number.isFinite(solved) ? solved : 0.5;
  }
  iv = clamp(iv, 0.01, 5);

  const greeks = bsGreeks(type, spot, strike, years, iv, rate);
  const theta = input.rawTheta != null && Number.isFinite(input.rawTheta) && input.rawTheta !== 0
    ? input.rawTheta
    : greeks.theta;
  const thetaDaily = -Math.abs(theta);
  const thetaPctDaily = mid > 0 ? Math.abs(theta) / mid : 0;

  // Breakevens for a long option bought at the mid (used for the probability score).
  const breakeven = type === 'call' ? strike + mid : Math.max(strike - mid, 0);
  const pop = type === 'call'
    ? clamp(1 - probBelow(breakeven, spot, years, iv, rate), 0, 1)
    : clamp(probBelow(breakeven, spot, years, iv, rate), 0, 1);

  // Price at which the payoff equals 2x the premium (a double).
  const doubleLevel = type === 'call' ? strike + 2 * mid : strike - 2 * mid;
  const pDouble = type === 'call'
    ? clamp(1 - probBelow(doubleLevel, spot, years, iv, rate), 0, 1)
    : doubleLevel > 0
      ? clamp(probBelow(doubleLevel, spot, years, iv, rate), 0, 1)
      : 1;

  // Chance the option expires worthless.
  const belowStrike = probBelow(strike, spot, years, iv, rate);
  const pZero = type === 'call' ? clamp(belowStrike, 0, 1) : clamp(1 - belowStrike, 0, 1);

  // Expected terminal payoff = Black-Scholes value compounded at the risk-free rate.
  const fairValue = bsPrice(type, spot, strike, years, iv, rate);
  const expectedPayoff = fairValue * Math.exp(rate * years);
  const expectedValue = expectedPayoff - ask;
  const expectedValuePct = ask > 0 ? expectedValue / ask : 0;

  // 7-day hold: spot and IV flat. If expiry is sooner, value is intrinsic at expiry.
  const horizonDays = Math.min(7, Math.max(dte, 0));
  const afterYears = Math.max(years - horizonDays / 365, 0);
  const valueAfter7d = horizonDays >= dte || afterYears <= 0
    ? payoffAt(type, spot, strike)
    : bsPrice(type, spot, strike, afterYears, iv, rate);
  const theta7dLossPct = mid > 0 ? (mid - valueAfter7d) / mid : 0;

  // Histogram of P&L per share at expiry for the SVG chart. Bins cover ±2.2 sigma.
  const s = iv * Math.sqrt(years);
  const m = Math.log(spot) + (rate - 0.5 * iv * iv) * years;
  const lo = Math.exp(m - 2.2 * s);
  const hi = Math.exp(m + 2.2 * s);
  const bins = 27;
  const histogram: OutcomeBin[] = [];
  let prevCdf = 0;
  for (let i = 0; i < bins; i += 1) {
    const upper = i === bins - 1 ? hi : lo + ((hi - lo) * (i + 1)) / bins;
    const upperCdf = probBelow(upper, spot, years, iv, rate);
    const mass = Math.max(upperCdf - prevCdf, 0);
    prevCdf = upperCdf;
    const price = lo + ((hi - lo) * (i + 0.5)) / bins;
    histogram.push({
      price: round(price, 2),
      pnl: round(payoffAt(type, price, strike) - ask, 2),
      prob: round(mass, 5),
    });
  }

  return {
    model: 'Lognormal terminal distribution, risk-neutral drift (4%), IV held constant, no dividends or fees.',
    pop: round(pop, 4),
    pDouble: round(pDouble, 4),
    pZero: round(pZero, 4),
    breakeven: round(breakeven, 2),
    expectedValue: round(expectedValue, 2),
    expectedValuePct: round(expectedValuePct, 4),
    p10: round(lognormalQuantile(0.1, spot, years, iv, rate), 2),
    p50: round(lognormalQuantile(0.5, spot, years, iv, rate), 2),
    p90: round(lognormalQuantile(0.9, spot, years, iv, rate), 2),
    histogram,
    thetaDaily: round(thetaDaily, 4),
    thetaPctDaily: round(thetaPctDaily, 5),
    valueAfter7d: round(valueAfter7d, 2),
    theta7dLossPct: round(theta7dLossPct, 4),
    horizonDays: round(horizonDays, 2),
    maxLossPerContract: round(ask * 100, 2),
    daysToExpiry: dte,
  };
}
