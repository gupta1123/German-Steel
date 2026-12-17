import { csvText } from './csv.ts';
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

const dayMs = 86400000;
export function previousPeriod({ from, to }: PriceRange): PriceRange {
  const start = Date.parse(from);
  const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
  return { from: iso(start - (Date.parse(to) - start) - dayMs), to: iso(start - dayMs) };
}

function bucket(rows: PriceRow[], key: (row: PriceRow) => string) {
  const map = new Map<string, PriceRow[]>();
  for (const row of rows) {
    const id = key(row);
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(row);
  }
  return map;
}
export const marketKey = (brand: string, city: string) => JSON.stringify([brand, city]);
const pair = (r: PriceRow) => marketKey(priceKeys.brand(r), priceKeys.city(r));
const validPrices = (rows: PriceRow[]) => rows.filter(r => r.active && Number.isFinite(r.pricePerTon) && r.pricePerTon > 0);
const latestDay = (rows: PriceRow[]) => rows.reduce((last, r) => r.observationDate > last ? r.observationDate : last, '');
const averageBy = (rows: PriceRow[], key: (r: PriceRow) => string) =>
  new Map([...bucket(rows, key)].map(([key, group]) => [key, stats(group)]));

export function marketSignals(current: PriceRow[], previous: PriceRow[]) {
  const rows = validPrices(current), prior = validPrices(previous);
  const cells = averageBy(rows, pair);
  const baseline = bucket(prior, pair);
  const changes = [...cells].flatMap(([key, value]) => {
    const past = baseline.get(key);
    if (!past || past.length < 2 || value.count < 2) return [];
    const before = stats(past).average;
    return [{ row: value.min, before, after: value.average, count: value.count, priorCount: past.length,
      delta: Math.round((value.average - before) * 100) / 100 }];
  }).sort((a,b) => Math.abs(b.delta) - Math.abs(a.delta));

  // Screen current quotes against a robust reference from the same market.
  const medians = new Map<string, number>();
  for (const [key, values] of baseline) {
    if (values.length < 5) continue;
    const prices = values.map(r => r.pricePerTon).sort((a,b) => a-b);
    medians.set(key, (prices[Math.floor((prices.length - 1)/2)] + prices[Math.floor(prices.length/2)]) / 2);
  }
  const unusual = rows.flatMap(row => {
    const median = medians.get(pair(row));
    if (!median || Math.abs(row.pricePerTon - median) * 10 < median) return [];
    return [{ row, median, percent: (row.pricePerTon - median) * 100 / median }];
  }).sort((a,b) => Math.abs(b.percent) - Math.abs(a.percent));
  const cities = bucket(rows, priceKeys.city);
  const missing = [...bucket(prior, priceKeys.city)].filter(([id]) => id && !cities.has(id))
    .map(([, group]) => ({ city: group[0].city, last: latestDay(group) })).sort((a,b) => a.city.localeCompare(b.city));
  return { cells, changes, unusual, missing, previous: priceReport(prior) };
}

export function marketAnalysis(current: PriceRow[], previous: PriceRow[]) {
  const rows = validPrices(current);
  const officers = [...bucket(rows, priceKeys.officer)].map(([id, group]) => ({
    id, name: group[0].officerName, count: group.length, brands: bucket(group, priceKeys.brand).size,
    cities: new Set(group.map(priceKeys.city).filter(Boolean)).size, days: new Set(group.map(r => r.observationDate)).size,
    last: latestDay(group),
  })).sort((a,b) => b.count - a.count || a.name.localeCompare(b.name));
  const regions = new Map([...bucket(rows.filter(row => row.regionId != null), r => String(r.regionId))]
    .map(([id, group]) => [id, priceReport(group)!]));
  const series = [...bucket(rows, r => r.observationDate)].sort(([a],[b]) => a.localeCompare(b))
    .flatMap(([date, group], i, days) => {
      const time = Date.parse(date);
      const values: Record<string, number> = { time };
      for (const [id, cell] of averageBy(group, priceKeys.brand)) values['brand:' + id] = cell.average;
      return i && time - Date.parse(days[i-1][0]) > dayMs ? [{ time: time-dayMs }, values] : [values];
    });
  return { ...marketSignals(current, previous), officers, regions, series };
}
export type MarketAnalysis = ReturnType<typeof marketAnalysis>;

export function pricingCsv(rows: PriceRow[]) {
  return csvText(['ID','Date','Brand','Price (INR/MT)','City','District','State','PIN','Region','Reported by','Employee ID','Remarks'],
    rows.map(r => [r.id,r.observationDate,r.brandName,r.pricePerTon,r.city,r.district,r.state,r.pinCode,r.regionName,r.officerName,r.createdByEmployeeId,r.remarks]));
}

export type CompareBy = 'brand' | 'city';
export type PriceOption = {value:string; label:string};
export type PriceComparison = { by: CompareBy; items: PriceOption[] } | null;

export function explorerRows(rows: PriceRow[], filters: PriceFilters, comparison: PriceComparison) {
  if (!comparison) return filterPrices(rows, filters);
  const included = new Set(comparison.items.map(item => item.value));
  return filterPrices(rows, {...filters,[comparison.by]:''}).filter(r => included.has(priceKeys[comparison.by](r)));
}

// A missing day breaks a line. Changes use the last date with a reported price
// for that series, never a fabricated zero or a forward-filled quote.
export function explorerDays(rows: PriceRow[], comparison: PriceComparison) {
  const last = new Map<number, { date:string; average:number }>();
  const items = comparison?.items ?? [{value:'',label:'Market average'}];
  return [...bucket(validPrices(rows), row=>row.observationDate)].sort(([a],[b])=>a.localeCompare(b)).map(([date, records])=>{
    const values = items.map((item,i)=>{
      const matches = comparison ? records.filter(row=>priceKeys[comparison.by](row)===item.value) : records;
      if (!matches.length) return null;
      const {average,count} = stats(matches);
      const previous = last.get(i);
      last.set(i,{date,average});
      return {...item,average,count,previous,change:previous ? Math.round((average-previous.average)*100)/100 : null};
    });
    const prices = values.flatMap(value => value ? [value.average] : []);
    const gap = prices.length > 1 ? Math.round((Math.max(...prices)-Math.min(...prices))*100)/100 : null;
    return {date,records,values,gap,...stats(records)};
  });
}
export type ExplorerDay = ReturnType<typeof explorerDays>[number];

// Only the gap changes with the reference. Bar lengths always start at zero.
export function priceRanking(report: PriceReport, by: CompareBy, reference = 'lowest') {
  const entries = by === 'brand' ? report.brands : report.cities;
  const paise = (n: number) => Math.round(n * 100);
  const low = paise(entries[0].average);
  const high = paise(entries[entries.length - 1].average);
  const selected = entries.find(entry => 'item:' + entry.id === reference);
  const base = reference === 'average' ? paise(report.average) : selected ? paise(selected.average) : low;
  return {
    reference: selected || reference === 'average' ? reference : 'lowest',
    base: base / 100,
    spread: (high - low) / 100,
    rows: entries.slice().reverse().map(entry => {
      const price = paise(entry.average);
      return {
        ...entry,
        delta: (price - base) / 100,
        percentGap: base ? (price - base) * 100 / base : null,
        width: high ? price * 100 / high : 0,
      };
    }),
  };
}
