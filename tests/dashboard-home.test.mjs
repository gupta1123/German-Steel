import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardApi } from '../lib/dashboard-api.ts';
import { employeeHomeMarker } from '../lib/employee-locations.ts';

test('scoped employee list maps saved homes independently of GPS or visit history', async t => {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const request = new URL(url);
    assert.equal(request.pathname, '/api/common/employees');
    assert.equal(request.searchParams.get('managerId'), '7');
    assert.equal(init.headers.Authorization, 'Bearer test');
    return Response.json({ content: [
      { id: 1, houseLatitude: '18.52', houseLongitude: '73.85' },
      { id: 2, homeLatitude: 19, homeLongitude: 74 },
      { id: 3, latitude: 20, longitude: 75 },
      { id: 4, houseLatitude: 18, homeLongitude: 73 },
      { id: 5, houseLatitude: 0, houseLongitude: 0 },
      { id: 6, houseLatitude: 91, houseLongitude: 73 },
    ] });
  });
  const employees = await dashboardApi.getEmployees('test', { managerId: 7 });
  const markers = employees.map(employee => employeeHomeMarker({ ...employee, name: 'Employee' }));
  assert.deepEqual(markers.map(marker => marker && [marker.employeeId, marker.type, marker.lat, marker.lng]), [
    [1, 'house', 18.52, 73.85], [2, 'house', 19, 74], null, null, null, null,
  ]);
});

test('selected profile returns the matching saved home and forwards cancellation', async t => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).pathname, '/api/common/employees/42');
    assert.equal(init.headers.Authorization, 'Bearer test');
    assert.equal(init.signal, controller.signal);
    return Response.json({ data: { id: 42, houseLatitude: 12.9, houseLongitude: 77.6 } });
  });
  assert.deepEqual(await dashboardApi.getEmployeeHome('test', 42, controller.signal), {
    houseLatitude: 12.9, houseLongitude: 77.6,
  });
});

test('missing home, mismatched employee and denied profile are distinct', async t => {
  const responses = [
    Response.json({ id: 42, houseLatitude: null, houseLongitude: null }),
    Response.json({ id: 43, houseLatitude: 12, houseLongitude: 77 }),
    Response.json({ message: 'Forbidden' }, { status: 403 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  assert.deepEqual(await dashboardApi.getEmployeeHome('test', 42), { houseLatitude: null, houseLongitude: null });
  await assert.rejects(dashboardApi.getEmployeeHome('test', 42), /does not match/);
  await assert.rejects(dashboardApi.getEmployeeHome('test', 42), { status: 403 });
});

test('employee trail keeps visit context and event times for map popups', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ points: [
    { type: 'CHECKOUT', visitId: 12, customerName: 'Dealer', latitude: 23, longitude: 72, timestamp: '2026-12-03T10:05:00+05:30' }
  ] }));
  const [point] = await dashboardApi.getLocationHistory('test', 42, '2026-12-01', '2026-12-17');
  assert.deepEqual([point.visitId, point.customerName, point.provider, point.capturedAt], [12, 'Dealer', 'CHECKOUT', '2026-12-03T10:05:00+05:30']);
});
