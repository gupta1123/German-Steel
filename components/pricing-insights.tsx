'use client';

import { useId, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, MapPin, Minus } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { format } from 'date-fns';
import { priceMovement, pricingToday, lastDays, type PriceReport, type PriceRange, type PriceRow } from '@/lib/pricing-report';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const decimalCurrency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const money = (value: number) => (Number.isInteger(value) ? currency : decimalCurrency).format(value);
const dayLabel = (day: string) => format(new Date(day + 'T00:00:00'), 'd MMM');

const signed = (value: number) => Math.abs(value) < 0.005 ? '₹0' : (value > 0 ? '+' : '−') + money(Math.abs(value));
type Group = 'brand' | 'city';
type Props = {
  report: PriceReport;
  range: PriceRange;
  onRange: (range: PriceRange) => void;
  onSelect: (group: Group, id: string) => void;
};

function DailyChart({ report }: { report: PriceReport }) {
  const gradientId = useId();
  const { days } = report;
  // Break the line on unreported days instead of manufacturing daily prices.
  const points = days.flatMap((day, i) => {
    const time = Date.parse(day.id);
    const point = { time, average: day.average, day };
    if (!i || time - Date.parse(days[i - 1].id) === 86400000) return [point];
    return [{ time: time - 86400000, average: null, day: null }, point];
  });
  if (points.length > days.length && days.length <= 4) {
    const low = report.min.pricePerTon, high = report.max.pricePerTon;
    const position = (price: number) => high === low ? 50 : (price - low) * 100 / (high - low);
    return <div className="my-auto space-y-4 py-6">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
        <span>Reporting day</span><span>Range and average / MT</span>
      </div>
      {days.map(day => <div key={day.id} className="flex items-center gap-4 text-xs">
        <span className="w-11 shrink-0">{dayLabel(day.id)}</span>
        <span className="relative h-px flex-1 bg-white/20" title={money(day.min.pricePerTon) + ' – ' + money(day.max.pricePerTon)}>
          <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-teal-300/60" style={{ left: position(day.min.pricePerTon) + '%', width: position(day.max.pricePerTon) - position(day.min.pricePerTon) + '%' }} />
          <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-200 ring-4 ring-teal-300/15" style={{ left: position(day.average) + '%' }} />
        </span>
        <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{money(day.average)}</span>
      </div>)}
    </div>;
  }
  const averages = days.map(day => day.average);
  const floor = Math.min(...averages), ceiling = Math.max(...averages);
  // Use whole, evenly spaced rupee ticks. Tooltips keep the precise average.
  const ideal = Math.max(1, (ceiling - floor) / 4);
  const scale = 10 ** Math.floor(Math.log10(ideal));
  const step = [1, 2, 3, 4, 5, 8, 10].find(n => n * scale >= ideal)! * scale;
  const low = Math.max(0, Math.floor((floor - step * 0.15) / step) * step);
  const high = Math.max(low + 2 * step, Math.ceil((ceiling + step * 0.15) / step) * step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);
  return <div className="mb-3 mt-5 h-[185px] min-w-0 sm:h-[206px]" role="group" aria-label="Daily average prices in rupees per metric ton">
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 420, height: 190 }}>
      <AreaChart data={points} margin={{ top: 9, right: 11, left: 0, bottom: 2 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#43dec6" stopOpacity={0.36} />
            <stop offset="100%" stopColor="#43dec6" stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#ffffff" strokeOpacity={0.14} strokeDasharray="3 4" />
        <XAxis type="number" dataKey="time" domain={['dataMin', 'dataMax']} ticks={days.map(day => Date.parse(day.id))}
          interval="preserveStartEnd" minTickGap={15} axisLine={false} tickLine={false} tickMargin={11}
          tick={{ fontSize: 11, fill: '#aac1c6' }} tickFormatter={time => dayLabel(new Date(time).toISOString().slice(0, 10))} />
        <YAxis domain={[low, high]} ticks={ticks} width={61} tickMargin={9} axisLine={false} tickLine={false}
          tick={{ fontSize: 11, fill: '#aac1c6' }} tickFormatter={money} />
        <Tooltip cursor={{ stroke: '#86ddce', strokeDasharray: '3 3' }} content={({ active, payload }) => {
          const day: PriceReport['days'][number] | null = payload?.[0]?.payload?.day;
          if (!active || !day) return null;
          return <div className="rounded-lg border border-white/20 bg-[#071b23] px-3 py-2 text-xs text-white shadow-xl">
            <div className="text-slate-300">{dayLabel(day.id)} · {day.count} {day.count === 1 ? 'price' : 'prices'}</div>
            <div className="mt-1 text-base font-semibold">{money(day.average)} / MT</div>
            <div className="text-slate-300">{money(day.min.pricePerTon)} – {money(day.max.pricePerTon)}</div>
          </div>;
        }} />
        <Area type="monotone" dataKey="average" stroke="#60e4c8" strokeWidth={2.5} fill={`url(#${gradientId})`}
          fillOpacity={1} isAnimationActive={false} activeDot={{ r: 5, fill: '#63e8c9', stroke: '#fff' }}
          dot={({ cx, cy, index, payload }) => {
            if (!payload.day || cx == null || cy == null) return <g key={index} />;
            const latest = index === points.length - 1;
            if (days.length > 12 && !latest && points[index - 1]?.day && points[index + 1]?.day) return <g key={index} />;
            return <g key={index}>
              {latest && <circle cx={cx} cy={cy} r={9} fill="#60e4c8" opacity={0.19} />}
              <circle cx={cx} cy={cy} r={latest ? 4 : 3} stroke="#60e4c8" strokeWidth={2} fill={latest ? '#60e4c8' : '#12363e'} />
            </g>;
          }} />
      </AreaChart>
    </ResponsiveContainer>
  </div>;
}

function OneDay({ report }: { report: PriceReport }) {
  const { min, max, average } = report;
  const spread = max.pricePerTon - min.pricePerTon;
  return <div className="my-auto py-7">
    {spread > 0 ? <>
      <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
        <span>Price spread</span><strong className="text-sm text-white">{money(spread)} / MT</strong>
      </div>
      <div className="relative my-4 h-1.5 rounded-full bg-teal-200/25">
        <div className="h-full rounded-full bg-teal-300" style={{ width: `${(average - min.pricePerTon) / spread * 100}%` }} />
        <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-4 ring-teal-300/25"
          style={{ left: `${(average - min.pricePerTon) / spread * 100}%` }} title={`Average ${money(average)}`} />
      </div>
      <div className="flex justify-between text-sm font-semibold"><span>{money(min.pricePerTon)}</span><span>{money(max.pricePerTon)}</span></div>
    </> : <div className="space-y-1">
      <p className="font-medium">{report.count === 1 ? [min.brandName, min.city].filter(Boolean).join(' · ') : 'All observations have the same price'}</p>
      {report.count === 1 && <p className="text-sm text-slate-300">Reported by {min.officerName}</p>}
    </div>}
    <p className="mt-4 text-xs text-slate-300">One day with prices. Choose a wider period to see a trend.</p>
  </div>;
}

function PriceOverview({ report, range, onRange }: Omit<Props, 'onSelect'>) {
  const last = report.days[report.days.length - 1];
  const movement = priceMovement(report);
  const amount = movement?.amount ?? 0;
  const Icon = amount === 0 ? Minus : amount > 0 ? ArrowUpRight : ArrowDownRight;
  const today = pricingToday();
  const periods = [
    { label: '7D', title: 'Last 7 days', dates: lastDays(7, today) },
    { label: '30D', title: 'Last 30 days', dates: lastDays(30, today) },
    { label: 'MTD', title: 'Month to date', dates: { from: today.slice(0, 8) + '01', to: today } },
  ];
  const market = (row: PriceRow) => [row.brandName, row.city].filter(Boolean).join(' · ');
  const metrics = [
    { label: 'Period average', value: report.average, detail: `${report.count} observation${report.count === 1 ? '' : 's'}` },
    { label: 'Period low', value: report.min.pricePerTon, detail: market(report.min) },
    { label: 'Period high', value: report.max.pricePerTon, detail: market(report.max) },
  ];
  return <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b202b] via-[#0e2e36] to-[#0a393b] px-4 pt-5 text-white shadow-sm sm:px-6 sm:pt-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-[13px] font-medium tracking-wide text-[#d3e3e7] normal-case">
        {report.count === 1 ? 'Recorded price' : 'Daily average'} <span className="mx-1 text-teal-200/60">/</span> {dayLabel(last.id)}
      </h2>
      <div className="flex rounded-lg bg-black/20 p-0.5 ring-1 ring-inset ring-white/10">
        {periods.map(({ title, dates, label }) => <button key={label} type="button" aria-label={title} title={title}
          aria-pressed={range.from === dates.from && range.to === dates.to}
          onClick={() => onRange(dates)}
          className="rounded-md px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white aria-pressed:bg-white/15 aria-pressed:text-white">{label}</button>)}
      </div>
    </div>
    <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
      <span className="text-[32px] font-semibold leading-tight tracking-tight tabular-nums sm:text-[38px]">{money(last.average)}</span>
      <span className="text-sm font-medium text-slate-300">/ MT</span>
    </div>
    {movement && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className={'inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium tabular-nums ' + (amount < 0 ? 'bg-orange-300/10 text-orange-200' : 'bg-teal-300/10 text-teal-200')}>
        <Icon className="h-3.5 w-3.5" />{signed(amount)} ({Math.abs(movement.percent).toFixed(2)}%)
      </span>
      <span className="text-[#b1c9ce]">since {dayLabel(movement.first.id)}</span>
    </div>}
    {movement ? <DailyChart report={report} /> : <OneDay report={report} />}
    {report.count > 1 && <dl className="mt-auto grid grid-cols-3 gap-x-2 border-t border-white/15 py-4 sm:gap-x-4">
      {metrics.map(item => <div key={item.label} className="min-w-0">
        <dt className="text-[11px] text-[#b1c9ce] sm:text-xs">{item.label}</dt>
        <dd className="mt-1 text-sm font-semibold tracking-tight tabular-nums sm:text-lg">{money(item.value)}</dd>
        <dd title={item.detail} className="mt-0.5 break-words text-[11px] leading-4 text-[#b1c9ce] sm:text-xs">{item.detail}</dd>
      </div>)}
    </dl>}
  </section>;
}

const marks = [
  'bg-blue-50 text-blue-800 dark:bg-blue-400/15 dark:text-blue-200',
  'bg-teal-50 text-teal-800 dark:bg-teal-400/15 dark:text-teal-200',
  'bg-violet-50 text-violet-800 dark:bg-violet-400/15 dark:text-violet-200',
  'bg-amber-50 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200',
  'bg-rose-50 text-rose-800 dark:bg-rose-400/15 dark:text-rose-200',
  'bg-slate-100 text-slate-700 dark:bg-slate-400/15 dark:text-slate-200',
];

export function BrandMark({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2);
  const color = [...name].reduce((hash, letter) => (hash * 31 + letter.charCodeAt(0)) % 997, 0);
  return <span aria-hidden="true" className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold tracking-tight ${marks[color % marks.length]}`}>{initials.toUpperCase()}</span>;
}

function Comparison({ report, onSelect }: Pick<Props, 'report' | 'onSelect'>) {
  const [group, setGroup] = useState<Group>(report.brands.length === 1 && report.cities.length > 1 ? 'city' : 'brand');
  const entries = group === 'brand' ? report.brands : report.cities;
  const [page, setPage] = useState(0);
  const current = Math.min(page, Math.ceil(entries.length / 5) - 1);
  const start = current * 5;
  const grid = 'grid grid-cols-[minmax(0,1fr)_auto_86px] items-center gap-2 px-3 sm:gap-4 sm:px-5';
  return <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-5">
      <h2 className="text-base font-semibold tracking-tight normal-case">Market comparison</h2>
      <div className="flex rounded-lg bg-muted p-1">
        {(['brand', 'city'] as const).map(key => <button type="button" key={key} onClick={() => { setGroup(key); setPage(0); }} aria-pressed={key === group}
          className="rounded-md px-3 py-1 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm">{key === 'brand' ? 'Brand' : 'City'}</button>)}
      </div>
    </div>
    <div className={grid + ' border-y bg-muted/40 py-2.5 text-xs font-medium text-muted-foreground'}>
      <span>{group === 'brand' ? 'Brand' : 'City'} · range</span><span>Avg / MT</span><span className="text-right" title="Difference from the period average">vs period avg</span>
    </div>
    <div className="divide-y">
      {entries.slice(start, start + 5).map(entry => {
        const diff = entry.average - report.average;
        return <button type="button" key={entry.id} onClick={() => onSelect(group, entry.id)}
          title={`Filter by ${entry.label}`} className={grid + ' group min-h-[64px] w-full py-2.5 text-left text-xs tabular-nums transition-colors hover:bg-muted/60 sm:text-[13px]'}>
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="hidden min-[405px]:block">{group === 'brand' ? <BrandMark name={entry.label} /> :
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground"><MapPin className="h-4 w-4" /></span>}</span>
            <span className="min-w-0">
              <span className="block break-words font-semibold normal-case group-hover:underline">{entry.label}</span>
              <span className="mt-1 block text-[11px] font-normal text-muted-foreground normal-case">{entry.min.pricePerTon === entry.max.pricePerTon ? (entry.count === 1 ? (group === 'brand' ? entry.min.city : entry.min.brandName) : 'Same price') : `${money(entry.min.pricePerTon)} – ${money(entry.max.pricePerTon)}`}</span>
            </span>
          </span>
          <span className="text-right font-semibold">{money(entry.average)}
            <span className="mt-1 block text-[11px] font-normal text-muted-foreground normal-case">{entry.count} {entry.count === 1 ? 'price' : 'prices'}</span>
          </span>
          <span className={'justify-self-end whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium ' + (diff < 0 ? 'bg-teal-50 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200' : diff > 0 ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200' : 'text-muted-foreground')}>{signed(diff)}</span>
        </button>;
      })}
    </div>
    {entries.length < 4 && <div className="mx-4 my-4 rounded-xl bg-muted/60 px-4 py-3 text-xs text-muted-foreground">
      {entries.length > 1 ? <>
        <div className="text-sm font-semibold text-foreground">{money(entries[entries.length - 1].average - entries[0].average)} / MT</div>
        <p className="mt-1 leading-5">Gap between the lowest and highest averages, {entries[0].label} and {entries[entries.length - 1].label}.</p>
      </> : <p className="leading-5">Only one {group} matches. Change the filters or dates for a broader comparison.</p>}
    </div>}
    <div className="mt-auto flex items-center gap-1 border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
      <span className="mr-auto">{entries.length > 5 && `${start + 1}–${Math.min(start + 5, entries.length)} of `}{entries.length} {group === 'brand' ? entries.length === 1 ? 'brand' : 'brands' : entries.length === 1 ? 'city' : 'cities'}</span>
      {entries.length > 5 && <>
        <button type="button" aria-label="Previous comparisons" disabled={current === 0} className="rounded border p-1 hover:bg-muted disabled:opacity-40" onClick={() => setPage(current - 1)}><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" aria-label="Next comparisons" disabled={start + 5 >= entries.length} className="rounded border p-1 hover:bg-muted disabled:opacity-40" onClick={() => setPage(current + 1)}><ChevronRight className="h-4 w-4" /></button>
      </>}
    </div>
  </section>;
}

export function PricingInsights(props: Props) {
  if (props.report.count === 1) return <div className="grid min-w-0 gap-4 md:grid-cols-[1.3fr_1fr]">
    <PriceOverview {...props} />
    <section className="flex flex-col justify-center gap-3 rounded-2xl border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <BrandMark name={props.report.min.brandName} />
        <div><h2 className="font-semibold normal-case">{props.report.min.brandName}</h2>
          <p className="text-xs text-muted-foreground">1 observation</p></div>
      </div>
      <p className="flex items-center gap-2 text-sm"><MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
        {[props.report.min.city, props.report.min.state, props.report.min.pinCode].filter(Boolean).join(', ')}</p>
      <p className="line-clamp-3 break-words text-sm leading-6 text-muted-foreground">{props.report.min.remarks || 'No remarks recorded.'}</p>
    </section>
  </div>;
  return <div className="grid min-w-0 gap-4 min-[1120px]:grid-cols-[minmax(0,1.28fr)_minmax(385px,1fr)]">
    <PriceOverview {...props} />
    <Comparison {...props} />
  </div>;
}
