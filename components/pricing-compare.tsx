'use client';
import { useState } from 'react';
import { Plus, Check, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  filterPrices,
  priceKeys,
  priceLabels,
  type PriceRow,
  type PriceComparison,
  type PriceFilters,
  type CompareBy,
  type PriceOption,
} from '@/lib/pricing-report';

type Props = {
  rows: PriceRow[];
  filters: PriceFilters;
  comparison: PriceComparison;
  apply: (value: PriceComparison) => void;
};

function Choices({ rows, filters, comparison, apply }: Props) {
  const [by, setBy] = useState<CompareBy>(comparison?.by ?? (filters.brand && !filters.city ? 'city' : 'brand'));
  const [search, setSearch] = useState('');
  const valid = filterPrices(rows, { ...filters, [by]: '' }).filter((r) => r.pricePerTon > 0);
  const options = Array.from(new Map(valid.map((r) => [priceKeys[by](r), priceLabels[by](r)])), ([value, label]) => ({
    value,
    label,
  }))
    .filter((o) => o.value)
    .sort((a, b) => a.label.localeCompare(b.label));
  const [picked, setPicked] = useState<PriceOption[]>(
    () => comparison?.items ?? options.filter((o) => o.value === filters[by]),
  );
  const matches = options.filter((o) => o.label.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <strong className="text-sm">Compare by</strong>
        <span className="text-xs text-muted-foreground">Choose 2–5</span>
      </div>
      <div className="flex gap-1 rounded-lg bg-muted p-1">
        {(['brand', 'city'] as const).map((k) => (
          <button
            key={k}
            type="button"
            className="flex-1 rounded-md py-1.5 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow"
            aria-pressed={by === k}
            onClick={() => {
              if (by !== k) {
                setBy(k);
                setSearch('');
                setPicked(comparison?.by === k ? comparison.items : []);
              }
            }}
          >
            {k === 'brand' ? 'Brands' : 'Cities'}
          </button>
        ))}
      </div>
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Search comparisons"
        placeholder={by === 'brand' ? 'Search brands' : 'Search cities'}
        className="h-9"
      />
      <div className="max-h-52 overflow-auto">
        {matches.map((o) => {
          const active = picked.some((p) => p.value === o.value);
          return (
            <button
              type="button"
              key={o.value}
              aria-pressed={active}
              disabled={!active && picked.length === 5}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted disabled:opacity-40"
              onClick={() => setPicked(active ? picked.filter((p) => p.value !== o.value) : [...picked, o])}
            >
              <span
                className={
                  'grid h-4 w-4 shrink-0 place-items-center rounded border ' + (active ? 'bg-teal-700 text-white' : '')
                }
              >
                {active && <Check size={12} />}
              </span>
              {o.label}
            </button>
          );
        })}
        {!matches.length && <p className="p-2 text-xs text-muted-foreground">No matches in these filters.</p>}
      </div>
      {picked
        .filter((p) => !options.some((o) => o.value === p.value))
        .map((p) => (
          <button
            key={p.value}
            className="flex items-center gap-1 text-xs"
            onClick={() => setPicked(picked.filter((a) => a.value !== p.value))}
          >
            {p.label} · No reports <X size={12} />
          </button>
        ))}
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => (comparison ? apply(null) : setPicked([]))}>
          {comparison ? 'End comparison' : 'Clear'}
        </Button>
        <Button size="sm" disabled={picked.length < 2} onClick={() => apply({ by, items: picked })}>
          Compare ({picked.length})
        </Button>
      </div>
    </div>
  );
}

export function PricingCompare(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10 gap-1.5 rounded-lg text-xs">
          <Plus size={15} />
          {props.comparison ? 'Edit comparison' : 'Compare'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-[min(320px,calc(100vw-24px))]">
        {open && (
          <Choices
            {...props}
            apply={(next) => {
              props.apply(next);
              setOpen(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
