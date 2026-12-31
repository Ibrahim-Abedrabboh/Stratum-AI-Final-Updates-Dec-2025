/**
 * GDPR — Data subject rights page at /dashboard/gdpr.
 *
 * Five sections, all backed by existing hooks in `@/api/gdpr`:
 *
 *   1. Export my data        — useExportData (downloads the file)
 *   2. Consent records       — useConsentRecords + useUpdateConsent
 *   3. Right to be forgotten — MyDeletionRequest
 *   4. Requests to review    — DeletionRequestReview
 *   5. Activity log          — useAuditLogs with action filter
 *
 * Admin+ in operator dashboard. The B2B compliance angle: agencies
 * with EU clients need to be able to honor data-subject requests on
 * demand without filing a support ticket.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useExportData,
  useConsentRecords,
  useUpdateConsent,
  useAuditLogs,
  type AuditAction,
  type AuditLog,
  type ConsentRecord,
} from '@/api/gdpr';
import { Card } from '@/components/primitives/Card';
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable';
import { DeletionRequestReview } from '@/components/privacy/DeletionRequestReview';
import { MyDeletionRequest } from '@/components/privacy/MyDeletionRequest';
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { FileDown, Trash2, AlertTriangle, ShieldCheck } from 'lucide-react';
import { dateLocale, tx } from '@/i18n/tx';

export default function GDPR() {
  const { t } = useTranslation();
  const exportMutation = useExportData();
  const consentQuery = useConsentRecords();
  const consentMutation = useUpdateConsent();

  const [actionFilter, setActionFilter] = useState<AuditAction | ''>('');

  const auditLogs = useAuditLogs({
    action: actionFilter || undefined,
    limit: 50,
  });

  const handleExport = () => {
    exportMutation.mutate(undefined, {
      onError: () =>
        toast({
          title: tx('Export failed'),
          description: tx('Your data could not be exported. Try again.'),
          variant: 'destructive',
        }),
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold text-foreground tracking-tight">
          {tx('Data & Privacy')}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {tx('GDPR & CCPA controls — export, delete, or audit the data Stratum holds about you and your tenant. Every action is audit-logged.')}
        </p>
      </div>

      {/* 1. Data export */}
      <Card className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <FileDown className="w-4 h-4 text-primary" />
              {tx('Export my data')}
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              {tx('Download a machine-readable copy of your personal and tenant-scoped data (GDPR Article 15).')}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={handleExport}
              disabled={exportMutation.isPending}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-medium',
                'transition-opacity disabled:opacity-50 disabled:cursor-not-allowed hover:brightness-110',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              )}
            >
              {exportMutation.isPending ? tx('Exporting…') : tx('Export as JSON')}
            </button>
          </div>
        </div>
      </Card>

      {/* 2. Consent records */}
      <Card className="p-6">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            {tx('Consent records')}
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            {tx('What you\'ve granted, when, and from where. Toggle to revoke or re-grant.')}
          </p>
        </div>

        {consentQuery.isPending && (
          <div className="text-sm text-muted-foreground">{tx('Loading consent records…')}</div>
        )}
        {consentQuery.isError && (
          <div className="text-sm text-muted-foreground">{tx('Consent records could not be loaded.')}</div>
        )}
        {consentQuery.data && consentQuery.data.length === 0 && (
          <div className="text-sm text-muted-foreground">
            {tx('No consent records on file. Grant consent flows seed records here.')}
          </div>
        )}
        {consentQuery.data && consentQuery.data.length > 0 && (
          <div className="divide-y divide-border">
            {consentQuery.data.map((c: ConsentRecord) => (
              <div key={c.id} className="py-3 flex items-start gap-4 first:pt-0 last:pb-0">
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-foreground capitalize">
                    {tx(c.consentType.replace(/_/g, ' '))}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {tx('Granted {{grantedAt}}', { grantedAt: formatDate(c.grantedAt) })}
                    {c.revokedAt && (
                      <span className="text-destructive"> {tx('· revoked {{revokedAt}}', { revokedAt: formatDate(c.revokedAt) })}</span>
                    )}
                    {c.source && (
                      <span className="font-mono text-xs ms-2">{tx('· source: {{source}}', { source: c.source })}</span>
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
                    'px-4 py-2 rounded-lg text-sm font-medium border transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    c.granted
                      ? 'border-border text-muted-foreground hover:text-destructive hover:border-destructive/40'
                      : 'border-primary/40 text-primary hover:bg-primary/5'
                  )}
                >
                  {c.granted ? tx('Revoke') : tx('Grant')}
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 3. Right to be forgotten */}
      <Card className="border-destructive/30 p-6 bg-destructive/[0.02]">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-destructive" />
            {tx('Right to be forgotten')}
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            {tx('Request permanent anonymization of your personal data. We will retain only the minimum aggregate records required by law (audit logs, financial records). Honored within 30 days per GDPR Article 17.')}
          </p>
        </div>
        <div className="flex items-center gap-3 p-4 rounded-lg bg-destructive/5 border border-destructive/20">
          <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0" />
          <div className="text-sm text-foreground flex-1">
            {tx('This action cannot be undone. Your account will be deactivated and your personal identifiers replaced with anonymous tokens.')}
          </div>
        </div>
        <div className="mt-4">
          <MyDeletionRequest />
        </div>
      </Card>

      {/* 4. Requests to review */}
      <Card className="p-6">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
          <Trash2 className="h-4 w-4 text-destructive" />
          {t('deletion.reviewTitle')}
        </h2>
        <DeletionRequestReview />
      </Card>

      {/* 5. Activity log */}
      <Card className="p-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <FileDown className="w-4 h-4 text-primary" />
              {tx('Activity log')}
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              {tx('The 50 most recent actions on data we hold about you. Surfaced here so compliance teams can verify access patterns without filing a ticket.')}
            </p>
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter((e.target.value as AuditAction | '') || '')}
            className={cn(
              'px-3 py-2 rounded-lg bg-card border border-border text-foreground text-sm',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              'min-w-44'
            )}
          >
            <option value="">{tx('All actions')}</option>
            <option value="login">{tx('Login')}</option>
            <option value="logout">{tx('Logout')}</option>
            <option value="data_export">{tx('Data export')}</option>
            <option value="data_delete">{tx('Data delete')}</option>
            <option value="consent_update">{tx('Consent update')}</option>
            <option value="user_create">{tx('User create')}</option>
            <option value="user_update">{tx('User update')}</option>
            <option value="user_delete">{tx('User delete')}</option>
            <option value="settings_update">{tx('Settings update')}</option>
          </select>
        </div>

        <DataTable<AuditLog>
          data={auditLogs.data?.items ?? []}
          columns={AUDIT_COLUMNS}
          loading={auditLogs.isPending}
          error={tx(auditLogs.error?.message)}
          emptyMessage={
            actionFilter
              ? tx('No {{actionFilter}} events in the recent window.', { actionFilter: tx(actionFilter.replace(/_/g, ' ')) })
              : tx('No activity recorded yet.')
          }
          rowKey={(r) => r.id}
          ariaLabel={tx('Recent audit log entries')}
        />
      </Card>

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
        {tx(r.action.replace(/_/g, ' '))}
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
    return new Date(iso).toLocaleString(dateLocale('en-US'), {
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
