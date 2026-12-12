import { attendanceApi, type AttendanceLog } from './attendance-api.ts';
import { approvalsApi } from './approvals-api.ts';
import { applyApprovedAttendanceRequests, calendarStatus, formatStatusLabel, isApprovedCorrection } from './attendance-display.ts';
import { getEmployeeFullRoleLabel } from './employee-role.ts';
import { csvText } from './csv.ts';
import type { TeamEmployee } from './teams-api.ts';

export type AttendanceEmployee = Pick<TeamEmployee, 'id' | 'firstName' | 'lastName' | 'role' | 'dateOfJoining'> & { employeeCode?: string };
export const indiaToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());

export function reportDates(from: string, to: string, today = indiaToday()) {
  const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  if (!valid(from) || !valid(to)) throw new Error('Choose a valid date.');
  if (from > to) throw new Error('End date must be on or after the start date.');
  if (to > today) throw new Error('Attendance is available through today only.');
  const dates: string[] = [];
  // ISO calendar dates are iterated in UTC, independent of the browser's time zone.
  for (let time = Date.parse(from); time <= Date.parse(to); time += 86400000) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

type Page<T> = { content: T[]; number: number; totalPages: number; totalElements: number };

async function allPages<T>(load: (page: number) => Promise<Page<T>>) {
  const rows: T[] = [];
  for (let page = 0; ; page++) {
    const result = await load(page);
    if (result.number !== page || (page + 1 < result.totalPages && !result.content.length)) {
      throw new Error('An attendance page was missing. Please retry.');
    }
    rows.push(...result.content);
    if (page + 1 >= result.totalPages) {
      if (result.totalElements && rows.length !== result.totalElements) {
        throw new Error('Attendance records changed during download. Please retry.');
      }
      return rows;
    }
  }
}

// Limit concurrent requests even when the active directory spans many pages.
export async function inBatches<T, R>(items: T[], load: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let offset = 0; offset < items.length; offset += 6) {
    results.push(...await Promise.all(items.slice(offset, offset + 6).map(load)));
  }
  return results;
}

export async function attendanceCsv(token: string, employees: AttendanceEmployee[], from: string, to: string, signal?: AbortSignal) {
  if (!token) throw new Error('Sign in to download attendance.');
  const dates = reportDates(from, to);
  if (!employees.length) throw new Error('No employees match the selected filters.');
  const roster = new Map(employees.map(employee => [employee.id, employee]));
  const name = (employee: AttendanceEmployee) => `${employee.firstName} ${employee.lastName}`.trim();
  const ordered = [...roster.values()].sort((a, b) => name(a).localeCompare(name(b)) || a.id - b.id);
  const inScope = (id: number, day: string) => {
    if (!roster.has(id)) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('An attendance record has an invalid date.');
    return day >= from && day <= to;
  };
  const logs: AttendanceLog[] = [];
  // Short periods are cheaper by date. For an individual or a long period use the range endpoint.
  if (dates.length < ordered.length) {
    const pages = await inBatches(dates, async date => {
      const rows = await allPages(page => attendanceApi.getByDate(token, date, page, 100, signal));
      return rows.filter(log => inScope(log.employeeId, log.attendanceDate.slice(0, 10)) && log.attendanceDate.slice(0, 10) === date);
    });
    for (const rows of pages) logs.push(...rows);
  } else {
    const pages = await inBatches(ordered, async employee => {
      const rows = await allPages(page => attendanceApi.getByEmployee(token, employee.id, from, to, page, 100, signal));
      return rows.filter(log => log.employeeId === employee.id && inScope(log.employeeId, log.attendanceDate.slice(0, 10)));
    });
    for (const rows of pages) logs.push(...rows);
  }

  const approvals = await allPages(page => approvalsApi.getByStatus(token, 'APPROVED', page, 100, {
    from, to, employeeId: ordered.length === 1 ? ordered[0].id : undefined, signal,
  }));
  const requests = approvals.filter(r => inScope(r.employeeId, r.logDate.slice(0, 10)));
  const corrected = applyApprovedAttendanceRequests(logs, requests);
  const key = (id: number, day: string) => `${id}:${day.slice(0, 10)}`;
  const byDay = new Map(corrected.map(log => [key(log.employeeId, log.attendanceDate), log]));
  const original = new Map(logs.map(log => [key(log.employeeId, log.attendanceDate), log.attendanceStatus]));
  const approved = new Set(requests.filter(isApprovedCorrection).map(r => key(r.employeeId, r.logDate)));

  const rows: unknown[][] = [];
  for (const date of dates) {
    const sunday = new Date(date).getUTCDay() === 0;
    for (const employee of ordered) {
      if (employee.dateOfJoining && employee.dateOfJoining.slice(0, 10) > date) continue;
      const id = key(employee.id, date);
      const log = byDay.get(id);
      const status = sunday ? 'paid' : calendarStatus(log?.attendanceStatus || 'absent');
      const source = sunday ? 'Sunday' : approved.has(id) ? 'Approved correction' : log ? 'Attendance log' : 'No log';
      rows.push([date, employee.id, employee.employeeCode, name(employee), getEmployeeFullRoleLabel(employee.role),
        formatStatusLabel(status), source, original.get(id), log?.visitCount, log?.workedHours, log?.vehicleType]);
    }
  }
  if (!rows.length) throw new Error('No employees had joined during the selected period.');
  return csvText(['Date', 'Employee ID', 'Employee Code', 'Employee Name', 'Role', 'Attendance',
    'Source', 'Recorded Status', 'Visits', 'Hours Worked', 'Vehicle'], rows);
}
