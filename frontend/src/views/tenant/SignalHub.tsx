/**
 * Signal Hub (Data/Analytics Team View)
 *
 * Diagnose signal issues per platform. Every figure is measured by the trust
 * layer: a missing one shows as a dash. The backend has no incident resolution
 * or recovery-time records, so this page does not show or accept any.
 */

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowPathIcon, SignalIcon } from '@heroicons/react/24/outline'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { Card } from '@/components/primitives/Card'
import { StatusPill, type StatusPillVariant } from '@/components/primitives/StatusPill'
import {
  EmqScoreCard,
  EmqTimeline,
  VolatilityBadge,
  measuredEmq,
  toTimelineEvents,
} from '@/components/shared'
import { useEmqIncidents, useEmqScore, useEmqVolatility, useSignalHealth } from '@/api/hooks'
import type { PlatformHealthRow, SignalHealthStatus } from '@/api/trustLayer'
import { cn } from '@/lib/utils'
import { tx } from '@/i18n/tx'

const STATUS_VARIANT: Record<SignalHealthStatus, StatusPillVariant> = {
  ok: 'healthy',
  risk: 'degraded',
  degraded: 'degraded',
  critical: 'unhealthy',
  no_data: 'neutral',
}

const show = (value: number | null | undefined, unit: string, decimals = 0) =>
  typeof value === 'number' ? `${value.toFixed(decimals)}${unit}` : '—'

function PlatformCard({ row }: { row: PlatformHealthRow }) {
  const { t } = useTranslation()
  const metrics = [
    [t('signalHub.emq'), show(row.emq_score, '')],
    [t('signalHub.eventLoss'), show(row.event_loss_pct, '%', 1)],
    [t('signalHub.dataAge'), show(row.freshness_minutes, ' min')],
    [t('signalHub.apiErrors'), show(row.api_error_rate, '%', 1)],
  ]
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="font-semibold capitalize text-foreground">{row.platform}</span>
        <StatusPill variant={STATUS_VARIANT[row.status] ?? 'neutral'} size="sm">
          {t(`overviewPage.signal.status.${row.status}`)}
        </StatusPill>
      </div>
      <dl className="space-y-1 text-sm">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{tx(label)}</dt>
            <dd className="font-mono tabular-nums text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

function TextList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <h4 className="mb-1 text-sm font-medium text-foreground">{tx(title)}</h4>
      <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{tx(item)}</li>
        ))}
      </ul>
    </div>
  )
}

export default function SignalHub() {
  const { t } = useTranslation()
  const { tenantId } = useParams<{ tenantId: string }>()
  const tid = parseInt(tenantId || '1', 10)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const day = (offset: number) =>
    new Date(Date.now() - offset * 24 * 60 * 60 * 1000).toISOString().split('T')[0]

  const emqQuery = useEmqScore(tid)
  const volatilityQuery = useEmqVolatility(tid)
  const incidentsQuery = useEmqIncidents(tid, day(6), day(0))
  const healthQuery = useSignalHealth(tid)

  const emqScore = measuredEmq(emqQuery.data)
  // No weekly data means nothing was measured, whatever svi says.
  const volatility = volatilityQuery.data
  const svi = volatility && volatility.weeklyData.length > 0 ? volatility.svi : null
  const health = healthQuery.data
  const platforms = health?.platform_rows ?? []

  const stateText = (query: { isLoading: boolean; isError: boolean }) => {
    if (query.isLoading) return t('dataState.loading')
    return query.isError ? t('dataState.error') : t('overviewPage.signal.noData')
  }

  const handleRefresh = async () => {
    setIsRefreshing(true)
    await Promise.all(
      [emqQuery, volatilityQuery, incidentsQuery, healthQuery].map((q) => q.refetch())
    )
    setIsRefreshing(false)
  }

  return (
    <ErrorBoundary>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">{tx('Signal Hub')}</h1>
            <p className="text-muted-foreground">{tx('Diagnose signal issues, recover fast')}</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2">
              <SignalIcon className="h-5 w-5 text-primary" aria-hidden="true" />
              <span className="font-semibold text-foreground">{emqScore ?? '—'}</span>
              <span className="text-muted-foreground">{tx('EMQ')}</span>
            </div>
            <div data-tour="volatility-badge">
              {svi === null ? (
                <span className="text-sm text-muted-foreground">
                  {t('signalHub.noVolatility')}
                </span>
              ) : (
                <VolatilityBadge svi={svi} showValue />
              )}
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowPathIcon className={cn('h-4 w-4', isRefreshing && 'animate-spin')} />
              {isRefreshing ? tx('Refreshing...') : tx('Refresh All')}
            </button>
          </div>
        </div>

        <div
          data-tour="platform-signals"
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4"
        >
          {platforms.length > 0 ? (
            platforms.map((row) => (
              <PlatformCard key={`${row.platform}-${row.account_id ?? ''}`} row={row} />
            ))
          ) : (
            <Card className="col-span-full p-6 text-center text-muted-foreground">
              {tx(stateText(healthQuery))}
            </Card>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <div data-tour="emq-drivers">
              {emqScore === null ? (
                <Card className="p-6 text-center text-muted-foreground">
                  {tx(stateText(emqQuery))}
                </Card>
              ) : (
                <EmqScoreCard score={emqScore} showDrivers={false} />
              )}
            </div>

            {health && (health.issues.length > 0 || health.actions.length > 0) && (
              <Card className="space-y-4 p-6" data-tour="resolution-steps">
                <TextList title={t('signalHub.issues')} items={health.issues} />
                <TextList title={t('signalHub.actions')} items={health.actions} />
              </Card>
            )}
          </div>

          <div data-tour="active-incidents">
            <EmqTimeline
              events={toTimelineEvents(incidentsQuery.data)}
              maxEvents={8}
              emptyMessage={
                incidentsQuery.isError
                  ? t('trustPage.incidentsError')
                  : t('trustPage.incidentsEmpty')
              }
            />
          </div>
        </div>
      </div>
    </ErrorBoundary>
  )
}
