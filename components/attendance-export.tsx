'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { attendanceCsv, indiaToday, type AttendanceEmployee } from '@/lib/attendance-export';
import { downloadCsv } from '@/lib/csv';

type Props = {
  employees: AttendanceEmployee[];
  from: string;
  to: string;
  roleLabel?: string;
  defaultRange?: boolean;
};

export function AttendanceExport({ employees, from, to, roleLabel, defaultRange }: Props) {
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [token]);
  const today = indiaToday();
  const through = range ? end : start;
  const invalid = start && through && (start > through ? 'End date must be on or after the start date.'
    : through > today ? 'Attendance is available through today only.' : '');
  const scope = employees.length === 1
    ? `${employees[0].firstName} ${employees[0].lastName} · #${employees[0].id}`
    : `${employees.length} employees · ${roleLabel ?? 'All roles'}`;

  function changeOpen(value: boolean) {
    if (value) {
      const last = to > today ? today : to;
      setStart(defaultRange ? from : from <= today && today <= to ? today : from);
      setEnd(last);
      setRange(Boolean(defaultRange));
      setError('');
    } else {
      request.current?.abort();
      request.current = null;
      setBusy(false);
    }
    setOpen(value);
  }

  async function download() {
    if (!token || request.current || !start || !through || invalid) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const csv = await attendanceCsv(token, employees, start, through, controller.signal);
      if (controller.signal.aborted) return;
      const period = start === through ? start : `${start}-to-${through}`;
      const suffix = employees.length === 1 ? `-employee-${employees[0].id}` : '';
      downloadCsv(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), `attendance-${period}${suffix}.csv`);
      setOpen(false);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to download attendance. Please retry.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" size="sm" className="h-9 text-xs" disabled={!token || !employees.length}>
        <Download />Download attendance
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader className="text-left">
        <DialogTitle>Download attendance report</DialogTitle>
        <DialogDescription>{scope}</DialogDescription>
      </DialogHeader>
      <fieldset className="min-w-0 space-y-4" disabled={busy}>
        <div className="grid grid-cols-2 rounded-lg bg-muted p-1">
          {[false, true].map(value => <Button key={String(value)} type="button" size="sm"
            variant={range === value ? 'outline' : 'ghost'} aria-pressed={range === value}
            onClick={() => {
              if (range === value) return;
              setRange(value);
              setError('');
              if (value) {
                setStart(from);
                setEnd(to > today ? today : to);
              }
            }}>{value ? 'Date range' : 'Single date'}</Button>)}
        </div>
        <div className={range ? 'grid gap-3 sm:grid-cols-2' : ''}>
          <label className="block min-w-0 text-sm font-medium">{range ? 'Start date' : 'Attendance date'}
            <Input type="date" className="mt-1.5" max={today} value={start} onChange={e => { setStart(e.target.value); setError(''); }} />
          </label>
          {range && <label className="block min-w-0 text-sm font-medium">End date
            <Input type="date" className="mt-1.5" max={today} min={start} value={end} onChange={e => { setEnd(e.target.value); setError(''); }} />
          </label>}
        </div>
      </fieldset>
      <p className="text-xs leading-5 text-muted-foreground">
        One row per employee per day, including approved corrections. As on the calendar, Sundays count as paid leave and days without a log count as absent. The CSV identifies missing logs.
      </p>
      {(invalid || error) && <p role="alert" className="text-sm text-destructive">{invalid || error}</p>}
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" onClick={() => changeOpen(false)}>Cancel</Button>
        <Button disabled={busy || !!invalid || !start || !through} onClick={download}>
          {busy ? <><Loader2 className="animate-spin" />Preparing CSV…</> : <><Download />Download CSV</>}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}
