import type { BiasKey, Outcomes } from '../../shared/types';
import { biasClass, cx, fmtPrice } from '../format';

export function TopLoRing({ score, size = 116, stroke = 8 }: { score: number; size?: number; stroke?: number }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(1, score / 100));
  return (
    <div className="score-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference * pct} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="score-ring-center">
        <strong>{score.toFixed(1)}</strong>
        <span>TOP-LO / 100</span>
      </div>
    </div>
  );
}

export function DirectionGauge({ score, biasKey, compact = false }: { score: number; biasKey: BiasKey; compact?: boolean }) {
  return (
    <div className={cx('direction-gauge', compact && 'compact', biasClass(biasKey))}>
      <div className="direction-track">
        <span className="direction-mid" />
        <span className="direction-pin" style={{ left: `${Math.max(2, Math.min(98, score))}%` }} />
      </div>
      {!compact && (
        <div className="direction-scale">
          <span>Bearish</span>
          <span>Neutral</span>
          <span>Bullish</span>
        </div>
      )}
    </div>
  );
}

interface OutcomeChartProps {
  outcomes: Outcomes;
  type: 'call' | 'put';
  spot: number;
}

/** P&L-at-expiry distribution: green bars are profitable outcomes, red bars are losses. */
export function OutcomeChart({ outcomes, type, spot }: OutcomeChartProps) {
  const bins = outcomes.histogram;
  if (bins.length === 0) return null;
  const width = 660;
  const height = 196;
  const left = 10;
  const right = 10;
  const top = 16;
  const baseY = 150;
  const innerW = width - left - right;
  const maxProb = Math.max(...bins.map((b) => b.prob), 0.0001);
  const minPrice = bins[0].price;
  const maxPrice = bins[bins.length - 1].price;
  const barStep = innerW / bins.length;
  const barW = Math.max(2, barStep - 2);
  const xFor = (price: number) => left + ((price - minPrice) / Math.max(maxPrice - minPrice, 0.0001)) * innerW;

  const breakevenX = outcomes.breakeven > minPrice && outcomes.breakeven < maxPrice ? xFor(outcomes.breakeven) : null;
  const showSpot = spot > minPrice && spot < maxPrice;
  const levels: Array<{ price: number; label: string; anchor: 'start' | 'middle' | 'end' }> = [
    { price: minPrice, label: fmtPrice(minPrice, 0), anchor: 'start' },
    { price: outcomes.p10, label: `P10 ${fmtPrice(outcomes.p10, 0)}`, anchor: 'middle' },
    { price: outcomes.p90, label: `P90 ${fmtPrice(outcomes.p90, 0)}`, anchor: 'middle' },
    { price: maxPrice, label: fmtPrice(maxPrice, 0), anchor: 'end' },
  ];

  return (
    <div className="outcome-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Modelled profit and loss distribution at expiry for this ${type}`}>
        <line x1={left} y1={baseY + 0.5} x2={width - right} y2={baseY + 0.5} stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        {bins.map((bin, index) => {
          const h = Math.max(1.5, (bin.prob / maxProb) * (baseY - top));
          const x = left + index * barStep + 1;
          const profitable = bin.pnl > 0;
          return (
            <rect
              key={index}
              x={x}
              y={baseY - h}
              width={barW}
              height={h}
              rx={1.8}
              fill={profitable ? 'var(--pos)' : 'var(--neg)'}
              opacity={profitable ? 0.86 : 0.62}
            >
              <title>{`Underlying ${fmtPrice(bin.price)} → P&L ${bin.pnl >= 0 ? '+' : '−'}$${Math.abs(bin.pnl).toFixed(2)} per share (${(bin.prob * 100).toFixed(1)}% probability)`}</title>
            </rect>
          );
        })}
        {showSpot && (
          <>
            <line x1={xFor(spot)} y1={top - 6} x2={xFor(spot)} y2={baseY} stroke="rgba(255,255,255,0.35)" strokeDasharray="2 4" strokeWidth="1" />
            <text x={xFor(spot)} y={top - 7} textAnchor="middle" className="chart-flag chart-flag-muted">SPOT {fmtPrice(spot, 0)}</text>
          </>
        )}
        {breakevenX != null && (
          <>
            <line x1={breakevenX} y1={top - 8} x2={breakevenX} y2={baseY} stroke="var(--accent)" strokeDasharray="4 4" strokeWidth="1.3" />
            <text x={Math.min(Math.max(breakevenX, 46), width - 46)} y={top + 6} textAnchor="middle" className="chart-flag">BE {fmtPrice(outcomes.breakeven)}</text>
          </>
        )}
        {levels.map((level, index) => (
          <text
            key={index}
            x={Math.min(Math.max(xFor(level.price), 24), width - 24)}
            y={baseY + 25}
            textAnchor={index === 0 ? 'start' : index === levels.length - 1 ? 'end' : 'middle'}
            className="chart-axis"
          >
            {level.label}
          </text>
        ))}
      </svg>
      <div className="chart-caption">
        <span><i className="legend-dot pos" /> Profit at expiry</span>
        <span><i className="legend-dot neg" /> Loss at expiry</span>
        <span className="chart-caption-note">Underlying price at expiry →</span>
      </div>
    </div>
  );
}
