/**
 * Billing (Super Admin View)
 *
 * Plans, invoices and subscriptions as the billing tables hold them. Growth
 * and churn rates need monthly revenue history that the backend does not keep
 * yet, so they are not shown.
 */

import { useState } from 'react'
import { DocumentTextIcon } from '@heroicons/react/24/outline'
import { Card } from '@/components/primitives/Card'
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable'
import { PageHeader } from '@/components/primitives/PageHeader'
import { StatusPill, type StatusPillVariant } from '@/components/primitives/StatusPill'
import {
  useBillingInvoices,
  useBillingPlans,
  useBillingSubscriptions,
  useRevenue,
  type BillingInvoice,
  type BillingPlan,
  type BillingSubscription,
} from '@/api/hooks'
import { downloadCsv } from '@/lib/csv'
import { cn, formatCurrency } from '@/lib/utils'
import { dateLocale, tx } from '@/i18n/tx'

type Tab = 'overview' | 'subscriptions' | 'invoices' | 'plans'
const TABS: Tab[] = ['overview', 'subscriptions', 'invoices', 'plans']

const STATUS_VARIANT: Record<string, StatusPillVariant> = {
  active: 'healthy',
  paid: 'healthy',
  trialing: 'degraded',
  pending: 'degraded',
  past_due: 'unhealthy',
  overdue: 'unhealthy',
  failed: 'unhealthy',
}

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(dateLocale()) : '—')
const status = (value: string) => (
  <StatusPill variant={STATUS_VARIANT[value] ?? 'neutral'} size="sm">
    {tx(value.replace('_', ' '))}
  </StatusPill>
)
const amount = (i: BillingInvoice) => formatCurrency(i.total, i.currency ?? 'USD')
const failed = (query: { isError: boolean }, what: string) =>
  query.isError ? tx('{{what}} could not be loaded.', { what: tx(what) }) : undefined

const subscriptionColumns: DataTableColumn<BillingSubscription>[] = [
  { id: 'tenant', header: 'Tenant', cell: (s) => s.tenant_name ?? '—' },
  { id: 'plan', header: 'Plan', cell: (s) => s.plan_name ?? s.plan_id },
  { id: 'status', header: 'Status', cell: (s) => status(s.status) },
  { id: 'start', header: 'Period start', cell: (s) => date(s.current_period_start) },
  {
    id: 'end',
    header: 'Period end',
    cell: (s) => `${date(s.current_period_end)}${s.cancel_at_period_end ? ' (cancels)' : ''}`,
  },
]

const invoiceColumns: DataTableColumn<BillingInvoice>[] = [
  { id: 'number', header: 'Invoice', cell: (i) => i.invoice_number ?? i.id },
  { id: 'tenant', header: 'Tenant', cell: (i) => i.tenant_name ?? '—' },
  { id: 'total', header: 'Amount', cell: amount },
  { id: 'status', header: 'Status', cell: (i) => status(i.status) },
  { id: 'due', header: 'Due', cell: (i) => date(i.due_date) },
  { id: 'paid', header: 'Paid', cell: (i) => date(i.paid_at) },
]

const planColumns: DataTableColumn<BillingPlan>[] = [
  { id: 'name', header: 'Plan', cell: (p) => p.display_name ?? p.name },
  { id: 'price', header: 'Price', cell: (p) => formatCurrency(p.price) },
  { id: 'period', header: 'Billing', cell: (p) => p.billing_period ?? '—' },
  { id: 'users', header: 'Max users', cell: (p) => p.limits?.max_users ?? '—' },
  { id: 'campaigns', header: 'Max campaigns', cell: (p) => p.limits?.max_campaigns ?? '—' },
  { id: 'connectors', header: 'Max connectors', cell: (p) => p.limits?.max_connectors ?? '—' },
]

function downloadInvoices(invoices: BillingInvoice[]) {
  downloadCsv(
    `invoices-${new Date().toISOString().slice(0, 10)}.csv`,
    ['Invoice', 'Tenant', 'Amount', 'Currency', 'Status', 'Due', 'Paid'],
    invoices.map((i) => [
      i.invoice_number ?? i.id,
      i.tenant_name ?? '',
      i.total,
      i.currency ?? '',
      i.status,
      i.due_date ?? '',
      i.paid_at ?? '',
    ])
  )
}

export default function Billing() {
  const [activeTab, setActiveTab] = useState<Tab>('overview')
  const revenueQuery = useRevenue()
  const plansQuery = useBillingPlans()
  const invoicesQuery = useBillingInvoices()
  const subscriptionsQuery = useBillingSubscriptions()

  const revenue = revenueQuery.data
  const subscriptions = subscriptionsQuery.data
  const pastDue = subscriptions?.filter((s) => s.status === 'past_due')

  const figures = [
    ['Monthly recurring revenue', revenue && formatCurrency(revenue.mrr)],
    ['Annual recurring revenue', revenue && formatCurrency(revenue.arr)],
    ['Active subscriptions', subscriptions?.filter((s) => s.status === 'active').length],
    ['Past due', pastDue?.length],
  ] as const

  const subscriptionsTable = (rows: BillingSubscription[] | undefined, emptyMessage: string) => (
    <DataTable
      data={rows ?? []}
      columns={subscriptionColumns}
      rowKey={(s) => s.id}
      loading={subscriptionsQuery.isLoading}
      error={failed(subscriptionsQuery, 'Subscriptions')}
      emptyMessage={tx(emptyMessage)}
      ariaLabel={tx('Subscriptions')}
    />
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title={tx('Billing')}
        context="Revenue and subscription management"
        actions={
          <button
            type="button"
            onClick={() => downloadInvoices(invoicesQuery.data ?? [])}
            disabled={!invoicesQuery.data?.length}
            className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <DocumentTextIcon className="h-4 w-4" />
            {tx('Export invoices')}
          </button>
        }
      />

      <div role="tablist" className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => setActiveTab(tab)}
            className={cn(
              'rounded-lg px-4 py-2 capitalize transition-colors',
              activeTab === tab
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {tx(tab)}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <>
          <dl className="grid grid-cols-1 gap-4 md:grid-cols-4">
            {figures.map(([label, value]) => (
              <Card key={label} className="p-4">
                <dt className="mb-2 text-sm text-muted-foreground">{tx(label)}</dt>
                <dd className="text-3xl font-bold text-foreground">{value ?? '—'}</dd>
              </Card>
            ))}
          </dl>
          <section>
            <h2 className="mb-3 font-semibold text-foreground">{tx('Past due subscriptions')}</h2>
            {subscriptionsTable(pastDue, 'No past due subscriptions.')}
          </section>
        </>
      )}

      {activeTab === 'subscriptions' &&
        subscriptionsTable(subscriptions, 'No subscriptions yet.')}

      {activeTab === 'invoices' && (
        <DataTable
          data={invoicesQuery.data ?? []}
          columns={invoiceColumns}
          rowKey={(i) => i.id}
          loading={invoicesQuery.isLoading}
          error={failed(invoicesQuery, 'Invoices')}
          emptyMessage={tx('No invoices yet.')}
          ariaLabel={tx('Invoices')}
        />
      )}

      {activeTab === 'plans' && (
        <DataTable
          data={plansQuery.data ?? []}
          columns={planColumns}
          rowKey={(p) => p.id}
          loading={plansQuery.isLoading}
          error={failed(plansQuery, 'Plans')}
          emptyMessage={tx('No plans yet.')}
          ariaLabel={tx('Plans')}
        />
      )}
    </div>
  )
}
