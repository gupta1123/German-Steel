"use client";

import { useEffect, useState } from 'react';
import { ChevronsUpDown, X } from 'lucide-react';
import { teamsApi, type TeamRegion } from '@/lib/teams-api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export function SalesRegionPicker({ token, regions, selected, onChange, onLoad, disabled }: {
  token: string;
  regions: TeamRegion[] | null;
  selected: number[];
  onChange: (ids: number[]) => void;
  onLoad: (regions: TeamRegion[]) => void;
  disabled: boolean;
}) {
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!token || regions) return;
    let cancelled = false;
    setError('');
    teamsApi.getRegions(token).then(rows => {
      if (!cancelled) onLoad(rows.sort((a, b) => a.name.localeCompare(b.name)));
    }).catch(cause => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Unable to load regions.');
    });
    return () => { cancelled = true; };
  }, [token, regions, retry, onLoad]);

  const byId = new Map(regions?.map(region => [region.id, region]));
  const active = regions?.filter(region => region.active) ?? [];
  const matches = active.filter(region => `${region.name} ${region.code} ${region.id}`.toLowerCase().includes(search.trim().toLowerCase()));
  const toggle = (id: number) => onChange(selected.includes(id)
    ? selected.filter(value => value !== id)
    : [...selected, id]);
  const label = (region: TeamRegion) => `${region.name} · ${region.code || '#' + region.id}`;

  return <section aria-label="Sales regions" className="space-y-2 rounded-lg border bg-muted/20 p-4">
    <h4 className="text-sm font-medium">Working area · Sales regions</h4>
    <p className="text-xs text-muted-foreground">Select all regions the employee should cover. Removing all clears personal regions. Team regions still apply.</p>
    {selected.length > 0 && <div className="flex flex-wrap gap-2">
      {selected.map(id => {
        const region = byId.get(id);
        const name = region ? label(region) : `Region #${id}`;
        return <Badge key={id} variant="secondary" className="max-w-full gap-1 whitespace-normal pr-1">
          {name}{regions && !region?.active && ' (unavailable)'}
          <button type="button" disabled={disabled || !regions} aria-label={`Remove ${name}`} onClick={() => toggle(id)} className="rounded-sm p-1 hover:bg-background"><X className="h-3 w-3" /></button>
        </Badge>;
      })}
    </div>}
    {error ? <div role="alert" className="text-xs text-destructive">{error} Existing assignments will be kept.
      <Button type="button" size="sm" variant="link" onClick={() => setRetry(v => v + 1)}>Retry</Button>
    </div> : <Popover onOpenChange={() => setSearch('')}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled || !active.length} className="w-full justify-between">
          {!regions ? 'Loading regions…' : !active.length ? 'No active sales regions' : 'Select sales regions'}
          <ChevronsUpDown className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-2">
        <Input type="search" aria-label="Search sales regions" placeholder="Search by region or code" value={search} onChange={e => setSearch(e.target.value)} />
        <div className="mt-1 max-h-56 overflow-y-auto">
          {!matches.length && <p className="p-3 text-sm text-muted-foreground">No matching regions.</p>}
          {matches.map(region => <label key={region.id} className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-muted">
            <Checkbox checked={selected.includes(region.id)} disabled={disabled} onCheckedChange={() => toggle(region.id)} />
            {label(region)}
          </label>)}
        </div>
      </PopoverContent>
    </Popover>}
  </section>;
}
