import type { BiasKey } from '../shared/types';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function fmtPrice(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `$${value.toFixed(digits)}`;
}

export function fmtStrike(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function fmtInt(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString('en-US');
}

export function fmtCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function fmtPct(value: number | null | undefined, digits = 1, signed = false): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}%`;
}

export function fmtIv(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

export function fmtSigned(value: number, digits = 1): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}`;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC midnight of the calendar day that holds `nowMs`. */
export function utcDayStart(nowMs: number = Date.now()): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Add calendar months to a UTC day, clamped to the last day of the target month. */
export function addMonthsToUtcDay(dayMs: number, months: number): number {
  const date = new Date(dayMs);
  const year = date.getUTCFullYear();
  const targetMonth = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
  return Date.UTC(year, targetMonth, Math.min(date.getUTCDate(), lastDay));
}

function validUtcDate(year: number, month: number, day: number): number | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return ms;
}

/**
 * Parse the expiration dates the data feeds return: YYYY-MM-DD (with optional time),
 * YYYYMMDD, YYYY-MM (month only), MM/DD/YYYY, and written dates such as "Mar 19, 2027".
 * A month-only value resolves to the last day of that month.
 */
export function parseExpiryDate(raw: string): { ms: number; monthOnly: boolean } | null {
  const text = (raw || '').trim();
  if (!text) return null;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(text);
  if (match) {
    const ms = validUtcDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return ms == null ? null : { ms, monthOnly: false };
  }
  match = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (match) {
    const ms = validUtcDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return ms == null ? null : { ms, monthOnly: false };
  }
  match = /^(\d{4})-(\d{1,2})$/.exec(text);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) return null;
    return { ms: Date.UTC(year, month, 0), monthOnly: true };
  }
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (match) {
    const ms = validUtcDate(Number(match[3]), Number(match[1]), Number(match[2]));
    return ms == null ? null : { ms, monthOnly: false };
  }
  if (/[a-z]/i.test(text)) {
    const parsed = Date.parse(text);
    if (Number.isFinite(parsed)) {
      const date = new Date(parsed);
      return { ms: Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()), monthOnly: false };
    }
  }
  return null;
}

/** Plain-English time from today: "today", "in 3 days", "in 2 weeks", "in 3 months", "in 1 year", "in 15 months". */
export function relativeFromNow(days: number | null | undefined): string {
  if (days == null || !Number.isFinite(days)) return '';
  const d = Math.round(days);
  if (d < 0) return d === -1 ? 'yesterday' : `${Math.abs(d)} days ago`;
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d < 7) return `in ${d} days`;
  if (d < 30) {
    const weeks = Math.max(1, Math.round(d / 7));
    return `in ${weeks} week${weeks === 1 ? '' : 's'}`;
  }
  const months = Math.round(d / 30.4375);
  if (months <= 1) return 'in 1 month';
  if (months === 12) return 'in 1 year';
  if (months < 24) return `in ${months} months`;
  const years = Math.max(2, Math.round(months / 12));
  return `in ${years} years`;
}

/** Plain-English expiry phrase: "expires today", "expires tomorrow", "in 2 weeks", "in 15 months". */
export function relativeExpiry(days: number | null | undefined): string {
  if (days == null || !Number.isFinite(days)) return '';
  const d = Math.round(days);
  if (d < -1) return `expired ${Math.abs(d)} days ago`;
  if (d === -1) return 'expired yesterday';
  if (d === 0) return 'expires today';
  if (d === 1) return 'expires tomorrow';
  return relativeFromNow(d);
}

export interface ExpiryInfo {
  ok: boolean;
  raw: string;
  monthOnly: boolean;
  /** UTC midnight of the expiry date (last day of the month for a month-only value). */
  ms: number | null;
  /** Readable date: "Mar 19, 2027", "Mar 2027", or the raw value when it cannot be read. */
  dateLabel: string;
  /** Full calendar days from today (UTC) to the expiry date. */
  daysLeft: number | null;
  /** "expires today", "expires tomorrow", "in 2 weeks", "in 15 months". */
  relative: string;
}

/** Real date plus plain-English time from now for an option expiration date. */
export function expiryInfo(iso: string, nowMs: number = Date.now()): ExpiryInfo {
  const raw = (iso || '').trim();
  const parsed = parseExpiryDate(raw);
  if (!parsed) {
    return { ok: false, raw, monthOnly: false, ms: null, dateLabel: raw || 'Unknown', daysLeft: null, relative: '' };
  }
  const date = new Date(parsed.ms);
  const month = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const dateLabel = parsed.monthOnly
    ? `${month} ${date.getUTCFullYear()}`
    : `${month} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
  const daysLeft = Math.round((parsed.ms - utcDayStart(nowMs)) / DAY_MS);
  return {
    ok: true,
    raw,
    monthOnly: parsed.monthOnly,
    ms: parsed.ms,
    dateLabel,
    daysLeft,
    relative: relativeExpiry(daysLeft),
  };
}

/** One clear sentence for an option expiration, e.g. "Option expires Mar 19, 2027 · in 3 months". */
export function expirySentence(info: ExpiryInfo): string {
  if (!info.ok) return `Expiry date “${info.dateLabel}” is not a standard calendar date`;
  if (info.daysLeft != null && info.daysLeft <= 1) {
    return `Option ${info.relative} · ${info.dateLabel}${info.monthOnly ? ' (month only)' : ''}`;
  }
  return `Option expires ${info.dateLabel} · ${info.relative}${info.monthOnly ? ' (approx.)' : ''}`;
}

export function fmtDateLong(iso: string): string {
  const date = new Date(iso.length <= 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  const opts: Intl.DateTimeFormatOptions = iso.length <= 10
    ? { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' };
  return date.toLocaleString('en-US', opts);
}

export function fmtTimeET(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York', timeZoneName: 'short' });
}

export function fmtTimeOnlyET(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'America/New_York' });
}

export function fmtRelative(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function ageLabel(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

export function biasClass(key: BiasKey): string {
  return `bias-${key}`;
}

export function strategyName(type: 'call' | 'put'): string {
  return type === 'call' ? 'Call' : 'Put';
}

/** Simple US cash-session check in New York time. Holidays are not modelled. */
export function marketSession(now: Date): { open: boolean; label: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
  const weekday = get('weekday');
  const hour = Number(get('hour'));
  const minute = Number(get('minute'));
  const minutes = hour * 60 + minute;
  const weekend = weekday === 'Sat' || weekday === 'Sun';
  const open = !weekend && minutes >= 570 && minutes < 960;
  return { open, label: open ? 'US market open' : weekend ? 'Weekend · market closed' : minutes < 570 ? 'Pre-market · US session closed' : 'After hours · US session closed' };
}
