/**
 * Live Predictions Widget
 * Portfolio and campaign health computed from the tenant's own campaigns.
 */

import { Brain, RefreshCw, TrendingUp, TrendingDown, Activity, AlertCircle, CheckCircle } from 'lucide-react'
import { useLivePredictions } from '@/api/predictions'
import { cn } from '@/lib/utils'
import { WidgetState } from './WidgetState'

interface LivePredictionsWidgetProps {
  className?: string
}

const getHealthColor = (score: number) => {
  if (score >= 70) return 'text-green-500'
  if (score >= 40) return 'text-amber-500'
  return 'text-red-500'
}

const getHealthBg = (score: number) => {
  if (score >= 70) return 'bg-green-500/10'
  if (score >= 40) return 'bg-amber-500/10'
  return 'bg-red-500/10'
}

const getHealthStatus = (score: number) => {
  if (score >= 70) return 'Healthy'
  if (score >= 40) return 'Needs Attention'
  return 'Critical'
}

export function LivePredictionsWidget({ className }: LivePredictionsWidgetProps) {
  const query = useLivePredictions()
  const portfolio = query.data?.prediction?.portfolio_metrics
  const campaigns = query.data?.prediction?.campaign_analyses ?? []
  const generatedAt = query.data?.generated_at

  return (
    <div className={cn('rounded-xl border bg-card overflow-hidden', className)}>
      {/* Header */}
      <div className="px-6 py-4 border-b bg-card">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Brain className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">Live Predictions</h3>
              <p className="text-xs text-muted-foreground">
                {generatedAt
                  ? `Updated ${new Date(generatedAt).toLocaleTimeString()}`
                  : 'From your campaign results'}
              </p>
            </div>
          </div>
          <button
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            aria-label="Refresh predictions"
            className="p-2 hover:bg-muted rounded-lg transition-colors disabled:opacity-50"
            title="Refresh predictions"
          >
            <RefreshCw className={cn('w-4 h-4', query.isFetching && 'animate-spin')} />
          </button>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {!portfolio ? (
          <WidgetState query={query} emptyMessage="No campaigns to analyze" />
        ) : (
          <>
            {/* Portfolio Health */}
            <div className="grid grid-cols-2 gap-4">
              <div className={cn('p-4 rounded-lg', getHealthBg(portfolio.avg_health_score))}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-muted-foreground">Portfolio Health</span>
                  <Activity className={cn('w-4 h-4', getHealthColor(portfolio.avg_health_score))} />
                </div>
                <div className={cn('text-2xl font-bold', getHealthColor(portfolio.avg_health_score))}>
                  {portfolio.avg_health_score.toFixed(0)}%
                </div>
                <div className={cn('text-xs font-medium mt-1', getHealthColor(portfolio.avg_health_score))}>
                  {getHealthStatus(portfolio.avg_health_score)}
                </div>
              </div>

              <div className="p-4 rounded-lg bg-primary/5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-muted-foreground">Portfolio ROAS</span>
                  {portfolio.portfolio_roas >= 2 ? (
                    <TrendingUp className="w-4 h-4 text-green-500" />
                  ) : (
                    <TrendingDown className="w-4 h-4 text-amber-500" />
                  )}
                </div>
                <div className="text-2xl font-bold text-foreground">
                  {portfolio.portfolio_roas.toFixed(2)}x
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  {portfolio.campaign_count} campaigns
                </div>
              </div>
            </div>

            {/* Campaign Health List */}
            <div>
              <h4 className="text-sm font-medium text-foreground mb-3">Campaign Health</h4>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {campaigns.slice(0, 5).map((campaign) => (
                  <div
                    key={campaign.campaign_id}
                    className="flex items-center justify-between p-3 bg-muted/50 rounded-lg hover:bg-muted transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={cn(
                        'w-2 h-2 rounded-full flex-shrink-0',
                        campaign.health_score >= 70 ? 'bg-green-500' :
                        campaign.health_score >= 40 ? 'bg-amber-500' : 'bg-red-500'
                      )} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">
                          {campaign.campaign_name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {campaign.platform} · ROAS: {campaign.current_metrics.roas.toFixed(2)}x
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn(
                        'text-sm font-medium',
                        getHealthColor(campaign.health_score)
                      )}>
                        {campaign.health_score.toFixed(0)}%
                      </span>
                      {campaign.health_score >= 70 ? (
                        <CheckCircle className="w-4 h-4 text-green-500" />
                      ) : campaign.health_score >= 40 ? (
                        <AlertCircle className="w-4 h-4 text-amber-500" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-500" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default LivePredictionsWidget
