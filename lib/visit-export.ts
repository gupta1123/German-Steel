import { csvText } from './csv.ts';
import { getApiErrorMessage } from './api-error.ts';
import type { RecordType } from './reports-api.ts';
import { loadVisitReportRows } from './visit-report.ts';
import { visitsApi, hasVisitTime, resolveVisitCity, resolveVisitClient, type CommonVisitRow, type CommonVisitsParams } from './visits-api.ts';

export type ReportField = { key: string; label: string };
type DailyOptions = { date: string; recordType: RecordType; fields?: string[] };
const base = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://ec2-18-211-58-135.compute-1.amazonaws.com:8081';

async function dailyRequest(token: string, path: string, init: RequestInit = {}) {
  if (!token) throw new Error('Sign in to access your report.');
  const response = await fetch(`${base}/api/reports/daily${path.startsWith('?') ? '' : '/'}${path}`, {
    ...init, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: path.startsWith('custom/download') ? 'text/csv' : 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if ((path === 'fields' || path === 'field-settings') && [404, 405].includes(response.status)) {
    throw new MissingDailySettings();
  }
  if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Unable to load your daily visit report.'));
  return response;
}

class MissingDailySettings extends Error {
  constructor() { super('Daily report settings are unavailable on this server.'); }
}

function validateSelection(fields: string[]) {
  if (!Array.isArray(fields) || !fields.length || new Set(fields).size !== fields.length ||
      fields.some(key => typeof key !== 'string' || !key.trim() || key.includes(','))) {
    throw new Error('Select at least one column and use each column only once.');
  }
}

function dailyQuery({ date, recordType, fields }: DailyOptions) {
  const params = new URLSearchParams({ date, recordType });
  if (fields) {
    validateSelection(fields);
    params.set('fields', fields.join(','));
  }
  return params;
}

// Daily reports belong to the authenticated employee, regardless of any dashboard filters.
export const dailyVisits = {
  async settings(token: string, signal?: AbortSignal) {
    const [catalog, settings] = await Promise.all(['fields', 'field-settings'].map(async path => {
      try {
        return await (await dailyRequest(token, path, { signal })).json();
      } catch (error) {
        if (error instanceof MissingDailySettings) return undefined;
        throw error;
      }
    }));
    if (catalog === undefined || settings === undefined) {
      return { fields: dailyColumns, saved: null, legacy: true };
    }
    if (!Array.isArray(catalog) || catalog.some(field => !field?.label || typeof field.label !== 'string')) {
      throw new Error('The server returned an invalid report column list.');
    }
    const fields: ReportField[] = catalog;
    const keys = fields.map(field => field.key);
    validateSelection(keys);
    const saved: string[] | null = settings.fields;
    if (saved !== null) {
      validateSelection(saved);
    }
    return { fields, saved, legacy: false };
  },
  async legacyRows(token: string, { date, recordType }: DailyOptions) {
    const response = await dailyRequest(token, `?${dailyQuery({ date, recordType })}`);
    const data = await response.json();
    if (!Array.isArray(data.visits)) throw new Error('The server returned an invalid daily report.');
    return data.visits.map((row: CommonVisitRow) => ({
      ...visitValues(row), reportDate: data.reportDate, employeeId: data.employeeId, employeeName: data.employeeName,
    })) as Record<string, unknown>[];
  },
  async save(token: string, fields: string[]) {
    validateSelection(fields);
    await dailyRequest(token, 'field-settings', { method: 'PUT', body: JSON.stringify({ fields }) });
  },
  async reset(token: string) {
    await dailyRequest(token, 'field-settings', { method: 'DELETE' });
  },
  async preview(token: string, options: DailyOptions): Promise<Record<string, unknown>[]> {
    const response = await dailyRequest(token, `custom?${dailyQuery(options)}`);
    const data = await response.json();
    if (!Array.isArray(data.visits)) throw new Error('The server returned an invalid visit report.');
    return data.visits;
  },
  async download(token: string, options: DailyOptions) {
    const response = await dailyRequest(token, `custom/download?${dailyQuery(options)}`);
    if (!response.headers.get('content-type')?.includes('text/csv')) throw new Error('The server did not return a CSV file.');
    const blob = await response.blob();
    if (!/\r?\n\s*\S/.test(await blob.text())) throw new Error(noVisits);
    return blob;
  },
};

export const visitColumns: ReportField[] = [
  ['customerName', 'Customer Name'], ['clientType', 'Client Type'], ['city', 'City'],
  ['employeeName', 'Executive'], ['scheduledDate', 'Date'], ['status', 'Status'],
  ['purpose', 'Purpose'], ['checkin', 'Visit Start'], ['checkout', 'Visit End'], ['state', 'State'],
  ['visitId', 'Visit ID'], ['visitType', 'Visit Type'], ['employeeId', 'Employee ID'],
  ['customerId', 'Customer ID'], ['district', 'District'], ['outcome', 'Outcome'],
  ['durationMinutes', 'Duration Minutes'], ['purposeCode', 'Purpose Code'],
  ['discussionSummary', 'Discussion Summary'], ['nextAction', 'Next Action'], ['nextActionDate', 'Next Action Date'],
].map(([key, label]) => ({ key, label }));

// Match the original /daily/download column order when the custom API is unavailable.
export const dailyColumns: ReportField[] = [
  ['reportDate', 'Report Date'], ['employeeId', 'Employee ID'], ['employeeName', 'Employee Name'],
  ['visitId', 'Visit ID'], ['visitType', 'Visit Type'], ['customerId', 'Customer ID'],
  ['customerName', 'Customer Name'], ['city', 'City'], ['district', 'District'], ['state', 'State'],
  ['scheduledDate', 'Scheduled Date'], ['checkin', 'Check-in'], ['checkout', 'Checkout'],
  ['durationMinutes', 'Duration Minutes'], ['purposeCode', 'Purpose Code'], ['purpose', 'Purpose'],
  ['outcome', 'Outcome'], ['discussionSummary', 'Discussion Summary'], ['nextAction', 'Next Action'],
].map(([key, label]) => ({ key, label }));

export function visitValues(row: CommonVisitRow, employeeName?: (id: number) => string | undefined): Record<string, unknown> {
  const client = resolveVisitClient(row);
  const city = resolveVisitCity(row);
  const start = [row.actualCheckinAt, row.checkinTime].find(hasVisitTime);
  const end = [row.actualCheckoutAt, row.checkoutTime].find(hasVisitTime);
  const executive = [row.assignedEmployeeName, row.employeeName].find(name => name?.trim() && name.trim() !== '—');
  const employeeId = row.assignedEmployeeId ?? row.employeeId;
  const elapsed = start && end ? Date.parse(end) - Date.parse(start) : NaN;
  return {
    customerName: client.name, clientType: { RETAIL: 'Retail', INSTITUTION: 'Institution', PROJECT: 'Project', UNKNOWN: '' }[client.kind],
    city: city === '—' ? '' : city, state: row.locationState || row.state, district: row.locationDistrict,
    employeeId, employeeName: executive || (employeeId != null ? employeeName?.(employeeId) : ''),
    scheduledDate: row.scheduledVisitDate || row.visit_date, visitId: row.id, visitType: row.visitType,
    customerId: row.clientAccountId ?? row.institutionId ?? row.projectId,
    status: row.active === false ? 'Cancelled' : start && end ? 'Completed' : start ? 'Ongoing' : 'Assigned',
    checkin: start, checkout: end, purposeCode: row.purposeCode, purpose: row.purposeText || row.purpose,
    durationMinutes: Number.isFinite(elapsed) ? Math.trunc(elapsed / 60000) : null,
    outcome: row.outcome,
    discussionSummary: row.discussionSummary, nextAction: row.nextActionText, nextActionDate: row.nextActionDate,
  };
}

const noVisits = 'No visits match this selection. Try another date or filter.';

export type VisitFilters = Omit<CommonVisitsParams, 'page' | 'size'>;

export function filteredVisitRows(token: string, filters: VisitFilters) {
  return loadVisitReportRows(page => visitsApi.getCommonVisits(token, {
    ...filters, page, size: 100,
  }));
}

export async function dailyListRows(token: string, { date, recordType }: DailyOptions,
  employeeName?: (id: number) => string | undefined) {
  const visitType = {
    ALL: undefined, RETAIL: 'DEALER_VISIT', INSTITUTION: 'INSTITUTIONAL_VISIT', PROJECT: 'PROJECT_SITE_VISIT',
  } as const;
  const visits = await loadVisitReportRows(page => visitsApi.getCommonVisits(token, {
    from: date, to: date, page, size: 100, visitType: visitType[recordType],
  }));
  return visits.map(row => ({ ...visitValues(row, employeeName), reportDate: date }));
}

export function reportCsv(rows: Record<string, unknown>[], keys: string[], fields: ReportField[]) {
  validateSelection(keys);
  const labels = new Map(fields.map(field => [field.key, field.label]));
  if (keys.some(key => !labels.has(key))) throw new Error('Unknown visit report column.');
  if (!rows.length) throw new Error(noVisits);
  return csvText(keys.map(key => labels.get(key)), rows.map(row => keys.map(key => row[key])));
}

export function visitCsv(rows: CommonVisitRow[], keys: string[], employeeName?: (id: number) => string | undefined) {
  return reportCsv(rows.map(row => visitValues(row, employeeName)), keys, visitColumns);
}
