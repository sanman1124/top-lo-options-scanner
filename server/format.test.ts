import assert from 'node:assert/strict';
import test from 'node:test';
import { addMonthsToUtcDay, expiryInfo, parseExpiryDate, utcDayStart } from '../src/format';

const now = Date.UTC(2026, 11, 25, 15, 30); // Dec 25, 2026

test('expiry dates show a real date and plain-English time from now', () => {
  const twoWeeks = expiryInfo('2027-01-08', now);
  assert.equal(twoWeeks.dateLabel, 'Jan 8, 2027');
  assert.equal(twoWeeks.daysLeft, 14);
  assert.equal(twoWeeks.relative, 'in 2 weeks');

  const far = expiryInfo('2028-03-25', now);
  assert.equal(far.dateLabel, 'Mar 25, 2028');
  assert.equal(far.relative, 'in 15 months');

  assert.equal(expiryInfo('2026-12-25', now).relative, 'expires today');
  assert.equal(expiryInfo('2026-12-26', now).relative, 'expires tomorrow');
  assert.equal(expiryInfo('2026-12-28', now).relative, 'in 3 days');
  assert.equal(expiryInfo('2027-01-24', now).relative, 'in 1 month');
  assert.equal(expiryInfo('2027-03-25', now).relative, 'in 3 months');
  assert.equal(expiryInfo('2027-12-25', now).relative, 'in 1 year');
  assert.equal(expiryInfo('2026-12-22', now).relative, 'expired 3 days ago');
});

test('month-only and unusual expiries are handled gracefully', () => {
  const march = expiryInfo('2027-03', now);
  assert.equal(march.ok, true);
  assert.equal(march.monthOnly, true);
  assert.equal(march.dateLabel, 'Mar 2027');
  assert.equal(march.ms, Date.UTC(2027, 2, 31));
  assert.equal(march.daysLeft, 96);
  assert.equal(march.relative, 'in 3 months');

  assert.equal(parseExpiryDate('20270319')?.ms, Date.UTC(2027, 2, 19));
  assert.equal(parseExpiryDate('3/19/2027')?.ms, Date.UTC(2027, 2, 19));
  assert.equal(parseExpiryDate('Mar 19, 2027')?.ms, Date.UTC(2027, 2, 19));
  assert.equal(parseExpiryDate('2027-02-30'), null);

  const odd = expiryInfo('weekly', now);
  assert.equal(odd.ok, false);
  assert.equal(odd.dateLabel, 'weekly');
  assert.equal(odd.relative, '');
});

test('expiry windows use real calendar dates', () => {
  const today = utcDayStart(now);
  assert.equal(addMonthsToUtcDay(today, 1), Date.UTC(2027, 0, 25));
  assert.equal(addMonthsToUtcDay(Date.UTC(2027, 0, 31), 1), Date.UTC(2027, 1, 28));
});
