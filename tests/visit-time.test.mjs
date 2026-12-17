import test from 'node:test';
import assert from 'node:assert/strict';
import { formatVisitTime, visitInstant, visitParts } from '../lib/visit-time.ts';

test('visit list and detail agree for UTC, explicit offsets and Indian wall clocks', () => {
  for (const value of ['2026-12-17T05:30:41.243Z', '2026-12-17T11:00:41.243+05:30',
    '2026-12-16T21:30:41-08:00', '2026-12-17T11:00:41']) {
    const parts = visitParts(value);
    assert.deepEqual(parts, { date: '2026-12-17', time: '11:00:41' });
    assert.equal(formatVisitTime(value), '11:00 AM');
    assert.equal(formatVisitTime(parts.time), formatVisitTime(value));
  }
});

test('IST date changes at 18:30 UTC and overnight duration remains correct', () => {
  const start = visitParts('2026-12-31T18:29:30Z');
  const end = visitParts('2027-01-01T00:00:30+05:30');
  assert.deepEqual(start, { date: '2026-12-31', time: '23:59:30' });
  assert.deepEqual(end, { date: '2027-01-01', time: '00:00:30' });
  assert.equal(formatVisitTime(end.time), '12:00 AM');
  assert.equal(visitInstant(end.date + 'T' + end.time) - visitInstant(start.date + 'T' + start.time), 60000);
});

test('legacy visit clocks stay in IST and missing values do not invent times', () => {
  assert.deepEqual(visitParts(null, '2026-12-17', '9:05'), { date: '2026-12-17', time: '09:05:00' });
  assert.equal(formatVisitTime('12:05:00'), '12:05 PM');
  assert.equal(formatVisitTime('18:30'), '6:30 PM');
  assert.equal(formatVisitTime(null), '—');
  assert.equal(formatVisitTime('invalid'), '—');
});

test('employee filters and activity timelines use the Indian calendar day', async () => {
  const { indiaCalendarToday, indiaDayKey } = await import('../lib/visit-time.ts');
  const midnight = '2026-12-31T18:30:00Z';
  const today = indiaCalendarToday(new Date(midnight));
  assert.deepEqual([today.getFullYear(), today.getMonth(), today.getDate()], [2027, 0, 1]);
  assert.equal(indiaDayKey(midnight), '2027-01-01');
  assert.equal(indiaDayKey('2026-12-31T23:59:59+05:30'), '2026-12-31');
  assert.equal(indiaDayKey('2026-12-31'), '2026-12-31');
});
