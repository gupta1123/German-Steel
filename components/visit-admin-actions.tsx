'use client';

import { useRef, useState } from 'react';
import { CheckCircle2, MoreHorizontal, Trash2, Ban } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth-provider';
import { AdminRemovalAction } from '@/components/admin-removal-action';
import { adminRemovalPaths, hasAdminRemovalRole } from '@/lib/admin-removals-api';
import { removeRecord } from '@/lib/removal-api';
import { adminVisitOutcomes, isOpenVisit, visitsApi, VisitsApiError } from '@/lib/visits-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const actions = {
  complete: { label: 'Complete visit', icon: CheckCircle2, description: 'Check out now using the server time. No checkout location will be recorded. The employee’s daily report will update.' },
  cancel: { label: 'Cancel visit', icon: Ban, description: 'Keep the visit as inactive and cancel linked tasks. Archive active linked expenses first.' },
  delete: { label: 'Permanently delete visit', icon: Trash2, description: 'This cannot be undone. The visit, notes and files will be deleted. Linked tasks will be cancelled. Expenses, travel allowances and NC closure events will be unlinked. Existing payroll calculations will stay unchanged.' },
};
type Action = keyof typeof actions;
type Props = {
  visit: { id: number; active?: boolean; checkinTime?: string; checkoutTime?: string };
  name: string;
  compact?: boolean;
  onCompleted: () => void | Promise<void>;
  onRemoved: () => void;
};

export function VisitAdminActions({ visit, name, compact, onCompleted, onRemoved }: Props) {
  const { token, userRole, currentUser, isLoading } = useAuth();
  const [action, setAction] = useState<Action>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  if (isLoading || !token || !hasAdminRemovalRole(userRole, currentUser) || visit.active === false) return null;
  const endpoint = adminRemovalPaths.visit(visit.id);
  if (!isOpenVisit(visit)) return <AdminRemovalAction endpoint={endpoint} label="Cancel visit" name={name}
    description={actions.cancel.description} compact={!!compact} onRemoved={onRemoved} />;

  const submit = async (form: FormData) => {
    if (!action || pending.current || !reason.trim() || reason.length > 500) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (action === 'cancel') await removeRecord(token, endpoint, { reason });
      else await visitsApi.resolveOpenVisit(token, visit.id, action, reason, {
        outcome: String(form.get('outcome') || ''),
        discussionSummary: String(form.get('discussionSummary') || ''),
        nextActionText: String(form.get('nextActionText') || ''),
        nextActionDate: String(form.get('nextActionDate') || ''),
        nextVisitDate: String(form.get('nextVisitDate') || ''),
      });
      setAction(undefined);
      toast.success(action === 'complete' ? 'Visit completed.' : action === 'delete' ? 'Visit permanently deleted.' : 'Visit cancelled.');
      if (action !== 'complete') window.dispatchEvent(new CustomEvent('admin-record-removed', { detail: { type: 'VISIT', id: visit.id, name } }));
      try { await (action === 'complete' ? onCompleted() : onRemoved()); }
      catch { toast.error('Visit updated. Reload to see the latest data.'); }
    } catch (cause) {
      if (cause instanceof VisitsApiError && cause.status === 404) {
        setAction(undefined);
        toast.error('Visit no longer available. Refreshing the list.');
        onRemoved();
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not confirm the change. Refresh before retrying.');
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="sm" variant={compact ? 'ghost' : 'outline'} className="h-8 px-2" aria-label={`Visit actions for ${name}`}>
          <MoreHorizontal className="size-4" />{!compact && 'Visit actions'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(Object.keys(actions) as Action[]).map(key => {
          const { icon: Icon, label } = actions[key];
          return <DropdownMenuItem key={key} className={key === 'delete' ? 'text-destructive' : ''}
            onSelect={() => { setReason(''); setError(''); setAction(key); }}><Icon />{label}</DropdownMenuItem>;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={!!action} onOpenChange={open => { if (!open && !pending.current) setAction(undefined); }}>
      {action && <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{actions[action].label}?</DialogTitle>
          <p className="break-words text-sm font-medium">{name}</p>
          <DialogDescription>{actions[action].description}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4 text-sm" onSubmit={event => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }}>
          <fieldset disabled={busy} className="space-y-3">
            <label className="block">Admin reason (required)
              <Textarea className="mt-1" required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
            </label>
            <p className="text-xs text-muted-foreground">For the audit log · {reason.length}/500</p>
            {action === 'complete' && <details>
              <summary className="cursor-pointer font-medium">Visit details (optional)</summary>
              <div className="mt-2 grid gap-3">
                <p className="text-xs text-muted-foreground">Leave fields blank to keep existing values.</p>
                <label>Outcome<select name="outcome" className="mt-1 block h-9 w-full rounded-md border bg-background px-2">
                  <option value="">Keep existing outcome</option>
                  {Object.entries(adminVisitOutcomes).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
                </select></label>
                <label>Discussion summary<Textarea name="discussionSummary" /></label>
                <label>Next action<Input name="nextActionText" /></label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label>Next action date<Input name="nextActionDate" type="date" /></label>
                  <label>Next visit date<Input name="nextVisitDate" type="date" /></label>
                </div>
              </div>
            </details>}
          </fieldset>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setAction(undefined)}>Go back</Button>
            <Button type="submit" variant={action === 'complete' ? 'default' : 'destructive'} disabled={busy || !reason.trim()}>
              {busy ? 'Saving…' : actions[action].label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>}
    </Dialog>
  </>;
}
