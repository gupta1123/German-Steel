'use client';

import { CalendarDays, ChevronDown } from 'lucide-react';
import { format } from 'date-fns';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { lastDays, pricingToday, type PriceRange } from '@/lib/pricing-report';

function periodName({ from, to }: PriceRange) {
  const date = (day: string, pattern: string) => format(new Date(day + 'T00:00:00'), pattern);
  if (from === to) return date(to, 'd MMM yyyy');
  const pattern = from.slice(0, 7) === to.slice(0, 7) ? 'd' : from.slice(0, 4) === to.slice(0, 4) ? 'd MMM' : 'd MMM yy';
  return date(from, pattern) + ' – ' + date(to, 'd MMM yyyy');
}

export function PricingPeriod({ range, onChange }: { range: PriceRange; onChange: (range: PriceRange) => void }) {
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState(range);
  const today = pricingToday();
  const presets = [
    { name: 'Today', range: lastDays(1, today) },
    { name: 'Last 7 days', range: lastDays(7, today) },
    { name: 'Last 30 days', range: lastDays(30, today) },
    { name: 'This month', range: { from: today.slice(0, 8) + '01', to: today } },
  ];
  const error = dates.from && dates.to && (dates.from > dates.to ? 'End date must be on or after the start date.'
    : dates.to > today ? 'Select today or an earlier date.' : '');
  const apply = (next: PriceRange) => { setOpen(false); onChange(next); };
  return <Popover open={open} onOpenChange={value => { setOpen(value); if (value) setDates(range); }}>
    <PopoverTrigger asChild>
      <Button aria-label={`Report dates, ${periodName(range)}`} variant="outline" className="h-10 w-full justify-between gap-1 rounded-lg bg-card px-2.5 text-xs font-medium shadow-sm sm:text-[13px]">
        <CalendarDays className="h-4 w-4 text-muted-foreground" />
        <span className="truncate">{periodName(range)}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-[min(360px,calc(100vw-24px))] space-y-4" align="start">
      <div className="grid grid-cols-2 gap-1.5">
        {presets.map(item => <Button type="button" key={item.name} size="sm"
          variant={range.from === item.range.from && range.to === item.range.to ? 'default' : 'outline'}
          onClick={() => apply(item.range)}>{item.name}</Button>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0 text-xs font-medium">Start date
          <Input type="date" max={today} value={dates.from} className="mt-1 px-1.5 text-sm" onChange={event => {
            const from = event.target.value;
            setDates({ from, to: from > dates.to ? from : dates.to });
          }} />
        </label>
        <label className="min-w-0 text-xs font-medium">End date
          <Input type="date" min={dates.from} max={today} value={dates.to} className="mt-1 px-1.5 text-sm" onChange={event => setDates({ ...dates, to: event.target.value })} />
        </label>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button variant="ghost" size="sm" disabled={!dates.from || dates.from > today} onClick={() => apply({ from: dates.from, to: dates.from })}>Start date only</Button>
        <Button size="sm" disabled={!dates.from || !dates.to || !!error} onClick={() => apply(dates)}>Apply dates</Button>
      </div>
    </PopoverContent>
  </Popover>;
}
