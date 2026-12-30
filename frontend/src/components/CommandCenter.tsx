/**
 * Stratum AI - Command Center Table Component
 *
 * Displays campaigns with scaling scores and recommended actions (scale/watch/fix).
 * Supports filtering by action type and platform.
 */

import React, { useMemo, useState } from 'react'
import {
  TrendingUp,
  TrendingDown,
  Eye,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
  Filter,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
} from 'lucide-react'
import { useCommandCenter, type CommandCenterItem } from '@/api/hooks/useTenantDashboard'
import { ltrSign, tx } from '@/i18n/tx'

interface CommandCenterProps {
  tenantId: number
  className?: string
  /** Called with the row and the day of the scores this table shows. */
  onApply?: (item: CommandCenterItem, scoredAsOf: string | null) => void
  onDismiss?: (item: CommandCenterItem, scoredAsOf: string | null) => void
  /** Tooltip for Apply and Dismiss when no handler is given. */
  actionsDisabledReason?: string
}

type ActionFilter = 'all' | 'scale' | 'watch' | 'fix'
type SortField = 'scaling_score' | 'roas' | 'spend' | 'conversions'
type SortDirection = 'asc' | 'desc'

const ActionBadge: React.FC<{ action: string }> = ({ action }) => {
  const styles = {
    scale: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
    watch: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
    fix: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  }

  const icons = {
    scale: TrendingUp,
    watch: Eye,
    fix: AlertTriangle,
  }

  const Icon = icons[action as keyof typeof icons] || Eye

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
        styles[action as keyof typeof styles] || styles.watch
      }`}
    >
      <Icon className="h-3 w-3" />
      {tx(action.charAt(0).toUpperCase() + action.slice(1))}
    </span>
  )
}

const ScoreBar: React.FC<{ score: number }> = ({ score }) => {
  // Score ranges from -1 to +1
  const percentage = ((score + 1) / 2) * 100
  const isPositive = score >= 0

  return (
    <div className="flex items-center gap-2">
      <div className="w-20 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] ${
            isPositive ? 'bg-emerald-500' : 'bg-red-500'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      <span
        className={`text-sm font-medium ${
          isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
        }`}
      >
        {score >= 0 ? ltrSign('+') : ltrSign('')}
        {score.toFixed(2)}
      </span>
    </div>
  )
}

const SignalIndicator: React.FC<{ value: number; label: string }> = ({ value, label }) => {
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus
  const color =
    value > 0
      ? 'text-emerald-500'
      : value < 0
      ? 'text-red-500'
      : 'text-gray-400'

  return (
    <div className="flex items-center gap-1 text-xs">
      <Icon className={`h-3 w-3 ${color}`} />
      <span className="text-muted-foreground">{tx(label)}</span>
    </div>
  )
}

export const CommandCenter: React.FC<CommandCenterProps> = ({
  tenantId,
  className = '',
  onApply,
  onDismiss,
  actionsDisabledReason,
}) => {
  const [actionFilter, setActionFilter] = useState<ActionFilter>('all')
  const [sortField, setSortField] = useState<SortField>('scaling_score')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [expandedRow, setExpandedRow] = useState<number | null>(null)

  const { data, isLoading, error } = useCommandCenter(
    tenantId,
    actionFilter !== 'all' ? { action: actionFilter } : undefined
  )

  const sortedItems = useMemo(() => {
    if (!data?.items) return []

    return [...data.items].sort((a, b) => {
      const aValue = a[sortField]
      const bValue = b[sortField]
      const multiplier = sortDirection === 'desc' ? -1 : 1
      return (aValue - bValue) * multiplier
    })
  }, [data?.items, sortField, sortDirection])

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('desc')
    }
  }

  const SortHeader: React.FC<{ field: SortField; label: string }> = ({ field, label }) => (
    <th scope="col"
      className="px-4 py-3 text-start text-xs font-medium text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50"
      onClick={() => handleSort(field)}
    >
      <div className="flex items-center gap-1">
        {tx(label)}
        {sortField === field && (
          sortDirection === 'desc' ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronUp className="h-4 w-4" />
          )
        )}
      </div>
    </th>
  )

  if (isLoading) {
    return (
      <div className={`rounded-xl border bg-card shadow-card p-6 ${className}`}>
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded w-1/3" />
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 bg-gray-200 dark:bg-gray-700 rounded" />
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className={`rounded-xl border bg-card shadow-card p-6 ${className}`}>
        <p className="text-red-500">{tx('Failed to load command center data')}</p>
      </div>
    )
  }

  return (
    <div className={`rounded-xl border bg-card shadow-card overflow-hidden ${className}`}>
      {/* Header */}
      <div className="px-6 py-4 border-b border-border">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-foreground">
              {tx('Command Center')}
            </h3>
            <p className="text-sm text-muted-foreground">
              {data?.scored_as_of
                ? tx('Scores from {{scored_as_of}}, compared with the previous 7 days', { scored_as_of: data.scored_as_of })
                : tx('No scores yet. Campaigns are scored nightly once they have a week of data.')}
            </p>
            {(data?.summary?.unscored ?? 0) > 0 && (
              <p className="text-xs text-muted-foreground">
                {tx('{{unscored}} campaign{{s}} not scored yet', { unscored: data?.summary?.unscored, s: data?.summary?.unscored === 1 ? '' : 's' })}
              </p>
            )}
          </div>

          {/* Summary badges */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/20">
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                {tx('{{scale}} Scale', { scale: data?.summary?.scale || 0 })}
              </span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-900/20">
              <Eye className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <span className="text-sm font-medium text-amber-700 dark:text-amber-300">
                {tx('{{watch}} Watch', { watch: data?.summary?.watch || 0 })}
              </span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-900/20">
              <TrendingDown className="h-4 w-4 text-red-600 dark:text-red-400" />
              <span className="text-sm font-medium text-red-700 dark:text-red-300">
                {tx('{{fix}} Fix', { fix: data?.summary?.fix || 0 })}
              </span>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="mt-4 flex items-center gap-2">
          <Filter className="h-4 w-4 text-gray-400" />
          <div className="flex gap-1">
            {(['all', 'scale', 'watch', 'fix'] as ActionFilter[]).map((filter) => (
              <button
                key={filter}
                onClick={() => setActionFilter(filter)}
                className={`px-3 py-1 text-sm rounded-lg transition-colors ${
                  actionFilter === filter
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {tx(filter.charAt(0).toUpperCase() + filter.slice(1))}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="px-4 py-3 text-start text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {tx('Campaign')}
              </th>
              <th scope="col" className="px-4 py-3 text-start text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {tx('Action')}
              </th>
              <SortHeader field="scaling_score" label={tx('Score')} />
              <SortHeader field="roas" label={tx('ROAS')} />
              <SortHeader field="spend" label={tx('Spend')} />
              <SortHeader field="conversions" label={tx('Conv.')} />
              <th scope="col" className="px-4 py-3 text-start text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {tx('Signals')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
            {sortedItems.map((item) => (
              <React.Fragment key={item.campaign_id}>
                <tr
                  className="hover:bg-gray-50 dark:hover:bg-gray-800/50 cursor-pointer transition-colors"
                  onClick={() =>
                    setExpandedRow(expandedRow === item.campaign_id ? null : item.campaign_id)
                  }
                >
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="text-start rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-expanded={expandedRow === item.campaign_id}
                      aria-controls={`command-center-details-${item.campaign_id}`}
                      onClick={(e) => {
                        // The row's own click handler toggles too.
                        e.stopPropagation()
                        setExpandedRow(expandedRow === item.campaign_id ? null : item.campaign_id)
                      }}
                    >
                      <span className="block font-medium text-foreground">
                        {item.campaign_name}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {item.platform} | {item.status}
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <ActionBadge action={tx(item.action)} />
                  </td>
                  <td className="px-4 py-3">
                    <ScoreBar score={item.scaling_score} />
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`font-medium ${
                        item.roas >= 2
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : item.roas < 1
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-foreground'
                      }`}
                    >
                      {item.roas.toFixed(2)}x
                    </span>
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    ${item.spend.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {item.conversions.toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      <SignalIndicator value={item.signals.roas_momentum} label={tx('ROAS')} />
                      <SignalIndicator value={-item.signals.cpa_delta} label={tx('CPA')} />
                      <SignalIndicator value={item.signals.cvr_delta} label={tx('Conv.')} />
                    </div>
                  </td>
                </tr>

                {/* Expanded row with recommendation */}
                {expandedRow === item.campaign_id && (
                  <tr id={`command-center-details-${item.campaign_id}`} className="bg-muted/30">
                    <td colSpan={7} className="px-6 py-4">
                      <div className="flex items-start gap-4">
                        <div className="flex-1">
                          <p className="text-sm font-medium text-foreground">
                            {tx('Recommendations')}
                          </p>
                          {item.recommendations.length > 0 ? (
                            <ul className="mt-1 list-disc ps-5 text-sm text-muted-foreground">
                              {item.recommendations.map((rec) => (
                                <li key={rec}>{tx(rec)}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1 text-sm text-muted-foreground">
                              {tx('No recommendations for this campaign.')}
                            </p>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button
                            className={`px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-lg transition-opacity ${
                              onApply && item.action !== 'watch'
                                ? 'hover:opacity-90 cursor-pointer'
                                : 'opacity-50 cursor-not-allowed'
                            }`}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (onApply) {
                                onApply(item, data?.scored_as_of ?? null)
                              }
                            }}
                            disabled={!onApply || item.action === 'watch'}
                            title={
                              item.action === 'watch'
                                ? tx('Nothing to apply for a watch campaign')
                                : onApply
                                  ? tx('Apply this action')
                                  : (actionsDisabledReason ?? tx('Action handler not configured'))
                            }
                          >
                            {tx('Apply Action')}
                          </button>
                          <button
                            className={`px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-lg transition-colors ${
                              onDismiss ? 'hover:bg-muted cursor-pointer' : 'opacity-50 cursor-not-allowed'
                            }`}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (onDismiss) {
                                onDismiss(item, data?.scored_as_of ?? null)
                              }
                            }}
                            disabled={!onDismiss}
                            title={
                              onDismiss
                                ? tx('Dismiss this recommendation')
                                : (actionsDisabledReason ?? tx('Dismiss handler not configured'))
                            }
                          >
                            {tx('Dismiss')}
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>

        {sortedItems.length === 0 && (
          <div className="px-6 py-12 text-center">
            <p className="text-muted-foreground">{tx('No campaigns found')}</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default CommandCenter
