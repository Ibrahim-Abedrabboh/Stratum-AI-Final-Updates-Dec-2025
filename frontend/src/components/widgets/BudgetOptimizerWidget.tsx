/**
 * Budget Optimizer Widget
 * Suggested budget split, computed from the tenant's own campaign results.
 */

import { memo } from 'react'
import { Wallet, RefreshCw, ArrowUpRight, ArrowDownRight, MinusCircle } from 'lucide-react'
import { useBudgetOptimization } from '@/api/predictions'
import { cn } from '@/lib/utils'
import { WidgetState } from './WidgetState'
import { ltrSign, tx } from '@/i18n/tx'

interface BudgetOptimizerWidgetProps {
  className?: string
}

export function BudgetOptimizerWidget({ className }: BudgetOptimizerWidgetProps) {
  const query = useBudgetOptimization()
  const reallocations = (query.data?.budget_reallocation ?? []).map((r) => ({
    ...r,
    action: r.change_percent > 0 ? 'increase' : r.change_percent < 0 ? 'decrease' : 'maintain',
  }))

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value)
  }

  const increaseCount = reallocations.filter(r => r.action === 'increase').length
  const decreaseCount = reallocations.filter(r => r.action === 'decrease').length

  return (
    <div className={cn('rounded-xl border bg-card overflow-hidden', className)}>
      {/* Header */}
      <div className="px-6 py-4 border-b bg-card">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-violet-500/10 rounded-lg">
              <Wallet className="w-5 h-5 text-violet-500" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">{tx('Budget Optimizer')}</h3>
              <p className="text-xs text-muted-foreground">
                {tx('Suggested split of your current spend')}
              </p>
            </div>
          </div>
          <button
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            aria-label={tx('Refresh optimization')}
            className="p-2 hover:bg-muted rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshCw className={cn('w-4 h-4', query.isFetching && 'animate-spin')} />
          </button>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {reallocations.length === 0 ? (
          <WidgetState query={query} emptyMessage={tx('No campaigns to optimize')} />
        ) : (
          <>
            {/* Summary Stats */}
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3 bg-green-500/10 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <ArrowUpRight className="w-4 h-4 text-green-500" />
                  <span className="text-xs text-muted-foreground">{tx('Scale Up')}</span>
                </div>
                <div className="text-xl font-bold text-green-500">{increaseCount}</div>
                <div className="text-xs text-muted-foreground">{tx('campaigns')}</div>
              </div>
              <div className="p-3 bg-amber-500/10 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <ArrowDownRight className="w-4 h-4 text-amber-500" />
                  <span className="text-xs text-muted-foreground">{tx('Reduce')}</span>
                </div>
                <div className="text-xl font-bold text-amber-500">{decreaseCount}</div>
                <div className="text-xs text-muted-foreground">{tx('campaigns')}</div>
              </div>
            </div>

            {/* Reallocation Recommendations */}
            <div>
              <h4 className="text-sm font-medium text-foreground mb-3">
                {tx('Budget Recommendations')}
              </h4>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {reallocations.slice(0, 6).map((item, index) => (
                  <div
                    key={`${item.campaign_id}-${index}`}
                    className={cn(
                      'p-3 rounded-lg transition-colors hover:shadow-md cursor-pointer',
                      item.action === 'increase' ? 'bg-green-500/5 hover:bg-green-500/10' :
                      item.action === 'decrease' ? 'bg-amber-500/5 hover:bg-amber-500/10' :
                      'bg-muted/50 hover:bg-muted'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn(
                          'p-1.5 rounded-lg',
                          item.action === 'increase' ? 'bg-green-500/10' :
                          item.action === 'decrease' ? 'bg-amber-500/10' : 'bg-muted'
                        )}>
                          {item.action === 'increase' ? (
                            <ArrowUpRight className="w-4 h-4 text-green-500" />
                          ) : item.action === 'decrease' ? (
                            <ArrowDownRight className="w-4 h-4 text-amber-500" />
                          ) : (
                            <MinusCircle className="w-4 h-4 text-muted-foreground" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">
                            {item.campaign_name}
                          </p>
                        </div>
                      </div>
                      <div className="text-end flex-shrink-0">
                        <div className={cn(
                          'text-sm font-semibold',
                          item.action === 'increase' ? 'text-green-500' :
                          item.action === 'decrease' ? 'text-amber-500' : 'text-muted-foreground'
                        )}>
                          {item.change_percent > 0 ? ltrSign('+') : ltrSign('')}{item.change_percent.toFixed(0)}%
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatCurrency(item.current_budget)} → {formatCurrency(item.recommended_budget)}
                        </div>
                      </div>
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

export default memo(BudgetOptimizerWidget)
