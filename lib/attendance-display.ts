import type { ApprovalRequest } from './approvals-api.ts';
import type { AttendanceLog } from './attendance-api.ts';

export const approvalOrder = (left: ApprovalRequest, right: ApprovalRequest) =>
  String(left.actionDate || left.requestDate || '').localeCompare(String(right.actionDate || right.requestDate || '')) || left.id - right.id;

export const isApprovedCorrection = (request: ApprovalRequest) =>
  request.status.toUpperCase() === 'APPROVED' && ['FULL_DAY', 'HALF_DAY'].includes(request.requestedStatus.toUpperCase());

export function applyApprovedAttendanceRequests(logs: AttendanceLog[], requests: ApprovalRequest[]): AttendanceLog[] {
  const key = (employeeId: number, date: string) => `${employeeId}:${date.slice(0, 10)}`;
  const byDay = new Map(logs.map((log) => [key(log.employeeId, log.attendanceDate || log.date || log.checkinDate), { ...log }]));
  const approved = requests.filter(isApprovedCorrection).sort(approvalOrder);
  for (const request of approved) {
    const date = request.logDate.slice(0, 10);
    if (!date) continue;
    const dateKey = key(request.employeeId, date);
    const existing = byDay.get(dateKey);
    byDay.set(dateKey, {
      ...existing,
      id: existing?.id ?? `approved-${request.id}`,
      employeeId: request.employeeId,
      employeeName: existing?.employeeName || request.employeeName,
      attendanceDate: date,
      date,
      checkinDate: date,
      checkoutDate: existing?.checkoutDate ?? null,
      attendanceStatus: request.requestedStatus.toUpperCase(),
    });
  }
  return [...byDay.values()];
}

// Keep the calendar and date-wise export on the same business rules.
export function calendarStatus(status: string) {
  const value = status.trim().toLowerCase().replaceAll('_', ' ');
  if (value === 'present') return 'absent';
  if (['paid leave', 'leave', 'week off', 'holiday'].includes(value)) return 'paid';
  return value;
}

export const formatStatusLabel = (status: string): string => {
  switch (status) {
    case 'full day': return 'Full Day';
    case 'present': return 'Absent'; // Present is treated as Absent per business requirements
    case 'half day': return 'Half Day';
    case 'absent': return 'Absent';
    case 'paid': return 'Paid Leave';
    case 'activity': return 'Activity';
    default:
      return status
        .split(' ')
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
  }
};
