import type { DirectionSnapshot } from '../../shared/types';
import { biasClass, cx, fmtPrice, fmtSigned } from '../format';
import { DirectionGauge } from './Charts';
import { IconArrowDownRight, IconArrowUpRight, IconMinus } from './Icons';

const SHORT: Record<string, string> = {
  news: 'News',
  momentum: 'Mom.',
  flow: 'Flow',
  skew: 'Skew',
  fundamentals: 'EBITDA',
};

interface DirectionCardProps {
  direction: DirectionSnapshot;
  onOpen: (ticker: string) => void;
}

export function DirectionCard({ direction, onOpen }: DirectionCardProps) {
  const changeUp = direction.changePct >= 0;
  const score = direction.directionScore;
  const TrendIcon = score >= 53 ? IconArrowUpRight : score <= 47 ? IconArrowDownRight : IconMinus;
  return (
    <button
      type="button"
      className={cx('direction-card', biasClass(direction.biasKey))}
      onClick={() => onOpen(direction.ticker)}
      aria-label={`Open ${direction.ticker} outlook and factors`}
    >
      <div className="dc-top">
        <div className="dc-identity">
          <span className="dc-ticker">{direction.ticker}</span>
          <span className="dc-company">{direction.company}</span>
        </div>
        <div className="dc-quote">
          <span className="dc-price">{fmtPrice(direction.price)}</span>
          <span className={cx('dc-change', changeUp ? 'up' : 'down')}>
            {changeUp ? '+' : ''}{direction.changePct.toFixed(2)}%
          </span>
        </div>
      </div>

      <div className="dc-bias-row">
        <span className="bias-pill"><TrendIcon size={14} /> {direction.bias}</span>
        <span className="dc-score">{score.toFixed(0)}<small>/100</small></span>
      </div>

      <DirectionGauge score={score} biasKey={direction.biasKey} compact />

      <div className="dc-move-row">
        <span className="dc-move-label">Expected 7-day move <em>1σ</em></span>
        <span className="dc-move-value">
          {direction.expectedMove7dPct != null ? `±${direction.expectedMove7dPct.toFixed(1)}%` : '—'}
        </span>
      </div>

      <div className="dc-factors" aria-label="Direction score factors">
        {direction.factors.map((factor) => (
          <span
            key={factor.key}
            className={cx('factor-chip', !factor.available && 'is-na', factor.points > 0.05 && 'pos', factor.points < -0.05 && 'neg')}
            title={`${factor.label}: ${factor.detail}`}
          >
            <b>{SHORT[factor.key]}</b>
            <span>{factor.available ? fmtSigned(factor.points) : '—'}</span>
          </span>
        ))}
      </div>
    </button>
  );
}
