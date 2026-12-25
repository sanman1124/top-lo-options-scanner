import { useEffect, useRef, type ReactNode } from 'react';
import type { ContractRow, DirectionSnapshot, FundamentalSnapshot } from '../../shared/types';
import {
  biasClass, cx, expiryInfo, expirySentence, fmtCompact, fmtDateLong, fmtIv, fmtPct, fmtPrice, fmtRelative, fmtSigned, fmtStrike, fmtTimeET,
} from '../format';
import { DirectionGauge, OutcomeChart } from './Charts';
import { ExpiryTimeline } from './ExpiryTimeline';
import {
  IconArrowDownRight, IconArrowUpRight, IconClock, IconExternal, IconInfo, IconLayers, IconMinus, IconX,
} from './Icons';

export function Drawer({
  label, kicker, onClose, children, wide = false,
}: {
  label: string;
  kicker: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const panelRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    panelRef.current?.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return (
    <div
      className="drawer-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside ref={panelRef} className={cx('drawer', wide && 'drawer-wide')} role="dialog" aria-modal="true" aria-label={label}>
        <div className="drawer-top">
          <span className="drawer-kicker"><IconLayers size={14} /> {kicker}</span>
          <button type="button" className="icon-btn drawer-close" onClick={onClose} aria-label="Close panel">
            <IconX size={18} />
          </button>
        </div>
        {children}
      </aside>
    </div>
  );
}

export function SectionHead({ index, title, aside, lede }: { index: string; title: string; aside?: string; lede?: string }) {
  return (
    <div className="ds-head-wrap">
      <div className="ds-head">
        <span className="ds-num">{index}</span>
        <h3>{title}</h3>
        {aside && <span className="ds-aside">{aside}</span>}
      </div>
      {lede && <p className="ds-lede">{lede}</p>}
    </div>
  );
}

function BiasPill({ direction }: { direction: DirectionSnapshot }) {
  const score = direction.directionScore;
  const TrendIcon = score >= 53 ? IconArrowUpRight : score <= 47 ? IconArrowDownRight : IconMinus;
  return (
    <span className={cx('bias-pill', biasClass(direction.biasKey))}>
      <TrendIcon size={14} /> {direction.bias}
    </span>
  );
}

export function QuickStat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'pos' | 'neg' }) {
  return (
    <div className="quick-stat">
      <span className="qs-label">{label}</span>
      <strong className={cx('qs-value', tone)}>{value}</strong>
      {sub && <span className="qs-sub">{sub}</span>}
    </div>
  );
}

export function DirectionDetail({ direction }: { direction: DirectionSnapshot }) {
  return (
    <div className={cx('dir-detail', biasClass(direction.biasKey))}>
      <div className="dd-top">
        <div className="dd-score-box">
          <div><strong>{direction.directionScore.toFixed(1)}</strong><span>/100</span></div>
          <BiasPill direction={direction} />
        </div>
        <div className="dd-move">
          <span>Expected 7-day move <em>1σ</em></span>
          <strong>{direction.expectedMove7dPct != null ? `±${direction.expectedMove7dPct.toFixed(1)}%` : '—'}</strong>
          <small>{direction.atmIv != null ? `ATM IV ${fmtIv(direction.atmIv)} · does not predict direction` : 'ATM IV unavailable'}</small>
        </div>
      </div>

      <DirectionGauge score={direction.directionScore} biasKey={direction.biasKey} />

      <div className="dd-factors">
        {direction.factors.map((factor) => {
          const magnitude = Math.min(100, (Math.abs(factor.points) / factor.maxPoints) * 50);
          return (
            <div key={factor.key} className={cx('dd-factor', !factor.available && 'is-na')}>
              <div className="dd-factor-head">
                <span className="dd-factor-name">{factor.label}</span>
                <span className="dd-factor-value">{factor.value}</span>
                <span className={cx('dd-factor-points', factor.available && factor.points > 0.05 && 'pos', factor.available && factor.points < -0.05 && 'neg')}>
                  {factor.available ? `${fmtSigned(factor.points)} pts` : 'neutral'}
                </span>
              </div>
              <div className="dd-factor-track" aria-hidden="true">
                {factor.available && factor.points !== 0 && (
                  <span
                    className={cx('dd-factor-fill', factor.points > 0 ? 'pos' : 'neg')}
                    style={factor.points > 0 ? { left: '50%', width: `${magnitude}%` } : { right: '50%', width: `${magnitude}%` }}
                  />
                )}
              </div>
              <p className="dd-factor-detail">{factor.detail}</p>
            </div>
          );
        })}
      </div>

      <div className="dd-formula">
        Base 50 · news ±18 · momentum ±12 · flow ±12 · skew ±8 · EBITDA ±6 = <strong>{direction.directionScore.toFixed(1)}</strong>
        <span>{direction.dataCoverage} of 5 inputs available</span>
      </div>

      <NewsList direction={direction} />
    </div>
  );
}

export function NewsList({ direction }: { direction: DirectionSnapshot }) {
  if (direction.news.length === 0) {
    return (
      <div className="news-empty">
        <IconInfo size={16} />
        <div>
          <strong>No headlines loaded for {direction.ticker}.</strong>
          <p>Add FINNHUB_API_KEY to turn on free company news. Without it, the news input stays neutral.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="news-list">
      <div className="news-title">
        Headlines behind the tone
        {direction.news.some((item) => item.sample) && <span className="sample-chip">Sample headlines</span>}
      </div>
      {direction.news.slice(0, 5).map((item, index) => {
        const body = (
          <>
            <span className={cx('tone-tag', item.tone)}>{item.tone}</span>
            <span className="news-copy">
              <span className="news-headline">{item.headline}</span>
              <span className="news-meta">{item.source} · {fmtRelative(item.publishedAt)} · tone {fmtSigned(item.toneScore, 2)}</span>
            </span>
            {item.url && <IconExternal size={14} className="news-ext" />}
          </>
        );
        return item.url ? (
          <a key={index} className="news-item" href={item.url} target="_blank" rel="noreferrer noopener">{body}</a>
        ) : (
          <div key={index} className="news-item">{body}</div>
        );
      })}
    </div>
  );
}

export function CompanyBlock({ fundamentals, earningsDate, earningsDays, timing, sourceLabel }: {
  fundamentals: FundamentalSnapshot;
  earningsDate: string | null;
  earningsDays: number | null;
  timing?: ContractRow['earningsTiming'];
  sourceLabel?: string;
}) {
  const trend = fundamentals.ebitdaTrend;
  let timingLabel: string | null = null;
  let timingTone = '';
  if (timing === 'before-expiry') { timingLabel = 'Before this contract expires'; timingTone = 'is-in'; }
  else if (timing === 'after-expiry') { timingLabel = 'After this contract expires'; timingTone = 'is-out'; }
  else if (timing === 'none') { timingLabel = 'Already passed'; timingTone = 'is-out'; }

  return (
    <div className="company-grid">
      <div className="company-card">
        <div className="cc-head"><span className="cc-eyebrow">Fundamentals</span><span className="cc-tag">EBITDA</span></div>
        {fundamentals.available ? (
          <>
            <div className="cc-big">{fundamentals.ebitdaMargin != null ? fmtPct(fundamentals.ebitdaMargin * 100, 1) : '—'}</div>
            <div className="cc-caption">TTM EBITDA margin</div>
            <div className="cc-rows">
              <div><span>EBITDA</span><strong>{fmtCompact(fundamentals.ebitda)}</strong></div>
              <div><span>Trend vs prior period</span><strong className={cx(trend != null && (trend >= 0 ? 'pos' : 'neg'))}>{trend != null ? fmtPct(trend * 100, 1, true) : '—'}</strong></div>
              <div><span>Revenue</span><strong>{fmtCompact(fundamentals.revenue)}</strong></div>
            </div>
            <p className="cc-note">{fundamentals.note} Source: {fundamentals.source}.</p>
          </>
        ) : (
          <>
            <div className="cc-big cc-big-muted">No EBITDA</div>
            <p className="cc-note">{fundamentals.note}</p>
          </>
        )}
      </div>
      <div className="company-card">
        <div className="cc-head"><span className="cc-eyebrow">Catalyst</span><span className="cc-tag">Earnings</span></div>
        {earningsDate ? (
          <>
            <div className="cc-big cc-big-date">{fmtDateLong(earningsDate)}</div>
            <div className="cc-caption">
              {earningsDays == null ? 'Next earnings date' : earningsDays <= 0 ? 'Earnings day' : `In ${earningsDays} day${earningsDays === 1 ? '' : 's'}`}
            </div>
            {timingLabel && <span className={cx('timing-badge', timingTone)}>{timingLabel}</span>}
            <p className="cc-note">Next scheduled report from the {sourceLabel || 'Finnhub free earnings calendar'}. Dates can move.</p>
          </>
        ) : (
          <>
            <div className="cc-big cc-big-muted">No date</div>
            <p className="cc-note">No earnings date loaded. Add FINNHUB_API_KEY to unlock the free earnings calendar. Without a date, the earnings factor stays neutral at 50.</p>
          </>
        )}
      </div>
    </div>
  );
}

export function ContractorStrip({ row }: { row: ContractRow }) {
  const c = row.outcomes;
  const evContract = c.expectedValue * 100;
  return (
    <div className="contractor-strip">
      <QuickStat label="Bid / Ask" value={`${fmtPrice(row.bid)} / ${fmtPrice(row.ask)}`} sub={`Mid ${fmtPrice(row.mid)} · spread ${fmtPct(row.spreadPct * 100, 1)}`} />
      <QuickStat label="Last" value={fmtPrice(row.last)} sub="Most recent print" />
      <QuickStat label="Implied vol" value={fmtIv(row.iv)} sub={`Delta ${row.delta.toFixed(2)}`} />
      <QuickStat label="Volume" value={row.volume.toLocaleString('en-US')} sub={`${row.volumeOiRatio.toFixed(2)}× open interest`} />
      <QuickStat label="Open interest" value={row.openInterest.toLocaleString('en-US')} sub="Prior session (end-of-day)" />
      <QuickStat label="Premium spent" value={fmtCompact(row.premiumSpent)} sub={`At mid · ${row.dte} DTE`} />
      <QuickStat label="Underlying" value={fmtPrice(row.underlyingPrice)} sub={`${row.underlyingChangePct >= 0 ? '+' : ''}${row.underlyingChangePct.toFixed(2)}% today`} tone={row.underlyingChangePct >= 0 ? 'pos' : 'neg'} />
      <QuickStat label="Theta / day" value={`−${fmtPrice(Math.abs(c.thetaDaily))}`} sub={`${fmtPct(c.thetaPctDaily * 100, 2)} of premium per share`} />
    </div>
  );
}

export function ScoreBreakdown({ row }: { row: ContractRow }) {
  return (
    <section className="detail-section">
      <SectionHead
        index="01"
        title="Score breakdown"
        aside={`${row.score.toFixed(1)} pts`}
        lede="Each factor is scored from 0 to 100. Weighted points = factor score × weight. The six point values add up to the Top-Lo score."
      />
      <div className="breakdown-list">
        {row.components.map((component) => (
          <div className="breakdown-row" key={component.key}>
            <div className="br-top">
              <div className="br-name">
                <i style={{ background: component.color }} />
                <strong>{component.label}</strong>
                <span>{component.factorScore.toFixed(0)}/100</span>
              </div>
              <div className="br-pts">
                <span>× {(component.weight * 100).toFixed(1)}%</span>
                <strong>+{component.points.toFixed(1)} pts</strong>
              </div>
            </div>
            <div className="br-bar"><i style={{ width: `${Math.max(2, component.factorScore)}%`, background: component.color }} /></div>
            <p className="br-detail">{component.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function OutcomesBlock({ row }: { row: ContractRow }) {
  const c = row.outcomes;
  const evContract = c.expectedValue * 100;
  const valueDiff = c.valueAfter7d - row.mid;
  return (
    <section className="detail-section">
      <SectionHead
        index="02"
        title="Possible outcomes"
        aside="At expiry"
        lede="A lognormal model of where the stock could be at expiry. It uses this contract’s implied volatility and a 4% risk-neutral drift. Dividends, early exercise and fees are ignored."
      />
      <div className="outcome-stats">
        <div className="outcome-stat is-hero"><span>Probability of profit</span><strong>{Math.round(c.pop * 100)}%</strong><small>Breakeven {fmtPrice(c.breakeven)} at expiry</small></div>
        <div className="outcome-stat"><span>Chance of 2×</span><strong>{Math.round(c.pDouble * 100)}%</strong><small>Payoff at least twice the mid premium</small></div>
        <div className="outcome-stat"><span>Chance of $0</span><strong>{Math.round(c.pZero * 100)}%</strong><small>Contract expires worthless</small></div>
        <div className="outcome-stat"><span>Expected P&L at ask</span><strong className={evContract >= 0 ? 'pos' : 'neg'}>{evContract >= 0 ? '+' : '−'}${Math.abs(evContract).toFixed(0)}</strong><small>Per contract, after paying the ask</small></div>
      </div>

      <OutcomeChart outcomes={c} type={row.type} spot={row.underlyingPrice} />

      <div className="theta-grid">
        <div>
          <span>Theta decay</span>
          <strong>−{fmtPrice(Math.abs(c.thetaDaily))} / day</strong>
          <small>{fmtPct(c.thetaPctDaily * 100, 2)} of premium per day</small>
        </div>
        <div>
          <span>Est. value after {c.horizonDays} days</span>
          <strong>{fmtPrice(c.valueAfter7d)}</strong>
          <small>{valueDiff >= 0 ? '+' : '−'}${Math.abs(valueDiff).toFixed(2)} vs {fmtPrice(row.mid)} mid, spot and IV flat</small>
        </div>
        <div>
          <span>Time-decay loss</span>
          <strong className="neg">−{fmtPct(Math.max(0, c.theta7dLossPct) * 100, 1)}</strong>
          <small>{c.horizonDays < 7 ? 'Until expiry (fewer than 7 days left)' : 'Over 7 days if nothing else changes'}</small>
        </div>
        <div>
          <span>Modelled price range</span>
          <strong>{fmtPrice(c.p10, 0)} – {fmtPrice(c.p90, 0)}</strong>
          <small>80% central range for the stock at expiry</small>
        </div>
      </div>
      <p className="model-note"><IconInfo size={13} /> {c.model} Max loss is the premium paid: {fmtPrice(c.maxLossPerContract)} per contract.</p>
    </section>
  );
}

export function ContractDrawer({ row, direction, onClose, onOpenTicker }: {
  row: ContractRow;
  direction?: DirectionSnapshot;
  onClose: () => void;
  onOpenTicker: (ticker: string) => void;
}) {
  const exp = expiryInfo(row.expiry);
  return (
    <Drawer label={`${row.ticker} contract details`} kicker="Contract detail" onClose={onClose} wide>
      <div className="detail-hero">
        <div className="dh-main">
          <span className="dh-eyebrow">{row.ticker} · {row.company} · {row.sector}</span>
          <h2>
            <span className={cx('side-badge side-badge-lg', row.type)}>{row.type === 'call' ? 'CALL' : 'PUT'}</span>
            <span>${fmtStrike(row.strike)}</span>
            <span className="dh-dte">{row.dte} DTE</span>
          </h2>
          <p className="dh-sub">{expirySentence(exp)} · Rank <strong>#{row.rank}</strong> of 100</p>
          <div className="dh-flags">
            {row.flags.map((flag) => <span key={flag} className="flag-chip">{flag}</span>)}
          </div>
        </div>
        <div className="dh-score-ring">
          <div className="score-ring-shell"><ScoreRing score={row.score} /></div>
          <span>Top-Lo score</span>
        </div>
      </div>

      <ExpiryTimeline expiry={row.expiry} earningsDate={row.earningsDate} />

      <ContractorStrip row={row} />

      <ScoreBreakdown row={row} />
      <OutcomesBlock row={row} />

      <section className="detail-section">
        <SectionHead
          index="03"
          title="Underlying outlook"
          aside={direction ? `As of ${fmtTimeET(new Date().toISOString())}` : undefined}
          lede="The market-price movement view for the stock. Each input adds or subtracts points from a base of 50; the result is an estimate, not a forecast."
        />
        {direction ? (
          <>
            <DirectionDetail direction={direction} />
            <button type="button" className="btn btn-ghost btn-sm ticker-link-btn" onClick={() => onOpenTicker(row.ticker)}>
              Open full {row.ticker} outlook
            </button>
          </>
        ) : (
          <p className="muted">No direction data is available for {row.ticker} in this scan.</p>
        )}
      </section>

      <section className="detail-section">
        <SectionHead index="04" title="Company & catalyst" aside="EBITDA and earnings" />
        <CompanyBlock
          fundamentals={row.fundamentals}
          earningsDate={row.earningsDate}
          earningsDays={row.earningsDays}
          timing={row.earningsTiming}
        />
      </section>

      <div className="drawer-disclaimer">
        <IconClock size={14} />
        <span>
          {row.source === 'sample'
            ? 'Sample data: this contract, its quote, volume and open interest are synthetic. '
            : 'Free-feed data: indicative option quotes, trades delayed about 15 minutes, end-of-day open interest. '}
          Top-Lo is a screening tool, not financial advice. Options can lose their full value.
        </span>
      </div>
    </Drawer>
  );
}

function ScoreRing({ score }: { score: number }) {
  // Small local wrapper keeps import lists in this file focused.
  const size = 112;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(1, score / 100));
  return (
    <div className="score-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--accent)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${circumference * pct} ${circumference}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="score-ring-center"><strong>{score.toFixed(1)}</strong><span>TOP-LO / 100</span></div>
    </div>
  );
}

export function TickerDrawer({ direction, topRows, onClose, onOpenContract }: {
  direction: DirectionSnapshot;
  topRows: ContractRow[];
  onClose: () => void;
  onOpenContract: (id: string) => void;
}) {
  const up = direction.changePct >= 0;
  return (
    <Drawer label={`${direction.ticker} outlook`} kicker="Ticker outlook" onClose={onClose} wide>
      <div className="ticker-hero">
        <div>
          <span className="dh-eyebrow">{direction.sector}</span>
          <h2>{direction.ticker} <span className="th-company">{direction.company}</span></h2>
        </div>
        <div className="th-quote">
          <strong>{fmtPrice(direction.price)}</strong>
          <span className={cx(up ? 'pos' : 'neg')}>{up ? '+' : ''}{direction.changePct.toFixed(2)}% today</span>
        </div>
      </div>

      <section className="detail-section detail-section-first">
        <SectionHead
          index="01"
          title="Where the stock may be heading"
          aside={`${direction.directionScore.toFixed(1)} / 100`}
          lede="A weighted sum of news tone, price momentum, options flow, IV skew and EBITDA trend. It describes the current tilt; it does not predict the next move."
        />
        <DirectionDetail direction={direction} />
      </section>

      <section className="detail-section">
        <SectionHead index="02" title={`Top contracts for ${direction.ticker}`} aside={topRows.length > 0 ? `Top ${topRows.length} in the list` : undefined} />
        {topRows.length === 0 ? (
          <p className="muted">No {direction.ticker} contract made the top 100 with the current weights and filters.</p>
        ) : (
          <div className="mini-contract-list">
            {topRows.map((row) => {
              const exp = expiryInfo(row.expiry);
              return (
                <button key={row.id} type="button" className="mini-contract" onClick={() => onOpenContract(row.id)}>
                  <span className="mini-rank">#{row.rank}</span>
                  <span className={cx('side-badge', row.type)}>{row.type === 'call' ? 'CALL' : 'PUT'}</span>
                  <span className="mini-strike">${fmtStrike(row.strike)} <small>{exp.dateLabel} · {exp.relative} · {row.dte}d</small></span>
                  <span className="mini-quote">{fmtPrice(row.bid)} × {fmtPrice(row.ask)}</span>
                  <span className="mini-score">{row.score.toFixed(1)}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="detail-section">
        <SectionHead index="03" title="Company & catalyst" aside="EBITDA and earnings" />
        <CompanyBlock
          fundamentals={direction.fundamentals}
          earningsDate={direction.earningsDate}
          earningsDays={direction.earningsDays}
        />
      </section>

      <div className="drawer-disclaimer">
        <IconClock size={14} />
        <span>
          Direction estimates use delayed, indicative and sometimes incomplete data. They are research outputs, not financial advice.
        </span>
      </div>
    </Drawer>
  );
}
