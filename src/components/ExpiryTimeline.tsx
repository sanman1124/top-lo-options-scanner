import { useEffect, useState } from 'react';
import { cx, DAY_MS, expiryInfo, expirySentence, parseExpiryDate, relativeFromNow, utcDayStart } from '../format';
import { IconClock } from './Icons';

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Small expiration timeline for one option contract: today and the current time
 * on the left, the option's expiration date on the right, and the earnings date
 * in between when the data gives one.
 */
export function ExpiryTimeline({ expiry, earningsDate }: {
  expiry: string;
  earningsDate?: string | null;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const info = expiryInfo(expiry, nowMs);
  const todayMs = utcDayStart(nowMs);
  const todayLabel = shortDate(todayMs);
  const nowTime = new Date(nowMs).toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York',
  });

  const earningsParsed = earningsDate ? parseExpiryDate(earningsDate) : null;
  const earningsMs = earningsParsed ? earningsParsed.ms : null;
  const earningsDays = earningsMs == null ? null : Math.round((earningsMs - todayMs) / DAY_MS);
  const earningsLabel = earningsMs == null ? null : shortDate(earningsMs);
  const span = info.ok && info.ms != null ? info.ms - todayMs : 0;
  const between = earningsMs != null && info.ms != null && span > 0 && earningsMs > todayMs && earningsMs <= info.ms;
  const earningsPos = between && earningsMs != null
    ? Math.max(6, Math.min(94, ((earningsMs - todayMs) / span) * 100))
    : null;
  let earningsNote = '';
  if (earningsMs != null && info.ms != null) {
    if (earningsMs < todayMs) earningsNote = 'before today';
    else if (earningsMs > info.ms) earningsNote = 'after this option expires';
    else if (earningsMs === info.ms) earningsNote = 'on expiration day';
    else earningsNote = 'before this option expires';
  }

  return (
    <section className="exp-timeline" aria-label="Option expiration timeline">
      <div className="et-head">
        <span className="et-title"><IconClock size={14} /> Expiration timeline</span>
        <span className="et-aside">{expirySentence(info)}</span>
      </div>
      {!info.ok ? (
        <p className="et-note">
          The data returned “{info.raw || 'no date'}” for this expiration. It is not a standard calendar date, so the timeline cannot be drawn.
        </p>
      ) : (
        <>
          <div className="et-track" aria-hidden="true">
            <span className="et-fill" style={{ width: earningsPos != null ? `${earningsPos}%` : '100%' }} />
            <span className="et-dot is-now" style={{ left: '0%' }} />
            {earningsPos != null && <span className="et-dot is-earnings" style={{ left: `${earningsPos}%` }} />}
            <span className="et-dot is-expiry" style={{ left: '100%' }} />
          </div>
          <div className={cx('et-points', earningsPos != null && 'has-earnings')}>
            <div className="et-point">
              <span>Today · now</span>
              <strong>{todayLabel}</strong>
              <small>{nowTime} ET</small>
            </div>
            {earningsPos != null && (
              <div className="et-point is-earnings">
                <span>Earnings date</span>
                <strong>{earningsLabel}</strong>
                <small>{relativeFromNow(earningsDays)} · before expiry</small>
              </div>
            )}
            <div className="et-point is-expiry">
              <span>Option expiration</span>
              <strong>{info.dateLabel}</strong>
              <small>{info.monthOnly ? `${info.relative} · month only` : info.relative}</small>
            </div>
          </div>
          <div className="et-stats">
            <div className="et-stat">
              <span>Days left</span>
              <strong>
                {info.monthOnly ? `~${info.daysLeft}` : info.daysLeft}
                <em>{info.monthOnly ? 'approx. days' : info.daysLeft === 1 ? 'day' : 'days'}</em>
              </strong>
              <small>{info.monthOnly ? 'Month-only expiry: counted to the last day of the month' : 'Calendar days until the option expires'}</small>
            </div>
            <div className="et-stat">
              <span>Expiration date</span>
              <strong>{info.dateLabel}</strong>
              <small>{info.monthOnly ? `${info.relative} · month only` : info.relative}</small>
            </div>
            <div className="et-stat">
              <span>Earnings date</span>
              <strong>{earningsLabel ?? 'Not loaded'}</strong>
              <small>{earningsLabel ? `${relativeFromNow(earningsDays)} · ${earningsNote}` : 'No earnings calendar date for this scan'}</small>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
