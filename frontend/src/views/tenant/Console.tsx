/**
 * Media Buyer Console
 *
 * Primary goal: Optimize fast but safely; know exactly what is allowed today
 * Always-visible header with EMQ, Confidence, Autopilot mode & allowed actions
 */

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import {
  ConfidenceBandBadge,
  AutopilotModeBanner,
  ActionCard,
  measuredEmq,
  toActions,
} from '@/components/shared'
import {
  useEmqScore,
  useAutopilotState,
} from '@/api/hooks'
import { useTenantRecommendations } from '@/api/hooks'
import {
  ExclamationTriangleIcon,
  ArrowTrendingUpIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline'
import { tx } from '@/i18n/tx'

type ActionTab = 'all' | 'opportunities' | 'risks' | 'fixes'

export default function Console() {
  const { t } = useTranslation()
  const { tenantId } = useParams<{ tenantId: string }>()
  const tid = parseInt(tenantId || '1', 10)

  const [activeTab, setActiveTab] = useState<ActionTab>('all')

  // Fetch data
  const { data: emqData } = useEmqScore(tid)
  const { data: autopilotData } = useAutopilotState(tid)
  const recommendationsQuery = useTenantRecommendations(tid)

  const emqScore = measuredEmq(emqData)
  const autopilotMode = autopilotData?.mode ?? null
  const allActions = toActions(recommendationsQuery.data?.recommendations)

  const filteredActions = allActions.filter((a) => {
    if (activeTab === 'opportunities') return a.type === 'opportunity' || a.type === 'recommendation'
    if (activeTab === 'risks') return a.type === 'risk'
    if (activeTab === 'fixes') return a.type === 'fix'
    return true
  })

  // Mode restrictions
  const isFrozen = autopilotMode === 'frozen'
  const isCutsOnly = autopilotMode === 'cuts_only'

  const tabs = [
    { id: 'all' as const, label: 'All Actions', count: allActions.length },
    { id: 'opportunities' as const, label: 'Opportunities', icon: ArrowTrendingUpIcon, count: allActions.filter(a => a.type === 'opportunity' || a.type === 'recommendation').length },
    { id: 'risks' as const, label: 'Risks', icon: ExclamationTriangleIcon, count: allActions.filter(a => a.type === 'risk').length },
    { id: 'fixes' as const, label: 'Fixes', icon: WrenchScrewdriverIcon, count: allActions.filter(a => a.type === 'fix').length },
  ]

  return (
    <div className="space-y-6">
      {/* Always Visible Header */}
      <div data-tour="console-header" className="sticky top-0 z-10 bg-surface-primary pb-4">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">{tx('Daily Console')}</h1>
            <p className="text-muted-foreground">{tx('Optimize fast, but safely')}</p>
          </div>
          <div className="flex items-center gap-4">
            {/* EMQ Score */}
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-secondary border border-foreground/10">
              <span className="text-2xl font-bold text-foreground">{emqScore ?? '—'}</span>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">{tx('EMQ')}</span>
                {emqScore !== null && <ConfidenceBandBadge score={emqScore} size="sm" />}
              </div>
            </div>

            {/* Autopilot Mode */}
            <div data-tour="allowed-actions">
              {autopilotMode ? (
                <AutopilotModeBanner mode={autopilotMode} compact />
              ) : (
                <span className="text-sm text-muted-foreground">
                  {t('trustPage.autopilotUnavailable')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Mode Warning Banner */}
        {(isFrozen || isCutsOnly) && (
          <div className={cn(
            'flex items-center gap-3 p-3 rounded-xl',
            isFrozen ? 'bg-danger/10 text-danger' : 'bg-warning/10 text-warning'
          )}>
            <ExclamationTriangleIcon className="w-5 h-5" />
            <div>
              <span className="font-medium">
                {isFrozen ? tx('Autopilot Frozen') : tx('Cuts Only Mode')}
              </span>
              <span className="text-sm opacity-80 ms-2">
                {isFrozen
                  ? tx('All automation paused. Focus on fixing data issues.')
                  : tx('Only pause and reduction actions are allowed.')}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-foreground/10 pb-4">
        {tabs.map((tab) => {
          const Icon = tab.icon
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex items-center gap-2 px-4 py-2 rounded-lg transition-colors',
                activeTab === tab.id
                  ? 'bg-stratum-500/10 text-stratum-400'
                  : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5'
              )}
            >
              {Icon && <Icon className="w-4 h-4" />}
              {tx(tab.label)}
              <span className={cn(
                'text-xs px-2 py-0.5 rounded-full',
                activeTab === tab.id ? 'bg-stratum-500/20' : 'bg-surface-tertiary'
              )}>
                {tab.count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Actions Grid */}
      <div data-tour="action-cards" className="grid gap-4">
        {filteredActions.length > 0 ? (
          filteredActions.map((action) => (
            <div key={action.id} data-tour={action.type === 'fix' ? 'fix-first' : undefined}>
              {/* Recommendations have no action ID, so there is nothing to apply here. */}
              <ActionCard action={action} showControls={false} />
            </div>
          ))
        ) : (
          <div className="text-center py-16">
            <p className="text-muted-foreground">
              {recommendationsQuery.isLoading
                ? t('dataState.loading')
                : recommendationsQuery.isError
                  ? t('trustPage.actionsError')
                  : t('dataState.noRecommendations')}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
