import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyVisits, reportCsv, visitCsv } from '../lib/visit-export.ts';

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
