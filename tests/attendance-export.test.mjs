import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceCsv, reportDates } from '../lib/attendance-export.ts';

const a = { id: 14, firstName: 'Uma', lastName: 'Rao', employeeCode: 'F-14', role: 'RETAIL_FE' };
const b = { id: 15, firstName: 'Anu', lastName: 'K', role: 'MANAGER' };
const day = '2026-01-31';
const log = (id, date = day) => ({ employeeId: id, attendanceDate: date, attendanceStatus: 'ABSENT', visitCount: 0, workedHours: 0 });
const correction = (id, requestedStatus) => ({ id, employeeId: 14, logDate: day, requestedStatus, status: 'APPROVED', requestDate: day });
const pageOf = (content, page = 0, totalPages = 1) => Response.json({ content, page, totalPages, totalElements: content.length * totalPages });

test('date selection includes both endpoints and leap day, rejects missing, invalid, reversed or future dates', () => {
  assert.deepEqual(reportDates(day, day), [day]);
  assert.deepEqual(reportDates('2024-02-28', '2024-03-01'), ['2024-02-28', '2024-02-29', '2024-03-01']);
  for (const [from, to] of [['', day], ['2025-02-29', day], [day, '2026-01-02'], [day, '2026-02-01']]) {
    assert.throws(() => reportDates(from, to, day));
  }
});

test('one day uses all pages for attendance and approvals and keeps only the scoped roster', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams: params } = new URL(url);
    assert.equal(init.headers.Authorization, 'Bearer demo');
    assert.equal(init.method ?? 'GET', 'GET');
    const index = Number(params.get('page'));
    calls.push(index);
    if (pathname.endsWith('/logs/by-date')) {
      assert.equal(params.get('date'), day);
      return pageOf(index ? [log(15), log(99)] : [log(14), log(88)], index, 2);
    }
    assert.equal(pathname, '/api/hr/attendance/requests/by-status');
    assert.equal(params.get('status'), 'APPROVED');
    assert.equal(params.get('from'), day);
    assert.equal(params.get('to'), day);
    return pageOf([correction(index + 1, index ? 'HALF_DAY' : 'FULL_DAY')], index, 2);
  });
  const lines = (await attendanceCsv('demo', [a, b], day, day)).split('\r\n');
  assert.deepEqual(calls, [0, 1, 0, 1]);
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^2026-01-31,15,,Anu K,Manager,Absent,Attendance log,ABSENT,0,0,/);
  assert.match(lines[2], /14,F-14,Uma Rao,Field Executive \(Retail\),Half Day,Approved correction,ABSENT,0,0,/);
});

test('range requests use employee ID and ISO dates, honour joining dates and distinguish missing logs and Sundays', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams: params } = new URL(url);
    assert.equal(params.get('from'), '2026-01-30');
    assert.equal(params.get('to'), '2026-02-03');
    if (pathname.endsWith('/by-status')) {
      assert.equal(params.get('employeeId'), '14');
      return pageOf([correction(1, 'FULL_DAY'), { ...correction(2,'HALF_DAY'), logDate: '2026-02-02', status: 'PENDING' }]);
    }
    assert.equal(pathname, '/api/hr/attendance/logs/by-employee/14');
    return pageOf([log(15), { ...log(14, '2026-02-03'), attendanceStatus: 'PRESENT' }]);
  });
  const csv = await attendanceCsv('demo', [{ ...a, employeeCode: '=123', lastName: 'Rao, "J"', dateOfJoining: day }], '2026-01-30', '2026-02-03');
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 5);
  assert.match(lines[1], /2026-01-31,14,'=123,"Uma Rao, ""J""".*Full Day,Approved correction/);
  assert.match(lines[2], /2026-02-01.*Paid Leave,Sunday/);
  assert.match(lines[3], /2026-02-02.*Absent,No log/);
  assert.match(lines[4], /2026-02-03.*Absent,Attendance log,PRESENT/);
});

test('failed requests and invalid or incomplete pages cannot silently export absences', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Permission denied' }, { status: 403 }));
  await assert.rejects(attendanceCsv('demo', [a], day, day), /Permission denied/);
  mock.mock.mockImplementation(async () => new Response('<html>login</html>'));
  await assert.rejects(attendanceCsv('demo', [a], day, day), /attendance list/);
  mock.mock.mockImplementation(async () => pageOf([log(14)], 1, 2));
  await assert.rejects(attendanceCsv('demo', [a], day, day), /missing/);
  mock.mock.mockImplementation(async url => url.includes('/logs/') ? pageOf([]) : Response.json({}));
  await assert.rejects(attendanceCsv('demo', [a], day, day), /corrections/);
});
