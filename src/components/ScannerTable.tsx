import { useMemo } from 'react';
import type { ContractRow, DirectionSnapshot, ScanMeta } from '../../shared/types';
import { cx, fmtCompact, fmtExpiry, fmtInt, fmtIv, fmtPrice, fmtStrike } from '../format';
import {
  IconArrowDownRight,
  IconChevronLeft,
  IconChevronRight,
  IconFlame,
  IconSearch,
} from './Icons';

export type ScannerSort = 'score' | 'volume' | 'voloi' | 'premium' | 'iv' | 'dte';

export interface ScannerFilters {
  side: 'all' | 'call' | 'put';
  ticker: string;
  unusualOnly: boolean;
  query: string;
  sort: ScannerSort;
  page: number;
  pageSize: number;
}

interface ScannerTableProps {
  rows: ContractRow[];
  tickers: DirectionSnapshot[];
  meta: ScanMeta;
  filters: ScannerFilters;
  onFilters: (patch: Partial<ScannerFilters>) => void;
  onOpenContract: (id: string) => void;
}

const SORTS: Array<{ value: ScannerSort; label: string }> = [
  { value: 'score', label: 'Top-Lo score' },
  { value: 'volume', label: 'Volume' },
  { value: 'voloi', label: 'Volume / open interest' },
  { value: 'premium', label: 'Premium spent' },
  { value: 'iv', label: 'Implied volatility' },
  { value: 'dte', label: 'Days to expiry' },
];

function scoreOf(row: ContractRow, sort: ScannerSort): number {
  switch (sort) {
    case 'volume': return row.volume;
    case 'voloi': return row.volumeOiRatio;
    case 'premium': return row.premiumSpent;
    case 'iv': return row.iv;
    case 'dte': return -row.dte;
    default: return row.score;
  }
}

function pageList(current: number, total: number): Array<number | 'gap'> {
  if (total <= 6) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (current >= total - 2) [total - 1, total - 2, total - 3].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: Array<number | 'gap'> = [];
  let prev = 0;
  for (const page of sorted) {
    if (page - prev > 1) out.push('gap');
    out.push(page);
    prev = page;
  }
  return out;
}

export function ScannerTable({ rows, tickers, meta, filters, onFilters, onOpenContract }: ScannerTableProps) {
  const availableTickers = useMemo(() => {
    const set = new Set<string>([...tickers.map((t) => t.ticker), ...rows.map((r) => r.ticker)]);
    return [...set].sort();
  }, [tickers, rows]);

  const filtered = useMemo(() => {
    const query = filters.query.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (filters.side !== 'all' && row.type !== filters.side) return false;
      if (filters.ticker !== 'all' && row.ticker !== filters.ticker) return false;
      if (filters.unusualOnly && !row.unusual) return false;
      if (query) {
        const haystack = `${row.ticker} ${row.company} ${row.type} ${row.strike} ${row.expiry} ${row.flags.join(' ')}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
    list.sort((a, b) => scoreOf(b, filters.sort) - scoreOf(a, filters.sort) || a.rank - b.rank);
    return list;
  }, [rows, filters.side, filters.ticker, filters.unusualOnly, filters.query, filters.sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / filters.pageSize));
  const page = Math.min(Math.max(1, filters.page), totalPages);
  const start = (page - 1) * filters.pageSize;
  const pageRows = filtered.slice(start, start + filters.pageSize);
  const activeTab = filters.unusualOnly ? 'unusual' : filters.side;
  const hasFilters = filters.side !== 'all' || filters.ticker !== 'all' || filters.unusualOnly || filters.query.trim() !== '' || filters.sort !== 'score';

  const clearFilters = () => onFilters({ side: 'all', ticker: 'all', unusualOnly: false, query: '', sort: 'score', page: 1 });

  return (
    <div className="scanner-shell">
      <div className="scanner-toolbar">
        <div className="segmented" role="tablist" aria-label="Filter contracts">
          {([
            ['all', 'All', rows.length],
            ['call', 'Calls', meta.calls],
            ['put', 'Puts', meta.puts],
          ] as const).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              className={cx('seg-btn', activeTab === key && 'is-active')}
              onClick={() => onFilters({ side: key, unusualOnly: false, page: 1 })}
            >
              {label} <span>{count}</span>
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'unusual'}
            className={cx('seg-btn seg-unusual', activeTab === 'unusual' && 'is-active')}
            onClick={() => onFilters({ unusualOnly: true, side: 'all', page: 1 })}
          >
            <IconFlame size={14} /> Unusual <span>{meta.unusualCount}</span>
          </button>
        </div>

        <div className="scanner-controls">
          <label className="search-field">
            <IconSearch size={15} />
            <span className="sr-only">Search contracts</span>
            <input
              type="search"
              value={filters.query}
              placeholder="Search ticker, strike, flag…"
              onChange={(event) => onFilters({ query: event.target.value, page: 1 })}
            />
          </label>
          <label className="select-field">
            <span className="sr-only">Filter by ticker</span>
            <select value={filters.ticker} onChange={(event) => onFilters({ ticker: event.target.value, page: 1 })}>
              <option value="all">All tickers</option>
              {availableTickers.map((ticker) => <option key={ticker} value={ticker}>{ticker}</option>)}
            </select>
          </label>
          <label className="select-field">
            <span className="sr-only">Sort contracts</span>
            <select value={filters.sort} onChange={(event) => onFilters({ sort: event.target.value as ScannerSort, page: 1 })}>
              {SORTS.map((sort) => <option key={sort.value} value={sort.value}>Sort: {sort.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      {(hasFilters || filters.ticker !== 'all') && (
        <div className="scanner-filter-note">
          <span>
            Showing <strong>{filtered.length}</strong> of the top {rows.length}
            {filters.ticker !== 'all' && <> for <strong>{filters.ticker}</strong> — ranks stay as overall Top-Lo ranks</>}
          </span>
          <button type="button" className="text-btn" onClick={clearFilters}>Clear filters</button>
        </div>
      )}

      <div className="table-scroll-hint">Swipe sideways for quotes, IV, DTE and score <span>→</span></div>
      <div className="table-scroll">
        <table className="scanner-table">
          <thead>
            <tr>
              <th className="col-rank" scope="col">#</th>
              <th className="col-ticker" scope="col">Ticker</th>
              <th className="col-contract" scope="col">Contract</th>
              <th className="num" scope="col">Bid</th>
              <th className="num" scope="col">Ask</th>
              <th className="num" scope="col">Last</th>
              <th className="num" scope="col">Volume</th>
              <th className="num" scope="col">Open int.</th>
              <th className="num" scope="col">IV</th>
              <th className="num" scope="col">DTE</th>
              <th className="col-score" scope="col">Top-Lo score</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr
                key={row.id}
                className={cx('contract-row', row.unusual && 'is-unusual')}
                onClick={() => onOpenContract(row.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onOpenContract(row.id);
                  }
                }}
                tabIndex={0}
                aria-label={`Rank ${row.rank}: ${row.ticker} ${fmtStrike(row.strike)} ${row.type}, Top-Lo score ${row.score.toFixed(1)}`}
              >
                <td className="col-rank"><span className={cx('rank-num', row.rank <= 3 && 'is-podium')}>{String(row.rank).padStart(2, '0')}</span></td>
                <td className="col-ticker">
                  <div className="ticker-cell">
                    <span className="ticker-main">
                      {row.ticker}
                      {row.unusual && <IconFlame size={12} className="uoa-flame" />}
                    </span>
                    <span className="ticker-sub">{row.company}</span>
                  </div>
                </td>
                <td className="col-contract">
                  <div className="contract-main">
                    <span className={cx('side-badge', row.type)}>{row.type === 'call' ? 'CALL' : 'PUT'}</span>
                    <strong>${fmtStrike(row.strike)}</strong>
                  </div>
                  <div className="contract-sub">{fmtExpiry(row.expiry)}{row.flags.length > 0 && <span className="flag-inline"> · {row.flags[0]}</span>}</div>
                </td>
                <td className="num">{fmtPrice(row.bid)}</td>
                <td className="num">{fmtPrice(row.ask)}</td>
                <td className="num">{fmtPrice(row.last)}</td>
                <td className="num">
                  {fmtInt(row.volume)}
                  <span className="num-sub">{row.volumeOiRatio.toFixed(2)}× OI</span>
                </td>
                <td className="num">{fmtInt(row.openInterest)}</td>
                <td className="num">{fmtIv(row.iv)}</td>
                <td className="num">{row.dte}<span className="unit">d</span></td>
                <td className="col-score">
                  <div className="score-cell">
                    <div className="score-top">
                      <strong>{row.score.toFixed(1)}</strong>
                      <span className="score-premium">{fmtCompact(row.premiumSpent)} prem.</span>
                    </div>
                    <div className="score-strip" aria-hidden="true">
                      {row.components.map((c) => (
                        <i key={c.key} style={{ width: `${c.weight * 100}%`, background: c.color, opacity: 0.3 + 0.7 * (c.factorScore / 100) }} />
                      ))}
                    </div>
                    <div className="score-parts">
                      {row.components.map((c) => (
                        <span
                          key={c.key}
                          style={{ color: c.color }}
                          title={`${c.short}: factor ${c.factorScore.toFixed(0)}/100 × weight ${(c.weight * 100).toFixed(0)}% = ${c.points.toFixed(1)} pts`}
                        >
                          {c.short[0]}{Math.round(c.points)}
                        </span>
                      ))}
                    </div>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filtered.length === 0 && (
        <div className="table-empty">
          <span className="empty-icon"><IconArrowDownRight size={22} /></span>
          <strong>No contracts match these filters.</strong>
          <p>Try a different ticker, side or search term.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>Clear filters</button>
        </div>
      )}

      <div className="table-footer">
        <div className="score-legend">
          {['Theta', 'Outcomes', 'Unusual', 'Earnings', 'Sentiment', 'EBITDA'].map((label, index) => (
            <span key={label}>
              <i style={{ background: ['#8fb8ff', '#b8a1ff', '#c9f25c', '#ffc057', '#63d7c3', '#ff9a6e'][index] }} />
              {label}
            </span>
          ))}
          <em>letters in the score cell = points contributed</em>
        </div>
        <div className="pagination">
          <span className="page-info">
            {filtered.length === 0 ? '0' : `${start + 1}–${Math.min(start + filters.pageSize, filtered.length)}`} of {filtered.length}
          </span>
          <label className="page-size">
            <span className="sr-only">Rows per page</span>
            <select value={filters.pageSize} onChange={(event) => onFilters({ pageSize: Number(event.target.value), page: 1 })}>
              {[25, 50, 100].map((size) => <option key={size} value={size}>{size} rows</option>)}
            </select>
          </label>
          <div className="page-buttons">
            <button type="button" className="icon-btn" onClick={() => onFilters({ page: page - 1 })} disabled={page <= 1} aria-label="Previous page"><IconChevronLeft size={16} /></button>
            {pageList(page, totalPages).map((item, index) =>
              item === 'gap' ? (
                <span key={`gap-${index}`} className="page-gap">…</span>
              ) : (
                <button
                  key={item}
                  type="button"
                  className={cx('page-num', item === page && 'is-active')}
                  onClick={() => onFilters({ page: item })}
                  aria-label={`Page ${item}`}
                  aria-current={item === page ? 'page' : undefined}
                >
                  {item}
                </button>
              ),
            )}
            <button type="button" className="icon-btn" onClick={() => onFilters({ page: page + 1 })} disabled={page >= totalPages} aria-label="Next page"><IconChevronRight size={16} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
