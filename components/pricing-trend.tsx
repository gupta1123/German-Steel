'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { format } from 'date-fns';
import { money } from './pricing-insights';
import {
  priceKeys,
  type ExplorerDay,
  type PriceRow,
  type MarketAnalysis,
  type PriceComparison,
} from '@/lib/pricing-report';

export const palette = ['#50e3c2', '#fbbf54', '#a8adff', '#fb92bd', '#66caff'];
export const dateLabel = (date: string, pattern = 'd MMM yyyy') => format(new Date(date + 'T00:00:00'), pattern);
export const signed = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '') + money(Math.abs(value));
type Props = {
  comparison: PriceComparison;
  days: ExplorerDay[];
  average: number | null;
  highlight: PriceRow | null;
  flags: MarketAnalysis['unusual'];
  open: (day: ExplorerDay) => void;
};

function ChartTip({ day, flag }: { day: ExplorerDay; flag?: Props['flags'][number] }) {
  return (
    <div className="rounded-xl border border-white/20 bg-[#071a21] px-3 py-2.5 text-xs text-white shadow-xl">
      <div className="mb-2 flex justify-between gap-3 font-medium">
        <span>{dateLabel(day.date)}</span>
        <span className="text-slate-300">
          {day.count} {day.count === 1 ? 'price' : 'prices'}
        </span>
      </div>
      {day.values.map(
        (v, i) =>
          v && (
            <div key={i} className="flex items-center gap-2 py-0.5">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: palette[i] }} />
              <span className="flex-1 truncate">{v.label}</span>
              <strong>{money(v.average)}</strong>
              {v.change !== null && <span className="text-[11px] text-slate-300">{signed(v.change)}</span>}
            </div>
          ),
      )}
      {day.values.length > 1 && (
        <div className="mt-2 border-t border-white/15 pt-2">
          Avg {money(day.average)}
          {day.gap !== null && ' · Gap ' + money(day.gap)}
        </div>
      )}
      {day.values.some((v) => v?.previous) && (
        <div className="mt-1 text-[10px] text-slate-400">Change from each previous daily average</div>
      )}
      {flag && (
        <p className="mt-2 text-amber-300">
          {flag.row.brandName} · {flag.row.city} · {money(flag.row.pricePerTon)} ({flag.percent.toFixed(1)}% vs prior
          median)
        </p>
      )}
      <p className="mt-2 text-teal-300">Select to view records →</p>
    </div>
  );
}

export function PricingTrend(props: Props) {
  if (props.days.length > 1) return <Timeline {...props} />;
  const {
    days: [day],
    comparison,
    average,
    highlight,
    open,
  } = props;
  const min = day.min.pricePerTon;
  const max = day.max.pricePerTon;
  const position = (value: number) => (max === min ? '50%' : ((value - min) * 100) / (max - min) + '%');
  return (
    <button
      type="button"
      aria-label={'View observations on ' + dateLabel(day.date)}
      className="my-4 block w-full rounded-xl bg-white/5 p-4 text-left text-xs normal-case"
      onClick={() => open(day)}
    >
      <span className="mb-4 flex flex-wrap justify-between gap-1 text-slate-300">
        <span>Reported prices · {dateLabel(day.date)}</span>
        <span>{money(max - min)}/MT spread</span>
      </span>
      {day.values.map((value, i) => {
        if (!value) return null;
        const records = comparison
          ? day.records.filter((row) => priceKeys[comparison.by](row) === value.value)
          : day.records;
        return (
          <span key={i} className="block py-2">
            <span className="flex justify-between gap-1">
              <span>
                {value.label} · {value.count} {value.count === 1 ? 'price' : 'prices'}
              </span>
              <strong>{money(value.average)}</strong>
            </span>
            <span className="relative mx-1 mt-3 block h-1 rounded bg-white/15">
              {average !== null && (
                <span
                  className="absolute -top-2 h-5 border-l border-dashed border-white"
                  style={{ left: position(average) }}
                />
              )}
              {records.map((record) => (
                <span
                  key={record.id}
                  title={record.brandName + ' · ' + record.city + ' · ' + money(record.pricePerTon)}
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: position(record.pricePerTon), background: palette[i] }}
                />
              ))}
              {highlight && records.some((row) => row.id === highlight.id) && (
                <span
                  className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
                  style={{ left: position(highlight.pricePerTon) }}
                />
              )}
            </span>
          </span>
        );
      })}
      <span className="mt-3 flex justify-between text-slate-300">
        <span>{money(min)}</span>
        <span>{money(max)}</span>
      </span>
    </button>
  );
}

function Timeline({ comparison, days, average, highlight, flags, open }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
  const [hover, setHover] = useState<number | null>(null);
  const gradient = useId();
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(220, Math.round(entry.contentRect.width))));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const start = Date.parse(days[0].date),
    end = Date.parse(days.at(-1)!.date);
  const left = width < 480 ? 64 : 78,
    right = width - 18,
    top = 24,
    bottom = 229;
  const x = (day: ExplorerDay) =>
    start === end ? (right + left) / 2 : left + ((Date.parse(day.date) - start) / (end - start)) * (right - left);
  const numbers = days.flatMap((d) => d.values.flatMap((v) => (v ? [v.average] : [])));
  if (average !== null) numbers.push(average);
  if (highlight) numbers.push(highlight.pricePerTon);
  const min = Math.min(...numbers),
    max = Math.max(...numbers);
  const ideal = Math.max(1, (max - min) / 4),
    scale = 10 ** Math.floor(Math.log10(ideal));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * scale >= ideal) ?? 10) * scale;
  const low = Math.max(0, Math.floor((min - step * 0.15) / step) * step),
    high = Math.max(low + step * 2, Math.ceil((max + step * 0.15) / step) * step);
  const y = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - top);
  const lines = days[0].values.map((_, i) => {
    const parts: { x: number; y: number }[][] = [];
    days.forEach((day, j) => {
      const v = day.values[i];
      if (!v) return;
      if (!j || !days[j - 1].values[i] || Date.parse(day.date) - Date.parse(days[j - 1].date) > 86400000)
        parts.push([]);
      parts.at(-1)!.push({ x: x(day), y: y(v.average) });
    });
    return parts;
  });
  const warnings = new Map<string, Props['flags'][number]>();
  for (const flag of flags) if (!warnings.has(flag.row.observationDate)) warnings.set(flag.row.observationDate, flag);
  const selected = hover === null ? undefined : days[hover];
  const focusDay = highlight && days.find((d) => d.date === highlight.observationDate);
  const labels = [days[0]];
  for (const day of days.slice(1, -1)) {
    if (x(day) - x(labels.at(-1)!) >= 76 && right - x(day) >= 76) labels.push(day);
  }
  if (days.length > 1) labels.push(days.at(-1)!);
  const warningY = (day: ExplorerDay) => {
    const flag = warnings.get(day.date);
    const line =
      flag && comparison ? day.values.find((value) => value?.value === priceKeys[comparison.by](flag.row)) : null;
    return y(line?.average ?? day.average) - 14;
  };
  const nearest = (clientX: number) => {
    const pos = clientX - (box.current?.getBoundingClientRect().left ?? 0);
    return days.reduce((best, d, i) => (Math.abs(x(d) - pos) < Math.abs(x(days[best]) - pos) ? i : best), 0);
  };
  return (
    <div
      ref={box}
      className="relative h-[264px] w-full cursor-crosshair rounded-lg outline-offset-2 focus-visible:outline focus-visible:outline-teal-300"
      role="button"
      tabIndex={0}
      aria-label="Daily price chart. Use arrow keys to select a date and Enter to view records."
      onPointerMove={(e) => {
        if (e.pointerType !== 'touch') setHover(nearest(e.clientX));
      }}
      onPointerLeave={() => setHover(null)}
      onBlur={() => setHover(null)}
      onClick={(e) => {
        open(days[nearest(e.clientX)]);
        setHover(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open(selected ?? days.at(-1)!);
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          setHover(
            Math.max(0, Math.min(days.length - 1, (hover ?? days.length - 1) + (e.key === 'ArrowRight' ? 1 : -1))),
          );
        }
      }}
    >
      <svg width="100%" height="264" viewBox={`0 0 ${width} 264`} preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={palette[0]} stopOpacity=".28" />
            <stop offset="1" stopColor={palette[0]} stopOpacity=".015" />
          </linearGradient>
        </defs>
        {Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + step * i).map((v) => (
          <g key={v}>
            <line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="#ffffff22" strokeDasharray="3 4" />
            <text x={left - 10} y={y(v) + 4} textAnchor="end" fill="#acc5ca" fontSize={width < 480 ? 10 : 11}>
              {money(v)}
            </text>
          </g>
        ))}
        {labels.map((day, i) => (
          <text
            key={day.date}
            x={x(day)}
            y={253}
            textAnchor={labels.length === 1 ? 'middle' : i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}
            fill="#acc5ca"
            fontSize={11}
          >
            {dateLabel(day.date, 'd MMM')}
          </text>
        ))}
        {lines.map((parts, i) =>
          parts.map((part, j) => {
            const path = part.map((p) => p.x + ',' + p.y).join(' ');
            return (
              <g key={i + '-' + j}>
                {lines.length === 1 && (
                  <polygon
                    points={`${part[0].x},${bottom} ${path} ${part.at(-1)!.x},${bottom}`}
                    fill={`url(#${gradient})`}
                  />
                )}
                <polyline fill="none" stroke={palette[i]} strokeWidth="2.6" strokeLinejoin="round" points={path} />
                {part.map((point, k) =>
                  part.length < 25 || k === 0 || k === part.length - 1 ? (
                    <circle
                      key={k}
                      cx={point.x}
                      cy={point.y}
                      r={part.length === 1 ? 5 : 3.4}
                      fill={palette[i]}
                      stroke="#0c3037"
                      strokeWidth="1.2"
                    />
                  ) : null,
                )}
              </g>
            );
          }),
        )}
        {average !== null && (
          <g>
            <line x1={left} x2={right} y1={y(average)} y2={y(average)} stroke="white" strokeDasharray="6 4" />
            <text
              x={left + 5}
              y={y(average) - 5}
              fill="white"
              stroke="#10333b"
              strokeWidth={3}
              paintOrder="stroke"
              fontSize={11}
            >
              Avg {money(average)}
            </text>
          </g>
        )}
        {days.map((day) =>
          warnings.has(day.date) ? (
            <g key={day.date} transform={`translate(${x(day)},${warningY(day)})`}>
              <circle r={8} fill="#fbbf24" />
              <text textAnchor="middle" y={4} fontSize="11" fontWeight="bold" fill="#15292b">
                !
              </text>
            </g>
          ) : null,
        )}
        {focusDay && highlight && (
          <circle cx={x(focusDay)} cy={y(highlight.pricePerTon)} r={7} fill="#0b3037" stroke="white" strokeWidth={3} />
        )}
        {selected && (
          <g>
            <line x1={x(selected)} x2={x(selected)} y1={top} y2={bottom} stroke="#b8ccc9" strokeDasharray="4 3" />
            {selected.values.map(
              (v, i) =>
                v && (
                  <circle
                    key={i}
                    cx={x(selected)}
                    cy={y(v.average)}
                    r={5}
                    fill={palette[i]}
                    stroke="white"
                    strokeWidth={2}
                  />
                ),
            )}
          </g>
        )}
      </svg>
      {selected && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute top-3 z-10 w-[290px] max-w-full"
          style={{
            left: Math.max(0, Math.min(width - 290, x(selected) > width / 2 ? x(selected) - 305 : x(selected) + 15)),
          }}
        >
          <ChartTip day={selected} flag={warnings.get(selected.date)} />
        </div>
      )}
    </div>
  );
}
