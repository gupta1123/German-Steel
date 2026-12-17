"use client";

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import type { RecordType } from '@/lib/reports-api';
import { downloadCsv } from '@/lib/csv';
import { isAdminEmployeeRole } from '@/lib/employee-role';
import { dailyVisits, dailyColumns, dailyListRows, reportCsv, visitColumns, visitValues, type ReportField } from '@/lib/visit-export';
import type { CommonVisitRow } from '@/lib/visits-api';

type FilteredReport = {
  description: string;
  filename?: string;
  load: () => Promise<CommonVisitRow[]>;
  employeeName?: (id: number) => string | undefined;
};

function ColumnPicker({ fields, selected, onChange, panel }: {
  panel: boolean;
  fields: ReportField[]; selected: string[]; onChange: (keys: string[]) => void;
}) {
  const labels = new Map(fields.map(field => [field.key, field.label]));
  const ordered = [...selected, ...fields.map(field => field.key).filter(key => !selected.includes(key))];
  function move(index: number, delta: number) {
    const next = [...selected];
    next.splice(index + delta, 0, ...next.splice(index, 1));
    onChange(next);
  }
  return <div className={panel ? "flex min-h-36 flex-1 flex-col gap-2" : "min-w-0 space-y-1"}>
    <div className="flex items-center gap-3 text-xs">
      <span className="mr-auto font-medium">{selected.length} of {fields.length} columns</span>
      <button type="button" className="underline" onClick={() => onChange(ordered)}>Select all</button>
      <button type="button" className="underline" onClick={() => onChange([])}>Clear</button>
    </div>
    <div className={`divide-y overflow-y-auto rounded-md border ${panel ? 'h-0 min-h-0 flex-1' : 'max-h-[min(38dvh,330px)]'}`}>
      {ordered.map((key, index) => {
        const checked = index < selected.length;
        const label = labels.get(key);
        return <div key={key} className="flex items-center gap-1 px-2 hover:bg-muted/40">
          <label className="flex min-h-10 flex-1 cursor-pointer items-center gap-2 py-1 text-sm">
            <Checkbox aria-label={label} checked={checked} onCheckedChange={() => onChange(checked ? selected.filter(value => value !== key) : [...selected, key])} />
            {checked && <span className="w-5 text-right text-xs tabular-nums text-muted-foreground">{index + 1}</span>}
            {label}
          </label>
          {checked && <>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Move ${label} up`} disabled={!index} onClick={() => move(index, -1)}><ArrowUp /></Button>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Move ${label} down`} disabled={index === selected.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
          </>}
        </div>;
      })}
    </div>
    {!selected.length && <p className="text-xs text-destructive">Choose at least one column.</p>}
  </div>;
}

export function VisitExportButton({ report, disabled, panel = false }: { report?: FilteredReport; disabled?: boolean; panel?: boolean }) {
  const { token, userRole, currentUser } = useAuth();
  const admin = !report && (isAdminEmployeeRole(userRole) || !!currentUser?.authorities?.some(a => isAdminEmployeeRole(a.authority)));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const title = report?.filename ? 'Download Visit Report' : report ? 'Export visits' : 'My daily visit report';
  const onOpenChange = (value: boolean) => { if (!busy) setOpen(value); };
  const trigger = (
    <Button type="button" size="sm" variant="outline" className="h-8 text-xs shadow-none" title={title} disabled={disabled || !token}>
      <Download />{title}
    </Button>
  );
  const form = open && token && (
    <ExportForm panel={panel} admin={admin} token={token} report={report} busy={busy} setBusy={setBusy} close={() => setOpen(false)} />
  );

  if (panel) return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent side="right" className="flex h-dvh w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="shrink-0 border-b py-5 pl-5 pr-12 text-left">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="break-words">{report?.description}</SheetDescription>
        </SheetHeader>
        {form}
      </SheetContent>
    </Sheet>
  );

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger asChild>{trigger}</DialogTrigger>
    <DialogContent className="max-h-[92dvh] min-w-0 grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto p-4 sm:max-w-xl sm:p-5" showCloseButton={!busy}>
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{report?.description ?? (admin ? 'Choose whose visits to include for one day in India.' : 'Only your visits for the selected day in India. Choose the columns and their order.')}</DialogDescription>
      </DialogHeader>
      {form}
    </DialogContent>
  </Dialog>;
}

function ExportForm({ token, report, admin, busy, setBusy, close, panel }: {
  panel: boolean;
  admin: boolean;
  token: string; report?: FilteredReport; busy: boolean; setBusy: (value: boolean) => void; close: () => void;
}) {
  const [personal, setPersonal] = useState(false);
  const list = admin && !personal;
  const [fields, setFields] = useState<ReportField[]>(report ? visitColumns : list ? dailyColumns : []);
  const [selected, setSelected] = useState<string[]>((report ? visitColumns.slice(0, 10) : list ? dailyColumns : []).map(field => field.key));
  const [legacy, setLegacy] = useState(false);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [date, setDate] = useState(() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date()));
  const [recordType, setRecordType] = useState<RecordType>('ALL');
  const [preview, setPreview] = useState<Record<string, unknown>[] | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const locked = useRef(false);
  useEffect(() => {
    if (report || list) return;
    const controller = new AbortController();
    setError('');
    dailyVisits.settings(token, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setLegacy(data.legacy);
      setFields(data.fields);
      setSaved(data.saved);
      const available = data.fields.map(field => field.key);
      const selection = data.saved?.filter(key => available.includes(key)) ?? available;
      setSelected(selection);
      if (data.saved && selection.length !== data.saved.length) {
        setError('Some saved columns are no longer available. Save a new selection or reset to the full report.');
      }
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load report columns.');
    });
    return () => controller.abort();
  }, [token, report, retry, list]);

  const defaults = saved ?? fields.map(field => field.key);
  const changed = selected.length !== defaults.length || selected.some((key, i) => key !== defaults[i]);
  const canDownload = selected.length > 0 && (!!report || !!date);
  async function run(action: 'save' | 'reset' | 'preview' | 'download') {
    if (locked.current) return;
    locked.current = true;
    setBusy(true); setError(''); setPreview(null);
    try {
      if (action === 'save') {
        await dailyVisits.save(token, selected);
        setSaved(selected);
        toast.success('Daily report columns saved.');
      } else if (action === 'reset') {
        await dailyVisits.reset(token);
        setSaved(null);
        setSelected(fields.map(field => field.key));
        toast.success('Full daily report restored.');
      } else if (report || list || legacy) {
        const rows = preview ?? (report
          ? (await report.load()).map(row => visitValues(row, report.employeeName))
          : list ? await dailyListRows(token, { date, recordType })
          : await dailyVisits.legacyRows(token, { date, recordType }));
        if (action === 'preview') {
          setPreview(rows);
          return;
        }
        const csv = reportCsv(rows, selected, fields);
        const filename = report ? report.filename ?? 'visits.csv' : `daily-visits-${date}-${recordType.toLowerCase()}.csv`;
        downloadCsv(new Blob([csv], { type: 'text/csv;charset=utf-8' }), filename);
        close();
      } else if (action === 'preview') {
        setPreview(await dailyVisits.preview(token, { date, recordType, fields: selected }));
      } else {
        const blob = await dailyVisits.download(token, { date, recordType, fields: changed ? selected : undefined });
        downloadCsv(blob, `daily-visits-${date}-${recordType.toLowerCase()}.csv`);
        close();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The report request failed. Please try again.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return <div className={panel ? "flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-5 pt-4" : "min-w-0 space-y-3"}>
    {admin && <label className="block text-xs font-medium">Include
      <select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
        disabled={busy} value={list ? 'list' : 'personal'} onChange={event => {
          const mine = event.target.value === 'personal';
          setPersonal(mine);
          setPreview(null);
          setError('');
          setSaved(null);
          setLegacy(false);
          setFields(mine ? [] : dailyColumns);
          setSelected(mine ? [] : dailyColumns.map(field => field.key));
        }}>
        <option value="list">All employees I can view</option>
        <option value="personal">Only my visits</option>
      </select>
    </label>}
    {!fields.length ? error ? <Button variant="outline" size="sm" onClick={() => setRetry(v => v + 1)}>Retry</Button>
      : <p role="status" className="py-6 text-sm">Loading report columns…</p> :
    <fieldset disabled={busy} className={panel ? "flex min-h-0 min-w-0 flex-1 flex-col gap-4" : "min-w-0 space-y-3"}>
      {!report && <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="min-w-0 text-xs font-medium">Report date
          <Input type="date" className="mt-1" value={date} onChange={e => { setDate(e.target.value); setPreview(null); setError(''); }} />
        </label>
        <label className="text-xs font-medium">Record type
          <select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={recordType} onChange={e => { setRecordType(e.target.value as RecordType); setPreview(null); setError(''); }}>
            <option value="ALL">All visits</option><option value="RETAIL">Retail</option><option value="INSTITUTION">Institution</option><option value="PROJECT">Project</option>
          </select>
        </label>
      </div>}
      {report?.filename && <p className="text-xs text-muted-foreground">Includes matching visits from every page. Choose and reorder columns below.</p>}
      <ColumnPicker panel={panel} fields={fields} selected={selected} onChange={keys => { setSelected(keys); if (!report) setPreview(null); }} />
      {legacy && <p className="text-xs text-muted-foreground">You can preview and download your selection. This server does not support saved columns yet.</p>}
      {!report && !list && !legacy && <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={!selected.length || !changed} onClick={() => run('save')}>Save as default</Button>
        <Button size="sm" variant="ghost" disabled={!saved && !changed} onClick={() => {
          if (saved) void run('reset');
          else { setPreview(null); setSelected(defaults); }
        }}>Reset to full report</Button>
      </div>}
      {preview && selected.length > 0 && <div className="min-w-0 shrink-0 space-y-1">
        <p className="text-xs text-muted-foreground">{preview.length ? `Previewing ${Math.min(5, preview.length)} of ${preview.length} ${preview.length === 1 ? 'visit' : 'visits'}` : 'No visits match the current filters.'}</p>
        {!!preview.length && <div className="max-h-44 overflow-auto rounded-md border"><table className="w-full text-left text-xs">
          <thead className="bg-muted"><tr>{selected.map(key => <th key={key} className="whitespace-nowrap p-2">{fields.find(field => field.key === key)?.label}</th>)}</tr></thead>
          <tbody>{preview.slice(0, 5).map((row, i) => <tr className="border-t" key={i}>{selected.map(key => <td className="max-w-64 truncate p-2" key={key}>{String(row[key] ?? '—')}</td>)}</tr>)}</tbody>
        </table></div>}
      </div>}
      {panel && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className={`flex flex-wrap items-center justify-end gap-2 border-t ${panel ? 'sticky bottom-0 z-10 -mx-5 bg-background px-5 py-4' : 'pt-3'}`}>
        {busy && <Loader2 className="mr-auto h-4 w-4 animate-spin" aria-label="Working" />}
        <Button size="sm" variant="outline" disabled={!canDownload} onClick={() => preview ? setPreview(null) : run('preview')}>{preview ? 'Hide preview' : 'Preview'}</Button>
        <Button size="sm" disabled={!canDownload} onClick={() => run('download')}><Download />Download CSV</Button>
      </div>
    </fieldset>}
    {!panel && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
