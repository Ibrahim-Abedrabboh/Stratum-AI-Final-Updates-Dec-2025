/**
 * Control Tower (Super Admin Portfolio View)
 *
 * Platform revenue, churn risk and measured EMQ. Budget at risk, margin, top
 * issues and the autopilot split have no measured source, so they are not
 * shown.
 */

import { Link, useNavigate } from 'react-router-dom'
import { ChevronRightIcon, Cog6ToothIcon } from '@heroicons/react/24/outline'
import { Card } from '@/components/primitives/Card'
import { PageHeader } from '@/components/primitives/PageHeader'
import {
  useChurnRisks,
  useEmqBenchmarks,
  useEmqPortfolio,
  useRevenue,
  useSuperAdminTenants,
} from '@/api/hooks'
import { formatCurrency } from '@/lib/utils'
import { QuartileBar } from './Benchmarks'
import { tx } from '@/i18n/tx'

const CHURN_RISK_MIN = 0.3

function Empty({ query, text }: { query: { isLoading: boolean; isError: boolean }; text: string }) {
  return (
    <p className="p-4 text-sm text-muted-foreground">
      {query.isLoading ? tx('Loading…') : query.isError ? tx('Could not be loaded.') : tx(text)}
    </p>
  )
}

export default function ControlTower() {
  const navigate = useNavigate()
  const revenueQuery = useRevenue()
  const churnQuery = useChurnRisks({ min_risk: CHURN_RISK_MIN, limit: 100 })
  const tenantsQuery = useSuperAdminTenants()
  const portfolioQuery = useEmqPortfolio()
  const benchmarksQuery = useEmqBenchmarks()

  const revenue = revenueQuery.data
  const tenants = tenantsQuery.data?.tenants ?? []
  const benchmarks = benchmarksQuery.data ?? []
  const measured = portfolioQuery.data?.totalTenants ? portfolioQuery.data : undefined

  const kpis = [
    ['MRR', revenue && formatCurrency(revenue.mrr)],
    ['ARR', revenue && formatCurrency(revenue.arr)],
    ['Active tenants', revenue?.active_tenants],
    ['Tenants at churn risk', churnQuery.data?.length],
  ] as const
  const bands = [
    ['Reliable', measured?.byBand.reliable],
    ['Directional', measured?.byBand.directional],
    ['Unsafe', measured?.byBand.unsafe],
  ] as const

  return (
    <div className="space-y-6">
      <PageHeader
        title={tx('Control Tower')}
        context="Platform overview & tenant health"
        actions={
          <button
            type="button"
            onClick={() => navigate('/dashboard/superadmin')}
            className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-muted-foreground hover:text-foreground"
          >
            <Cog6ToothIcon className="h-4 w-4" />
            {tx('System Settings')}
          </button>
        }
      />

      <dl data-tour="portfolio-kpis" className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {kpis.map(([label, value]) => (
          <Card key={label} className="p-4">
            <dt className="text-sm text-muted-foreground">{tx(label)}</dt>
            <dd className="text-2xl font-bold text-foreground">{value ?? '—'}</dd>
          </Card>
        ))}
      </dl>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2" data-tour="tenant-actions">
          <div className="flex items-center justify-between border-b border-border p-4">
            <h2 className="font-semibold text-foreground">{tx('Tenants')}</h2>
            <Link
              to="/dashboard/tenants"
              className="flex items-center gap-1 text-sm text-primary hover:underline"
            >
              {tx('View all')}
              <ChevronRightIcon className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </div>
          {tenants.length === 0 ? (
            <Empty query={tenantsQuery} text={tx('No tenants yet.')} />
          ) : (
            <ul className="divide-y divide-border">
              {tenants.map((tenant) => (
                <li key={tenant.id}>
                  <Link
                    to={`/app/${tenant.id}/overview`}
                    className="flex items-center justify-between p-4 hover:bg-muted/50"
                  >
                    <span>
                      <span className="block font-medium text-foreground">{tenant.name}</span>
                      <span className="text-sm capitalize text-muted-foreground">
                        {tenant.plan} · {tx(tenant.status.replace('_', ' '))}
                      </span>
                    </span>
                    <span className="font-mono text-foreground">{formatCurrency(tenant.mrr)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card className="p-4" data-tour="tenant-health">
            <h2 className="mb-3 font-semibold text-foreground">{tx('Measured EMQ today')}</h2>
            {measured ? (
              <dl className="space-y-2 text-sm">
                {bands.map(([label, count]) => (
                  <div key={label} className="flex justify-between">
                    <dt className="text-muted-foreground">{tx(label)}</dt>
                    <dd className="text-foreground">{tx('{{count}} tenants', { count })}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <Empty query={portfolioQuery} text={tx('No EMQ scores measured today.')} />
            )}
          </Card>

          <Card className="p-4" data-tour="emq-benchmarks">
            <h2 className="font-semibold text-foreground">{tx('EMQ Benchmarks')}</h2>
            <p className="mb-3 text-sm text-muted-foreground">{tx('P25 / P50 / P75 by platform')}</p>
            {benchmarks.length === 0 ? (
              <Empty query={benchmarksQuery} text={tx('No EMQ scores measured today.')} />
            ) : (
              <ul className="space-y-4">
                {benchmarks.map((b) => (
                  <li key={b.platform}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className="text-foreground">{b.platform}</span>
                      <span className="text-muted-foreground">
                        {b.p25} / {b.p50} / {b.p75}
                      </span>
                    </div>
                    <QuartileBar {...b} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
