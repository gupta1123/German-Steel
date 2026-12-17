'use client';
import { useMemo, useState } from 'react';
import { format, subMonths } from 'date-fns';
import {
  ArrowRight,
  ChartNoAxesColumn,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  X,
} from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  explorerDays,
  priceKeys,
  priceRanking,
  lastDays,
  marketSignals,
  priceMovement,
  pricingToday,
  previousPeriod,
  type PriceComparison,
  type PriceRange,
  type PriceRow,
  type PriceReport,
  type CompareBy,
} from '@/lib/pricing-report';
import { PricingPeriod } from './pricing-period';
import { money } from './pricing-insights';
import { PricingTrend, palette, signed, dateLabel } from './pricing-trend';

type Props = {
  rows: PriceRow[];
  previous: PriceRow[] | null;
  report: PriceReport;
  range: PriceRange;
  comparison: PriceComparison;
  comparisonError: boolean;
  onRange: (range: PriceRange) => void;
  onSelect: (by: CompareBy, id: string) => void;
  onMarket: (brand: string, city: string) => void;
  onCompare: (value: PriceComparison) => void;
};
type Drawer = { label: string; rows: PriceRow[]; note?: string };
type Insight = { text: string; action: () => void; label?: string };
const toggle =
  'inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 aria-pressed:bg-white/15 aria-pressed:text-white';
const count = (n: number) => (n === 1 ? '1 observation' : n + ' observations');

function Observations({ data, close }: { data: Drawer | null; close: () => void }) {
  const [limit, setLimit] = useState(40);
  return (
    <Sheet
      open={!!data}
      onOpenChange={(open) => {
        if (!open) {
          close();
          setLimit(40);
        }
      }}
    >
      <SheetContent className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-5 pr-10 text-left">
          <SheetTitle>{data?.label}</SheetTitle>
          <SheetDescription>
            {count(data?.rows.length ?? 0)} · ₹ per metric tonne
            {data?.note && <span className="mt-2 block">{data.note}</span>}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 divide-y overflow-y-auto px-5">
          {data?.rows.slice(0, limit).map((row) => {
            const created = row.createdAt && new Date(row.createdAt);
            return (
              <article className="space-y-1 py-4 text-sm" key={row.id}>
                <div className="flex justify-between gap-3 font-semibold">
                  <span>
                    {row.brandName} · {row.city}
                  </span>
                  <span>{money(row.pricePerTon)}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Observed {dateLabel(row.observationDate)} · #{row.id}
                </p>
                <p className="text-xs">
                  {row.officerName}
                  {created &&
                    Number.isFinite(created.getTime()) &&
                    ' · Entered ' +
                      created.toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }) +
                      ' IST'}
                </p>
                {row.remarks && (
                  <p className="break-words pt-1 text-xs text-muted-foreground normal-case">{row.remarks}</p>
                )}
              </article>
            );
          })}
          {data && limit < data.rows.length && (
            <button className="w-full py-4 text-sm font-medium underline" onClick={() => setLimit(limit + 40)}>
              Show more records
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Ranking({ report, by, choose }: { report: PriceReport; by: CompareBy; choose: (value: string) => void }) {
  const [reference, setReference] = useState('lowest');
  const ranking = priceRanking(report, by, reference);
  const columns =
    'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 sm:grid-cols-[22%_minmax(0,1fr)_108px_105px]';
  return (
    <div className="flex max-h-[360px] flex-col sm:max-h-[352px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2 text-xs text-slate-300">
        <label className="inline-flex max-w-full items-center gap-2">
          <span className="shrink-0">Compare with</span>
          <select
            className="min-w-0 max-w-[180px] rounded-md border border-white/20 bg-[#123640] px-2 py-1.5 text-white"
            value={ranking.reference}
            onChange={(event) => setReference(event.target.value)}
          >
            <option value="lowest">Lowest {by} average</option>
            <option value="average">Period average</option>
            {ranking.rows.map((entry) => (
              <option key={entry.id} value={'item:' + entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <span className="font-medium text-white">{money(ranking.base)}/MT</span>
        {ranking.spread === 0 && (
          <span>{ranking.rows.length === 1 ? 'Only one ' + by + ' in this selection' : 'All averages are equal'}</span>
        )}
      </div>
      <div className="min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
        <div className={columns + ' sticky top-0 z-10 bg-[#10323a] px-2 py-1.5 text-[11px] text-slate-300'}>
          <span>{by === 'brand' ? 'Brand' : 'City'}</span>
          <span className="hidden justify-between tabular-nums sm:flex">
            <span>₹0</span>
            <span>Average price / MT</span>
            <span>{money(ranking.rows[0].average)}</span>
          </span>
          <span className="w-[85px] text-right sm:w-auto">Average / MT</span>
          <span className="w-[85px] text-right sm:w-auto">Gap / MT</span>
        </div>
        {ranking.rows.map((entry, i) => (
          <button
            type="button"
            key={entry.id}
            onClick={() => choose(entry.id)}
            className={columns + ' w-full gap-y-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-white/10 sm:text-sm'}
            title={entry.label + ' · ' + signed(entry.delta) + '/MT vs ' + money(ranking.base) + ' · View trend'}
          >
            <span className="min-w-0">
              <span className="block truncate">
                {i + 1}. {entry.label}
              </span>
              <span className="block text-[11px] text-slate-300 normal-case">{count(entry.count)}</span>
            </span>
            <span
              className="relative col-span-3 row-start-2 h-2 rounded-sm bg-white/5 sm:col-span-1 sm:row-auto sm:h-3"
              aria-hidden
            >
              <span
                className="absolute inset-y-0 left-0 rounded-sm bg-teal-300"
                style={{ width: entry.width + '%' }}
              />
            </span>
            <span className="w-[85px] text-right tabular-nums sm:w-auto">{money(entry.average)}</span>
            <span
              className={
                'w-[85px] text-right font-semibold tabular-nums sm:w-auto ' +
                (entry.delta < 0 ? 'text-orange-300' : entry.delta > 0 ? 'text-teal-200' : 'text-slate-300')
              }
            >
              {signed(entry.delta)}
              {entry.percentGap !== null && (
                <span className="block text-[11px] font-normal">
                  {entry.percentGap > 0 ? '+' : ''}{entry.percentGap.toFixed(2)}%
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function PricingMarket({
  rows,
  previous,
  report,
  range,
  comparison,
  comparisonError,
  onRange,
  onSelect,
  onMarket,
  onCompare,
}: Props) {
  const [view, setView] = useState<'trend' | 'ranking'>('trend');
  const [by, setBy] = useState<CompareBy>(comparison?.by ?? (report.brands.length === 1 ? 'city' : 'brand'));
  const [showAverage, setShowAverage] = useState(false);
  const [extreme, setExtreme] = useState<'min' | 'max' | null>(null);
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [cursor, setCursor] = useState(0);
  const days = useMemo(() => explorerDays(rows, comparison), [rows, comparison]);
  const data = useMemo(() => marketSignals(rows, previous ?? []), [rows, previous]);
  const last = days.at(-1)!;
  const change = priceMovement(report);
  const previousDay = data.previous?.days.at(-1);
  const delta = change?.amount ?? (previousDay ? Math.round((last.average - previousDay.average) * 100) / 100 : null);
  const base = change?.first ?? previousDay;
  const point = extreme ? report[extreme] : null;
  const today = pricingToday();
  const presets = [
    { name: 'Today', dates: lastDays(1, today) },
    { name: '7D', dates: lastDays(7, today) },
    { name: '30D', dates: lastDays(30, today) },
    ...[3, 6].map((n) => ({
      name: n + 'M',
      dates: { from: format(subMonths(new Date(today + 'T12:00:00'), n), 'yyyy-MM-dd'), to: today },
    })),
  ];
  const prior = previousPeriod(range);
  const insights: Insight[] = [];
  const move = data.changes.find((c) => c.delta !== 0);
  const inspect = (row: PriceRow) => {
    if (report.brands.length === 1 && report.cities.length === 1) {
      setDrawer({
        label: row.brandName + ' · ' + row.city,
        rows,
        note: 'Current period observations for this market.',
      });
    } else onMarket(priceKeys.brand(row), priceKeys.city(row));
  };
  if (move)
    insights.push({
      text: `${move.row.brandName} in ${move.row.city} had the largest comparable change, ${signed(move.delta)}/MT vs the previous period (${move.count} vs ${move.priorCount} prices).`,
      action: () => inspect(move.row),
    });
  const flag = data.unusual[0];
  if (flag)
    insights.push({
      text: `${flag.row.brandName} in ${flag.row.city} was ${Math.abs(flag.percent).toFixed(1)}% ${flag.percent > 0 ? 'above' : 'below'} its previous median on ${dateLabel(flag.row.observationDate, 'd MMM')}.`,
      label: 'Review',
      action: () =>
        setDrawer({
          label: 'Prices to review',
          rows: data.unusual.map((f) => f.row),
          note: 'At least 10% from the previous median for the same brand and city, based on five or more prior prices.',
        }),
    });
  const gaps = data.missing;
  if (gaps.length)
    insights.push({
      text: `${gaps.length} previously covered ${gaps.length === 1 ? 'city has' : 'cities have'} no reports this period, including ${gaps[0].city}.`,
      label: 'Previous records',
      action: () =>
        setDrawer({
          label: 'Markets without updates',
          rows: (previous ?? []).filter((r) =>
            gaps.some((g) => g.city.trim().toLowerCase() === r.city.trim().toLowerCase()),
          ),
        }),
    });
  for (const axis of ['brand', 'city'] as const) {
    const entries = axis === 'brand' ? report.brands : report.cities;
    const low = entries[0],
      high = entries.at(-1)!;
    if (low.average === high.average || !low.id || !high.id) continue;
    if (comparison?.by === axis && comparison.items.length === 2) continue;
    insights.push({
      text: `${high.label} averaged ${money(high.average - low.average)}/MT more than ${low.label} over this period.`,
      action: () => onCompare({ by: axis, items: [high, low].map((e) => ({ value: e.id, label: e.label })) }),
    });
  }
  if (data.previous) {
    const diff = Math.round((report.average - data.previous.average) * 100) / 100;
    insights.push({
      text: `The period average ${diff === 0 ? 'was unchanged' : 'moved ' + signed(diff) + '/MT'} compared with ${dateLabel(prior.from, 'd MMM')} – ${dateLabel(prior.to, 'd MMM')}.`,
      action: () => setDrawer({ label: 'Previous period', rows: previous ?? [] }),
      label: 'Previous records',
    });
  }
  if (!insights.length)
    insights.push({
      text: `${count(report.count)} across ${report.days.length} reporting ${report.days.length === 1 ? 'day' : 'days'}. A wider period may reveal more changes.`,
      action: () => setDrawer({ label: 'Recorded prices', rows }),
      label: 'View records',
    });
  const insight = insights[cursor % insights.length];
  const ranked = by === 'brand' ? report.brands : report.cities;
  const trend = view === 'trend';
  const latestEntry = last.records
    .map((row) => Date.parse(row.createdAt))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0];
  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="bg-gradient-to-br from-[#0a202b] via-[#0d3039] to-[#103b3b] px-4 pb-4 pt-5 text-white sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xs font-medium text-slate-300 normal-case">
              {trend
                ? 'Latest daily average · ' + dateLabel(last.date)
                : 'Average by ' + by + ' · ' + dateLabel(range.from, 'd MMM') + ' – ' + dateLabel(range.to)}
            </h2>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
                {money(trend ? last.average : report.average)}
              </span>
              <span className="text-sm text-slate-300">/ MT</span>
            </div>
          </div>
          <div className="flex rounded-lg bg-black/20 p-1 ring-1 ring-white/10">
            <button type="button" className={toggle} aria-pressed={trend} onClick={() => setView('trend')}>
              <ChartNoAxesCombined size={15} />
              Trend
            </button>
            <button
              type="button"
              className={toggle}
              aria-pressed={!trend}
              onClick={() => {
                setView('ranking');
                setExtreme(null);
              }}
            >
              <ChartNoAxesColumn size={15} />
              Ranking
            </button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          {trend ? (
            <div className="flex flex-wrap items-center gap-2">
              {delta !== null && base && (
                <>
                  <span className={delta < 0 ? 'text-orange-300' : 'text-teal-200'}>
                    {signed(delta)} ({Math.abs((delta * 100) / base.average).toFixed(2)}%)
                  </span>
                  <span>since {dateLabel(base.id, 'd MMM')}</span>
                </>
              )}
              <button
                className="underline underline-offset-4 normal-case"
                onClick={() => setDrawer({ label: dateLabel(last.date), rows: last.records })}
              >
                {count(last.count)} on {dateLabel(last.date, 'd MMM')}
              </button>
              {latestEntry != null && (
                <span className="text-[11px]">
                  Last entry{' '}
                  {new Date(latestEntry).toLocaleString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    day: 'numeric',
                    month: 'short',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}{' '}
                  IST
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button className={toggle} aria-pressed={by === 'brand'} onClick={() => setBy('brand')}>
                Brands
              </button>
              <button className={toggle} aria-pressed={by === 'city'} onClick={() => setBy('city')}>
                Cities
              </button>
              <span>{money(ranked.at(-1)!.average - ranked[0].average)} spread</span>
            </div>
          )}
          <button
            className="text-teal-200 underline underline-offset-4 normal-case"
            onClick={() => setDrawer({ label: 'Period observations', rows: rows.filter((r) => r.pricePerTon > 0) })}
          >
            {count(report.count)} in period
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
          {trend &&
            comparison?.items.map((item, i) => (
              <span className="inline-flex items-center gap-1.5" key={item.value}>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: palette[i] }} />
                {item.label} {last.values[i] ? money(last.values[i]!.average) : '—'}
              </span>
            ))}
          {trend && last.gap !== null && <span>Gap {money(last.gap)}/MT</span>}
          {trend && comparison && (
            <button
              className="inline-flex items-center gap-1 text-slate-300 normal-case"
              onClick={() => onCompare(null)}
            >
              <X size={13} />
              End comparison
            </button>
          )}
          {trend && point && (
            <button
              className="text-teal-100 underline normal-case"
              onClick={() => setDrawer({ label: dateLabel(point.observationDate), rows: [point] })}
            >
              {point.brandName} · {point.city} · {dateLabel(point.observationDate)} · {money(point.pricePerTon)} ↗
            </button>
          )}
        </div>
        {trend ? (
          <PricingTrend
            days={days}
            flags={data.unusual}
            comparison={comparison}
            highlight={point}
            average={showAverage ? report.average : null}
            open={(day) => setDrawer({ label: dateLabel(day.date), rows: day.records })}
          />
        ) : (
          <Ranking
            key={by}
            report={report}
            by={by}
            choose={(id) => {
              setView('trend');
              onSelect(by, id);
            }}
          />
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <span>
            {trend
              ? days.length === 1
                ? 'Select the price range to view records.'
                : 'Select a date to view records. Gaps indicate missing reports.'
              : 'Select a row to see its trend.'}{' '}
            {trend && flag && (
              <button
                className="text-amber-300 normal-case"
                onClick={() =>
                  setDrawer({
                    label: 'Prices to review',
                    rows: data.unusual.map((f) => f.row),
                    note: 'At least 10% from the previous median for this brand and city, based on five or more prior prices.',
                  })
                }
              >
                ! Review unusual prices
              </button>
            )}
          </span>
          <div className="flex flex-wrap items-center gap-0.5">
            {presets.map(({ name, dates }) => (
              <button
                className="rounded-md px-2 py-1.5 text-xs font-medium hover:bg-white/10 aria-pressed:bg-white/15 aria-pressed:text-white"
                key={name}
                aria-pressed={dates.from === range.from && dates.to === range.to}
                onClick={() => onRange(dates)}
              >
                {name}
              </button>
            ))}
            <div className="[&>button]:h-8 [&>button]:border-white/15 [&>button]:bg-transparent [&>button]:text-xs [&>button]:text-white">
              <PricingPeriod range={range} onChange={onRange} />
            </div>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 divide-x border-b">
        {(['min', 'average', 'max'] as const).map((key, i) => {
          const row = key === 'average' ? null : report[key];
          return (
            <button
              type="button"
              key={key}
              className="min-w-0 p-3 text-left hover:bg-muted/50 aria-pressed:bg-teal-500/10 sm:px-6 sm:py-4"
              aria-pressed={trend && (key === 'average' ? showAverage : extreme === key)}
              onClick={() => {
                setView('trend');
                if (key === 'average') setShowAverage(!showAverage);
                else setExtreme(extreme === key ? null : key);
              }}
            >
              <span className="block text-xs text-muted-foreground">{['Lowest', 'Period average', 'Highest'][i]}</span>
              <span className="my-1 block break-words text-sm font-semibold tabular-nums sm:text-xl">
                {money(row?.pricePerTon ?? report.average)}
              </span>
              <span className="block break-words text-[11px] text-muted-foreground normal-case sm:truncate sm:text-xs">
                {row
                  ? [row.brandName, row.city].join(' · ')
                  : showAverage && trend
                    ? 'Hide average line'
                    : 'Show average line'}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 bg-teal-500/5 px-4 py-3 text-[13px] sm:px-6">
        <Lightbulb size={17} className="text-teal-700 dark:text-teal-300" />
        <p className="min-w-[160px] flex-1 leading-5" aria-live="polite">
          {insight.text}
        </p>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            className="flex items-center gap-1 font-medium text-teal-800 normal-case dark:text-teal-200"
            onClick={() => {
              setView('trend');
              insight.action();
            }}
          >
            {insight.label ?? 'Explore'}
            <ArrowRight size={14} />
          </button>
          {insights.length > 1 && (
            <>
              <button
                className="rounded border p-1"
                aria-label="Previous insight"
                onClick={() => setCursor((cursor + insights.length - 1) % insights.length)}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                className="rounded border p-1"
                aria-label="Next insight"
                onClick={() => setCursor((cursor + 1) % insights.length)}
              >
                <ChevronRight size={15} />
              </button>
            </>
          )}
        </div>
      </div>
      {comparisonError && (
        <p role="status" className="px-5 pb-3 text-xs text-muted-foreground">
          Previous prices unavailable. Refresh to retry.
        </p>
      )}
      <Observations data={drawer} close={() => setDrawer(null)} />
    </section>
  );
}
