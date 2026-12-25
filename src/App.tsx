import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_WEIGHTS,
  DISCLAIMER,
  FACTORS,
  FACTOR_KEYS,
  FACTOR_MAP,
  SAMPLE_DISCLAIMER,
  type Weights,
} from '../shared/toplo-config';
import type { ContractRow, DirectionSnapshot, ScanMeta, ScanResponse, SourceStatus } from '../shared/types';
import { fetchScan } from './api';
import { ageLabel, cx, fmtDateLong, fmtInt, fmtTimeET, fmtTimeOnlyET, marketSession } from './format';
import { DirectionCard } from './components/DirectionCard';
import {
  ContractDrawer, TickerDrawer,
} from './components/DetailParts';
import {
  IconActivity, IconAlert, IconArrowDownRight, IconBook, IconChevronDown, IconClock, IconInfo, IconRefresh, IconShield, IconSliders,
} from './components/Icons';
import { MethodDrawer } from './components/MethodDrawer';
import { ScannerTable, type ScannerFilters } from './components/ScannerTable';

type Panel =
  | { type: 'contract'; id: string }
  | { type: 'ticker'; ticker: string }
  | { type: 'method' }
  | null;

const INITIAL_FILTERS: ScannerFilters = {
  side: 'all',
  ticker: 'all',
  unusualOnly: false,
  query: '',
  sort: 'score',
  page: 1,
  pageSize: 25,
};

const LOADING_MESSAGES = [
  'Pulling option chains from the free feed…',
  'Reading volume, open interest and theta…',
  'Scoring outcomes at expiry…',
  'Checking headlines, earnings and EBITDA…',
  'Ranking the top 100 with Top-Lo…',
];

const SESSION_LABELS: Record<SourceStatus['status'], string> = {
  active: 'active',
  not_configured: 'not set',
  error: 'error',
  simulated: 'simulated',
};

export default function App() {
  const [data, setData] = useState<ScanResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedWeights, setAppliedWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });
  const [panel, setPanel] = useState<Panel>(null);
  const [showAllDirections, setShowAllDirections] = useState(false);
  const [filters, setFilters] = useState<ScannerFilters>(INITIAL_FILTERS);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loadingIndex, setLoadingIndex] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const dataRef = useRef<ScanResponse | null>(null);
  const weightsRef = useRef<Weights>({ ...DEFAULT_WEIGHTS });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  }, []);

  const load = useCallback(async (options: { weights?: Weights; refresh?: boolean; initial?: boolean } = {}) => {
    const weights = options.weights ?? weightsRef.current;
    if (options.initial) setLoading(true);
    else setRefreshing(true);
    try {
      const result = await fetchScan({ weights, refresh: options.refresh });
      dataRef.current = result;
      weightsRef.current = result.meta.weights;
      setData(result);
      setAppliedWeights(result.meta.weights);
      setError(null);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not load the scan.';
      if (!dataRef.current) setError(message);
      else showToast(`Refresh failed: ${message}`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

  const closePanel = useCallback(() => setPanel(null), []);

  const applyWeights = useCallback(async (weights: Weights, closeMethod: boolean) => {
    setApplying(true);
    try {
      const result = await fetchScan({ weights });
      dataRef.current = result;
      weightsRef.current = result.meta.weights;
      setData(result);
      setAppliedWeights(result.meta.weights);
      setError(null);
      if (closeMethod) setPanel(null);
      showToast('New weights applied — the top 100 has been re-ranked.');
    } catch (caught) {
      showToast(`Could not re-rank: ${caught instanceof Error ? caught.message : 'request failed'}`);
    } finally {
      setApplying(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load({ initial: true, weights: DEFAULT_WEIGHTS });
  }, [load]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!loading) return undefined;
    const id = setInterval(() => setLoadingIndex((index) => (index + 1) % LOADING_MESSAGES.length), 2800);
    return () => clearInterval(id);
  }, [loading]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && !applying) void load({});
    }, 120000);
    return () => clearInterval(id);
  }, [load, applying]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const meta: ScanMeta | null = data?.meta ?? null;
  const contracts = data?.contracts ?? [];
  const directions = data?.tickers ?? [];
  const sampleMode = meta?.mode === 'sample';
  const customWeights = useMemo(
    () => FACTOR_KEYS.some((key) => Math.abs(appliedWeights[key] - DEFAULT_WEIGHTS[key]) > 0.004),
    [appliedWeights],
  );

  const updateFilters = useCallback((patch: Partial<ScannerFilters>) => {
    setFilters((previous) => ({ ...previous, ...patch, page: patch.page ?? 1 }));
  }, []);

  const openTicker = useCallback((ticker: string) => setPanel({ type: 'ticker', ticker }), []);
  const openContract = useCallback((id: string) => setPanel({ type: 'contract', id }), []);

  const handleRefresh = () => {
    if (loading || refreshing) return;
    void load({ refresh: true });
  };

  const shownDirections = showAllDirections ? directions : directions.slice(0, 8);
  const activeTicker: DirectionSnapshot | undefined = panel?.type === 'ticker'
    ? directions.find((item) => item.ticker === panel.ticker)
    : undefined;
  const activeContract: ContractRow | undefined = panel?.type === 'contract'
    ? contracts.find((item) => item.id === panel.id)
    : undefined;
  const activeDirection = activeContract ? directions.find((item) => item.ticker === activeContract.ticker) : undefined;
  const tickerTopRows = activeTicker ? contracts.filter((row) => row.ticker === activeTicker.ticker).slice(0, 4) : [];

  return (
    <div className="app">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#top" aria-label="Top-Lo home">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="22" height="22"><path d="M7 23V16M13 23V9M19 23V13M25 23V6" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" /></svg>
            </span>
            <span className="brand-text"><span className="brand-name">top-lo</span><span className="brand-sub">options scanner</span></span>
          </a>
          <nav className="header-actions" aria-label="Main actions">
            {meta && (
              <span className={cx('mode-pill', meta.mode)} title={sampleMode ? 'Synthetic sample data' : 'Free, delayed data feed'}>
                <i /> {sampleMode ? 'Sample data' : 'Delayed feed'}
              </span>
            )}
            <button type="button" className="btn btn-ghost btn-sm header-method" onClick={() => setPanel({ type: 'method' })}>
              <IconBook size={15} /> <span>Method</span>
            </button>
            <button type="button" className="icon-btn header-refresh" onClick={handleRefresh} disabled={loading || refreshing} aria-label="Refresh scan" title={meta ? `Last scan fetched ${fmtTimeOnlyET(new Date(meta.fetchedAt))} ET` : 'Refresh scan'}>
              <IconRefresh size={17} className={refreshing ? 'spin' : ''} />
            </button>
            <button type="button" className="btn btn-primary btn-sm header-tune" onClick={() => setPanel({ type: 'method' })}>
              <IconSliders size={15} /> <span className="tune-long">Tune weights</span><span className="tune-short">Tune</span>
            </button>
          </nav>
        </div>
      </header>

      {loading && !data && (
        <div className="loading-screen">
          <div className="loading-panel">
            <div className="loading-bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
            <span className="eyebrow">Building your scan</span>
            <h1>Ranking the option market<br /><em>one contract at a time.</em></h1>
            <p className="loading-step">{LOADING_MESSAGES[loadingIndex]}</p>
            <p className="loading-note">The first live scan can take 20–60 seconds while free-tier data downloads. With no keys, sample mode is instant.</p>
          </div>
        </div>
      )}

      {!loading && !data && (
        <div className="loading-screen">
          <div className="loading-panel error-panel">
            <span className="eyebrow">Scan unavailable</span>
            <h1>We could not load the scan.</h1>
            <p className="loading-step">{error || 'The server did not return any data.'}</p>
            <button type="button" className="btn btn-primary" onClick={() => void load({ initial: true })}><IconRefresh size={16} /> Try again</button>
          </div>
        </div>
      )}

      {data && meta && (
        <main id="top" className="page">
          <MetaBanner meta={meta} nowMs={nowMs} />

          <section className="hero" aria-labelledby="hero-title">
            <div className="hero-copy">
              <div className="hero-eyebrow"><span className="pulse-dot" /> Top-Lo options scanner <span className="eyebrow-sep" /> Free-data edition</div>
              <h1 id="hero-title">Find the contracts the market is <em>leaning into.</em></h1>
              <p className="hero-lede">
                One transparent score ranks 100 US option contracts on time decay, modelled outcomes, unusual activity,
                earnings, sentiment and EBITDA. Open any row to see exactly why it ranks.
              </p>
              <div className="hero-cta">
                <a className="btn btn-primary" href="#scanner">Explore the top 100 <IconArrowDownRight size={16} /></a>
                <button type="button" className="btn btn-ghost" onClick={() => setPanel({ type: 'method' })}><IconBook size={16} /> Read the method</button>
              </div>
              <p className="hero-note"><IconInfo size={14} /> Research tool, not financial advice. Free market data is delayed or simulated — the banner above always says which.</p>
            </div>

            <aside className="hero-card" aria-label="Scan snapshot">
              <div className="hc-head">
                <span className="eyebrow">This scan</span>
                <span className="hc-state"><i className={sampleMode ? 'sample' : 'live'} /> {meta.periodLabel}</span>
              </div>
              <div className="hc-main">
                <div><strong>{meta.returned}</strong><span>contracts ranked</span></div>
                <div><strong>{meta.avgScore.toFixed(1)}</strong><span>average Top-Lo score</span></div>
              </div>
              <div className="hc-grid">
                <div><span>Universe</span><strong>{meta.universeSize} tickers</strong></div>
                <div><span>Eligible contracts</span><strong>{fmtInt(meta.eligibleContracts)}</strong></div>
                <div><span>Unusual flags</span><strong>{meta.unusualCount}</strong></div>
                <div><span>Calls / puts</span><strong>{meta.calls} / {meta.puts}</strong></div>
              </div>
              <div className="hc-weights">
                <div className="hc-weights-head"><span>Top-Lo mix</span><span>{customWeights ? 'Custom weights' : 'Default weights'}</span></div>
                <div className="hc-weight-bar" aria-hidden="true">
                  {FACTOR_KEYS.map((key) => <i key={key} style={{ width: `${meta.weights[key] * 100}%`, background: FACTOR_MAP[key].color }} />)}
                </div>
                <div className="hc-weight-legend">
                  {FACTORS.map((factor) => <span key={factor.key}><i style={{ background: factor.color }} />{factor.short} {(meta.weights[factor.key] * 100).toFixed(0)}%</span>)}
                </div>
              </div>
            </aside>
          </section>

          <section className="section direction-section" aria-labelledby="direction-title">
            <div className="section-head">
              <div>
                <span className="eyebrow">01 — Market direction</span>
                <h2 id="direction-title">Where the money says it may go.</h2>
                <p>A sentiment-and-flow tilt for each stock, with every factor that moved it. Click a card for the full ledger.</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAllDirections((value) => !value)}>
                {showAllDirections ? 'Show top 8' : `Show all ${directions.length}`} <IconChevronDown size={15} className={cx('chev', showAllDirections && 'flip')} />
              </button>
            </div>
            <div className="direction-grid">
              {shownDirections.map((direction) => <DirectionCard key={direction.ticker} direction={direction} onOpen={openTicker} />)}
            </div>
            <p className="section-foot">
              Sorted by conviction (distance from neutral plus data coverage). The direction score is an estimate built from news tone, momentum, options flow, IV skew and EBITDA.
              Expected move is ATM implied volatility over 7 days, <strong>not</strong> a price target.
            </p>
          </section>

          <section id="scanner" className="section scanner-section" aria-labelledby="scanner-title">
            <div className="section-head">
              <div>
                <span className="eyebrow">02 — Contract ranking</span>
                <h2 id="scanner-title">The top 100, scored.</h2>
                <p>
                  Ranked from {fmtInt(meta.scannedContracts)} scanned contracts across {meta.tickersCovered} tickers. Liquidity filters keep the list to contracts with a real two-sided market.
                </p>
              </div>
              {customWeights && (
                <span className="custom-chip">
                  Custom weights active
                  <button type="button" onClick={() => void applyWeights({ ...DEFAULT_WEIGHTS }, false)} disabled={applying}>Reset</button>
                </span>
              )}
            </div>

            <ScannerTable
              rows={contracts}
              tickers={directions}
              meta={meta}
              filters={filters}
              onFilters={updateFilters}
              onOpenContract={openContract}
            />

            <div className="scanner-notes">
              <div className="note-card">
                <IconActivity size={16} />
                <div>
                  <strong>How to read the list</strong>
                  <p>Every contract is a long call or long put. “Unusual” means volume is at least equal to open interest or premium spent is at least $1M. The letters in the score cell are the weighted points from each factor: T theta, O outcomes, U unusual, E earnings, S sentiment, F EBITDA.</p>
                </div>
              </div>
              {!sampleMode && meta.warnings.length > 0 && (
                <div className="note-card note-warn">
                  <IconAlert size={16} />
                  <div>
                    <strong>Scan notes</strong>
                    <ul>{meta.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
                  </div>
                </div>
              )}
              {sampleMode && meta.errors.length > 0 && (
                <div className="note-card note-warn">
                  <IconAlert size={16} />
                  <div>
                    <strong>Live feed failed — sample data is shown</strong>
                    <p>{meta.errors[0]} Check your keys, plan access and network, then use Refresh. Until then every number on this page is synthetic.</p>
                  </div>
                </div>
              )}
              {sampleMode && (
                <div className="note-card note-sample">
                  <IconAlert size={16} />
                  <div>
                    <strong>This is a demo market</strong>
                    <p>{SAMPLE_DISCLAIMER} Add your free keys to <code>.env</code> and restart to switch to real, delayed option chains.</p>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="method-teaser">
            <div>
              <span className="eyebrow">The Top-Lo promise</span>
              <h2>No black box. <em>Just weights you can change.</em></h2>
              <p>
                Six factor scores, six weights, one number. Tune the mix and watch the ranking change. Read the exact formulas, data sources and limits in the method panel.
              </p>
            </div>
            <div className="method-teaser-actions">
              <button type="button" className="btn btn-primary" onClick={() => setPanel({ type: 'method' })}><IconSliders size={16} /> Open method &amp; weights</button>
              <button type="button" className="btn btn-ghost" onClick={() => setShowAllDirections(true)}><IconActivity size={16} /> See every ticker</button>
            </div>
          </section>

          <footer className="site-footer">
            <div className="footer-brand">
              <span className="brand-mark brand-mark-sm" aria-hidden="true"><svg viewBox="0 0 32 32" width="16" height="16"><path d="M7 23V16M13 23V9M19 23V13M25 23V6" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" /></svg></span>
              <div><strong>top-lo</strong><span>Options scanner · free-data edition</span></div>
            </div>
            <p className="footer-disclaimer"><IconShield size={14} /> {DISCLAIMER}</p>
            <p className="footer-meta">
              {sampleMode ? 'Sample mode: synthetic prices, volumes, headlines, earnings dates and fundamentals.' : `Free-feed mode: indicative option quotes, trades delayed about 15 minutes, end-of-day open interest. Last fetch ${fmtTimeET(meta.fetchedAt)}.`}
            </p>
          </footer>
        </main>
      )}

      {data && panel?.type === 'method' && (
        <MethodDrawer
          key="method"
          meta={data.meta}
          appliedWeights={data.meta.weights}
          applying={applying}
          onApply={(weights) => void applyWeights(weights, true)}
          onReset={() => void applyWeights({ ...DEFAULT_WEIGHTS }, true)}
          onClose={closePanel}
        />
      )}
      {data && panel?.type === 'ticker' && activeTicker && (
        <TickerDrawer
          key={`ticker-${activeTicker.ticker}`}
          direction={activeTicker}
          topRows={tickerTopRows}
          onClose={closePanel}
          onOpenContract={openContract}
        />
      )}
      {data && panel?.type === 'contract' && activeContract && (
        <ContractDrawer
          key={`contract-${activeContract.id}`}
          row={activeContract}
          direction={activeDirection}
          onClose={closePanel}
          onOpenTicker={openTicker}
        />
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function SourceStrip({ sources }: { sources: SourceStatus[] }) {
  return (
    <div className="source-strip" aria-label="Data sources">
      <span className="source-strip-label">Sources</span>
      {sources.map((source) => (
        <span key={source.key} className={cx('source-pill', `status-${source.status}`)} title={source.detail}>
          <i className="status-dot" /> {source.label} <em>{SESSION_LABELS[source.status]}</em>
        </span>
      ))}
    </div>
  );
}

function MetaBanner({ meta, nowMs }: { meta: ScanMeta; nowMs: number }) {
  const sample = meta.mode === 'sample';
  const ageSeconds = meta.marketDataAt ? Math.max(0, (nowMs - Date.parse(meta.marketDataAt)) / 1000) : null;
  const session = marketSession(new Date(nowMs));
  const oiNote = meta.openInterestDate ? ` Open interest is from ${fmtDateLong(meta.openInterestDate)}.` : '';

  return (
    <div className="meta-area">
      <div className={cx('data-banner', meta.mode)} role="status">
        <div className="db-icon">{sample ? <IconAlert size={20} /> : meta.delayed ? <IconClock size={20} /> : <IconInfo size={20} />}</div>
        <div className="db-copy">
          <div className="db-title">
            <span className="db-badge">{sample ? 'Sample data' : 'Delayed · indicative'}</span>
            <strong>{sample ? 'No live feed connected — this is synthetic demo data.' : session.open ? 'US market open · showing a delayed free feed.' : `${session.label} · showing the latest free feed.`}</strong>
          </div>
          <p>
            {sample
              ? 'Every price, volume, headline, earnings date and fundamental below is generated for demonstration. The ranking, scores and layouts work exactly as they do with live data. Add free keys to .env and restart for real chains.'
              : `Alpaca’s free feed is indicative: option quotes are modified and option trades lag about 15 minutes. Stock quotes are IEX-only, not the consolidated tape.${oiNote}`}
          </p>
        </div>
        <div className="db-age">
          <span>Data age</span>
          <strong>{sample ? 'Simulated' : ageLabel(ageSeconds)}</strong>
          <small>{sample ? 'Not market data' : `Quotes ${fmtTimeET(meta.marketDataAt)}`}</small>
        </div>
      </div>
      <SourceStrip sources={meta.sources} />
    </div>
  );
}
