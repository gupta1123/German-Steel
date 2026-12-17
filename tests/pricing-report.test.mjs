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

test('prior periods are inclusive and cover year and leap-day boundaries', async () => {
  const { previousPeriod } = await import('../lib/pricing-report.ts');
  assert.deepEqual(previousPeriod(range), {from:'2025-12-21',to:'2025-12-27'});
  assert.deepEqual(previousPeriod({from:'2024-03-01',to:'2024-03-01'}), {from:'2024-02-29',to:'2024-02-29'});
});

test('market analysis compares the same brand and city, retaining counts and reporting gaps', async () => {
  const { marketAnalysis, marketKey } = await import('../lib/pricing-report.ts');
  const prior = [90,95,100,105,110].map((n,i)=>row(i,n));
  prior.push(row(9,400,{city:'Vadodara'}));
  const current = [row(10,110,{regionId:2}),row(11,100,{city:' SURAT ',observationDate:range.to, regionId:2}),
    row(12,590,{competitorBrandId:20,brandName:'Other',createdByEmployeeId:8}),row(13,0),row(14,500,{active:false})];
  const data = marketAnalysis(current,prior);
  assert.equal(data.cells.get(marketKey('10','surat')).average,105);
  assert.equal(data.regions.get('2').count,2);
  assert.deepEqual(data.changes.map(c=>c.delta),[5]);
  assert.deepEqual(data.unusual.map(f=>f.row.id),[10]);
  assert.equal(data.missing[0].city,'Vadodara');
  assert.equal(data.officers[0].count,2);
  assert.equal(data.officers[0].last,range.to);
  assert.equal(data.series.length,3);
  assert.equal(data.series[1]['brand:10'],undefined);
  assert.equal(data.series[0]['brand:20'],590);
  assert.equal(marketAnalysis(current,[]).previous,null);
  assert.equal(marketAnalysis(current,prior.slice(0,4)).unusual.length,0);
});

test('pricing CSV includes all selected rows in order and protects spreadsheet cells', async () => {
  const { pricingCsv } = await import('../lib/pricing-report.ts');
  const prices = Array.from({length:18}, (_,i)=>row(18-i, 53000.25, {remarks:'=2+2',city:'City, district'}));
  const lines = pricingCsv(prices).split('\r\n');
  assert.equal(lines.length,19);
  assert.match(lines[1], /^18,.*53000.25,"City, district".*,'=2\+2$/);
  assert.match(lines.at(-1), /^1,/);
});

test('explorer compares only chosen brands, retains officer and city, and leaves missing values empty', async ()=>{
  const {explorerRows,explorerDays}=await import('../lib/pricing-report.ts');
  const cmp={by:'brand',items:[{label:'Steel Co',value:'10'},{label:'Another',value:'12'}]};
  const prices=[row(1,100),row(2,120),row(3,150,{competitorBrandId:12}),row(4,160,{competitorBrandId:13}),
    row(5,80,{createdByEmployeeId:8}),row(6,115,{observationDate:range.to}),row(7,90,{city:'Rajkot'})];
  const selected=explorerRows(prices,{brand:'10',officer:'7',city:'surat'},cmp);
  assert.deepEqual(selected.map(r=>r.id),[1,2,3,6]);
  const days=explorerDays(selected,cmp);
  assert.equal(days.length,2);
  assert.equal(days[0].values[0].average,110);
  assert.equal(days[0].average,123.33);
  assert.equal(days[0].gap,40);
  assert.equal(days[1].gap,null);
  assert.equal(days[1].values[0].change,5);
  assert.equal(days[1].values[1],null);
  assert.equal(days[1].records[0].id,6);
});
test('city comparison uses normalised city names and raw records for the drawer',async()=>{
  const {explorerRows,explorerDays}=await import('../lib/pricing-report.ts');
  const cmp={by:'city',items:[{label:'Surat',value:'surat'},{label:'Rajkot',value:'rajkot'}]};
  const selected=explorerRows([row(1,95),row(2,108,{city:' Rajkot '}),row(3,0),row(4,110,{competitorBrandId:13})],{...noFilters,brand:'10'},cmp);
  const [day]=explorerDays(selected,cmp);
  assert.deepEqual(day.values.map(v=>v.average),[95,108]);
  assert.equal(day.records.length,2);
  assert.equal(explorerDays(selected,null)[0].values[0].average,101.5);
});

test('brand and city rankings show the rupee gap for closely priced steel', async () => {
  const {priceRanking}=await import('../lib/pricing-report.ts');
  const report=priceReport([60776.47,60511.11,60210.53,59000].map((price,i)=>
    row(i,price,{competitorBrandId:i+1,city:'City '+i})));
  for (const by of ['brand','city']) {
    const ranking=priceRanking(report,by);
    assert.deepEqual(ranking.rows.map(r=>r.delta),[1776.47,1511.11,1210.53,0]);
    assert.equal(ranking.rows[0].width,100);
    assert.ok(ranking.rows[3].width > 97 && ranking.rows[3].width < 98);
    const relative=priceRanking(report,by,'item:'+ranking.rows[2].id);
    assert.deepEqual(relative.rows.map(r=>r.delta),[565.94,300.58,0,-1210.53]);
    assert.deepEqual(relative.rows.map(r=>r.width),ranking.rows.map(r=>r.width));
    assert.equal(priceRanking(report,by,'average').base,report.average);
  }
  const tied=priceRanking(priceReport([row(1,60000),row(2,60000,{competitorBrandId:3})]),'brand');
  assert.ok(tied.rows.every(r=>r.delta===0 && r.width===100));
});

test('ranking bars preserve price ratios even with a high outlier', async () => {
  const {priceRanking}=await import('../lib/pricing-report.ts');
  const prices=[82000,62000,61700,61500,60950];
  const report=priceReport(prices.map((price,i)=>row(i,price,{competitorBrandId:i+1,city:'City '+i})));
  for (const by of ['brand','city']) {
    const ranking=priceRanking(report,by);
    const comparison=priceRanking(report,by,'item:'+ranking.rows[1].id);
    assert.deepEqual(comparison.rows.map(r=>r.width),prices.map(price=>price*100/82000));
    assert.equal(comparison.rows[0].delta,20000);
    assert.equal(comparison.rows[0].percentGap.toFixed(2),'32.26');
    assert.equal(comparison.rows[1].percentGap,0);
  }
});
