import { useState } from 'react'
import { Calculator, TrendingUp } from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'
import { useDashboardData } from '@/contexts/DashboardDataContext'
import { WidgetState } from './WidgetState'
import { ltrSign, tx } from '@/i18n/tx'

interface SimulatorWidgetProps {
  className?: string
}

export function SimulatorWidget({ className }: SimulatorWidgetProps) {
  const [budgetChange, setBudgetChange] = useState(0)
  const { overview } = useDashboardData()
  const metrics = overview.data?.metrics

  // Starts from the tenant's last 30 days. The result is a rough estimate:
  // ROAS is assumed to fall 0.5% for each 1% of extra budget.
  const currentBudget = metrics?.spend.value ?? 0
  const currentROAS = metrics?.roas.value ?? 0
  const hasData = currentBudget > 0 && currentROAS > 0

  const newBudget = currentBudget * (1 + budgetChange / 100)
  const predictedROAS = currentROAS * (1 - budgetChange * 0.005)
  const predictedRevenue = newBudget * predictedROAS

  return (
    <div className={cn('h-full p-4 flex flex-col', className)}>
      <div className="flex items-center gap-2 mb-4">
        <Calculator className="w-5 h-5 text-primary" />
        <span className="font-medium">{tx('Budget Simulator')}</span>
      </div>

      {!hasData ? (
        <WidgetState query={overview} className="flex-1" />
      ) : (
        <div className="flex-1 space-y-4">
          <div>
            <label className="text-sm text-muted-foreground">{tx('Budget Change: {{budgetChange}}{{budgetChange2}}%', { budgetChange: budgetChange > 0 ? ltrSign('+') : ltrSign(''), budgetChange2: budgetChange })}</label>
            <input
              type="range"
              min="-50"
              max="100"
              value={budgetChange}
              onChange={(e) => setBudgetChange(Number(e.target.value))}
              className="w-full mt-2 accent-primary"
            />
            <div className="flex justify-between text-xs text-muted-foreground mt-1">
              <span>-50%</span>
              <span>0%</span>
              <span>+100%</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-xs text-muted-foreground">{tx('New Budget')}</p>
              <p className="text-lg font-bold">{formatCurrency(newBudget)}</p>
            </div>
            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-xs text-muted-foreground">{tx('Estimated ROAS')}</p>
              <p className={cn(
                'text-lg font-bold',
                predictedROAS >= currentROAS ? 'text-green-500' : 'text-amber-500'
              )}>
                {predictedROAS.toFixed(2)}x
              </p>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-primary/10 border border-primary/20">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-primary" />
              <p className="text-xs text-muted-foreground">{tx('Estimated Revenue')}</p>
            </div>
            <p className="text-xl font-bold text-primary mt-1">{formatCurrency(predictedRevenue)}</p>
          </div>
        </div>
      )}
    </div>
  )
}
