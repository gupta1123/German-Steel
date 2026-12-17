'use client';

import { useEffect, useState } from 'react';
import { teamsApi } from '@/lib/teams-api';
import { RetailAPI, type RetailDistrict } from '@/lib/retail-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';

export function TeamCoverage({ token, teamId }: { token: string; teamId: number }) {
  const [coverage, setCoverage] = useState('Loading…');
  useEffect(() => {
    let cancelled = false;
    teamsApi.getTeamRegions(token, teamId).then(rows => {
      if (!cancelled) setCoverage(rows.filter(row => row.active).map(row => row.name).join(', ') || 'None');
    }).catch(() => { if (!cancelled) setCoverage('Unavailable'); });
    return () => { cancelled = true; };
  }, [token, teamId]);
  return <p className="text-xs text-muted-foreground">Team regions (managed in Teams) · {coverage}</p>;
}

export type DistrictSelection = { original: number[]; selected: number[] };

export function EmployeeDistricts({ token, employeeId, value, onChange, disabled }: {
  token: string; employeeId: number; value: DistrictSelection | null;
  onChange: (selection: DistrictSelection) => void; disabled: boolean;
}) {
  const [options, setOptions] = useState<RetailDistrict[]>([]);
  const [search, setSearch] = useState('');
  const [started, setStarted] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!started) return;
    let cancelled = false;
    Promise.all([teamsApi.getEmployeeDistricts(token, employeeId), RetailAPI.getDistricts(token, { active: true })])
      .then(([ids, districts]) => {
        if (cancelled) return;
        setOptions(districts.filter(d => d.id != null && d.active !== false));
        onChange({ original: ids, selected: ids });
      }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [token, employeeId, started, retry, onChange]);

  const selected = value?.selected ?? [];
  const toggle = (id: number) => {
    if (value) onChange({ ...value, selected: selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id] });
  };
  const matches = options.filter(d => [d.name, d.code, d.stateName, d.regionName].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  return <details className="rounded-lg border p-4 text-sm" onToggle={e => { if (e.currentTarget.open) setStarted(true); }}>
    <summary className="cursor-pointer font-medium">District assignments{value && ` · ${selected.length} selected`}</summary>
    <p className="my-2 text-xs text-muted-foreground">Districts are for assignment only. Change sales regions above to adjust record visibility.</p>
    {error ? <p role="alert">Districts unavailable. Existing assignments will be kept.
      <Button type="button" variant="link" onClick={() => { setError(false); setRetry(r => r + 1); }}>Retry</Button></p>
      : !value ? <p role="status">Loading districts…</p> : <>
        <div className="mb-2 flex flex-wrap gap-2">
          {selected.map(id => <Button key={id} type="button" variant="secondary" size="sm" disabled={disabled}
            onClick={() => toggle(id)}>{options.find(d => d.id === id)?.name || `District #${id}`} ×</Button>)}
        </div>
        <Input type="search" placeholder="Search districts" aria-label="Search districts" value={search} onChange={e => setSearch(e.target.value)} />
        <div className="mt-2 grid max-h-48 overflow-auto sm:grid-cols-2">
          {!matches.length && <p>No matching districts.</p>}
          {matches.map(d => <label key={d.id} className="flex items-center gap-2 p-2">
            <Checkbox checked={selected.includes(d.id!)} disabled={disabled} onCheckedChange={() => toggle(d.id!)} />
            {[d.name, d.stateName, d.code].filter(Boolean).join(' · ')}
          </label>)}
        </div>
      </>}
  </details>;
}
