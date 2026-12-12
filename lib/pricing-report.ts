import { RetailAPI, type RetailPricing } from './retail-api.ts';

export type PriceRow = RetailPricing & { officerName: string };
export type PriceFilters = { brand: string; city: string; officer: string };
export type PriceRange = { from: string; to: string };
export const noFilters: PriceFilters = { brand: '', city: '', officer: '' };
export const pricingToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());

export function lastDays(count: number, to = pricingToday()): PriceRange {
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - count + 1);
  return { from: from.toISOString().slice(0, 10), to };
}

// The backend summary groups by brand AND city and does not accept an officer.
// Calculate every view from the same complete set of active observations.
export async function loadPricing(token: string, range: PriceRange, signal?: AbortSignal) {
  const rows = new Map<number, RetailPricing>();
  for (let page = 0; ; page++) {
    const result = await RetailAPI.getPricing(token, { ...range, page, size: 100 }, signal);
    if (result.number !== page || (!result.content.length && page + 1 < result.totalPages)) {
      throw new Error('A page of prices was missing. Please retry.');
    }
    for (const row of result.content) rows.set(row.id, row);
    if (page + 1 >= result.totalPages) {
      if (rows.size !== result.totalElements) throw new Error('Prices changed while loading. Please retry.');
      break;
    }
  }
  return [...rows.values()].filter(row => row.active && row.observationDate >= range.from && row.observationDate <= range.to)
    .sort((a, b) => b.observationDate.localeCompare(a.observationDate) || b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
}

export const priceKeys = {
  brand: (row: PriceRow) => row.competitorBrandId ? String(row.competitorBrandId) : row.brandName.toLowerCase(),
  city: (row: PriceRow) => row.city.trim().toLowerCase(),
  officer: (row: PriceRow) => row.createdByEmployeeId != null ? String(row.createdByEmployeeId) : row.officerName,
};
export const priceLabels = {
  brand: (row: PriceRow) => row.brandName || 'Unknown brand',
  city: (row: PriceRow) => row.city || 'Unknown city',
  officer: (row: PriceRow) => row.officerName,
};

export function filterPrices(rows: PriceRow[], filters: PriceFilters) {
  return rows.filter(row => (!filters.brand || priceKeys.brand(row) === filters.brand) &&
    (!filters.city || priceKeys.city(row) === filters.city) &&
    (!filters.officer || priceKeys.officer(row) === filters.officer));
}

function stats(rows: PriceRow[]) {
  let min = rows[0], max = rows[0], paise = 0;
  for (const row of rows) {
    paise += Math.round(row.pricePerTon * 100);
    if (row.pricePerTon < min.pricePerTon) min = row;
    if (row.pricePerTon > max.pricePerTon) max = row;
  }
  return { min, max, count: rows.length, average: Math.round(paise / rows.length) / 100 };
}

function groups(rows: PriceRow[], key: (row: PriceRow) => string, label: (row: PriceRow) => string) {
  const buckets = new Map<string, PriceRow[]>();
  for (const row of rows) {
    const id = key(row);
    const group = buckets.get(id);
    if (group) group.push(row);
    else buckets.set(id, [row]);
  }
  return [...buckets].map(([id, values]) => ({ id, label: label(values[0]), ...stats(values) }));
}

export function priceReport(rows: PriceRow[]) {
  const valid = rows.filter(row => Number.isFinite(row.pricePerTon) && row.pricePerTon > 0);
  if (!valid.length) return null;
  const byAverage = (a: { average: number; label: string }, b: { average: number; label: string }) =>
    a.average - b.average || a.label.localeCompare(b.label);
  const date = (row: PriceRow) => row.observationDate;
  return {
    ...stats(valid),
    brands: groups(valid, priceKeys.brand, priceLabels.brand).sort(byAverage),
    cities: groups(valid, priceKeys.city, priceLabels.city).sort(byAverage),
    days: groups(valid, date, date).sort((a, b) => a.id.localeCompare(b.id)),
  };
}
export type PriceReport = NonNullable<ReturnType<typeof priceReport>>;

// Compare daily averages only on dates that have reported prices.
export function priceMovement(report: PriceReport) {
  const first = report.days[0];
  const latest = report.days[report.days.length - 1];
  if (first.id === latest.id) return null;
  const amount = Math.round(latest.average * 100) - Math.round(first.average * 100);
  return { first, latest, amount: amount / 100, percent: amount / first.average };
}
