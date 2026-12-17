"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from '@/components/guarded-link';
import { useAuth } from '@/components/auth-provider';
import { canManageEmployeeAssignments } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Calendar, Users, MapPin, Home, Search, RefreshCw, RotateCcw, ChevronRight, AlertCircle, UserRound, LocateFixed } from 'lucide-react';
import { employeeMapPoints, formatLocationTime, locationAge, locationDay, sortEmployeesByLocationUpdate, type LocationMarker } from '@/lib/employee-locations';

const LeafletMap = dynamic(() => import('@/components/leaflet-map'), {
  ssr: false, loading: () => <div className="grid h-full place-items-center text-sm text-muted-foreground">Loading map…</div>,
});

export interface LocationEmployee {
  id: number; listId: string; name: string; position: string; location: string;
  visits: number; hasLocation?: boolean; locationTimestamp?: number | null;
}
export interface OverviewSectionProps {
  kpis: { totalVisits: number; activeEmployees: number; liveLocations: number };
  states: Array<{ id: number; name: string; employeeCount: number; color?: string }>;
  onStateSelect: (state: OverviewSectionProps['states'][number]) => void;
  markers: LocationMarker[];
  latestLocation?: LocationMarker;
  homeMarkers: ReadonlyMap<number, LocationMarker>;
  homeStatus: 'loading' | 'error' | 'ready';
  highlightedEmployee: LocationEmployee | null;
  selectedEmployeeMarkers: LocationMarker[];
  gpsDays?: ReadonlyMap<string, LocationMarker[]>;
  onResetView: () => void;
  mapCenter: [number, number]; mapZoom: number;
  onMarkerClick: (marker: LocationMarker) => void;
  onEmployeeSelect: (employee: LocationEmployee) => void;
  employeeList: LocationEmployee[];
  locationsLoading: boolean; locationsError: string | null; locationsSyncedAt: number | null;
  onRefreshLocations: () => void;
  journeyLoading: boolean; journeyError: string | null;
  journeySummary: { total: number; unmapped: number };
  onRetryJourney: () => void;
  periodLabel: string; mapResetKey: number;
}

export default function OverviewSection(props: OverviewSectionProps) {
  const { userRole, currentUser } = useAuth();
  const { kpis, states, onStateSelect, markers, homeMarkers, homeStatus, highlightedEmployee, selectedEmployeeMarkers,
    onResetView, onMarkerClick, onEmployeeSelect, employeeList, locationsLoading, locationsError,
    locationsSyncedAt, onRefreshLocations, journeyLoading, journeyError, journeySummary,
    onRetryJourney, periodLabel, mapResetKey } = props;
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('all');
  const [freshness, setFreshness] = useState('all');
  const [showHomes, setShowHomes] = useState(false);
  const [mobileView, setMobileView] = useState<'map' | 'list'>('map');
  const [now, setNow] = useState(Date.now);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);
  const cities = useMemo(() => [...new Set(employeeList.map(e => e.location.split(',')[0].trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [employeeList]);
  const filtered = useMemo(() => sortEmployeesByLocationUpdate(employeeList.filter(employee => {
    const recent = employee.hasLocation && locationAge(employee.locationTimestamp, now).fresh;
    return (!search.trim() || `${employee.name} ${employee.position} ${employee.location}`.toLowerCase().includes(search.trim().toLowerCase()))
      && (city === 'all' || employee.location.split(',')[0].trim() === city)
      && (freshness === 'all' || (freshness === 'recent' ? recent : freshness === 'missing' ? !employee.hasLocation : employee.hasLocation && !recent));
  })), [employeeList, search, city, freshness, now]);
  const ids = useMemo(() => new Set(filtered.map(employee => employee.id)), [filtered]);
  const selectedId = highlightedEmployee?.id;
  const selectedHome = selectedId == null ? undefined : homeMarkers.get(selectedId);
  useEffect(() => { if (selectedId != null && !ids.has(selectedId)) onResetView(); }, [ids, selectedId, onResetView]);
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLButtonElement>(`[data-employee-id="${selectedId}"]`);
    if (row && listRef.current) listRef.current.scrollTop = Math.max(0, row.offsetTop - listRef.current.offsetTop - 8);
  }, [selectedId]);
  const [choice, setChoice] = useState({ scope: '', day: '' });
  const [journey, setJourney] = useState(false);
  const scope = `${selectedId}:${periodLabel}:${mapResetKey}:${journey}`;
  const days = useMemo(() => journey
    ? Array.from(props.gpsDays?.keys() ?? []).reverse()
    : Array.from(new Set(selectedEmployeeMarkers.map(m => locationDay(m.updatedAt)))).reverse(),
    [journey, props.gpsDays, selectedEmployeeMarkers]);
  const day = choice.scope === scope && days.includes(choice.day) ? choice.day : journey ? days[0] ?? '' : 'all';
  const route = journey && selectedId != null ? props.gpsDays?.get(day) : undefined;
  const { latestLocation } = props;
  const { pins, visitCount } = useMemo(() =>
    employeeMapPoints(selectedId, latestLocation, selectedHome, journey ? [] : selectedEmployeeMarkers, day),
    [selectedId, latestLocation, selectedHome, selectedEmployeeMarkers, day, journey]);
  const visibleMarkers = useMemo(() => {
    if (selectedId == null) {
      const layer = showHomes ? Array.from(homeMarkers.values()) : markers;
      return layer.filter(marker => ids.has(Number(marker.employeeId ?? marker.id)));
    }
    if (!ids.has(selectedId)) return [];
    return pins;
  }, [markers, homeMarkers, ids, selectedId, pins, showHomes]);
  const emptyMessage = selectedId != null
    ? journeyLoading ? 'Loading locations…' : journeyError || (journey ? 'No GPS samples in this period.' : 'No visit locations recorded in this period.')
    : !filtered.length ? 'No employees match your filters.'
    : showHomes ? 'No saved homes in the list. Select an employee to check their profile.'
    : locationsLoading ? 'Loading locations…' : 'No latest GPS updates in this period. Select an employee to check their history.';
  const knownCount = employeeList.filter(employee => employee.hasLocation).length;
  const chooseEmployee = (employee: LocationEmployee) => { onEmployeeSelect(employee); setMobileView('map'); };

  return <>
    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {[{ label: 'Visits in period', value: kpis.totalVisits, icon: Calendar },
        { label: 'Employees with activity', value: kpis.activeEmployees, icon: Users },
        { label: 'Last-known locations', value: knownCount, icon: MapPin }].map(({ label, value, icon: Icon }) =>
        <div key={label} className="rounded-lg border bg-card px-3 py-3 sm:px-4">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{label}</span><Icon className="hidden h-4 w-4 shrink-0 sm:block" /></div>
          <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
        </div>)}
    </div>
    {states.length > 0 && <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted-foreground">Activity by assigned region</span>
      {states.map(state => <button key={state.id} type="button" onClick={() => onStateSelect(state)} className="inline-flex items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
        {state.name}<span className="font-semibold tabular-nums">{state.employeeCount}</span><ChevronRight className="h-3 w-3" />
      </button>)}
    </div>}

    <section className="space-y-3" aria-label="Employee locations">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-sm font-semibold">Employee locations</h2><p className="mt-0.5 text-xs text-muted-foreground">Select an employee to see visits or a daily journey alongside their latest GPS update and saved home.</p></div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground" title={locationsSyncedAt ? formatLocationTime(locationsSyncedAt) : undefined}>
            {locationsLoading ? 'Refreshing…' : locationsError ? 'Refresh failed' : locationsSyncedAt ? `Synced ${new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(locationsSyncedAt)}` : 'Not synced'}
          </span>
          <Button size="sm" variant="outline" onClick={onRefreshLocations} disabled={locationsLoading} aria-label="Refresh employee locations"><RefreshCw className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="outline" onClick={onResetView}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />Reset view</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-xs"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" /><Input type="search" aria-label="Search employees" placeholder="Search employees…" value={search} onChange={event => setSearch(event.target.value)} className="h-9 pl-8 text-sm" /></div>
        <Select value={city} onValueChange={setCity}><SelectTrigger aria-label="Assigned city" className="h-9 w-[160px]"><SelectValue placeholder="All assigned cities" /></SelectTrigger><SelectContent><SelectItem value="all">All assigned cities</SelectItem>{cities.map(item => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select>
        <Select value={freshness} onValueChange={setFreshness}><SelectTrigger aria-label="Location freshness" className="h-9 w-[170px]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All locations</SelectItem><SelectItem value="recent">Updated &lt;15 min</SelectItem><SelectItem value="older">Older updates</SelectItem><SelectItem value="missing">Latest GPS outside period or missing</SelectItem></SelectContent></Select>
        <span className="ml-auto text-xs text-muted-foreground">{filtered.length} of {employeeList.length} employees</span>
      </div>
      {locationsError && <div role="alert" className="flex items-center gap-2 rounded-md border border-amber-300/50 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"><AlertCircle className="h-4 w-4 shrink-0" />{locationsError}</div>}
      <div className="flex gap-1 lg:hidden" aria-label="Location display">
        {(['map', 'list'] as const).map(mode => <Button key={mode} size="sm" variant={mobileView === mode ? 'default' : 'outline'} aria-pressed={mobileView === mode} onClick={() => setMobileView(mode)}>{mode === 'map' ? 'Map' : 'Employees'}</Button>)}
      </div>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className={`${mobileView === 'map' ? 'flex' : 'hidden'} min-w-0 flex-col overflow-hidden rounded-lg border bg-card lg:flex`}>
          <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-2 text-xs text-muted-foreground">
            {selectedId == null ? <>
              <div className="inline-flex rounded-md bg-muted p-0.5" role="group" aria-label="Map locations">
                <button type="button" aria-pressed={!showHomes} onClick={() => setShowHomes(false)} className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 font-medium aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"><LocateFixed className="h-3.5 w-3.5" />Last known</button>
                <button type="button" aria-pressed={showHomes} onClick={() => setShowHomes(true)} className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 font-medium aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"><Home className="h-3.5 w-3.5" />Saved homes</button>
              </div>
              <span className="ml-auto">{visibleMarkers.length} mapped</span>
            </> : <>
              <div role="group" aria-label="Employee map view" className="inline-flex rounded-md bg-muted p-0.5">
                {['Visits', 'Journey'].map((label, index) => <button type="button" key={label}
                  className="rounded px-2.5 py-1.5 font-medium aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
                  aria-pressed={journey === (index === 1)} onClick={() => setJourney(index === 1)}>{label}</button>)}
              </div>
              <select aria-label={journey ? 'Journey day' : 'Visit day'} disabled={journey && !days.length} className="h-8 rounded-md border bg-card px-2 text-xs font-medium text-foreground"
                value={day} onChange={event => setChoice({ scope, day: event.target.value })}>
                {days.map(value => <option key={value} value={value}>{new Date(value + 'T12:00:00+05:30').toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</option>)}
                {!journey && <option value="all">All days · {periodLabel}</option>}
                {journey && !days.length && <option value="">{journeyLoading ? 'Loading…' : 'No GPS days'}</option>}
              </select>
              <span className="inline-flex items-center gap-1" title={formatLocationTime(latestLocation?.updatedAt)}>
                <UserRound className="h-4 w-4 text-blue-500" />
                {latestLocation ? `Latest GPS · ${locationAge(latestLocation.updatedAt, now).label}` : locationsLoading ? 'Checking GPS…' : 'GPS unavailable'}
              </span>
              {selectedHome && <span className="inline-flex items-center gap-1"><Home className="h-4 w-4 text-amber-600" />Home</span>}
              {!journey && <span className="ml-auto inline-flex items-center gap-1"><MapPin className="h-4 w-4 text-violet-500" />{visitCount} {visitCount === 1 ? 'visit' : 'visits'} mapped</span>}
            </>}
          </div>
          <div className="relative isolate h-[55dvh] min-h-[360px] grow lg:h-[calc(100dvh-350px)]">
            <div className="absolute inset-0">
              <LeafletMap route={route} center={props.mapCenter} zoom={props.mapZoom} markers={visibleMarkers} highlightedEmployee={highlightedEmployee as unknown as Record<string, unknown> | null} onMarkerClick={onMarkerClick} fitMarkers viewKey={`${selectedId ?? 'all'}:${selectedId != null ? periodLabel : ''}:${day}:${search}:${city}:${freshness}:${mapResetKey}`} />
            </div>
            {visibleMarkers.length === 0 && !route?.length && <div className="pointer-events-none absolute inset-0 z-[500] grid place-items-center p-6"><p role="status" className="max-w-sm rounded-lg border bg-card/95 px-4 py-3 text-center text-sm shadow-sm">{emptyMessage}</p></div>}
          </div>
          {selectedId != null && <div className="shrink-0 border-t px-3 py-2.5 text-xs" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-1"><span className="font-medium">{highlightedEmployee?.name}</span><span className="text-muted-foreground">
              {selectedHome ? 'Home available' : homeStatus === 'loading' ? 'Checking home…' : homeStatus === 'error' ? 'Home unavailable' : 'No saved home location'}
              {' · '}{journeyLoading ? 'Loading locations…' : journeyError ? 'History unavailable' : journey ? (route?.length ? 'GPS history · IST' : 'No GPS samples in this period') : `${journeySummary.total} recorded ${journeySummary.total === 1 ? 'visit' : 'visits'}`}
            </span></div>
            {canManageEmployeeAssignments(userRole, currentUser) && <Link className="mt-1 inline-block underline underline-offset-2" href={`/dashboard/employees/${selectedId}/edit`}>Edit employee and working area</Link>}
            {!journey && !journeyLoading && journeySummary.unmapped > 0 && <p className="mt-1 text-muted-foreground">{journeySummary.unmapped} visits without valid coordinates omitted.</p>}
            {(journeyError || homeStatus === 'error') && <div role="alert" className="mt-1 flex items-center gap-2 text-destructive">{homeStatus === 'error' && 'Could not load the saved home. '}{journeyError}<button type="button" className="underline" onClick={onRetryJourney}>Retry</button></div>}
            <p className="mt-1 text-muted-foreground">{journey ? route?.length === 1 ? 'Select the recorded location to see its details.' : 'Hover over or tap a segment to see its recorded GPS locations and times. Roads between fixes are estimates.' : 'Select a pin to see visit details. Zoom in to separate nearby visits.'}</p>
          </div>}
        </div>
        <aside className={`${mobileView === 'list' ? 'flex' : 'hidden'} min-h-0 flex-col overflow-hidden rounded-lg border bg-card lg:flex`} aria-label="Employee location list">
          <div className="flex min-h-10 items-center justify-between border-b px-3 py-2"><h3 className="text-sm font-medium">Employees</h3><span className="text-xs text-muted-foreground">{filtered.filter(employee => employee.hasLocation).length} with GPS</span></div>
          <div ref={listRef} className="relative max-h-[65dvh] flex-1 divide-y overflow-y-auto lg:max-h-[calc(100dvh-310px)]">
            {filtered.length === 0 ? <p className="p-5 text-center text-sm text-muted-foreground">{search || city !== 'all' || freshness !== 'all' ? 'No employees match your filters.' : 'No employees available.'}</p> : filtered.map(employee => {
              const age = locationAge(employee.locationTimestamp, now);
              return <button key={employee.id} data-employee-id={employee.id} type="button" aria-pressed={selectedId === employee.id} onClick={() => chooseEmployee(employee)} className={`block w-full border-l-2 px-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${selectedId === employee.id ? 'border-l-primary bg-accent' : 'border-l-transparent hover:bg-muted/50'}`}>
                <div className="flex items-start gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-medium" aria-hidden="true">{employee.name.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('')}</span><div className="min-w-0 flex-1"><p className="truncate text-[13px] font-medium" title={employee.name}>{employee.name}</p><p className="mt-0.5 text-xs text-muted-foreground">{employee.position}</p></div>
                  {homeMarkers.has(employee.id) && <Home aria-label="Home saved" className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                  <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" /></div>
                <p className="mt-2 truncate text-xs text-muted-foreground" title="Assigned city, not a GPS-derived address">Assigned: {employee.location || 'Not set'}</p>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]"><span title={formatLocationTime(employee.locationTimestamp)} className={`inline-flex items-center gap-1.5 ${employee.hasLocation && age.fresh ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground'}`}><span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${employee.hasLocation && age.fresh ? 'bg-emerald-500' : 'bg-muted-foreground/50'}`} />{employee.hasLocation ? age.label : 'Latest GPS outside period or missing'}</span><span className="text-muted-foreground">{employee.visits} {employee.visits === 1 ? 'visit' : 'visits'}</span></div>
              </button>;
            })}
          </div>
          <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">Visits and latest GPS updates: {periodLabel}. GPS refreshes every minute while this page is visible.</p>
        </aside>
      </div>
    </section>
  </>;
}
