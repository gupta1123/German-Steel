import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyColumns, dailyListRows, dailyVisits, filteredVisitRows, reportCsv, visitColumns, visitCsv, visitValues } from '../lib/visit-export.ts';

const query = { date: '2026-12-11', recordType: 'INSTITUTION' };
test('personal reports preserve order, can override once, and never send an officer ID', async t => {
  const calls = [];
  const catalog = [{ key: 'visitId', label: 'Visit ID' }, { key: 'customerName', label: 'Customer' }];
  const saved = ['customerName', 'visitId'];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(init.headers.Authorization, 'Bearer token');
    assert.ok(pathname.startsWith('/api/reports/daily/'));
    assert.equal(searchParams.has('employeeId'), false);
    calls.push([init.method ?? 'GET', pathname, init.body, searchParams.get('fields')]);
    if (pathname.endsWith('/fields')) return Response.json(catalog);
    if (pathname.endsWith('/field-settings')) {
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      return Response.json({ fields: saved });
    }
    assert.equal(searchParams.get('recordType'), 'INSTITUTION');
    assert.equal(searchParams.get('date'), query.date);
    if (pathname.endsWith('/custom')) return Response.json({ visits: [{ visitId: 42 }] });
    return new Response('Visit ID\n42', { headers: { 'Content-Type': 'text/csv;charset=utf-8' } });
  });
  assert.deepEqual(await dailyVisits.settings('token'), { fields: catalog, saved, legacy: false });
  await dailyVisits.save('token', saved);
  assert.deepEqual(await dailyVisits.preview('token', { ...query, fields: ['visitId'] }), [{ visitId: 42 }]);
  assert.equal(await (await dailyVisits.download('token', query)).text(), 'Visit ID\n42');
  await dailyVisits.download('token', { ...query, fields: saved });
  await dailyVisits.reset('token');
  assert.deepEqual(calls.slice(2), [
    ['PUT', '/api/reports/daily/field-settings', JSON.stringify({ fields: saved }), null],
    ['GET', '/api/reports/daily/custom', undefined, 'visitId'],
    ['GET', '/api/reports/daily/custom/download', undefined, null],
    ['GET', '/api/reports/daily/custom/download', undefined, 'customerName,visitId'],
    ['DELETE', '/api/reports/daily/field-settings', undefined, null],
  ]);
});

test('empty and duplicate columns do not reach the API and errors never download as CSV', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Missing permission' }, { status: 403 }));
  await assert.rejects(dailyVisits.save('token', []), /at least one/);
  await assert.rejects(dailyVisits.download('token', { ...query, fields: ['city', 'city'] }), /only once/);
  assert.equal(mock.mock.callCount(), 0);
  await assert.rejects(dailyVisits.download('token', query), /Missing permission/);
  mock.mock.mockImplementation(async () => Response.json({ error: 'Invalid response' }));
  await assert.rejects(dailyVisits.download('token', query), /CSV/);
});

test('filtered visit CSV contains only chosen columns, escapes cells and respects the officer snapshot', () => {
  const rows = [{ id: 10, assignedEmployeeId: 2, active: false, visitType: 'PROJECT_SITE_VISIT', projectId: 94,
    purpose: 'Meeting, "follow up"\nFeedback', discussionSummary: '=1+2' }];
  assert.equal(visitCsv(rows, ['purpose', 'status', 'employeeName', 'customerId', 'discussionSummary'], () => 'Uma'),
    'Purpose,Status,Executive,Customer ID,Discussion Summary\r\n"Meeting, ""follow up""\nFeedback",Cancelled,Uma,94,\'=1+2');
  assert.throws(() => visitCsv(rows, ['unknown']), /Unknown/);
});

test('older daily API supports a one-off export without changing employee or storing preferences', async t => {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(init.method ?? 'GET', 'GET');
    if (pathname !== '/api/reports/daily') return new Response(null, { status: 404 });
    assert.deepEqual(Object.fromEntries(searchParams), query);
    return Response.json({ employeeId: 8, employeeName: 'Asha', reportDate: query.date,
      visits: [{ id: 22, actualCheckinAt: '2026-12-11T10:00:00+05:30', actualCheckoutAt: '2026-12-11T10:45:00+05:30' }] });
  });
  const { legacy, fields } = await dailyVisits.settings('token');
  assert.equal(legacy, true);
  assert.equal(fields.length, 19);
  const rows = await dailyVisits.legacyRows('token', { ...query, fields: ['employeeId'] });
  assert.equal(reportCsv(rows, ['employeeId', 'visitId', 'durationMinutes'], fields),
    'Employee ID,Visit ID,Duration Minutes\r\n8,22,45');
});

test('daily Visit List exports use one day across pages and preserve each employee', async t => {
  const date = '2026-12-17';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, '/api/common/visits');
    assert.equal(init.headers.Authorization, 'Bearer token');
    assert.equal(searchParams.get('from'), date);
    assert.equal(searchParams.get('to'), date);
    assert.equal(searchParams.has('assignedEmployeeId'), false);
    calls.push(searchParams.get('visitType'));
    const page = Number(searchParams.get('page'));
    return Response.json({ number: page, last: page === 1, totalPages: 2, totalElements: 2,
      content: [{ id: 100 + page, assignedEmployeeId: 8 + page, scheduledVisitDate: date,
        assignedEmployeeName: page ? 'Uma' : undefined }] });
  });
  const rows = await dailyListRows('token', { date, recordType: 'ALL' }, id => id === 8 ? 'Asha' : undefined);
  assert.equal(reportCsv(rows, ['reportDate', 'employeeName', 'visitId'], dailyColumns),
    'Report Date,Employee Name,Visit ID\r\n2026-12-17,Asha,100\r\n2026-12-17,Uma,101');
  await dailyListRows('token', { date, recordType: 'INSTITUTION' });
  assert.deepEqual(calls, [null, null, 'INSTITUTIONAL_VISIT', 'INSTITUTIONAL_VISIT']);
});

test('empty visit reports cannot produce header-only downloads', async t => {
  assert.throws(() => reportCsv([], ['visitId'], dailyColumns), /No visits/);
  t.mock.method(globalThis, 'fetch', async () =>
    new Response('Visit ID,Customer Name\r\n', { headers: { 'Content-Type': 'text/csv' } }));
  await assert.rejects(dailyVisits.download('token', query), /No visits/);
});

test('Visit List preview and CSV preserve all filters on every page of a date range', async t => {
  const filters = { from: '2026-12-10', to: '2026-12-17', q: 'A & B', outcome: 'ORDER_BOOKED',
    visitType: 'DEALER_VISIT', assignedEmployeeId: 42 };
  const pages = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, '/api/common/visits');
    for (const [key, value] of Object.entries(filters)) assert.equal(searchParams.get(key), String(value));
    const page = Number(searchParams.get('page'));
    pages.push(page);
    return Response.json({ number: page, last: page === 1, totalPages: 2, totalElements: 2,
      content: [{ id: 101 + page, assignedEmployeeId: 42, scheduledVisitDate: page ? filters.to : filters.from }] });
  });
  const rows = (await filteredVisitRows('token', filters)).map(row => visitValues(row, () => 'Asha'));
  assert.deepEqual(pages, [0, 1]);
  assert.equal(reportCsv(rows, ['scheduledDate', 'visitId', 'employeeName'], visitColumns),
    'Date,Visit ID,Executive\r\n2026-12-10,101,Asha\r\n2026-12-17,102,Asha');
});
