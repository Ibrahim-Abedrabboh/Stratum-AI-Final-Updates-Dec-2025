/**
 * GDPR — Data subject rights page at /dashboard/gdpr.
 *
 * Four sections, all backed by existing hooks in `@/api/gdpr`:
 *
 *   1. Export my data        — useExportData (downloads the file)
 *   2. Consent records       — useConsentRecords + useUpdateConsent
 *   3. Right to be forgotten — useRequestDeletion (with ConfirmDrawer)
 *   4. Activity log          — useAuditLogs with action filter
 *
 * Admin+ in operator dashboard. The B2B compliance angle: agencies
 * with EU clients need to be able to honor data-subject requests on
 * demand without filing a support ticket.
 */

import { useState } from 'react';
import {
  useExportData,
  useRequestDeletion,
  useConsentRecords,
  useUpdateConsent,
  useAuditLogs,
  type AuditAction,
  type AuditLog,
  type ConsentRecord,
} from '@/api/gdpr';
import { Card } from '@/components/primitives/Card';
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable';
import { ConfirmDrawer } from '@/components/primitives/ConfirmDrawer';
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { FileDown, Trash2, AlertTriangle, ShieldCheck } from 'lucide-react';

export default function GDPR() {
  const exportMutation = useExportData();
  const consentQuery = useConsentRecords();
  const consentMutation = useUpdateConsent();
  const deletionMutation = useRequestDeletion();

  const [deletionOpen, setDeletionOpen] = useState(false);
  const [deletionConfirm, setDeletionConfirm] = useState('');
  const [actionFilter, setActionFilter] = useState<AuditAction | ''>('');

  const auditLogs = useAuditLogs({
    action: actionFilter || undefined,
    limit: 50,
  });

  const handleExport = () => {
    exportMutation.mutate(undefined, {
      onError: () =>
        toast({
          title: 'Export failed',
          description: 'Your data could not be exported. Try again.',
          variant: 'destructive',
        }),
    });
  };

  const handleDeletion = async () => {
    try {
      await deletionMutation.mutateAsync(undefined);
      setDeletionOpen(false);
      setDeletionConfirm('');
    } catch {
      toast({
        title: 'Deletion request not sent',
        description: 'Your data has not been deleted. Contact support to request deletion.',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold text-foreground tracking-tight">
          Data &amp; Privacy
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          GDPR &amp; CCPA controls — export, delete, or audit the data Stratum holds about you and
          your tenant. Every action is audit-logged.
        </p>
      </div>

      {/* 1. Data export */}
      <Card>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <FileDown className="w-4 h-4 text-primary" />
              Export my data
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Download a machine-readable copy of your personal and tenant-scoped data (GDPR
              Article 15).
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={handleExport}
              disabled={exportMutation.isPending}
              className={cn(
                'h-9 inline-flex items-center gap-2 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium',
                'transition-opacity disabled:opacity-50 disabled:cursor-not-allowed hover:brightness-110',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              )}
            >
              {exportMutation.isPending ? 'Exporting…' : 'Export as JSON'}
            </button>
          </div>
        </div>
      </Card>

      {/* 2. Consent records */}
      <Card>
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            Consent records
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            What you've granted, when, and from where. Toggle to revoke or re-grant.
          </p>
        </div>

        {consentQuery.isPending && (
          <div className="text-sm text-muted-foreground">Loading consent records…</div>
        )}
        {consentQuery.isError && (
          <div className="text-sm text-muted-foreground">Consent records could not be loaded.</div>
        )}
        {consentQuery.data && consentQuery.data.length === 0 && (
          <div className="text-sm text-muted-foreground">
            No consent records on file. Grant consent flows seed records here.
          </div>
        )}
        {consentQuery.data && consentQuery.data.length > 0 && (
          <div className="divide-y divide-border">
            {consentQuery.data.map((c: ConsentRecord) => (
              <div key={c.id} className="py-3 flex items-start gap-4 first:pt-0 last:pb-0">
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-foreground capitalize">
                    {c.consentType.replace(/_/g, ' ')}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    Granted {formatDate(c.grantedAt)}
                    {c.revokedAt && (
                      <span className="text-destructive"> · revoked {formatDate(c.revokedAt)}</span>
                    )}
                    {c.source && (
                      <span className="font-mono text-xs ml-2">· source: {c.source}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    consentMutation.mutate({
                      consentType: c.consentType,
                      granted: !c.granted,
                    })
                  }
                  disabled={consentMutation.isPending}
                  className={cn(
                    'h-9 px-4 rounded-lg text-sm font-medium border transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    c.granted
                      ? 'border-border text-muted-foreground hover:text-destructive hover:border-destructive/40'
                      : 'border-primary/40 text-primary hover:bg-primary/5'
                  )}
                >
                  {c.granted ? 'Revoke' : 'Grant'}
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 3. Right to be forgotten */}
      <Card className="border-destructive/30 bg-destructive/[0.02]">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-destructive" />
            Right to be forgotten
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Request permanent anonymization of your personal data. We will retain only the minimum
            aggregate records required by law (audit logs, financial records). Honored within 30
            days per GDPR Article 17.
          </p>
        </div>
        <div className="flex items-center gap-3 p-4 rounded-lg bg-destructive/5 border border-destructive/20">
          <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0" />
          <div className="text-sm text-foreground flex-1">
            This action cannot be undone. Your account will be deactivated and your personal
            identifiers replaced with anonymous tokens.
          </div>
          <button
            type="button"
            onClick={() => setDeletionOpen(true)}
            className={cn(
              'h-9 px-4 rounded-lg text-sm font-medium bg-destructive text-white',
              'transition-opacity hover:opacity-90',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            )}
          >
            Request deletion
          </button>
        </div>
      </Card>

      {/* 4. Activity log */}
      <Card>
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <FileDown className="w-4 h-4 text-primary" />
              Activity log
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              The 50 most recent actions on data we hold about you. Surfaced here so compliance
              teams can verify access patterns without filing a ticket.
            </p>
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter((e.target.value as AuditAction | '') || '')}
            className={cn(
              'h-9 px-3 rounded-lg bg-card border border-border text-foreground text-sm',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              'min-w-44'
            )}
          >
            <option value="">All actions</option>
            <option value="login">Login</option>
            <option value="logout">Logout</option>
            <option value="data_export">Data export</option>
            <option value="data_delete">Data delete</option>
            <option value="consent_update">Consent update</option>
            <option value="user_create">User create</option>
            <option value="user_update">User update</option>
            <option value="user_delete">User delete</option>
            <option value="settings_update">Settings update</option>
          </select>
        </div>

        <DataTable<AuditLog>
          data={auditLogs.data?.items ?? []}
          columns={AUDIT_COLUMNS}
          loading={auditLogs.isPending}
          error={auditLogs.error?.message}
          emptyMessage={
            actionFilter
              ? `No ${actionFilter.replace(/_/g, ' ')} events in the recent window.`
              : 'No activity recorded yet.'
          }
          rowKey={(r) => r.id}
          ariaLabel="Recent audit log entries"
        />
      </Card>

      {/* Deletion confirmation */}
      <ConfirmDrawer
        open={deletionOpen}
        onOpenChange={(open) => {
          setDeletionOpen(open);
          if (!open) setDeletionConfirm('');
        }}
        title="Request data deletion?"
        description="Type DELETE below to confirm. We will process your request within 30 days. Once processed, your account is irreversible."
        variant="destructive"
        confirmLabel="Submit deletion request"
        onConfirm={handleDeletion}
        loading={deletionMutation.isPending}
        disabled={deletionConfirm !== 'DELETE'}
      >
        <div className="mt-4">
          <label
            htmlFor="deletion-confirm"
            className="text-xs font-mono uppercase tracking-wider text-muted-foreground"
          >
            Type DELETE to confirm
          </label>
          <input
            id="deletion-confirm"
            type="text"
            value={deletionConfirm}
            onChange={(e) => setDeletionConfirm(e.target.value)}
            autoComplete="off"
            className={cn(
              'mt-2 h-10 w-full px-3 rounded-lg bg-card border border-border text-foreground font-mono',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            )}
          />
        </div>
      </ConfirmDrawer>
    </div>
  );
}

const AUDIT_COLUMNS: DataTableColumn<AuditLog>[] = [
  {
    id: 'time',
    header: 'When',
    cell: (r) => (
      <span className="text-xs font-mono tabular-nums text-muted-foreground">
        {formatDate(r.createdAt)}
      </span>
    ),
    sortable: true,
    sortAccessor: (r) => new Date(r.createdAt).getTime(),
  },
  {
    id: 'user',
    header: 'Actor',
    cell: (r) => (
      <span className="text-sm text-foreground truncate">{r.userName || `#${r.userId}`}</span>
    ),
    sortable: true,
    sortAccessor: (r) => r.userName ?? '',
  },
  {
    id: 'action',
    header: 'Action',
    cell: (r) => (
      <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
        {r.action.replace(/_/g, ' ')}
      </span>
    ),
    sortable: true,
    sortAccessor: (r) => r.action,
  },
  {
    id: 'resource',
    header: 'Resource',
    cell: (r) => (
      <span className="text-xs font-mono text-foreground/80 truncate">
        {r.resourceType}
        {r.resourceId ? <span className="text-muted-foreground"> · {r.resourceId}</span> : null}
      </span>
    ),
    hideOnMobile: true,
  },
  {
    id: 'ip',
    header: 'IP',
    cell: (r) => (
      <span className="text-xs font-mono text-muted-foreground">{r.ipAddress || '—'}</span>
    ),
    hideOnMobile: true,
  },
];

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}
