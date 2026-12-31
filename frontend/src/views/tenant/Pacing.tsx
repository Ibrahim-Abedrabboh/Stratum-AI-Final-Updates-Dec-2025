/**
 * Stratum AI - Pacing & Forecasting Page
 *
 * Manages targets, pacing status, forecasts, and alerts.
 */

import { useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  useTargets,
  useAllPacingStatus,
  usePacingSummary,
  usePacingAlerts,
  useAlertStats,
  useAcknowledgeAlert,
  useResolveAlert,
} from '@/api/hooks'
import type { PacingAlert, PacingState } from '@/api/pacing'
import { useAuth } from '@/contexts/AuthContext'
import { meetsRoleRequirement } from '@/components/auth/ProtectedRoute'
import { NewTargetDialog } from './pacing/NewTargetDialog'
import {
  ChartBarIcon,
  BellAlertIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  PlusIcon,
  CalendarIcon,
} from '@heroicons/react/24/outline'
import { cn } from '@/lib/utils'
import { tx } from '@/i18n/tx'

type TabType = 'overview' | 'targets' | 'alerts' | 'forecasts'

const statusColors: Record<PacingState, string> = {
  on_track: 'bg-emerald-100 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300',
  at_risk: 'bg-amber-100 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300',
  will_miss: 'bg-red-100 dark:bg-red-900/20 text-red-700 dark:text-red-300',
}

const statusBar: Record<PacingState, string> = {
  on_track: 'bg-emerald-500',
  at_risk: 'bg-amber-500',
  will_miss: 'bg-red-500',
}

type Severity = PacingAlert['severity']

export default function Pacing() {
  const { tenantId: _tenantId } = useParams<{ tenantId: string }>()
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const fmt = (value: number | null) => (value == null ? '—' : value.toLocaleString(locale))
  // Period dates are calendar days ("2026-01-01"); show them in UTC so they
  // do not move a day for users west of UTC.
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(locale, { timeZone: 'UTC' })
  const statusLabel = (state: PacingState) => t(`pacing.page.status.${state}`)
  const severityLabel = (severity: Severity) => t(`pacing.page.severity.${severity}`)
  const [activeTab, setActiveTab] = useState<TabType>('overview')
  const [showNewTarget, setShowNewTarget] = useState(false)
  const newTargetButton = useRef<HTMLButtonElement>(null)
  const [createdName, setCreatedName] = useState<string | null>(null)
  const { user } = useAuth()
  // The server accepts target changes from managers and above only.
  const canManageTargets = !!user?.role && meetsRoleRequirement(user.role, 'manager')
  // Acknowledge/Resolve: analyst and above (owner decision); viewers are read-only.
  const canActOnAlerts = !!user?.role && meetsRoleRequirement(user.role, 'analyst')

  // Inactive targets too, so the Targets tab can show them as Inactive.
  const targetsQuery = useTargets({ includeInactive: true })
  const pacingQuery = useAllPacingStatus()
  const summaryQuery = usePacingSummary()
  const alertsQuery = usePacingAlerts({ status: 'active' })
  const { data: alertStats } = useAlertStats()
  const targets = targetsQuery.data
  const pacingStatus = pacingQuery.data
  const summary = summaryQuery.data
  const alerts = alertsQuery.data
  const loading = targetsQuery.isPending || pacingQuery.isPending || summaryQuery.isPending
  const loadError =
    targetsQuery.isError || pacingQuery.isError || summaryQuery.isError || alertsQuery.isError
  const acknowledgeAlert = useAcknowledgeAlert()
  const resolveAlert = useResolveAlert()

  const tabs = [
    { id: 'overview' as TabType, label: t('pacing.page.tabs.overview') },
    { id: 'targets' as TabType, label: t('pacing.page.tabs.targets') },
    { id: 'alerts' as TabType, label: t('pacing.page.tabs.alerts'), badge: alertStats?.active },
    { id: 'forecasts' as TabType, label: t('pacing.page.tabs.forecasts') },
  ]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t('pacing.page.title')}</h1>
          <p className="text-muted-foreground">{t('pacing.page.subtitle')}</p>
        </div>
        {canManageTargets && (
          <button
            ref={newTargetButton}
            onClick={() => {
              setCreatedName(null)
              setShowNewTarget(true)
            }}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <PlusIcon className="h-4 w-4" />
            {t('pacing.page.newTarget')}
          </button>
        )}
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/20 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {t('pacing.page.loadError')}
        </div>
      )}

      {createdName && (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
          {t('pacing.page.created', { name: createdName })}
        </p>
      )}

      {/* Mounted only while open: every opening starts from an empty form,
          and other roles never load the member list. */}
      {canManageTargets && showNewTarget && (
        <NewTargetDialog
          open
          onOpenChange={(open) => {
            setShowNewTarget(open)
            if (!open) {
              // The dialog has no trigger to return focus to; do it here.
              requestAnimationFrame(() => newTargetButton.current?.focus())
            }
          }}
          onCreated={setCreatedName}
        />
      )}

      {loading && !loadError && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('pacing.page.loading')}
        </p>
      )}

      {/* Tabs */}
      <div className="border-b">
        <nav className="flex gap-4 overflow-x-auto [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'px-4 py-2 border-b-2 font-medium text-sm transition-colors flex items-center gap-2',
                activeTab === tab.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              {tx(tab.label)}
              {tab.badge != null && tab.badge > 0 && (
                <span className="px-2 py-0.5 text-xs rounded-full bg-red-100 dark:bg-red-900/20 text-red-700 dark:text-red-300">
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* Overview Tab */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Health Score */}
          {summary && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{t('pacing.page.summary.activeTargets')}</p>
                <p className="text-3xl font-bold text-primary">{summary.total}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{t('pacing.page.summary.onTrack')}</p>
                <p className="text-2xl font-bold text-emerald-600">{summary.onTrack}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{t('pacing.page.summary.atRisk')}</p>
                <p className="text-2xl font-bold text-amber-600">{summary.atRisk}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{t('pacing.page.summary.willMiss')}</p>
                <p className="text-2xl font-bold text-red-600">{summary.willMiss}</p>
              </div>
            </div>
          )}

          {/* Pacing Cards */}
          {pacingStatus?.length === 0 && (
            <div className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
              {t('pacing.page.noActiveTargets')}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pacingStatus?.map((status) => (
              <div key={status.targetId} className="rounded-xl border bg-card p-6 shadow-card">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-medium truncate">{status.targetName}</h3>
                  <span className={cn('px-2 py-1 rounded-full text-xs', statusColors[status.status])}>
                    {tx(statusLabel(status.status))}
                  </span>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-muted-foreground">{t('pacing.page.pacingVsPlan')}</span>
                      <span className="font-medium">
                        {status.pacingPct.toLocaleString(locale, { maximumFractionDigits: 1 })}%
                      </span>
                    </div>
                    <div className="w-full bg-muted rounded-full h-2">
                      <div
                        className={cn('h-2 rounded-full', statusBar[status.status])}
                        style={{ width: `${Math.min(status.pacingPct, 100)}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <p className="text-muted-foreground">{t('pacing.page.current')}</p>
                      <p className="font-medium">{fmt(status.currentValue)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">{t('pacing.page.target')}</p>
                      <p className="font-medium">{fmt(status.targetValue)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">{t('pacing.page.projected')}</p>
                      <p className="font-medium">{fmt(status.projectedValue)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">{t('pacing.page.daysLeft')}</p>
                      <p className="font-medium">{fmt(status.daysRemaining)}</p>
                    </div>
                  </div>

                  <p className="text-sm text-muted-foreground">
                    {t('pacing.page.daily', {
                      average: fmt(status.dailyAverage),
                      needed: fmt(status.dailyNeeded),
                    })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Targets Tab */}
      {activeTab === 'targets' && (
        <div className="rounded-xl border bg-card shadow-card overflow-hidden">
          <table className="w-full">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-4 py-3 text-start text-sm font-medium">{t('pacing.page.table.target')}</th>
                <th className="px-4 py-3 text-start text-sm font-medium">{t('pacing.page.table.metric')}</th>
                <th className="px-4 py-3 text-start text-sm font-medium">{t('pacing.page.table.period')}</th>
                <th className="px-4 py-3 text-end text-sm font-medium">{t('pacing.page.table.value')}</th>
                <th className="px-4 py-3 text-center text-sm font-medium">{t('pacing.page.table.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {targets?.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    {t('pacing.page.noTargets')}
                  </td>
                </tr>
              )}
              {targets?.map((target) => (
                <tr key={target.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <p className="font-medium">{target.name}</p>
                    {target.description && (
                      <p className="text-sm text-muted-foreground truncate max-w-xs">
                        {tx(target.description)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm">
                    {t(`pacing.newTarget.metrics.${target.metricType}`)}
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <div className="flex items-center gap-1">
                      <CalendarIcon className="h-4 w-4 text-muted-foreground" />
                      {fmtDate(target.periodStart)} – {fmtDate(target.periodEnd)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-end font-medium">
                    {target.metricType === 'spend' || target.metricType === 'revenue'
                      ? `$${fmt(target.targetValue)}`
                      : target.metricType === 'roas'
                      ? tx('{{targetValue}}x', { targetValue: fmt(target.targetValue) })
                      : fmt(target.targetValue)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {target.isActive ? (
                      <span className="px-2 py-1 rounded-full text-xs bg-emerald-100 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300">
                        {t('pacing.page.active')}
                      </span>
                    ) : (
                      <span className="px-2 py-1 rounded-full text-xs bg-gray-100 dark:bg-gray-900/20 text-foreground">
                        {t('pacing.page.inactive')}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Alerts Tab */}
      {activeTab === 'alerts' && (
        <div className="space-y-4">
          {alerts?.length === 0 ? (
            <div className="rounded-xl border bg-card p-12 text-center">
              <CheckCircleIcon className="h-12 w-12 mx-auto text-emerald-500 mb-3" />
              <p className="text-lg font-medium">{t('pacing.page.noAlerts')}</p>
              <p className="text-muted-foreground">{t('pacing.page.noAlertsHelp')}</p>
            </div>
          ) : (
            alerts?.map((alert) => (
              <div
                key={alert.id}
                className={cn(
                  'rounded-xl border p-4 flex items-start justify-between gap-4',
                  alert.severity === 'critical' && 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/20',
                  alert.severity === 'warning' && 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/20',
                  alert.severity === 'info' && 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/20'
                )}
              >
                <div className="flex items-start gap-3">
                  {alert.severity === 'critical' ? (
                    <ExclamationTriangleIcon className="h-5 w-5 text-red-500 mt-0.5" />
                  ) : alert.severity === 'warning' ? (
                    <ExclamationTriangleIcon className="h-5 w-5 text-amber-500 mt-0.5" />
                  ) : (
                    <BellAlertIcon className="h-5 w-5 text-blue-500 mt-0.5" />
                  )}
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide">
                      {tx(severityLabel(alert.severity))}
                    </p>
                    <p className="font-medium">{tx(alert.title)}</p>
                    <p className="text-sm mt-1">{tx(alert.message)}</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      {alert.deviationPct != null && (
                        <>
                          {t('pacing.page.deviation', {
                            value: alert.deviationPct.toLocaleString(locale, {
                              maximumFractionDigits: 1,
                            }),
                          })}{' '}
                          |{' '}
                        </>
                      )}
                      {t('pacing.page.alertValues', {
                        target: fmt(alert.targetValue),
                        projected: fmt(alert.projectedValue),
                        actual: fmt(alert.currentValue),
                      })}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {new Date(alert.createdAt).toLocaleString(locale)}
                    </p>
                  </div>
                </div>
                {canActOnAlerts && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => acknowledgeAlert.mutate({ alertId: alert.id })}
                      disabled={acknowledgeAlert.isPending || resolveAlert.isPending}
                      aria-label={t('pacing.page.acknowledgeLabel', { title: alert.title })}
                      className="px-3 py-1 text-sm rounded-lg border hover:bg-muted disabled:opacity-50"
                    >
                      {t('pacing.page.acknowledge')}
                    </button>
                    <button
                      onClick={() => resolveAlert.mutate({ alertId: alert.id })}
                      disabled={acknowledgeAlert.isPending || resolveAlert.isPending}
                      aria-label={t('pacing.page.resolveLabel', { title: alert.title })}
                      className="px-3 py-1 text-sm rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                      {t('pacing.page.resolve')}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Forecasts Tab */}
      {activeTab === 'forecasts' && (
        <div className="rounded-xl border bg-card p-6 shadow-card">
          <div className="flex items-center gap-3 mb-6">
            <ChartBarIcon className="h-6 w-6 text-primary" />
            <h2 className="text-lg font-semibold">{t('pacing.page.forecastsTitle')}</h2>
          </div>
          <p className="text-muted-foreground">{t('pacing.page.forecastsHelp')}</p>
          <ul className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            {targets?.filter((target) => target.isActive).map((target) => (
              <li key={target.id} className="p-4 rounded-lg border">
                <p className="font-medium">{target.name}</p>
                <p className="text-sm text-muted-foreground">
                  {t(`pacing.newTarget.metrics.${target.metricType}`)} ·{' '}
                  {t(`pacing.newTarget.periods.${target.periodType}`)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
