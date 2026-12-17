'use client';

import { AdminRemovalAction } from '@/components/admin-removal-action';
import { adminRemovalPaths } from '@/lib/admin-removals-api';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, BarChart3, RefreshCw, Search, X, MapPin, Layers3, UserRound, ChevronLeft, ChevronRight, Edit3, Loader2, Plus } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth-provider';
import { getErrorMessage } from '@/lib/api-error';
import { RetailAPI, resolvePricingOfficerName, type CompetitorBrand, type RetailDistrict, type RetailEmployee, type RetailPinCode, type RetailPricing, type RetailPricingPayload, type RetailSalesRegion } from '@/lib/retail-api';
import { getCorrectedRoleFlags } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { BrandMark, PricingInsights, money } from '@/components/pricing-insights';
import { PricingCompare } from '@/components/pricing-compare';
import { PricingMarket } from '@/components/pricing-market';
import { downloadCsv } from '@/lib/csv';
import { PricingPeriod } from '@/components/pricing-period';
import { pricingCsv, previousPeriod, explorerRows, type PriceComparison, lastDays, loadPricing, noFilters, priceKeys, priceLabels, priceReport, pricingToday as today, type PriceFilters, type PriceRange, type PriceRow } from '@/lib/pricing-report';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select2';

const pageSize = 15;
const dateLabel = (day: string) => format(new Date(day + 'T00:00:00'), 'd MMM yyyy');
const filterTypes = [
  { key: 'brand', icon: Layers3, label: 'Brand', placeholder: 'All brands' },
  { key: 'city', icon: MapPin, label: 'City', placeholder: 'All cities' },
  { key: 'officer', icon: UserRound, label: 'Field officer', placeholder: 'All field officers' },
] as const;
const emptyForm = (): RetailPricingPayload => ({ competitorBrandId: 0, pricePerTon: 0, city: '', district: '', state: '', pinCode: '', observationDate: today(), remarks: null });

export default function PricingPage() {
  const { token, userRole, userData, currentUser, teamId, correctedRoleFlags } = useAuth();
  const roleFlags = useMemo(
    () => getCorrectedRoleFlags(userRole, currentUser, correctedRoleFlags, teamId),
    [userRole, currentUser, correctedRoleFlags, teamId],
  );
  const [previous, setPrevious] = useState<RetailPricing[] | null>(null);
  const [comparisonError, setComparisonError] = useState(false);
  const [rows, setRows] = useState<RetailPricing[]>([]);
  const [brands, setBrands] = useState<CompetitorBrand[]>([]);
  const [employees, setEmployees] = useState<RetailEmployee[]>([]);
  const pricingRows = useMemo(() => rows.map((row) => ({ ...row, officerName: resolvePricingOfficerName(row, employees) })), [rows, employees]);
  const [range, setRange] = useState(() => lastDays(7));
  const [filters, setFilters] = useState<PriceFilters>(noFilters);
  const [comparison,setComparison] = useState<PriceComparison>(null);
  const [selectedLabels, setSelectedLabels] = useState(noFilters);
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('recent');
  const [expanded, setExpanded] = useState<number | null>(null);
  const options = useMemo(() => {
    const forKey = (key: keyof PriceFilters) => {
      const values = new Map<string, string>();
      for (const row of pricingRows) {
        const value = priceKeys[key](row);
        if (value) values.set(value, priceLabels[key](row));
      }
      const counts = new Map<string, number>();
      for (const label of values.values()) counts.set(label, (counts.get(label) || 0) + 1);
      return [...values].map(([value, label]) => ({
        value, label: key === 'officer' && (counts.get(label) || 0) > 1 ? `${label} · #${value}` : label,
      })).sort((a, b) => a.label.localeCompare(b.label));
    };
    return { brand: forKey('brand'), city: forKey('city'), officer: forKey('officer') };
  }, [pricingRows]);
  const filtered = useMemo(() => explorerRows(pricingRows, filters, comparison), [pricingRows, filters, comparison]);
  const priorRows = useMemo(() => previous && explorerRows(previous.map(row => ({
    ...row, officerName: resolvePricingOfficerName(row, employees),
  })), filters, comparison), [previous, employees, filters, comparison]);
  const report = useMemo(() => priceReport(filtered), [filtered]);
  const sorted = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matches = !query ? filtered : filtered.filter(row =>
      [row.brandName, row.city, row.district, row.pinCode, row.regionName, row.state, row.officerName, row.remarks, row.id]
        .some(value => String(value ?? '').toLowerCase().includes(query)));
    if (sort === 'recent') return matches;
    if (sort === 'oldest') return [...matches].reverse();
    return [...matches].sort((a, b) => (a.pricePerTon - b.pricePerTon) * (sort === 'lowest' ? 1 : -1));
  }, [filtered, sort, search]);
  const exportRecords = () => {
    const csv = pricingCsv(sorted);
    downloadCsv(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), `pricing-${range.from}-${range.to}.csv`);
  };
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const start = currentPage * pageSize;
  const hasFilters = Boolean(filters.brand || filters.officer || filters.city || comparison);
  const resetTable = () => { setPage(0); setExpanded(null); };
  const changeFilters = (next: PriceFilters, compare: PriceComparison = null) => { setComparison(compare); setFilters(next); setSearch(''); resetTable(); };
  const selectFilter = (key: keyof PriceFilters, value: string) => {
    setSelectedLabels({ ...selectedLabels, [key]: options[key].find(option => option.value === value)?.label || value });
    changeFilters({ ...filters, [key]: value }, comparison?.by===key?null:comparison);
  };
  const compare = (next: PriceComparison) => {
    changeFilters(next ? {...filters,[next.by]:''} : filters,next);
  };
  const selectMarket = (brand: string, city: string) => {
    setSelectedLabels({ ...selectedLabels, brand: options.brand.find(b=>b.value===brand)?.label || brand,
      city: options.city.find(c=>c.value===city)?.label || city });
    changeFilters({ ...filters, brand, city });

  };
  const changeRange = (next: PriceRange) => { setRange(next); setSearch(''); resetTable(); };
  const refresh = () => { setRevision(value => value + 1); setExpanded(null); };
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false); const [editing, setEditing] = useState<RetailPricing | null>(null); const [form, setForm] = useState<RetailPricingPayload>(emptyForm());
  const [districtMasters, setDistrictMasters] = useState<RetailDistrict[]>([]); const [pinCodeMasters, setPinCodeMasters] = useState<RetailPinCode[]>([]); const [stateMasters, setStateMasters] = useState<RetailSalesRegion[]>([]);
  // null = unrestricted (admins, or no regional assignment found — fails open).
  const [permittedRegionIds, setPermittedRegionIds] = useState<number[] | null>(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    loadPricing(token, range, controller.signal).then(result => {
      if (!controller.signal.aborted) setRows(result);
    }).catch(error => {
      if (controller.signal.aborted) return;
      setRows([]);
      setLoadError(getErrorMessage(error, 'Unable to load prices. Please retry.'));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [token, range, revision]);

  useEffect(() => {
    if (!token || !roleFlags.isAdmin) return;
    const controller = new AbortController();
    setPrevious(null);
    setComparisonError(false);
    loadPricing(token, previousPeriod(range), controller.signal).then(result => {
      if (!controller.signal.aborted) setPrevious(result);
    }).catch(() => {
      if (!controller.signal.aborted) setComparisonError(true);
    });
    return () => controller.abort();
  }, [token, roleFlags.isAdmin, range, revision]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    RetailAPI.getCompetitorBrands(token).then(data => { if (!cancelled) setBrands(data); })
      .catch(() => { if (!cancelled) toast.error('Unable to load brands for price entry.'); });
    RetailAPI.getEmployees(token).then(data => { if (!cancelled) setEmployees(data); }).catch(() => {});
    RetailAPI.getDistricts(token, { active: true }).then(setDistrictMasters).catch(() => {});
    RetailAPI.getSalesRegions(token).then(list => setStateMasters(list.filter(r => r.active !== false))).catch(() => {});
    RetailAPI.getPinCodes(token).then(list => setPinCodeMasters(list.filter(pin => pin.active !== false))).catch(() => {});
    RetailAPI.getPermittedRegionIds(token, { employeeId: userData?.employeeId ?? null, isManager: roleFlags.isManager })
      .then(setPermittedRegionIds).catch(() => setPermittedRegionIds(null));
    return () => { cancelled = true; };
  }, [token, roleFlags.isManager, userData?.employeeId]);

  const openCreate = () => { setSaveError(null); setSaveSuccess(null); setEditing(null); setForm({ ...emptyForm(), competitorBrandId: brands[0]?.id || 0 }); setSheetOpen(true); };
  const openEdit = (row: RetailPricing) => { setSaveError(null); setSaveSuccess(null); setEditing(row); setForm({ competitorBrandId: row.competitorBrandId, pricePerTon: row.pricePerTon, city: row.city, district: row.district || '', state: row.state, pinCode: row.pinCode, observationDate: row.observationDate, remarks: row.remarks }); setSheetOpen(true); };
  const isPinValid = form.pinCode === '' || /^\d{6}$/.test(form.pinCode);
  const pricingStateOptions = useMemo(() => stateMasters.map((r) => ({ value: r.name, label: r.name })).sort((a, b) => a.label.localeCompare(b.label)), [stateMasters]);
  const useStateDropdown = stateMasters.length > 0 && (form.state === '' || pricingStateOptions.some((o) => o.value === form.state));
  // The state field holds a sales-region name: scope districts/PINs to that region.
  // Restricted users only see permitted regions; entries with unknown region are always kept.
  const selectedPricingRegion = useMemo(
    () => stateMasters.find((r) => r.name === form.state.trim()) ?? null,
    [stateMasters, form.state],
  );
  const scopeToSelectedRegion = useCallback(<T extends { regionId?: number | null; regionName?: string | null }>(items: T[]): T[] => {
    if (!selectedPricingRegion) return items;
    const scoped = items.filter((item) => {
      if (item.regionId != null) return item.regionId === selectedPricingRegion.id;
      if (item.regionName) return item.regionName === selectedPricingRegion.name;
      return true;
    });
    return scoped.length > 0 ? scoped : items;
  }, [selectedPricingRegion]);
  const pricingDistrictOptions = useMemo(() => {
    const permitted = permittedRegionIds == null
      ? districtMasters
      : districtMasters.filter((d) => d.regionId == null || permittedRegionIds.includes(d.regionId));
    const pool = scopeToSelectedRegion(permitted);
    const seen = new Set<string>();
    return pool.flatMap((d) => {
      if (seen.has(d.name)) return [];
      seen.add(d.name);
      return [{ value: d.name, label: d.regionName ? `${d.name} · ${d.regionName}` : d.name }];
    }).sort((a, b) => a.label.localeCompare(b.label));
  }, [districtMasters, permittedRegionIds, scopeToSelectedRegion]);
  const pricingPinOptions = useMemo(() => {
    const permitted = permittedRegionIds == null
      ? pinCodeMasters
      : pinCodeMasters.filter((p) => p.regionId == null || permittedRegionIds.includes(p.regionId));
    const pool = scopeToSelectedRegion(permitted);
    return pool.map((p) => ({ value: p.pinCode, label: p.regionName ? `${p.pinCode} · ${p.regionName}` : p.pinCode }));
  }, [pinCodeMasters, permittedRegionIds, scopeToSelectedRegion]);
  const useDistrictDropdown = districtMasters.length > 0 && (form.district === '' || pricingDistrictOptions.some((o) => o.value === form.district));
  const usePinDropdown = pinCodeMasters.length > 0 && (form.pinCode === '' || pinCodeMasters.some((p) => p.pinCode === form.pinCode));
  const hasStateSelected = form.state.trim() !== '';
  // Hide the PIN field when the selected state has no mapped PINs (and none is set).
  const regionPinCount = useMemo(() => {
    if (!selectedPricingRegion || pinCodeMasters.length === 0) return -1;
    const base = permittedRegionIds == null
      ? pinCodeMasters
      : pinCodeMasters.filter((p) => p.regionId == null || permittedRegionIds.includes(p.regionId));
    return base.filter((p) => (p.regionId != null && p.regionId === selectedPricingRegion.id) || (p.regionId == null && p.regionName != null && p.regionName === selectedPricingRegion.name)).length;
  }, [selectedPricingRegion, pinCodeMasters, permittedRegionIds]);
  const hidePinField = usePinDropdown && !!selectedPricingRegion && form.pinCode === '' && regionPinCount === 0;
  const isOutOfScope = (regionId: number | null | undefined): boolean =>
    regionId != null && permittedRegionIds != null && !permittedRegionIds.includes(regionId);
  const save = async () => {
    if (savingRef.current) return;
    setSaveError(null);

    const errors: string[] = [];
    if (!token) {
      setSaveError('Your session has expired. Sign in again to save the price.');
      return;
    }
    if (!form.competitorBrandId) errors.push('Select a competitor brand.');
    if (!Number.isFinite(form.pricePerTon) || form.pricePerTon < 0.01) {
      errors.push('Enter a price of at least ₹0.01 per MT.');
    } else if (Math.abs(form.pricePerTon * 100 - Math.round(form.pricePerTon * 100)) > 0.000001) {
      errors.push('Enter a price with no more than two decimal places.');
    }
    if (!form.city.trim()) errors.push('Enter a city.');
    if (!form.state.trim()) errors.push('Select or enter a state.');
    if (!form.observationDate) errors.push('Choose an observation date.');
    else if (form.observationDate > today()) errors.push('Choose today or an earlier observation date.');
    if (!isPinValid) errors.push('Enter a six-digit PIN code or leave it blank.');

    const districtRegion = districtMasters.find((d) => d.name === form.district.trim())?.regionId;
    const pinRegion = pinCodeMasters.find((p) => p.pinCode === form.pinCode)?.regionId;
    if (isOutOfScope(districtRegion) || isOutOfScope(pinRegion)) {
      errors.push('Choose a market within your permitted sales regions.');
    }
    if (errors.length) {
      setSaveError(errors.join(' '));
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      if (editing) await RetailAPI.updatePricing(editing.id, { ...form, remarks: form.remarks ?? '' }, token);
      else await RetailAPI.createPricing(form, token);
      setSaveSuccess(editing ? 'Price updated successfully.' : 'Price recorded successfully.');
      setSheetOpen(false);
      if (form.observationDate < range.from || form.observationDate > range.to) {
        changeRange({ from: form.observationDate, to: form.observationDate });
        changeFilters(noFilters);
      } else {
        refresh();
      }
    } catch (error) {
      setSaveError(getErrorMessage(error, 'Unable to save the price. Please try again.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const recordActions = (row: PriceRow) => <div className="flex items-center justify-end">
    <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" title="Edit price"
      onClick={() => openEdit(row)} aria-label={`Edit price ${row.id}`}><Edit3 className="h-3.5 w-3.5" /></Button>
    <AdminRemovalAction endpoint={adminRemovalPaths.pricing(row.id)} label="Remove price"
      name={`${row.brandName} · ${money(row.pricePerTon)} · ${row.city}`}
      description="Remove this price entry from active lists and price summaries. Its history will be kept." onRemoved={refresh} />
  </div>;

  return <div className="min-w-0 space-y-4 pb-5">
    <section aria-label="Pricing filters" className="flex flex-col gap-3 min-[1130px]:flex-row min-[1130px]:items-center min-[1130px]:justify-between">
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-2.5 lg:grid-cols-4 xl:max-w-[830px]">
        {!roleFlags.isAdmin && <PricingPeriod range={range} onChange={changeRange} />}
        {filterTypes.map(({ key, icon: Icon, label, placeholder }) => {
          if (comparison?.by===key) return <button type="button" key={key} onClick={()=>compare(null)}
            className="flex h-10 items-center justify-between rounded-lg border border-teal-600/40 bg-teal-500/10 px-3 text-xs font-medium"
            aria-label="End comparison">{comparison.items.length} {key==='brand'?'brands':'cities'} <X size={15}/></button>;
          const choices = options[key];
          const value = filters[key];
          const available = !value || choices.some(option => option.value === value);
          return <div key={key} className="relative min-w-0">
            <Icon className="pointer-events-none absolute left-3 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-muted-foreground sm:block" />
            <Label htmlFor={`filter-${key}`} className="sr-only">{label}</Label>
            <SearchableSelect triggerId={`filter-${key}`} options={available ? choices : [{ value, label: selectedLabels[key] || value }, ...choices]}
              value={value} onSelect={option => selectFilter(key, option?.value || '')} placeholder={placeholder} searchPlaceholder={`Search ${label.toLowerCase()}…`}
              emptyMessage="No prices in this period" allowClear disabled={loading}
              triggerClassName={`h-10 w-full gap-1 rounded-lg bg-card px-2.5 text-xs font-medium text-foreground shadow-sm sm:[&>span]:ml-6 sm:text-[13px] [&>svg]:ml-0 ${value ? 'border-teal-600 text-teal-800 dark:text-teal-200' : ''}`}
              contentClassName="w-[max(220px,var(--radix-popover-trigger-width))]" />
          </div>;
        })}
        {roleFlags.isAdmin && <PricingCompare rows={pricingRows} filters={filters} comparison={comparison} apply={compare}/>}
      </div>
      <div className="flex items-center justify-end gap-2">
        {roleFlags.isAdmin && <Button variant="outline" className="h-10 rounded-lg text-xs" disabled={loading || !sorted.length || !!loadError}
          title="Download matching price records from all pages" onClick={exportRecords}><Download />Export CSV</Button>}
        <Button size="icon" variant="ghost" aria-label="Refresh prices" title="Refresh prices" className="h-10 w-10 rounded-lg border bg-card text-muted-foreground shadow-sm"
          disabled={loading} onClick={refresh}><RefreshCw className={loading ? 'animate-spin' : ''} /></Button>
        <Button className="h-10 flex-1 rounded-lg px-4 text-[13px] shadow-sm sm:flex-none" onClick={openCreate}><Plus />Record price</Button>
      </div>
    </section>
    {roleFlags.isAdmin && !loading && !report && <div className="max-w-[220px]"><PricingPeriod range={range} onChange={changeRange}/></div>}
    {hasFilters && <div className="flex items-center justify-between text-xs">
      <p className="text-muted-foreground">{loading ? 'Loading prices…' : `${filtered.length} of ${rows.length} matching observations`}</p>
      <button className="font-medium underline underline-offset-4" onClick={() => changeFilters(noFilters)}>Clear filters</button>
    </div>}
    {saveSuccess && <p role="status" className="rounded-md border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-sm">{saveSuccess}</p>}
    {loading ? <div className="space-y-4" role="status" aria-label="Loading pricing report">
      <Skeleton className="h-[470px] rounded-2xl bg-[#0c3037]" />
      <Skeleton className="h-56 rounded-2xl" />
    </div> : loadError ? <div role="alert" className="rounded-xl border bg-card px-4 py-10 text-center text-sm">
      <p className="font-medium">Could not load the full pricing report</p>
      <p className="my-2 text-muted-foreground">{loadError}</p>
      <Button variant="outline" size="sm" onClick={refresh}>Retry</Button>
    </div> : !filtered.length ? <div className="flex min-h-[330px] flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-[#0b202b] via-[#0e2e36] to-[#0a393b] px-5 py-12 text-center text-white">
      <span className="rounded-2xl border border-teal-200/20 bg-teal-200/10 p-3 text-teal-200"><BarChart3 className="h-6 w-6" /></span>
      <h2 className="mt-5 text-xl font-semibold tracking-tight normal-case">{hasFilters ? 'No matching prices' : 'No prices recorded for these dates'}</h2>
      <p className="mt-2 text-sm text-slate-300">{hasFilters ? 'Clear the filters or choose a different period.' : 'Choose another period or record a price to start comparing.'}</p>
      {roleFlags.isAdmin && priorRows && priorRows.length > 0 && <p className="mt-2 text-sm text-teal-200">
        The previous period had {priorRows.length} matching prices across {new Set(priorRows.map(priceKeys.city)).size} cities.
      </p>}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {hasFilters ? <Button variant="secondary" size="sm" onClick={() => changeFilters(noFilters)}>Show all prices</Button>
          : [30, 90].map(days => <Button key={days} size="sm" variant="ghost" className="border border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            disabled={range.from === lastDays(days).from && range.to === today()} onClick={() => changeRange(lastDays(days))}>Last {days} days</Button>)}
      </div>
    </div> : <>
      {report && (roleFlags.isAdmin ?
        <PricingMarket key={JSON.stringify([filters,comparison])} rows={filtered} previous={priorRows} comparisonError={comparisonError} report={report}
          range={range} comparison={comparison} onCompare={compare} onRange={changeRange} onSelect={selectFilter} onMarket={selectMarket} /> :
        <PricingInsights report={report} range={range} onRange={changeRange} onSelect={selectFilter} />)}
      {filtered.length !== (report?.count || 0) && <p className="text-xs text-muted-foreground">Missing or invalid prices are excluded from comparisons.</p>}
    </>}

    {!loading && !loadError && filtered.length > 0 ? <section id="price-records" className="scroll-mt-20 overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight normal-case">Recorded prices
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">{search ? `${sorted.length} of ${filtered.length}` : filtered.length}</span>
          </h2>
          {report && <p className="mt-1 text-xs text-muted-foreground">
            {report.brands.length} {report.brands.length === 1 ? 'brand' : 'brands'} · {report.cities.length} {report.cities.length === 1 ? 'city' : 'cities'} · {report.days.length} {report.days.length === 1 ? 'reporting day' : 'reporting days'}
          </p>}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative w-full sm:w-[205px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search recorded prices" placeholder="Search records" value={search}
              className="h-9 rounded-lg bg-card pl-9 pr-8 text-sm shadow-none" onChange={event => { setSearch(event.target.value); resetTable(); }} />
            {search && <button type="button" aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground" onClick={() => { setSearch(''); resetTable(); }}><X className="h-4 w-4" /></button>}
          </div>
          {filtered.length > 1 && <Select value={sort} onValueChange={value => { setSort(value); resetTable(); }}>
            <SelectTrigger aria-label="Sort prices" className="h-9 w-auto gap-2 rounded-lg text-xs shadow-none"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Newest first</SelectItem><SelectItem value="oldest">Oldest first</SelectItem>
              <SelectItem value="lowest">Lowest price</SelectItem><SelectItem value="highest">Highest price</SelectItem>
            </SelectContent>
          </Select>}
        </div>
      </div>
      {!sorted.length ? <div className="border-t p-8 text-center text-sm text-muted-foreground">No records match your search.</div> : <>
        <Table className="table-fixed text-xs sm:text-[13px]">
          <TableHeader className="border-t bg-muted/50 [&_th]:text-xs [&_th]:text-muted-foreground [&_th]:normal-case">
            <TableRow>
              <TableHead className="w-[43%] pl-4 sm:w-[30%] lg:w-[22%] sm:pl-5">Brand</TableHead>
              <TableHead className="hidden w-[15%] lg:table-cell xl:w-[12%]">Date</TableHead>
              <TableHead className="w-[31%] text-right sm:w-[20%] lg:w-[15%] xl:w-[12%]">Price / MT</TableHead>
              <TableHead className="w-[26%] pl-2 sm:w-[28%] sm:pl-5 lg:w-[calc(26%-94px)] xl:w-[calc(23%-94px)]">City</TableHead>
              <TableHead className="hidden w-[22%] sm:table-cell xl:w-[15%]">Field officer</TableHead>
              <TableHead className="hidden w-[16%] xl:table-cell">Remarks</TableHead>
              <TableHead className="hidden w-[94px] pr-5 text-right lg:table-cell">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.slice(start, start + pageSize).map(row => <Fragment key={row.id}>
              <TableRow className={expanded === row.id ? 'bg-muted/40' : ''}>
                <TableCell className="whitespace-normal break-words py-3 pl-3 sm:pl-4">
                  <button type="button" className="flex w-full items-center gap-1.5 text-left font-semibold normal-case hover:underline sm:gap-2.5"
                    aria-expanded={expanded === row.id} aria-label={`Details for ${row.brandName} #${row.id}`}
                    onClick={() => setExpanded(expanded === row.id ? null : row.id)}>
                    <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-muted-foreground ${expanded === row.id ? 'rotate-90' : ''}`} />
                    <span className="hidden xl:block"><BrandMark name={priceLabels.brand(row)} /></span>
                    <span className="min-w-0">{priceLabels.brand(row)}
                      <span className="mt-1 block text-[11px] font-normal text-muted-foreground lg:hidden">{dateLabel(row.observationDate)}</span>
                    </span>
                  </button>
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">{dateLabel(row.observationDate)}</TableCell>
                <TableCell className="text-right text-[13px] font-semibold tabular-nums sm:text-sm">{row.pricePerTon > 0 ? money(row.pricePerTon) : '—'}</TableCell>
                <TableCell className="whitespace-normal break-words pl-2 sm:pl-5">{row.city || '—'}
                  <span className="mt-0.5 hidden truncate text-[11px] text-muted-foreground lg:block">{row.regionName || row.state}</span>
                </TableCell>
                <TableCell className="hidden whitespace-normal break-words sm:table-cell" title={row.officerName}>{row.officerName}</TableCell>
                <TableCell className="hidden truncate text-muted-foreground xl:table-cell" title={row.remarks || ''}>{row.remarks || '—'}</TableCell>
                <TableCell className="hidden pr-3 lg:table-cell">{recordActions(row)}</TableCell>
              </TableRow>
              {expanded === row.id && <TableRow className="bg-muted/30">
                <TableCell colSpan={7} className="whitespace-normal px-5 py-4">
                  <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {[
                      ['Location', [row.city, row.district !== row.city ? row.district : '', row.state, row.pinCode].filter(Boolean).join(', ')],
                      ['Sales region', row.regionName || row.regionCode],
                      ['Field officer', row.officerName],
                      ['Observation ID', `#${row.id}`],
                    ].map(([name, value]) => <div key={name} className="min-w-0 break-words"><dt className="text-muted-foreground">{name}</dt><dd className="mt-1 font-medium">{value || '—'}</dd></div>)}
                    <div className="col-span-full"><dt className="text-muted-foreground">Remarks</dt><dd className="mt-1 whitespace-pre-wrap break-words">{row.remarks || '—'}</dd></div>
                  </dl>
                  <div className="mt-2 lg:hidden">{recordActions(row)}</div>
                </TableCell>
              </TableRow>}
            </Fragment>)}
          </TableBody>
        </Table>
        <div className="flex items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground sm:px-5">
          <span>{start + 1}–{Math.min(start + pageSize, sorted.length)} of {sorted.length}</span>
          <div className="flex items-center gap-2">
            <Button aria-label="Previous page" variant="outline" size="icon" className="h-8 w-8" disabled={!currentPage}
              onClick={() => { setPage(currentPage - 1); setExpanded(null); }}><ChevronLeft /></Button>
            <span>Page {currentPage + 1} of {totalPages}</span>
            <Button aria-label="Next page" variant="outline" size="icon" className="h-8 w-8" disabled={currentPage + 1 >= totalPages}
              onClick={() => { setPage(currentPage + 1); setExpanded(null); }}><ChevronRight /></Button>
          </div>
        </div>
      </>}
    </section> : null}

    <Sheet open={sheetOpen} onOpenChange={(open) => !saving && setSheetOpen(open)}><SheetContent className="flex w-full flex-col bg-card sm:max-w-xl"><SheetHeader className="border-b pb-4"><SheetTitle>{editing ? 'Edit pricing observation' : 'Record pricing observation'}</SheetTitle><SheetDescription>{editing ? 'Update the competitor price observation details.' : 'Fill in the brand, price, market and date to record a new competitor price observation.'}</SheetDescription></SheetHeader><form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="flex min-h-0 flex-1 flex-col"><div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-1 py-3 sm:grid-cols-2 [&_label]:text-xs [&_label]:text-muted-foreground">
      <div className="sm:col-span-2"><Label htmlFor="pricing-brand">Competitor brand *</Label><Select value={form.competitorBrandId ? String(form.competitorBrandId) : ''} onValueChange={(value) => setForm({ ...form, competitorBrandId: Number(value) })}><SelectTrigger id="pricing-brand" aria-required="true" aria-invalid={!form.competitorBrandId} className={`mt-1 w-full${!form.competitorBrandId ? ' border-destructive' : ''}`}><SelectValue placeholder="Select brand" /></SelectTrigger><SelectContent>{brands.map((brand) => <SelectItem key={brand.id} value={String(brand.id)}>{brand.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="pricing-price">Price per MT *</Label><Input id="pricing-price" type="number" min="0.01" step="0.01" required aria-invalid={form.pricePerTon <= 0} value={form.pricePerTon || ''} onChange={(e) => setForm({ ...form, pricePerTon: Number(e.target.value) })} className="mt-1" /></div><div><Label htmlFor="pricing-date">Observation date *</Label><Input id="pricing-date" type="date" max={today()} required aria-invalid={!form.observationDate} value={form.observationDate} onChange={(e) => setForm({ ...form, observationDate: e.target.value })} className="mt-1" /></div>
      <div><Label htmlFor="pricing-city">City *</Label><Input id="pricing-city" required aria-invalid={!form.city.trim()} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="mt-1" /></div><div><Label htmlFor="pricing-state">State *</Label>{useStateDropdown ? <SearchableSelect value={form.state || undefined} options={pricingStateOptions} onSelect={(option) => {
                      const name = option?.value ?? '';
                      const regionId = stateMasters.find((r) => r.name === name)?.id ?? null;
                      setForm((prev) => {
                        const keepDistrict = !name || !prev.district || regionId == null || districtMasters.some((d) => d.name === prev.district && (d.regionId == null || d.regionId === regionId));
                        const keepPin = !name || !prev.pinCode || regionId == null || pinCodeMasters.some((p) => p.pinCode === prev.pinCode && (p.regionId == null || p.regionId === regionId));
                        return { ...prev, state: name, district: keepDistrict ? prev.district : '', pinCode: keepPin ? prev.pinCode : '' };
                      });
                    }} placeholder="Select state" searchPlaceholder="Search states..." emptyMessage="No matching state" required triggerClassName="mt-1 w-full" contentClassName="w-[var(--radix-popover-trigger-width)]" /> : <Input id="pricing-state" required aria-invalid={!form.state.trim()} value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="mt-1" />}</div><div><Label htmlFor="pricing-district">District</Label>{useDistrictDropdown ? <SearchableSelect value={form.district || undefined} options={pricingDistrictOptions} onSelect={(option) => setForm({ ...form, district: option?.value ?? '' })} disabled={!hasStateSelected} placeholder={!hasStateSelected ? 'Select state first' : 'Select district'} searchPlaceholder="Search districts..." emptyMessage="No matching district" triggerClassName="mt-1 w-full" contentClassName="w-[var(--radix-popover-trigger-width)]" /> : <Input id="pricing-district" value={form.district} disabled={!hasStateSelected} onChange={(e) => setForm({ ...form, district: e.target.value })} className="mt-1" placeholder={!hasStateSelected ? 'Select state first' : undefined} />}</div>{hidePinField ? null : <div><Label htmlFor="pricing-pin">PIN code</Label>{usePinDropdown ? <SearchableSelect value={form.pinCode || undefined} options={pricingPinOptions} onSelect={(option) => setForm({ ...form, pinCode: option?.value ?? '' })} disabled={!hasStateSelected} placeholder={!hasStateSelected ? 'Select state first' : 'Select PIN code'} searchPlaceholder="Search PIN codes..." emptyMessage="No matching PIN code" triggerClassName="mt-1 w-full" contentClassName="w-[var(--radix-popover-trigger-width)]" /> : <Input id="pricing-pin" inputMode="numeric" maxLength={6} aria-invalid={!isPinValid} value={form.pinCode} disabled={!hasStateSelected} onChange={(e) => setForm({ ...form, pinCode: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="mt-1" placeholder={!hasStateSelected ? 'Select state first' : 'Optional'} />}</div>}
      <div className="sm:col-span-2"><Label htmlFor="pricing-remarks">Remarks</Label><Textarea id="pricing-remarks" value={form.remarks || ''} onChange={(e) => setForm({ ...form, remarks: e.target.value || null })} className="mt-1" /></div>
    </div>
    {saveError && <p role="alert" className="max-h-32 overflow-y-auto rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{saveError}</p>}
    <SheetFooter className="border-t pt-4"><Button type="button" variant="outline" onClick={() => setSheetOpen(false)} disabled={saving}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{saving ? 'Saving…' : editing ? 'Save changes' : 'Record price'}</Button></SheetFooter></form></SheetContent></Sheet>
  </div>;
}
