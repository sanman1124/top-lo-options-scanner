import { RISK_FREE_RATE } from '../shared/toplo-config';
import type { ContractType } from '../shared/types';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function round(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function median(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 0 ? (clean[mid - 1] + clean[mid]) / 2 : clean[mid];
}

export function mean(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return null;
  return clean.reduce((a, b) => a + b, 0) / clean.length;
}

/** Abramowitz and Stegun approximation of erf, accurate to about 1.5e-7. */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}

export function normCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

export function yearsFromDte(dte: number): number {
  return Math.max(dte, 0.5) / 365;
}

function intrinsic(type: ContractType, spot: number, strike: number): number {
  return type === 'call' ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);
}

/** Black-Scholes price for a European option (dividend yield assumed 0). */
export function bsPrice(
  type: ContractType,
  spot: number,
  strike: number,
  years: number,
  sigma: number,
  rate = RISK_FREE_RATE,
): number {
  if (!(spot > 0) || !(strike > 0) || !(sigma > 0)) return 0;
  if (years <= 0) return intrinsic(type, spot, strike);
  const sqrtT = Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * years) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const disc = Math.exp(-rate * years);
  if (type === 'call') {
    return Math.max(spot * normCdf(d1) - strike * disc * normCdf(d2), 0);
  }
  return Math.max(strike * disc * normCdf(-d2) - spot * normCdf(-d1), 0);
}

export interface Greeks {
  delta: number;
  gamma: number;
  theta: number; // per share, per calendar day
  vega: number; // per 1.00 change in implied volatility
}

export function bsGreeks(
  type: ContractType,
  spot: number,
  strike: number,
  years: number,
  sigma: number,
  rate = RISK_FREE_RATE,
): Greeks {
  if (!(spot > 0) || !(strike > 0) || !(sigma > 0) || years <= 0) {
    return { delta: 0, gamma: 0, theta: 0, vega: 0 };
  }
  const sqrtT = Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * years) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const pdf = normPdf(d1);
  const disc = Math.exp(-rate * years);
  const delta = type === 'call' ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = pdf / (spot * sigma * sqrtT);
  const vega = spot * pdf * sqrtT;
  const annualTheta =
    type === 'call'
      ? (-spot * pdf * sigma) / (2 * sqrtT) - rate * strike * disc * normCdf(d2)
      : (-spot * pdf * sigma) / (2 * sqrtT) + rate * strike * disc * normCdf(-d2);
  return { delta, gamma, theta: annualTheta / 365, vega };
}

/** Implied volatility solved by bisection from the option mid. */
export function impliedVol(
  type: ContractType,
  price: number,
  spot: number,
  strike: number,
  years: number,
  rate = RISK_FREE_RATE,
): number {
  if (!(price > 0) || !(spot > 0) || !(strike > 0) || years <= 0) return NaN;
  let lo = 0.01;
  let hi = 5;
  if (bsPrice(type, spot, strike, years, hi, rate) < price) return NaN;
  for (let i = 0; i < 70; i += 1) {
    const mid = (lo + hi) / 2;
    const value = bsPrice(type, spot, strike, years, mid, rate);
    if (value < price) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Probability that S_T is below a level under the lognormal risk-neutral measure. */
export function probBelow(level: number, spot: number, years: number, sigma: number, rate = RISK_FREE_RATE): number {
  if (!(level > 0)) return 0;
  const s = sigma * Math.sqrt(years);
  if (!(s > 0)) return level > spot ? 0 : 1;
  const m = Math.log(spot) + (rate - 0.5 * sigma * sigma) * years;
  return normCdf((Math.log(level) - m) / s);
}

export function lognormalQuantile(
  p: number,
  spot: number,
  years: number,
  sigma: number,
  rate = RISK_FREE_RATE,
): number {
  // Inverse normal CDF via Acklam's rational approximation.
  const z = invNorm(p);
  const s = sigma * Math.sqrt(years);
  const m = Math.log(spot) + (rate - 0.5 * sigma * sigma) * years;
  return Math.exp(m + z * s);
}

/** Inverse standard normal CDF (Acklam). Accurate to about 1e-9. */
export function invNorm(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let q: number;
  let r: number;
  if (p < pLow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= pHigh) {
    q = p - 0.5;
    r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}
