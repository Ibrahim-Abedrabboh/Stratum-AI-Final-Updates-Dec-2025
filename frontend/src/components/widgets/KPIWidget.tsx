import { TrendingUp, TrendingDown, DollarSign, ShoppingCart, Eye, Target, Percent } from 'lucide-react'
import { cn, formatCurrency, formatCompactNumber, formatPercent } from '@/lib/utils'
import { useDashboardData } from '@/contexts/DashboardDataContext'
import { changePercent } from '@/lib/dashboardMetrics'
import { WidgetState } from './WidgetState'
import { ltrSign, tx } from '@/i18n/tx'

interface KPIWidgetProps {
  type: 'spend' | 'revenue' | 'roas' | 'conversions' | 'ctr' | 'impressions'
  className?: string
}

const config = {
  spend: { label: 'Total Spend', icon: DollarSign, format: (v: number) => formatCurrency(v), color: 'text-info' },
  revenue: { label: 'Revenue', icon: DollarSign, format: (v: number) => formatCurrency(v), color: 'text-success' },
  roas: { label: 'ROAS', icon: Target, format: (v: number) => `${v.toFixed(2)}x`, color: 'text-primary' },
  conversions: { label: 'Conversions', icon: ShoppingCart, format: (v: number) => formatCompactNumber(v), color: 'text-warning' },
  ctr: { label: 'CTR', icon: Percent, format: (v: number) => formatPercent(v), color: 'text-info' },
  impressions: { label: 'Impressions', icon: Eye, format: (v: number) => formatCompactNumber(v), color: 'text-primary' },
}

export function KPIWidget({ type, className }: KPIWidgetProps) {
  const { overview } = useDashboardData()
  const cfg = config[type]
  const Icon = cfg.icon

  const metrics = overview.data?.has_campaigns ? overview.data.metrics : undefined
  // ROAS without spend and CTR without impressions are undefined; the API sends 0.
  const undefinedRatio =
    (type === 'roas' && metrics?.spend.value === 0) ||
    (type === 'ctr' && metrics?.impressions.value === 0)

  if (!metrics || undefinedRatio) {
    return <WidgetState query={overview} className={className} />
  }

  const metric = metrics[type]
  const change = changePercent(metric)
  const trend = change !== null && change < 0 ? 'down' : 'up'

  return (
    <div className={cn('h-full p-4 flex flex-col justify-between', className)}>
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{tx(cfg.label)}</span>
        <Icon className={cn('w-5 h-5', cfg.color)} />
      </div>

      <div className="mt-2">
        <p className="text-2xl font-bold tabular-nums">{cfg.format(metric.value)}</p>
        {change !== null && (
        <div className="flex items-center gap-1 mt-1">
          {trend === 'up' ? (
            <TrendingUp className="w-4 h-4 text-success" />
          ) : (
            <TrendingDown className="w-4 h-4 text-danger" />
          )}
          <span className={cn('text-sm font-medium', trend === 'up' ? 'text-success' : 'text-danger')}>
            {change > 0 ? ltrSign('+') : ltrSign('')}{change.toFixed(1)}%
          </span>
          <span className="text-xs text-muted-foreground">{tx('vs previous 30 days')}</span>
        </div>
        )}
      </div>
    </div>
  )
}
