/**
 * Audit Logs (Super Admin View)
 *
 * The system-wide audit trail as the backend recorded it. A failed request or
 * an empty log must never look like activity, or like a clean record.
 */

import { useState } from 'react'
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline'
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable'
import { PageHeader } from '@/components/primitives/PageHeader'
import { StatusPill } from '@/components/primitives/StatusPill'
import { useAuditLogs, type AuditLogEntry } from '@/api/hooks'
import { downloadCsv } from '@/lib/csv'
import { dateLocale, tx } from '@/i18n/tx'

const PAGE_SIZE = 50
const day = (offset: number) =>
  new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
const dayAfter = (date: string) =>
  new Date(new Date(date).getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

const actor = (log: AuditLogEntry) =>
  log.user_email ?? (log.user_id ? tx('User {{id}}', { id: log.user_id }) : '—')
const target = (log: AuditLogEntry) =>
  [log.resource_type, log.resource_id].filter(Boolean).join(' ') || '—'
const details = (log: AuditLogEntry) => {
  if (log.error_message) return log.error_message
  if (!log.details) return '—'
  return typeof log.details === 'string' ? log.details : JSON.stringify(log.details)
}

const columns: DataTableColumn<AuditLogEntry>[] = [
  {
    id: 'time',
    header: 'Time',
    cell: (l) => (l.timestamp ? new Date(l.timestamp).toLocaleString(dateLocale()) : '—'),
  },
  {
    id: 'action',
    header: 'Action',
    cell: (l) => <span className="font-mono text-foreground">{tx(l.action)}</span>,
  },
  {
    id: 'result',
    header: 'Result',
    cell: (l) => (
      <StatusPill variant={l.success ? 'healthy' : 'unhealthy'} size="sm">
        {l.success ? tx('Success') : tx('Failed')}
      </StatusPill>
    ),
  },
  { id: 'actor', header: 'By', cell: actor },
  { id: 'target', header: 'Target', cell: target },
  { id: 'tenant', header: 'Tenant', cell: (l) => l.tenant_id ?? '—', hideOnMobile: true },
  {
    id: 'details',
    header: 'Details',
    cell: (l) => <span className="break-all text-meta">{details(l)}</span>,
    hideOnMobile: true,
  },
  { id: 'ip', header: 'IP address', cell: (l) => l.ip_address ?? '—', hideOnMobile: true },
]

const inputClass = 'rounded-lg border border-border bg-card px-3 py-2 text-foreground'

export default function Audit() {
  const [action, setAction] = useState('')
  const [start, setStart] = useState(day(-7))
  const [end, setEnd] = useState(day(0))
  const [page, setPage] = useState(0)

  const { data, isLoading, isError } = useAuditLogs({
    action: action.trim() || undefined,
    start_date: start || undefined,
    // The API compares with midnight, so ask for the day after to include the last day.
    end_date: end ? dayAfter(end) : undefined,
    skip: page * PAGE_SIZE,
    limit: PAGE_SIZE,
  })
  const logs = data?.logs ?? []
  // Reset to the first page whenever a filter changes.
  const filter = (set: (value: string) => void) => (value: string) => {
    set(value)
    setPage(0)
  }

  const exportLogs = () =>
    downloadCsv(
      `audit-logs-${day(0)}.csv`,
      ['Time', 'Action', 'Success', 'By', 'Target', 'Tenant', 'Details', 'IP address'],
      logs.map((l) => [
        l.timestamp ?? '',
        l.action,
        String(l.success),
        actor(l),
        target(l),
        l.tenant_id ?? '',
        details(l),
        l.ip_address ?? '',
      ])
    )

  return (
    <div className="space-y-6">
      <PageHeader
        title={tx('Audit Logs')}
        context="System-wide activity and security logs"
        actions={
          <button
            type="button"
            onClick={exportLogs}
            disabled={logs.length === 0}
            className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <ArrowDownTrayIcon className="h-4 w-4" />
            {tx('Export this page')}
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-4">
        <input
          type="text"
          aria-label={tx('Filter by action')}
          placeholder={tx('Filter by action...')}
          value={action}
          onChange={(e) => filter(setAction)(e.target.value)}
          className={inputClass}
        />
        <input
          type="date"
          aria-label={tx('From')}
          value={start}
          onChange={(e) => filter(setStart)(e.target.value)}
          className={inputClass}
        />
        <span className="text-muted-foreground">{tx('to')}</span>
        <input
          type="date"
          aria-label={tx('To')}
          value={end}
          onChange={(e) => filter(setEnd)(e.target.value)}
          className={inputClass}
        />
      </div>

      <DataTable
        data={logs}
        columns={columns}
        rowKey={(l) => l.id}
        loading={isLoading}
        // The API answers with a message, not an error, when it cannot read the log.
        error={isError || data?.message ? tx('Audit logs could not be loaded.') : undefined}
        emptyMessage={tx('No audit events match these filters.')}
        ariaLabel={tx('Audit logs')}
      />

      <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
        <button
          type="button"
          onClick={() => setPage(page - 1)}
          disabled={page === 0}
          className="rounded border border-border px-3 py-1 hover:bg-muted disabled:opacity-50"
        >
          {tx('Previous')}
        </button>
        <span>{tx('Page {{page}}', { page: page + 1 })}</span>
        <button
          type="button"
          onClick={() => setPage(page + 1)}
          disabled={logs.length < PAGE_SIZE}
          className="rounded border border-border px-3 py-1 hover:bg-muted disabled:opacity-50"
        >
          {tx('Next')}
        </button>
      </div>
    </div>
  )
}
