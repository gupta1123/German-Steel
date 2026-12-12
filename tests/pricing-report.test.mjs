import test from 'node:test';
import assert from 'node:assert/strict';
import { filterPrices, lastDays, loadPricing, noFilters, priceReport, priceMovement } from '../lib/pricing-report.ts';

const range = lastDays(7, '2026-01-03');
const row = (id, pricePerTon, changes = {}) => ({
  id, pricePerTon, observationDate: range.from, active: true,
  competitorBrandId: 10, brandName: 'Steel Co', city: 'Surat', officerName: 'Asha',
  createdByEmployeeId: 7, ...changes,
});

test('report includes every active page and sorts by observation date within the inclusive period', async t => {
  assert.deepEqual(range, { from: '2025-12-28', to: '2026-01-03' });
  const signal = new AbortController().signal;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, '/api/retail/pricing');
    assert.equal(init.headers.Authorization, 'Bearer demo');
    assert.equal(init.signal, signal);
    assert.equal(searchParams.get('from'), range.from);
    assert.equal(searchParams.get('to'), range.to);
    const page = Number(searchParams.get('page'));
    calls.push(page);
    const content = page === 0 ? [row(1, 100), row(2, 110, { active: false })]
      : [row(3, 120, { observationDate: range.to }), row(4, 125, { observationDate: '2026-01-04' })];
    return Response.json({ content, page, size: 2, totalPages: 2, totalElements: 4 });
  });
  const result = await loadPricing('demo', range, signal);
  assert.deepEqual(calls, [0, 1]);
  assert.deepEqual(result.map(x => x.id), [3, 1]);
});

test('summary uses individual observations, keeps paise and groups by brand across cities', () => {
  const rows = [
    row(1, 51000.01), row(2, 51000.02, { city: 'SURAT' }),
    row(3, 54000, { city: 'Pune', observationDate: range.to }),
    row(4, 56000, { competitorBrandId: 12, brandName: 'Second', observationDate: range.to }),
    row(5, 0),
  ];
  const result = priceReport(rows);
  assert.equal(result.average, 53000.01);
  assert.equal(result.min.id, 1);
  assert.equal(result.max.id, 4);
  assert.equal(result.count, 4);
  assert.equal(result.cities.length, 2);
  assert.deepEqual(result.brands.map(x => [x.id, x.count, x.average]), [['10', 3, 52000.01], ['12', 1, 56000]]);
  assert.deepEqual(result.days.map(x => [x.id, x.average]), [[range.from, 51000.02], [range.to, 55000]]);
  assert.equal(priceReport([]), null);
  assert.equal(priceReport([row(1, 0)]), null);
});

test('combined filters keep the same officer IDs and exact records in the summary', () => {
  const rows = [
    row(1, 1234.25, { remarks: 'Quoted, "with delivery"\nCall back', district: 'South' }),
    row(2, 2700, { createdByEmployeeId: 11 }),
    row(3, 2800, { competitorBrandId: 14 }),
    row(4, 2900, { city: 'Ahmedabad' }),
    row(5, 3200, { remarks: '=1+1' }),
  ];
  const selected = filterPrices(rows, { ...noFilters, officer: '7', city: 'surat', brand: '10' });
  assert.deepEqual(selected.map(x => x.id), [1, 5]);
  assert.equal(priceReport(selected).average, 2217.13);
});

test('price movement compares the first and last reported daily averages across gaps', () => {
  const report = priceReport([
    row(1, 52750, { observationDate: range.to }),
    row(2, 49000), row(3, 51000),
    row(4, 45000, { observationDate: '2026-01-02' }),
  ]);
  const movement = priceMovement(report);
  assert.equal(movement.first.id, range.from);
  assert.equal(movement.latest.id, range.to);
  assert.equal(movement.amount, 2750);
  assert.equal(movement.percent, 5.5);
  assert.equal(priceMovement(priceReport([row(1, 49000), row(2, 50000)])), null);
  assert.equal(priceMovement(priceReport([row(1, 100), row(2, 98.99, { observationDate: range.to })])).amount, -1.01);
});

test('invalid responses, duplicate rows across pages or a failed page do not create partial reports', async t => {
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('<html>login</html>'));
  await assert.rejects(loadPricing('demo', range), /pricing list/);
  mocked.mock.mockImplementation(async url => Response.json({ page: Number(new URL(url).searchParams.get('page')),
    content: [row(1, 100)], totalPages: 2, totalElements: 2 }));
  await assert.rejects(loadPricing('demo', range), /Prices changed/);
  mocked.mock.mockImplementation(async url => new URL(url).searchParams.get('page') === '1'
    ? Response.json({ message: 'Access denied' }, { status: 403 })
    : Response.json({ content: [row(1, 100)], totalPages: 2, totalElements: 2 }));
  await assert.rejects(loadPricing('demo', range), /Access denied/);
});
