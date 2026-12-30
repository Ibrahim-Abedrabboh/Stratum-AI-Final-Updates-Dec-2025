/**
 * ROAS Alerts Widget
 * Alerts computed from the tenant's own campaign results.
 */

import { useState } from 'react'
import {
  Bell,
  AlertTriangle,
  AlertCircle,
  TrendingUp,
  ArrowRight,
  RefreshCw,
  Info,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePredictionAlerts } from '@/api/predictions'
import { WidgetState } from './WidgetState'
import { tx } from '@/i18n/tx'

interface ROASAlertsWidgetProps {
  className?: string
  limit?: number
}

// Analytics Design System severity config
const severityConfig = {
  critical: {
    icon: AlertCircle,
    bg: 'bg-danger/10',
    border: 'border-danger',
    text: 'text-danger',
    label: 'Critical',
    motion: 'motion-critical',
  },
  high: {
    icon: AlertTriangle,
    bg: 'bg-insight/10',
    border: 'border-insight',
    text: 'text-insight',
    label: 'High',
    motion: 'motion-insight',
  },
  medium: {
    icon: AlertTriangle,
    bg: 'bg-warning/10',
    border: 'border-warning',
    text: 'text-warning',
    label: 'Medium',
    motion: 'motion-enter',
  },
  low: {
    icon: Info,
    bg: 'bg-info/10',
    border: 'border-info',
    text: 'text-info',
    label: 'Low',
    motion: 'motion-enter',
  },
  info: {
    icon: TrendingUp,
    bg: 'bg-success/10',
    border: 'border-success',
    text: 'text-success',
    label: 'Opportunity',
    motion: 'motion-enter',
  },
}

export function ROASAlertsWidget({ className, limit = 5 }: ROASAlertsWidgetProps) {
  const [filter, setFilter] = useState<string>('all')
  const query = usePredictionAlerts()
  const alerts = query.data ?? []

  const filteredAlerts = alerts.filter((alert) => {
    if (filter === 'all') return true
    if (filter === 'critical') return alert.severity === 'critical' || alert.severity === 'high'
    if (filter === 'opportunities') return alert.type === 'scaling_opportunity'
    return alert.severity === filter
  }).slice(0, limit)

  const criticalCount = alerts.filter(a => a.severity === 'critical' || a.severity === 'high').length
  const opportunityCount = alerts.filter(a => a.type === 'scaling_opportunity').length

  return (
    <div className={cn('rounded-lg border bg-card overflow-hidden motion-enter shadow-card', className)}>
      {/* Header */}
      <div className="px-6 py-4 border-b">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative">
              <Bell className="w-5 h-5 text-primary" />
              {criticalCount > 0 && (
                <span className="absolute -top-1 -end-1 w-4 h-4 bg-red-500 rounded-full text-[10px] font-bold text-white flex items-center justify-center">
                  {criticalCount}
                </span>
              )}
            </div>
            <div>
              <h3 className="font-semibold text-foreground">{tx('ROAS Alerts')}</h3>
              <p className="text-xs text-muted-foreground">
                {tx('{{count}} active alerts', { count: alerts.length })}
              </p>
            </div>
          </div>
          <button
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            aria-label={tx('Refresh alerts')}
            className="p-2 hover:bg-muted rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshCw className={cn('w-4 h-4', query.isFetching && 'animate-spin')} />
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="flex gap-2 mt-4">
          {[
            { value: 'all', label: 'All' },
            { value: 'critical', label: tx('Critical ({{criticalCount}})', { criticalCount }) },
            { value: 'opportunities', label: tx('Opportunities ({{opportunityCount}})', { opportunityCount }) },
          ].map((tab) => (
            <button
              key={tab.value}
              onClick={() => setFilter(tab.value)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-full transition-colors',
                filter === tab.value
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              )}
            >
              {tx(tab.label)}
            </button>
          ))}
        </div>
      </div>

      {/* Alerts List */}
      <div className="p-4 space-y-3 max-h-80 overflow-y-auto">
        {filteredAlerts.length === 0 ? (
          <WidgetState query={query} emptyMessage={tx('No alerts')} />
        ) : (
          filteredAlerts.map((alert, index) => {
            const config = severityConfig[alert.severity] || severityConfig.medium
            const Icon = config.icon

            return (
              <div
                key={`${alert.campaign_id}-${index}`}
                className={cn(
                  'p-4 rounded-lg border motion-card hover:shadow-card-hover cursor-pointer',
                  config.bg,
                  config.border,
                  config.motion
                )}
                style={{ animationDelay: `${index * 60}ms` }}
              >
                <div className="flex items-start gap-3">
                  <Icon className={cn('w-5 h-5 mt-0.5 flex-shrink-0', config.text)} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={cn('text-xs font-semibold uppercase', config.text)}>
                        {tx(config.label)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {tx(alert.type.replace(/_/g, ' '))}
                      </span>
                    </div>
                    <p className="font-medium text-sm text-foreground truncate">
                      {alert.campaign_name}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {tx(alert.message)}
                    </p>
                    {alert.recommendation && (
                      <div className="flex items-center gap-1 mt-2 text-xs text-primary">
                        <ArrowRight className="rtl-flip w-3 h-3" />
                        <span>{tx(alert.recommendation)}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Footer */}
      {alerts.length > limit && (
        <div className="px-6 py-3 border-t bg-muted/30">
          <button className="text-sm text-primary hover:underline flex items-center gap-1">
            {tx('View all {{count}} alerts', { count: alerts.length })}
            <ArrowRight className="rtl-flip w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  )
}

export default ROASAlertsWidget
