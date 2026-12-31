import { TrendingUp, TrendingDown } from 'lucide-react'
import { cn, formatCurrency, getPlatformColor } from '@/lib/utils'
import { useDashboardData } from '@/contexts/DashboardDataContext'
import { WidgetState } from './WidgetState'
import { tx } from '@/i18n/tx'

interface CampaignsWidgetProps {
  className?: string
}

export function CampaignsWidget({ className }: CampaignsWidgetProps) {
  const { topCampaigns: query } = useDashboardData()

  const topCampaigns = (query.data?.campaigns ?? [])
    .filter((c) => c.roas !== null)
    .map((c) => ({
      id: c.id,
      name: c.name,
      platform: c.platform,
      roas: c.roas as number,
      spend: c.spend,
      // Without a stored score the API guesses the trend from ROAS alone.
      trend: c.scaling_score === null ? null : c.trend,
    }))

  if (topCampaigns.length === 0) {
    return <WidgetState query={query} className={className} />
  }

  return (
    <div className={cn('h-full p-4 overflow-auto', className)}>
      <div className="space-y-3">
        {topCampaigns.map((campaign) => (
          <div
            key={campaign.id}
            className="flex items-center justify-between p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
          >
            <div className="flex items-center gap-3">
              <div
                className="w-6 h-6 flex-shrink-0 rounded-full flex items-center justify-center text-white text-xs font-bold"
                style={{ backgroundColor: getPlatformColor(campaign.platform) }}
              >
                {campaign.platform.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-medium text-sm">{tx(campaign.name)}</p>
                <p className="text-xs text-muted-foreground">{tx('{{spend}} spent', { spend: formatCurrency(campaign.spend) })}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className={cn(
                'font-semibold text-sm',
                campaign.roas >= 4 && 'text-emerald-500 dark:text-emerald-400',
                campaign.roas >= 3 && campaign.roas < 4 && 'text-primary',
                campaign.roas < 3 && 'text-amber-500 dark:text-amber-400'
              )}>
                {campaign.roas.toFixed(1)}x
              </span>
              {campaign.trend === 'up' && <TrendingUp className="w-4 h-4 text-emerald-500 dark:text-emerald-400" aria-label={tx('Trending up')} />}
              {campaign.trend === 'down' && <TrendingDown className="w-4 h-4 text-red-500 dark:text-red-400" aria-label={tx('Trending down')} />}
              {campaign.trend === 'stable' && <div className="w-4 h-0.5 bg-muted-foreground" aria-label={tx('Stable')} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
