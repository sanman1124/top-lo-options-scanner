import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_WEIGHTS, FACTORS, normalizeWeights } from '../shared/toplo-config';
import { bsGreeks, bsPrice, impliedVol, normCdf } from './math';
import { analyzeTone } from './news';
import { computeOutcomes } from './outcomes';
import { buildSampleDataset } from './sample';
import { buildDirectionSnapshot, buildFlowAggregates, emptyFundamentals, rankDataset } from './scoring';
import { extractEbitdaFromFacts } from './providers/sec';
import { pickExpirations, type ContractMeta } from './providers/alpaca';

test('Top-Lo default weights sum to 1 and normalisation works', () => {
  const sum = Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-12);
  const normalised = normalizeWeights({ theta: 2, outcomes: 1, unusual: 1, earnings: 0, sentiment: 0, fundamentals: 0 });
  assert.ok(Math.abs(normalised.theta - 0.5) < 1e-12);
  assert.ok(Math.abs(Object.values(normalised).reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.equal(FACTORS.length, 6);
});

test('Black-Scholes put-call parity and implied volatility round-trip', () => {
  const spot = 100;
  const strike = 105;
  const years = 0.25;
  const sigma = 0.35;
  const r = 0.04;
  const call = bsPrice('call', spot, strike, years, sigma, r);
  const put = bsPrice('put', spot, strike, years, sigma, r);
  const parity = call - put - (spot - strike * Math.exp(-r * years));
  assert.ok(Math.abs(parity) < 1e-10);
  const solved = impliedVol('call', call, spot, strike, years, r);
  assert.ok(Math.abs(solved - sigma) < 1e-4);
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(bsGreeks('call', spot, strike, years, sigma, r).delta > 0);
});

test('outcome probabilities are bounded and put/call behaviours differ', () => {
  const call = computeOutcomes({ type: 'call', spot: 100, strike: 100, dte: 30, mid: 5, ask: 5.1, iv: 0.4 });
  const put = computeOutcomes({ type: 'put', spot: 100, strike: 100, dte: 30, mid: 5, ask: 5.1, iv: 0.4 });
  for (const key of ['pop', 'pDouble', 'pZero'] as const) {
    assert.ok(call[key] >= 0 && call[key] <= 1);
    assert.ok(put[key] >= 0 && put[key] <= 1);
  }
  assert.ok(call.breakeven > 100);
  assert.ok(put.breakeven < 100);
  assert.ok(call.thetaDaily < 0);
  assert.equal(call.histogram.length, 27);
  assert.ok(call.expectedValue < 0, 'buying at ask with fair IV has negative expected value after costs');
});

test('news lexicon labels clearly positive and negative headlines', () => {
  assert.equal(analyzeTone('Company beats estimates as margins expand').label, 'positive');
  assert.equal(analyzeTone('Analysts downgrade company on margin concerns').label, 'negative');
});

test('direction model rewards a bearish put and neutral input stays near 50', () => {
  const base = buildDirectionSnapshot({
    ticker: 'TEST', company: 'Test Co', sector: 'Test', price: 100, changePct: -4, momentum5dPct: -9,
    news: [{ headline: 'Test misses estimates and warns of weak demand', source: 'x', url: null, publishedAt: new Date().toISOString(), tone: 'negative', toneScore: -0.6 }],
    newsAvailable: true, fundamentals: { ebitda: 1e9, ebitdaMargin: 0.3, ebitdaTrend: 0.1, revenue: 3e9, source: 'test', available: true, note: 'test' },
    earningsDate: null, earningsDays: null,
    flow: { callVolume: 100, putVolume: 900, callPremium: 10000, putPremium: 190000, callOpenInterest: 1000, putOpenInterest: 2000, count: 10 },
    atmIv: 0.4, skew: 0.06, rawCount: 10,
  });
  assert.ok(base.directionScore < 45);
  assert.ok(['Bearish', 'Lean bearish'].includes(base.bias));
  const neutral = buildDirectionSnapshot({
    ticker: 'FLAT', company: 'Flat Co', sector: 'Test', price: 100, changePct: 0, momentum5dPct: 0,
    news: [], newsAvailable: false, fundamentals: emptyFundamentals(), earningsDate: null, earningsDays: null,
    flow: buildFlowAggregates([]), atmIv: null, skew: null, rawCount: 0,
  });
  assert.equal(neutral.directionScore, 50);
  assert.equal(neutral.bias, 'Neutral');
});

test('sample dataset ranks 100 contracts and score equals the sum of weighted points', () => {
  const dataset = buildSampleDataset();
  const result = rankDataset(dataset, DEFAULT_WEIGHTS);
  assert.equal(result.rows.length, 100);
  assert.equal(result.tickers.length, dataset.universeSize);
  assert.ok(result.stats.strictEligible >= 100, `expected at least 100 strict candidates, got ${result.stats.strictEligible}`);
  for (let i = 0; i < result.rows.length; i += 1) {
    const row = result.rows[i];
    assert.equal(row.rank, i + 1);
    assert.ok(row.score >= 0 && row.score <= 100);
    assert.ok(Math.abs(row.components.reduce((sum, c) => sum + c.points, 0) - row.score) < 0.06);
    assert.equal(row.components.length, 6);
  }
  for (let i = 1; i < result.rows.length; i += 1) assert.ok(result.rows[i - 1].score >= result.rows[i].score);
});

test('changing weights changes the ranking', () => {
  const dataset = buildSampleDataset();
  const base = rankDataset(dataset, DEFAULT_WEIGHTS);
  const unusualOnly = rankDataset(dataset, { theta: 0, outcomes: 0, unusual: 5, earnings: 0, sentiment: 0, fundamentals: 0 });
  assert.equal(unusualOnly.rows.length, 100);
  assert.notDeepEqual(base.rows.slice(0, 10).map((r) => r.id), unusualOnly.rows.slice(0, 10).map((r) => r.id));
  const top = unusualOnly.rows[0];
  const unusual = top.components.find((c) => c.key === 'unusual');
  assert.ok(unusual && Math.abs(unusual.points - top.score) < 0.06);
});

test('SEC EBITDA parser handles TTM quarterly facts and annual fallback', () => {
  const quarter = (end: string, val: number, start: string) => ({ start, end, val, filed: end, form: '10-Q', fp: 'Q1' });
  const quarters = [
    ['2025-03-31', '2025-01-01'], ['2025-06-30', '2025-04-01'], ['2025-09-30', '2025-07-01'], ['2025-12-31', '2025-10-01'],
    ['2024-03-31', '2024-01-01'], ['2024-06-30', '2024-04-01'], ['2024-09-30', '2024-07-01'], ['2024-12-31', '2024-10-01'],
  ];
  const facts = { facts: { 'us-gaap': {
    OperatingIncomeLoss: { units: { USD: quarters.map(([end, start], i) => quarter(end, 100 + i * 10, start)) } },
    DepreciationDepletionAndAmortization: { units: { USD: quarters.map(([end, start]) => quarter(end, 20, start)) } },
    Revenues: { units: { USD: quarters.map(([end, start]) => quarter(end, 400, start)) } },
  } } };
  const ttm = extractEbitdaFromFacts(facts);
  assert.ok(ttm?.available);
  assert.equal(ttm?.source, 'SEC EDGAR XBRL (TTM)');
  assert.equal(ttm?.ebitda, 4 * 20 + 100 + 110 + 120 + 130);
  assert.equal(ttm?.ebitdaMargin, 0.3375);
  // In this fixture the newer four quarters have lower operating income, so the trend must be negative.
  assert.ok(ttm?.ebitdaTrend != null && ttm.ebitdaTrend < 0);
  assert.ok(Math.abs(ttm.ebitdaTrend - (540 - 700) / 700) < 1e-3);

  const annualFacts = { facts: { 'us-gaap': {
    OperatingIncomeLoss: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', val: 100, filed: '2025-02-01' }, { start: '2023-01-01', end: '2023-12-31', val: 80, filed: '2024-02-01' }] } },
    DepreciationDepletionAndAmortization: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', val: 10, filed: '2025-02-01' }, { start: '2023-01-01', end: '2023-12-31', val: 8, filed: '2024-02-01' }] } },
    Revenues: { units: { USD: [{ start: '2024-01-01', end: '2024-12-31', val: 550, filed: '2025-02-01' }, { start: '2023-01-01', end: '2023-12-31', val: 440, filed: '2024-02-01' }] } },
  } } };
  const annual = extractEbitdaFromFacts(annualFacts);
  assert.ok(annual?.available);
  assert.equal(annual?.source, 'SEC EDGAR XBRL (latest FY)');
  assert.equal(annual?.ebitda, 110);
  assert.ok(Math.abs((annual?.ebitdaTrend ?? 0) - (22 / 88)) < 1e-3);
});

test('expiration picker chooses nearest, ~21d and ~42d dates', () => {
  const today = '2026-12-25';
  const meta: ContractMeta[] = ['2026-12-28', '2027-01-15', '2027-02-05', '2027-02-19'].flatMap((expiry) => [
    { symbol: `X${expiry}C`, expiry, type: 'call' as const, strike: 100, openInterest: 100, openInterestDate: '2026-12-24' },
    { symbol: `X${expiry}P`, expiry, type: 'put' as const, strike: 100, openInterest: 100, openInterestDate: '2026-12-24' },
  ]);
  assert.deepEqual(pickExpirations(meta, today), ['2026-12-28', '2027-01-15', '2027-02-05']);
});
