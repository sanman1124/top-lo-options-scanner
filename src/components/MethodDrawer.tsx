import { useEffect, useState } from 'react';
import {
  DEFAULT_WEIGHTS,
  DELAY_NOTE,
  DIRECTION_CONTRIBUTIONS,
  DISCLAIMER,
  FACTORS,
  FACTOR_KEYS,
  SAMPLE_DISCLAIMER,
  type FactorKey,
  type Weights,
} from '../../shared/toplo-config';
import type { ScanMeta } from '../../shared/types';
import { cx, fmtInt, fmtTimeET } from '../format';
import { Drawer, SectionHead } from './DetailParts';
import { IconAlert, IconCheck, IconRefresh, IconShield, IconSliders } from './Icons';

interface MethodDrawerProps {
  meta: ScanMeta;
  appliedWeights: Weights;
  applying: boolean;
  onApply: (weights: Weights) => void;
  onReset: () => void;
  onClose: () => void;
}

function sameWeights(a: Weights, b: Weights): boolean {
  return FACTOR_KEYS.every((key) => Math.abs(a[key] - b[key]) < 0.0025);
}

export function MethodDrawer({ meta, appliedWeights, applying, onApply, onReset, onClose }: MethodDrawerProps) {
  const [draft, setDraft] = useState<Weights>({ ...appliedWeights });
  useEffect(() => {
    setDraft({ ...appliedWeights });
  }, [appliedWeights]);

  const sum = FACTOR_KEYS.reduce((total, key) => total + draft[key], 0);
  const effective = (key: FactorKey) => (sum > 0 ? draft[key] / sum : 0);
  const dirty = !sameWeights(draft, appliedWeights);
  const isDefault = sameWeights(draft, DEFAULT_WEIGHTS);

  const setWeight = (key: FactorKey, percent: number) => {
    setDraft((previous) => ({ ...previous, [key]: Math.max(0, Math.min(0.5, percent / 100)) }));
  };

  return (
    <Drawer label="Top-Lo method and weights" kicker="Method & settings" onClose={onClose} wide>
      <div className="method-hero">
        <span className="dh-eyebrow">The Top-Lo method</span>
        <h2>A score you can take apart.</h2>
        <p>
          Top-Lo is a 0–100 weighted score over six things that matter for a long option: time decay, the odds at expiry,
          unusual activity, an earnings catalyst, directional support and EBITDA quality. It is a screening tool, not a
          prediction and not financial advice.
        </p>
      </div>

      <section className="detail-section detail-section-first">
        <SectionHead
          index="00"
          title="Tune the weights"
          aside={isDefault ? 'Default mix' : 'Custom mix'}
          lede="Drag a slider and apply to re-rank the top 100 instantly. Weights are normalised, so only their proportions matter. You can also edit DEFAULT_WEIGHTS in shared/toplo-config.ts."
        />
        <div className="tuner">
          {FACTORS.map((factor) => (
            <div className="tuner-row" key={factor.key}>
              <div className="tuner-name">
                <i style={{ background: factor.color }} />
                <div>
                  <strong>{factor.label}</strong>
                  <small>{factor.short} factor</small>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={45}
                step={1}
                value={Math.round(draft[factor.key] * 100)}
                onChange={(event) => setWeight(factor.key, Number(event.target.value))}
                aria-label={`${factor.label} weight`}
                style={{ accentColor: factor.color }}
              />
              <output className="tuner-weight">
                <strong>{(effective(factor.key) * 100).toFixed(0)}%</strong>
                <small>of score</small>
              </output>
            </div>
          ))}
        </div>
        <div className="tuner-summary">
          <div className="tuner-bar" aria-hidden="true">
            {FACTORS.map((factor) => (
              <span key={factor.key} style={{ width: `${effective(factor.key) * 100}%`, background: factor.color }} />
            ))}
          </div>
          <p>
            {sum <= 0
              ? 'Give at least one factor a weight above zero.'
              : `Normalised from a slider total of ${Math.round(sum * 100)} points.`}
            {dirty && sum > 0 ? ' Apply to re-rank the list.' : ''}
          </p>
          <div className="tuner-actions">
            <button type="button" className="btn btn-ghost" onClick={() => { setDraft({ ...DEFAULT_WEIGHTS }); onReset(); }} disabled={applying || (isDefault && sameWeights(appliedWeights, DEFAULT_WEIGHTS))}>
              Reset to defaults
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onApply(draft)} disabled={applying || sum <= 0 || !dirty}>
              {applying ? <><IconRefresh size={15} className="spin" /> Re-ranking…</> : <><IconSliders size={15} /> Apply &amp; re-rank</>}
            </button>
          </div>
        </div>
      </section>

      <section className="detail-section">
        <SectionHead index="01" title="The six factors" aside="What each one measures" />
        <div className="method-factors">
          {FACTORS.map((factor) => (
            <article className="method-factor" key={factor.key} style={{ borderTopColor: factor.color }}>
              <div className="mf-head">
                <div><i style={{ background: factor.color }} /><h4>{factor.label}</h4></div>
                <span>{Math.round(effective(factor.key) * 100)}% weight</span>
              </div>
              <p>{factor.description}</p>
              <code>{factor.formula}</code>
            </article>
          ))}
        </div>
      </section>

      <section className="detail-section">
        <SectionHead index="02" title="How direction is estimated" aside="Base 50 · five inputs" />
        <div className="method-direction">
          <div className="md-formula">
            direction score = 50 + news ±{DIRECTION_CONTRIBUTIONS.news} + momentum ±{DIRECTION_CONTRIBUTIONS.momentum} + flow ±{DIRECTION_CONTRIBUTIONS.flow} + skew ±{DIRECTION_CONTRIBUTIONS.skew} + EBITDA ±{DIRECTION_CONTRIBUTIONS.fundamentals}
          </div>
          <ul>
            <li><strong>News tone (±18):</strong> a local finance lexicon scores each headline from −1 to +1. Recent stories count more, older stories fade. No vendor sentiment model.</li>
            <li><strong>Price momentum (±12):</strong> 5-session return and today’s return, squashed with tanh so one extreme day cannot dominate.</li>
            <li><strong>Options flow (±12):</strong> where the option premium and volume sit, calls versus puts, across the contracts scanned for that ticker.</li>
            <li><strong>IV skew (±8):</strong> OTM put IV minus OTM call IV. Pricier puts are treated as a defensive tilt.</li>
            <li><strong>EBITDA trend (±6):</strong> margin level and EBITDA growth, mapped to a 0–100 quality score.</li>
          </ul>
          <p className="md-small">
            A score below 43 is <em>Bearish</em>, 43–47 <em>Lean bearish</em>, 47–53 <em>Neutral</em>, 53–57 <em>Lean bullish</em>, above 57 <em>Bullish</em>.
            The expected 7-day move is ATM implied volatility × √(7÷365); it sizes the range, not the direction.
          </p>
        </div>
      </section>

      <section className="detail-section">
        <SectionHead index="03" title="Data sources & honest limits" aside={meta.mode === 'sample' ? 'Sample mode' : 'Live free-feed mode'} />
        <div className="source-status-list">
          {meta.sources.map((source) => (
            <div className={`source-row status-${source.status}`} key={source.key}>
              <span className="status-dot" />
              <div><strong>{source.label}</strong><p>{source.detail}</p></div>
              <span className="status-word">{source.status === 'not_configured' ? 'not set' : source.status === 'simulated' ? 'simulated' : source.status}</span>
            </div>
          ))}
        </div>

        <div className="limits-grid">
          <div className="limit-card good">
            <h4><IconCheck size={16} /> What this scan uses</h4>
            <ul>
              <li><strong>Alpaca free Basic:</strong> option chains with bid/ask, last, volume, IV and Greeks (indicative feed; trades delayed about 15 minutes). Open interest comes from paper-account contract records and is end-of-day.</li>
              <li><strong>Finnhub free:</strong> company news and the earnings calendar. Headline tone is scored by this app, not by Finnhub.</li>
              <li><strong>SEC EDGAR:</strong> reported XBRL facts. EBITDA = operating income + D&amp;A, preferably trailing twelve months.</li>
              <li><strong>New York time:</strong> session clock and timestamps are shown in ET.</li>
            </ul>
          </div>
          <div className="limit-card warn">
            <h4><IconAlert size={16} /> What free data cannot do</h4>
            <ul>
              <li><strong>No true sweep or block tape.</strong> The unusual-activity factor is a proxy from volume ÷ open interest, premium spent and total volume. It cannot prove a sweep, a block, or who bought.</li>
              <li><strong>Not consolidated real-time quotes.</strong> Stock quotes are IEX-only on Alpaca Basic; option quotes are indicative and trades lag.</li>
              <li><strong>Open interest is stale by design.</strong> It updates once per session, not tick by tick.</li>
              <li><strong>This is not the whole market.</strong> The scan covers {fmtInt(meta.universeSize)} liquid tickers, not every listed US option.</li>
              <li><strong>No paid feeds here.</strong> Alpha Vantage options, Polygon/Massive live snapshots and real OPRA data are paid; Tradier needs a brokerage account and cannot be redistributed. Yahoo and Cboe public endpoints were tested but were rate-limited or blocked from this cloud host.</li>
            </ul>
          </div>
        </div>

        <div className="scan-foot">
          <span><IconShield size={14} /> {meta.mode === 'sample' ? 'Synthetic sample data' : 'Free-feed data'} · fetched {fmtTimeET(meta.fetchedAt)}</span>
          <span>{DELAY_NOTE}</span>
        </div>
      </section>

      <div className="drawer-disclaimer">
        <IconShield size={15} />
        <span>
          {meta.mode === 'sample' ? `${SAMPLE_DISCLAIMER} ` : ''}{DISCLAIMER}
        </span>
      </div>
    </Drawer>
  );
}
