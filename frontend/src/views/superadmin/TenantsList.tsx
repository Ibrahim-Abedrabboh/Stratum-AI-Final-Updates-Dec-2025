/**
 * Tenants List (Super Admin View)
 *
 * Every tenant with its plan, status and usage counts, as the superadmin
 * portfolio endpoint reports them.
 */

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable'
import { PageHeader } from '@/components/primitives/PageHeader'
import { useSuperAdminTenants, type TenantPortfolioItem } from '@/api/hooks'
import { formatCurrency } from '@/lib/utils'
import { dateLocale, tx } from '@/i18n/tx'

const columns: DataTableColumn<TenantPortfolioItem>[] = [
  {
    id: 'name',
    header: 'Tenant',
    cell: (t) => (
      <Link
        to={`/dashboard/superadmin/tenants/${t.id}`}
        className="font-medium text-foreground hover:text-primary"
      >
        {t.name}
      </Link>
    ),
    sortable: true,
    sortAccessor: (t) => t.name.toLowerCase(),
  },
  { id: 'plan', header: 'Plan', cell: (t) => <span className="capitalize">{t.plan}</span> },
  {
    id: 'status',
    header: 'Status',
    cell: (t) => <span className="capitalize">{tx(t.status.replace('_', ' '))}</span>,
  },
  {
    id: 'mrr',
    header: 'MRR',
    cell: (t) => formatCurrency(t.mrr),
    sortable: true,
    sortAccessor: (t) => t.mrr,
  },
  {
    id: 'users',
    header: 'Users',
    cell: (t) => `${t.users_count} / ${t.users_limit}`,
    sortable: true,
    sortAccessor: (t) => t.users_count,
  },
  {
    id: 'campaigns',
    header: 'Campaigns',
    cell: (t) => t.campaigns_count,
    sortable: true,
    sortAccessor: (t) => t.campaigns_count,
  },
  {
    id: 'created',
    header: 'Created',
    cell: (t) => new Date(t.created_at).toLocaleDateString(dateLocale()),
    hideOnMobile: true,
  },
]

export default function TenantsList() {
  const [search, setSearch] = useState('')
  const { data, isLoading, isError } = useSuperAdminTenants()
  const tenants = data?.tenants ?? []
  const term = search.trim().toLowerCase()

  return (
    <div className="space-y-6">
      <PageHeader title={tx('Tenant Portfolio')} context={data ? tx('{{count}} tenants', { count: tenants.length }) : undefined} />
      <div className="relative max-w-md">
        <MagnifyingGlassIcon className="absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          aria-label={tx('Search tenants')}
          placeholder={tx('Search tenants...')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-border bg-card py-2 pe-4 ps-10 text-foreground"
        />
      </div>
      <DataTable
        data={tenants.filter((t) => t.name.toLowerCase().includes(term))}
        columns={columns}
        rowKey={(t) => t.id}
        loading={isLoading}
        error={isError ? tx('Tenants could not be loaded.') : undefined}
        emptyMessage={tenants.length === 0 ? tx('No tenants yet.') : tx('No tenants match your search.')}
        ariaLabel={tx('Tenants')}
      />
    </div>
  )
}
