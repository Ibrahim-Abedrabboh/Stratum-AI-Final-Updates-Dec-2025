/**
 * Account Manager Portfolio View
 *
 * The tenants this user can see, worst measured EMQ first. The backend keeps
 * no contact history, industry or per-client MRR, so none is shown.
 */

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRightIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { ConfidenceBandBadge, measuredEmq } from '@/components/shared'
import { getConfidenceBand, type ConfidenceBand } from '@/components/shared/ConfidenceBandBadge'
import { Card } from '@/components/primitives/Card'
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable'
import { PageHeader } from '@/components/primitives/PageHeader'
import { useEmqScores, useTenants } from '@/api/hooks'
import type { TenantRecord } from '@/api/admin'
import { dateLocale, tx } from '@/i18n/tx'

type Band = ConfidenceBand | 'no_data'

interface PortfolioRow {
  tenant: TenantRecord
  /** Measured score, or null */
  emq: number | null
  emqLoading: boolean
  band: Band
}

const BAND_LABEL: Record<Band, string> = {
  unsafe: 'Unsafe',
  directional: 'Directional',
  reliable: 'Reliable',
  no_data: 'No signal data',
}

export default function Portfolio() {
  const [search, setSearch] = useState('')
  const [bandFilter, setBandFilter] = useState<Band | 'all'>('all')

  const tenantsQuery = useTenants({ limit: 100 })
  const tenants = useMemo(() => tenantsQuery.data?.items ?? [], [tenantsQuery.data])
  const scores = useEmqScores(tenants.map((t) => t.id))

  const rows: PortfolioRow[] = tenants.map((tenant, index) => {
    const query = scores[index]
    const emq = measuredEmq(query?.data)
    return {
      tenant,
      emq,
      emqLoading: query?.isLoading ?? false,
      band: emq === null ? 'no_data' : getConfidenceBand(emq),
    }
  })
  const term = search.trim().toLowerCase()
  const visible = rows
    .filter((r) => bandFilter === 'all' || r.band === bandFilter)
    .filter((r) => r.tenant.name.toLowerCase().includes(term))
    .sort((a, b) => (a.emq ?? Infinity) - (b.emq ?? Infinity))

  const scoresLoading = rows.some((r) => r.emqLoading)
  const countOf = (band: Band) =>
    tenantsQuery.data && !scoresLoading ? rows.filter((r) => r.band === band).length : '—'

  const columns: DataTableColumn<PortfolioRow>[] = [
    {
      id: 'tenant',
      header: 'Tenant',
      cell: (r) => <span className="font-medium text-foreground">{r.tenant.name}</span>,
    },
    {
      id: 'emq',
      header: 'EMQ',
      cell: (r) =>
        r.emq === null ? (
          <span className="text-muted-foreground">{r.emqLoading ? '…' : BAND_LABEL.no_data}</span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="font-mono tabular-nums text-foreground">{r.emq}</span>
            <ConfidenceBandBadge score={r.emq} size="sm" />
          </span>
        ),
    },
    {
      id: 'plan',
      header: 'Plan',
      cell: (r) => <span className="capitalize">{r.tenant.plan}</span>,
    },
    {
      id: 'expires',
      header: 'Plan expires',
      cell: (r) =>
        r.tenant.plan_expires_at ? new Date(r.tenant.plan_expires_at).toLocaleDateString(dateLocale()) : '—',
      hideOnMobile: true,
    },
    {
      id: 'view',
      header: '',
      cell: (r) => (
        <Link
          to={`/dashboard/am/tenant/${r.tenant.id}`}
          className="flex items-center justify-end gap-1 text-primary hover:underline"
        >
          {tx('View')}
          <ChevronRightIcon className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        </Link>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader title={tx('My Portfolio')} context="Manage your assigned tenants" />

      <dl className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <Card className="p-4">
          <dt className="text-sm text-muted-foreground">{tx('Total tenants')}</dt>
          <dd className="text-2xl font-bold text-foreground">
            {tenantsQuery.data ? rows.length : '—'}
          </dd>
        </Card>
        {(['reliable', 'directional', 'unsafe', 'no_data'] as const).map((band) => (
          <Card
            key={band}
            className="p-4"
            data-tour={band === 'unsafe' ? 'priority-alerts' : undefined}
          >
            <dt className="text-sm text-muted-foreground">{tx(BAND_LABEL[band])}</dt>
            <dd className="text-2xl font-bold text-foreground">{countOf(band)}</dd>
          </Card>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-4">
        <div className="relative min-w-52 max-w-md flex-1">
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
        <select
          aria-label={tx('Filter by EMQ')}
          value={bandFilter}
          onChange={(e) => setBandFilter(e.target.value as Band | 'all')}
          className="rounded-lg border border-border bg-card px-3 py-2 text-foreground"
        >
          <option value="all">{tx('All EMQ bands')}</option>
          {Object.entries(BAND_LABEL).map(([band, label]) => (
            <option key={band} value={band}>
              {tx(label)}
            </option>
          ))}
        </select>
      </div>

      <div data-tour="portfolio-list">
        <DataTable
          data={visible}
          columns={columns}
          rowKey={(r) => r.tenant.id}
          loading={tenantsQuery.isLoading}
          error={tenantsQuery.isError ? tx('Tenants could not be loaded.') : undefined}
          emptyMessage={rows.length === 0 ? tx('No tenants yet.') : tx('No tenants match your filters.')}
          ariaLabel={tx('Tenant portfolio')}
        />
      </div>
    </div>
  )
}
