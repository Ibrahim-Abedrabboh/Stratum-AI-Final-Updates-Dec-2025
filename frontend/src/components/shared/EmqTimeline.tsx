/**
 * EMQ Timeline
 * Displays incident timeline with recovery hours and status changes
 */

import { cn } from '@/lib/utils'
import {
  ExclamationTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline'
import { dateLocale, ltrSign, tx } from '@/i18n/tx'

export interface TimelineEvent {
  id: string
  type: 'incident_opened' | 'incident_closed' | 'degradation' | 'recovery' | 'update'
  title: string
  description?: string
  timestamp: Date
  platform?: string
  severity?: 'critical' | 'high' | 'medium' | 'low'
  recoveryHours?: number
  emqImpact?: number
}

interface EmqTimelineProps {
  events: TimelineEvent[]
  maxEvents?: number
  showRecoveryTime?: boolean
  /** Shown when there are no events. */
  emptyMessage?: string
  className?: string
}

const eventConfig = {
  incident_opened: {
    icon: ExclamationTriangleIcon,
    color: 'text-danger',
    bgColor: 'bg-danger/10',
    lineColor: 'bg-danger',
  },
  incident_closed: {
    icon: CheckCircleIcon,
    color: 'text-success',
    bgColor: 'bg-success/10',
    lineColor: 'bg-success',
  },
  degradation: {
    icon: ExclamationTriangleIcon,
    color: 'text-warning',
    bgColor: 'bg-warning/10',
    lineColor: 'bg-warning',
  },
  recovery: {
    icon: ArrowPathIcon,
    color: 'text-success',
    bgColor: 'bg-success/10',
    lineColor: 'bg-success',
  },
  update: {
    icon: ClockIcon,
    color: 'text-muted-foreground',
    bgColor: 'bg-surface-tertiary',
    lineColor: 'bg-foreground/20',
  },
}

function formatRelativeTime(date: Date): string {
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  const diffDays = Math.floor(diffHours / 24)

  if (diffHours < 1) {
    const diffMins = Math.floor(diffMs / (1000 * 60))
    return tx('{{diffMins}}m ago', { diffMins })
  }
  if (diffHours < 24) return tx('{{diffHours}}h ago', { diffHours })
  if (diffDays < 7) return tx('{{diffDays}}d ago', { diffDays })
  return date.toLocaleDateString(dateLocale('en-US'), { month: 'short', day: 'numeric' })
}

export function EmqTimeline({
  events,
  maxEvents = 10,
  showRecoveryTime = true,
  emptyMessage = 'No events to show',
  className,
}: EmqTimelineProps) {
  const displayEvents = events.slice(0, maxEvents)

  return (
    <div className={cn(
      'rounded-2xl bg-surface-secondary border border-foreground/10 overflow-hidden',
      className
    )}>
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-foreground/10">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-surface-tertiary">
            <ClockIcon className="w-5 h-5 text-muted-foreground" />
          </div>
          <div>
            <h3 className="font-semibold text-foreground">{tx('Incident Timeline')}</h3>
            <p className="text-sm text-muted-foreground">
              {tx('Recent data quality events')}
            </p>
          </div>
        </div>
      </div>

      {/* Timeline */}
      <div className="p-4">
        {events.length === 0 && (
          <p className="py-2 text-center text-sm text-muted-foreground">{tx(emptyMessage)}</p>
        )}
        <div className="relative">
          {displayEvents.map((event, index) => {
            const config = eventConfig[event.type]
            const Icon = config.icon
            const isLast = index === displayEvents.length - 1

            return (
              <div key={event.id} className="relative pb-6 last:pb-0">
                {/* Connector line */}
                {!isLast && (
                  <div
                    className={cn(
                      'absolute start-4 top-8 bottom-0 w-0.5 -translate-x-1/2',
                      config.lineColor
                    )}
                  />
                )}

                <div className="flex gap-4">
                  {/* Icon */}
                  <div className={cn(
                    'relative z-10 flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center',
                    config.bgColor
                  )}>
                    <Icon className={cn('w-4 h-4', config.color)} />
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0 pt-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-medium text-foreground">
                          {tx(event.title)}
                        </h4>
                        {event.description && (
                          <p className="text-sm text-muted-foreground mt-0.5">
                            {tx(event.description)}
                          </p>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {tx(formatRelativeTime(event.timestamp))}
                      </span>
                    </div>

                    {/* Meta info */}
                    <div className="flex items-center gap-3 mt-2">
                      {event.platform && (
                        <span className="text-xs bg-surface-tertiary text-muted-foreground px-2 py-0.5 rounded">
                          {event.platform}
                        </span>
                      )}
                      {event.severity && (
                        <span className={cn(
                          'text-xs px-2 py-0.5 rounded',
                          event.severity === 'critical' && 'bg-danger/10 text-danger',
                          event.severity === 'high' && 'bg-orange-500/10 text-orange-400',
                          event.severity === 'medium' && 'bg-warning/10 text-warning',
                          event.severity === 'low' && 'bg-surface-tertiary text-muted-foreground',
                        )}>
                          {tx(event.severity)}
                        </span>
                      )}
                      {showRecoveryTime && event.recoveryHours !== undefined && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <ArrowPathIcon className="w-3 h-3" />
                          {tx('Recovered in {{recoveryHours}}h', { recoveryHours: event.recoveryHours })}
                        </span>
                      )}
                      {event.emqImpact !== undefined && (
                        <span className={cn(
                          'text-xs',
                          event.emqImpact > 0 ? 'text-success' : 'text-danger'
                        )}>
                          {tx('{{emqImpact}}{{emqImpact2}} EMQ', { emqImpact: event.emqImpact > 0 ? ltrSign('+') : ltrSign(''), emqImpact2: event.emqImpact })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {events.length > maxEvents && (
          <button className="mt-4 text-sm text-stratum-400 hover:text-stratum-300 transition-colors">
            {tx('View all {{count}} events', { count: events.length })}
          </button>
        )}
      </div>
    </div>
  )
}

export default EmqTimeline
