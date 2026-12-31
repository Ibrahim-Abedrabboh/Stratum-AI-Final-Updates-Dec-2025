/**
 * AI Predictions
 *
 * Estimates computed by the backend from the tenant's own campaign results.
 * With no campaigns there is nothing to estimate, and the page says so.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AdjustmentsHorizontalIcon,
  ArrowPathIcon,
  ChartBarIcon,
  CurrencyDollarIcon,
  ExclamationTriangleIcon,
  LightBulbIcon,
} from '@heroicons/react/24/outline'
import { PageHeader } from '@/components/primitives/PageHeader'
import { Card } from '@/components/primitives/Card'
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable'
import {
  useBudgetOptimization,
  useLivePredictions,
  usePredictionAlerts,
} from '@/api/hooks'
import type { BudgetReallocation, BudgetScenario, CampaignAnalysis } from '@/api/predictions'
import { usePriceMetrics } from '@/hooks/usePriceMetrics'
import { cn, formatCurrency } from '@/lib/utils'
import { dateLocale, ltrSign, tx } from '@/i18n/tx'

type Tab = 'predictions' | 'optimization' | 'scenarios'

const signed = (value: number) => `${value > 0 ? ltrSign('+') : ltrSign('')}${value}%`
const times = (value: number) => `${value.toFixed(2)}x`

/** The budget estimate, or null when the backend could not make one. */
const estimate = (c: CampaignAnalysis) => ('error' in c.optimal_budget ? null : c.optimal_budget)

export function Predictions() {
  const { t } = useTranslation()
  const { showPriceMetrics } = usePriceMetrics()
  const [activeTab, setActiveTab] = useState<Tab>('predictions')
  const [scenarioCampaign, setScenarioCampaign] = useState<number | null>(null)

  const liveQuery = useLivePredictions()
  const optimizationQuery = useBudgetOptimization()
  const alertsQuery = usePredictionAlerts()

  const campaigns = liveQuery.data?.prediction?.campaign_analyses ?? []
  const reallocations = optimizationQuery.data?.budget_reallocation ?? []
  const alerts = alertsQuery.data ?? []
  const generatedAt = liveQuery.data?.generated_at

  const withScenarios = campaigns.filter((c) => c.budget_scenarios.length > 0)
  const selected =
    withScenarios.find((c) => c.campaign_id === scenarioCampaign) ?? withScenarios[0]

  const isRefreshing =
    liveQuery.isFetching || optimizationQuery.isFetching || alertsQuery.isFetching
  const refresh = () => {
    liveQuery.refetch()
    optimizationQuery.refetch()
    alertsQuery.refetch()
  }
  const errorOf = (query: { isError: boolean }) =>
    query.isError ? t('dataState.error') : undefined

  const money = showPriceMetrics
  const campaignColumns: DataTableColumn<CampaignAnalysis>[] = [
    {
      id: 'campaign',
      header: t('predictionsPage.campaign'),
      cell: (c) => (
        <div>
          <p className="font-medium text-foreground">{c.campaign_name}</p>
          <p className="text-meta capitalize text-muted-foreground">{c.platform}</p>
        </div>
      ),
    },
    {
      id: 'health',
      header: t('predictionsPage.health'),
      cell: (c) => <span className="font-mono tabular-nums">{Math.round(c.health_score)}</span>,
      sortable: true,
      sortAccessor: (c) => c.health_score,
    },
    ...(money
      ? [
          {
            id: 'roas',
            header: t('predictionsPage.currentRoas'),
            cell: (c: CampaignAnalysis) => (
              <span className="font-mono tabular-nums">
                {c.current_metrics.spend > 0 ? times(c.current_metrics.roas) : '—'}
              </span>
            ),
          },
        ]
      : []),
    {
      id: 'change',
      header: t('predictionsPage.suggestedBudget'),
      cell: (c) => (
        <span className="font-mono tabular-nums">
          {estimate(c) ? signed(estimate(c)!.change_percent) : '—'}
        </span>
      ),
    },
    ...(money
      ? [
          {
            id: 'expected',
            header: t('predictionsPage.expectedRoas'),
            cell: (c: CampaignAnalysis) => (
              <span className="font-mono tabular-nums">
                {estimate(c) ? times(estimate(c)!.expected_roas_at_optimal) : '—'}
              </span>
            ),
          },
        ]
      : []),
    {
      id: 'confidence',
      header: t('predictionsPage.confidence'),
      cell: (c) => (
        <span className="font-mono tabular-nums">
          {estimate(c) ? `${Math.round(estimate(c)!.confidence * 100)}%` : '—'}
        </span>
      ),
      hideOnMobile: true,
    },
  ]

  const reallocationColumns: DataTableColumn<BudgetReallocation>[] = [
    {
      id: 'campaign',
      header: t('predictionsPage.campaign'),
      cell: (r) => <span className="font-medium text-foreground">{r.campaign_name}</span>,
    },
    {
      id: 'current',
      header: t('predictionsPage.currentSpend'),
      cell: (r) => <span className="font-mono">{formatCurrency(r.current_budget)}</span>,
    },
    {
      id: 'recommended',
      header: t('predictionsPage.suggestedSpend'),
      cell: (r) => <span className="font-mono">{formatCurrency(r.recommended_budget)}</span>,
    },
    {
      id: 'change',
      header: t('predictionsPage.change'),
      cell: (r) => <span className="font-mono">{signed(r.change_percent)}</span>,
      sortable: true,
      sortAccessor: (r) => r.change_percent,
    },
  ]

  const scenarioColumns: DataTableColumn<BudgetScenario>[] = [
    {
      id: 'budget',
      header: t('predictionsPage.budgetChange'),
      cell: (s) => (
        <span className="font-mono text-foreground">
          {s.is_current ? t('predictionsPage.current') : signed(s.budget_change_percent)}
        </span>
      ),
    },
    {
      id: 'spend',
      header: t('predictionsPage.spend'),
      cell: (s) => <span className="font-mono">{formatCurrency(s.new_spend)}</span>,
    },
    {
      id: 'roas',
      header: t('predictionsPage.estimatedRoas'),
      cell: (s) => <span className="font-mono">{times(s.predicted_roas)}</span>,
    },
    {
      id: 'revenue',
      header: t('predictionsPage.estimatedRevenue'),
      cell: (s) => <span className="font-mono">{formatCurrency(s.predicted_revenue)}</span>,
    },
  ]

  const tabs = [
    { id: 'predictions' as const, label: t('predictionsPage.tabs.predictions'), icon: ChartBarIcon },
    ...(money
      ? [
          {
            id: 'optimization' as const,
            label: t('predictionsPage.tabs.optimization'),
            icon: CurrencyDollarIcon,
          },
          {
            id: 'scenarios' as const,
            label: t('predictionsPage.tabs.scenarios'),
            icon: AdjustmentsHorizontalIcon,
          },
        ]
      : []),
  ]
  const tab = money ? activeTab : 'predictions'

  return (
    <div className="space-y-6">
      <PageHeader
        title={tx('AI Predictions')}
        context={
          generatedAt
            ? t('predictionsPage.generated', { time: new Date(generatedAt).toLocaleString(dateLocale()) })
            : t('predictionsPage.subtitle')
        }
        actions={
          <button
            type="button"
            onClick={refresh}
            disabled={isRefreshing}
            className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 transition-colors hover:bg-muted disabled:opacity-50"
          >
            <ArrowPathIcon className={cn('h-4 w-4', isRefreshing && 'animate-spin')} />
            {tx('Refresh')}
          </button>
        }
      />

      {alerts.length > 0 && (
        <ul className="space-y-2">
          {alerts.map((alert) => {
            const good = alert.severity === 'info'
            const Icon = good ? LightBulbIcon : ExclamationTriangleIcon
            return (
              <li key={`${alert.campaign_id}-${alert.type}`}>
                <Card className="flex items-start gap-3 p-3">
                  <Icon
                    className={cn('mt-0.5 h-5 w-5 shrink-0', good ? 'text-success' : 'text-warning')}
                    aria-hidden="true"
                  />
                  <p className="text-sm text-foreground">
                    <span className="font-medium">{alert.campaign_name}:</span> {tx(alert.message)}.{' '}
                    <span className="text-muted-foreground">{tx(alert.recommendation)}</span>
                  </p>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      <div role="tablist" className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setActiveTab(id)}
            className={cn(
              'flex items-center gap-2 rounded-lg px-4 py-2 transition-colors',
              tab === id
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {tx(label)}
          </button>
        ))}
      </div>

      {tab === 'predictions' && (
        <DataTable
          data={campaigns}
          columns={campaignColumns}
          rowKey={(c) => c.campaign_id}
          loading={liveQuery.isLoading}
          error={errorOf(liveQuery)}
          emptyMessage={t('dataState.noCampaigns')}
          ariaLabel={t('predictionsPage.tabs.predictions')}
        />
      )}

      {tab === 'optimization' && (
        <DataTable
          data={reallocations}
          columns={reallocationColumns}
          rowKey={(r) => r.campaign_id}
          loading={optimizationQuery.isLoading}
          error={errorOf(optimizationQuery)}
          emptyMessage={t('dataState.noCampaigns')}
          ariaLabel={t('predictionsPage.tabs.optimization')}
        />
      )}

      {tab === 'scenarios' && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t('predictionsPage.scenarioNote')}</p>
          {selected && (
            <select
              aria-label={t('predictionsPage.campaign')}
              value={selected.campaign_id}
              onChange={(e) => setScenarioCampaign(Number(e.target.value))}
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              {withScenarios.map((c) => (
                <option key={c.campaign_id} value={c.campaign_id}>
                  {c.campaign_name}
                </option>
              ))}
            </select>
          )}
          <DataTable
            data={selected?.budget_scenarios ?? []}
            columns={scenarioColumns}
            rowKey={(s) => s.budget_change_percent}
            loading={liveQuery.isLoading}
            error={errorOf(liveQuery)}
            emptyMessage={t('dataState.noCampaigns')}
            ariaLabel={t('predictionsPage.tabs.scenarios')}
          />
        </div>
      )}
    </div>
  )
}

export default Predictions
