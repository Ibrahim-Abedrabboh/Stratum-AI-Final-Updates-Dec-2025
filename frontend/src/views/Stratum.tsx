import { useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts'
import {
  Brain,
  Sparkles,
  Target,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Lightbulb,
  ArrowRight,
  RefreshCw,
  Settings,
  Loader2,
  X,
  BarChart3,
  Clock,
  Zap,
} from 'lucide-react'
import { cn, formatCurrency, formatCompactNumber } from '@/lib/utils'
import { SimulateSlider } from '@/components/widgets/SimulateSlider'
import { useInsights, useRecommendations, useAnomalies } from '@/api/hooks'
import { useDashboardOverview } from '@/api/dashboard'
import { useMetricForecast } from '@/api/pacing'
import { usePriceMetrics } from '@/hooks/usePriceMetrics'
import { useTenantStore } from '@/stores/tenantStore'
import { dateLocale, ltrSign, tx } from '@/i18n/tx'

// (Mock data removed — insights come from useInsights() API hook)

interface InsightMetrics {
  conversionRate?: { current?: number; change?: number }
  avgOrderValue?: { current?: number; change?: number }
  cpa?: { current?: number; change?: number }
  audienceSize?: number
  potentialReach?: number
  ctr?: { current?: number; change?: number }
  frequency?: { current?: number; optimal?: number }
  impressions?: { current?: number; threshold?: number }
  estimatedLoss?: number
  cpcPeak?: { current?: number; offPeak?: number; savings?: number }
  optimalHours?: string | number
  monthlySavings?: number
}

// Type for insight
interface Insight {
  id: number
  type: string
  priority: string
  title: string
  description: string
  impact: string
  campaign: string
  fullDescription?: string
  metrics?: InsightMetrics
  recommendations?: string[]
  historicalData?: Array<{ date: string; performance: number }>
  confidence?: number
  detectedAt?: string
}

// (Mock prediction & attribution data removed — data comes from API hooks)

// Type for anomaly
interface Anomaly {
  id: number
  date: string
  metric: string
  value: number
  expected: number
  deviation: string
  type: string
  fullDescription?: string
  campaign?: string
  adGroup?: string
  platform?: string
  severity?: string
  historicalData?: Array<{ date: string; value: number }>
  possibleCauses?: string[]
  suggestedActions?: string[]
  relatedMetrics?: Record<string, { value: number; change: number }>
  detectedAt?: string
  confidence?: number
}

// Insight Detail Modal Component
function InsightDetailModal({
  insight,
  onClose
}: {
  insight: Insight | null
  onClose: () => void
}) {
  if (!insight) return null

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'opportunity': return 'text-[#27C39D] bg-[#27C39D]/10'
      case 'warning': return 'text-[#F5A623] bg-[#F5A623]/10'
      case 'suggestion': return 'text-[#5B8DEF] bg-[#5B8DEF]/10'
      default: return 'text-primary bg-primary/10'
    }
  }

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'opportunity': return <Lightbulb className="w-5 h-5" />
      case 'warning': return <AlertTriangle className="w-5 h-5" />
      case 'suggestion': return <Sparkles className="w-5 h-5" />
      default: return <Brain className="w-5 h-5" />
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Slide-over Panel */}
      <div className="relative w-full max-w-xl h-full bg-background shadow-2xl overflow-y-auto animate-in slide-in-from-right duration-300">
        {/* Header */}
        <div className="sticky top-0 bg-background border-b px-6 py-4 flex items-start justify-between">
          <div className="flex items-start gap-3">
            <div className={cn('p-2 rounded-lg', getTypeColor(insight.type))}>
              {getTypeIcon(insight.type)}
            </div>
            <div>
              <h2 className="font-semibold text-lg">{tx(insight.title)}</h2>
              <div className="flex items-center gap-2 mt-1">
                <span className={cn(
                  'px-2 py-0.5 rounded-full text-xs font-medium',
                  insight.priority === 'high' ? 'bg-[#E85D5D]/10 text-[#E85D5D]' :
                  insight.priority === 'medium' ? 'bg-[#F5A623]/10 text-[#F5A623]' :
                  'bg-[#5B8DEF]/10 text-[#5B8DEF]'
                )}>
                  {tx('{{priority}} Priority', { priority: insight.priority.charAt(0).toUpperCase() + insight.priority.slice(1) })}
                </span>
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {insight.detectedAt || tx('Recently')}
                </span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={tx('Close')}
            className="p-2 rounded-lg hover:bg-muted transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          {/* Campaign Badge */}
          <div className="flex items-center gap-2 p-3 rounded-lg bg-muted/50">
            <Target className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm">{tx('Campaign:')} <span className="font-medium">{insight.campaign}</span></span>
          </div>

          {/* Full Description */}
          <div>
            <h3 className="font-medium mb-2 flex items-center gap-2">
              <Brain className="w-4 h-4 text-primary" />
              {tx('AI Analysis')}
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {insight.fullDescription || tx(insight.description)}
            </p>
          </div>

          {/* Impact */}
          <div className="p-4 rounded-lg border bg-card">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{tx('Estimated Impact')}</span>
              <span className={cn(
                'text-lg font-bold',
                insight.impact.startsWith('+') ? 'text-[#27C39D]' : 'text-[#E85D5D]'
              )}>
                {tx(insight.impact)}
              </span>
            </div>
            {insight.confidence && (
              <div className="mt-3 pt-3 border-t">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{tx('AI Confidence')}</span>
                  <span className="font-medium">{insight.confidence}%</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-[width]"
                    style={{ width: `${insight.confidence}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Key Metrics */}
          {insight.metrics && (
            <div>
              <h3 className="font-medium mb-3 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-primary" />
                {tx('Key Metrics')}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {insight.type === 'opportunity' && insight.metrics.conversionRate && (
                  <>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Conversion Rate')}</p>
                      <p className="text-lg font-semibold">{insight.metrics.conversionRate.current}%</p>
                      <p className="text-xs text-[#27C39D]">{tx('+{{change}}% vs avg', { change: insight.metrics.conversionRate.change })}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Avg Order Value')}</p>
                      <p className="text-lg font-semibold">${insight.metrics.avgOrderValue?.current ?? 0}</p>
                      <p className="text-xs text-[#27C39D]">{tx('+{{change}}% vs avg', { change: insight.metrics.avgOrderValue?.change ?? 0 })}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Cost Per Acquisition')}</p>
                      <p className="text-lg font-semibold">${insight.metrics.cpa?.current ?? 0}</p>
                      <p className="text-xs text-[#27C39D]">{tx('{{change}}% vs avg', { change: insight.metrics.cpa?.change ?? 0 })}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Audience Size')}</p>
                      <p className="text-lg font-semibold">{formatCompactNumber(insight.metrics.audienceSize ?? 0)}</p>
                      <p className="text-xs text-muted-foreground">{tx('{{potentialReach}} potential', { potentialReach: formatCompactNumber(insight.metrics.potentialReach ?? 0) })}</p>
                    </div>
                  </>
                )}
                {insight.type === 'warning' && insight.metrics.ctr && (
                  <>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Current CTR')}</p>
                      <p className="text-lg font-semibold">{insight.metrics.ctr.current}%</p>
                      <p className="text-xs text-[#E85D5D]">{tx('{{change}}% decline', { change: insight.metrics.ctr.change })}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Frequency')}</p>
                      <p className="text-lg font-semibold">{insight.metrics.frequency?.current ?? 0}x</p>
                      <p className="text-xs text-[#F5A623]">{tx('Optimal: {{optimal}}x', { optimal: insight.metrics.frequency?.optimal ?? 0 })}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Total Impressions')}</p>
                      <p className="text-lg font-semibold">{formatCompactNumber(insight.metrics.impressions?.current ?? 0)}</p>
                      <p className="text-xs text-muted-foreground">{tx('Threshold: {{threshold}}', { threshold: formatCompactNumber(insight.metrics.impressions?.threshold ?? 0) })}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Est. Weekly Loss')}</p>
                      <p className="text-lg font-semibold text-[#E85D5D]">-${formatCompactNumber(insight.metrics.estimatedLoss ?? 0)}</p>
                      <p className="text-xs text-muted-foreground">{tx('If unchanged')}</p>
                    </div>
                  </>
                )}
                {insight.type === 'suggestion' && insight.metrics.cpcPeak && (
                  <>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Peak CPC')}</p>
                      <p className="text-lg font-semibold">${insight.metrics.cpcPeak.current}</p>
                      <p className="text-xs text-muted-foreground">{tx('During busy hours')}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Off-Peak CPC')}</p>
                      <p className="text-lg font-semibold">${insight.metrics.cpcPeak.offPeak}</p>
                      <p className="text-xs text-[#27C39D]">{tx('{{savings}}% savings', { savings: insight.metrics.cpcPeak.savings })}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Optimal Hours')}</p>
                      <p className="text-lg font-semibold">{insight.metrics.optimalHours}</p>
                      <p className="text-xs text-muted-foreground">{tx('Local time')}</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-card">
                      <p className="text-xs text-muted-foreground">{tx('Monthly Savings')}</p>
                      <p className="text-lg font-semibold text-[#27C39D]">+${insight.metrics.monthlySavings}</p>
                      <p className="text-xs text-muted-foreground">{tx('Estimated')}</p>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Performance Trend */}
          {insight.historicalData && (
            <div>
              <h3 className="font-medium mb-3 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-primary" />
                {tx('Performance Trend')}
              </h3>
              <div className="h-[120px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={insight.historicalData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '0.5rem',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="performance"
                      stroke={insight.type === 'warning' ? '#ef4444' : '#10b981'}
                      strokeWidth={2}
                      dot={{ fill: insight.type === 'warning' ? '#ef4444' : '#10b981', strokeWidth: 0, r: 4 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Recommendations */}
          {insight.recommendations && (
            <div>
              <h3 className="font-medium mb-3 flex items-center gap-2">
                <Zap className="w-4 h-4 text-primary" />
                {tx('Recommended Actions')}
              </h3>
              <ul className="space-y-2">
                {insight.recommendations.map((rec, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-[#27C39D] mt-0.5 flex-shrink-0" />
                    <span>{tx(rec)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="sticky bottom-0 bg-background border-t px-6 py-4 flex items-center gap-3">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-lg border hover:bg-muted transition-colors"
          >
            {tx('Dismiss')}
          </button>
        </div>
      </div>
    </div>
  )
}

// Anomaly Detail Modal Component
function AnomalyDetailModal({
  anomaly,
  onClose,
  onReviewed
}: {
  anomaly: Anomaly | null
  onClose: () => void
  onReviewed: (anomaly: Anomaly) => void
}) {
  if (!anomaly) return null

  const isPositive = anomaly.type === 'positive'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Slide-over Panel */}
      <div className="relative w-full max-w-xl h-full bg-background shadow-2xl overflow-y-auto animate-in slide-in-from-right duration-300">
        {/* Header */}
        <div className={cn(
          'sticky top-0 border-b px-6 py-4 flex items-start justify-between',
          isPositive ? 'bg-[#27C39D]/5' : 'bg-[#E85D5D]/5'
        )}>
          <div className="flex items-start gap-3">
            <div className={cn(
              'p-2 rounded-lg',
              isPositive ? 'bg-[#27C39D]/10 text-[#27C39D]' : 'bg-[#E85D5D]/10 text-[#E85D5D]'
            )}>
              {isPositive ? (
                <TrendingUp className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="font-semibold text-lg">
                {tx('{{metric}} Anomaly Detected', { metric: tx(anomaly.metric) })}
              </h2>
              <div className="flex items-center gap-2 mt-1">
                <span className={cn(
                  'px-2 py-0.5 rounded-full text-xs font-medium',
                  isPositive ? 'bg-[#27C39D]/10 text-[#27C39D]' : 'bg-[#E85D5D]/10 text-[#E85D5D]'
                )}>
                  {tx('{{isPositive}} Anomaly', { isPositive: isPositive ? tx('Positive') : tx('Negative') })}
                </span>
                <span className={cn(
                  'px-2 py-0.5 rounded-full text-xs font-medium',
                  anomaly.severity === 'critical' ? 'bg-[#E85D5D]/10 text-[#E85D5D]' :
                  anomaly.severity === 'high' ? 'bg-[#F5A623]/10 text-[#F5A623]' :
                  'bg-[#5B8DEF]/10 text-[#5B8DEF]'
                )}>
                  {tx('{{severity}}{{severity2}} Severity', { severity: anomaly.severity?.charAt(0).toUpperCase(), severity2: anomaly.severity?.slice(1) })}
                </span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={tx('Close')}
            className="p-2 rounded-lg hover:bg-muted transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          {/* Detection Info */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-xs text-muted-foreground">{tx('Detected')}</p>
              <p className="font-medium flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {anomaly.detectedAt || anomaly.date}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-xs text-muted-foreground">{tx('Platform')}</p>
              <p className="font-medium">{anomaly.platform || tx('Multi-channel')}</p>
            </div>
            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-xs text-muted-foreground">{tx('Campaign')}</p>
              <p className="font-medium">{anomaly.campaign || tx('All Campaigns')}</p>
            </div>
            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-xs text-muted-foreground">{tx('Ad Group')}</p>
              <p className="font-medium">{anomaly.adGroup || tx('All Ad Groups')}</p>
            </div>
          </div>

          {/* Metric Comparison */}
          <div className={cn(
            'p-4 rounded-lg border',
            isPositive ? 'border-green-500/30 bg-[#27C39D]/5' : 'border-red-500/30 bg-[#E85D5D]/5'
          )}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium">{tx('{{metric}} Value', { metric: tx(anomaly.metric) })}</span>
              <span className={cn(
                'text-2xl font-bold',
                isPositive ? 'text-[#27C39D]' : 'text-[#E85D5D]'
              )}>
                {anomaly.deviation}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground">{tx('Actual')}</p>
                <p className="text-lg font-semibold">{anomaly.value}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{tx('Expected')}</p>
                <p className="text-lg font-semibold text-muted-foreground">{anomaly.expected}</p>
              </div>
            </div>
            {anomaly.confidence && (
              <div className="mt-3 pt-3 border-t border-current/10">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{tx('Detection Confidence')}</span>
                  <span className="font-medium">{anomaly.confidence}%</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-background overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width]',
                      isPositive ? 'bg-[#27C39D]' : 'bg-[#E85D5D]'
                    )}
                    style={{ width: `${anomaly.confidence}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Full Description */}
          <div>
            <h3 className="font-medium mb-2 flex items-center gap-2">
              <Brain className="w-4 h-4 text-primary" />
              {tx('AI Analysis')}
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {anomaly.fullDescription || tx('{{metric}} showed a {{deviation}} deviation from expected values.', { metric: tx(anomaly.metric), deviation: anomaly.deviation })}
            </p>
          </div>

          {/* Historical Trend */}
          {anomaly.historicalData && (
            <div>
              <h3 className="font-medium mb-3 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-primary" />
                {tx('7-Day Trend')}
              </h3>
              <div className="h-[140px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={anomaly.historicalData}>
                    <defs>
                      <linearGradient id={`gradient-${anomaly.id}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={isPositive ? '#10b981' : '#ef4444'} stopOpacity={0.3} />
                        <stop offset="95%" stopColor={isPositive ? '#10b981' : '#ef4444'} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '0.5rem',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={isPositive ? '#10b981' : '#ef4444'}
                      strokeWidth={2}
                      fill={`url(#gradient-${anomaly.id})`}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Related Metrics */}
          {anomaly.relatedMetrics && (
            <div>
              <h3 className="font-medium mb-3 flex items-center gap-2">
                <Target className="w-4 h-4 text-primary" />
                {tx('Related Metrics')}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {Object.entries(anomaly.relatedMetrics).map(([key, data]) => (
                  <div key={key} className="p-3 rounded-lg border bg-card">
                    <p className="text-xs text-muted-foreground capitalize">{key}</p>
                    <p className="text-lg font-semibold">
                      {key === 'spend' || key === 'revenue' ? '$' : ''}{formatCompactNumber(data.value)}
                    </p>
                    <p className={cn(
                      'text-xs',
                      data.change > 0 ? 'text-[#27C39D]' : 'text-[#E85D5D]'
                    )}>
                      {data.change > 0 ? ltrSign('+') : ltrSign('')}{data.change}%
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Possible Causes */}
          {anomaly.possibleCauses && (
            <div>
              <h3 className="font-medium mb-3 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#F5A623]" />
                {tx('Possible Causes')}
              </h3>
              <ul className="space-y-2">
                {anomaly.possibleCauses.map((cause, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-sm">
                    <span className="w-5 h-5 rounded-full bg-muted flex items-center justify-center text-xs flex-shrink-0">
                      {idx + 1}
                    </span>
                    <span>{tx(cause)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Suggested Actions */}
          {anomaly.suggestedActions && (
            <div>
              <h3 className="font-medium mb-3 flex items-center gap-2">
                <Zap className="w-4 h-4 text-primary" />
                {tx('Suggested Actions')}
              </h3>
              <ul className="space-y-2">
                {anomaly.suggestedActions.map((action, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-sm">
                    <CheckCircle2 className={cn(
                      'w-4 h-4 mt-0.5 flex-shrink-0',
                      isPositive ? 'text-[#27C39D]' : 'text-[#F5A623]'
                    )} />
                    <span>{tx(action)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="sticky bottom-0 bg-background border-t px-6 py-4 flex items-center gap-3">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-lg border hover:bg-muted transition-colors"
          >
            {tx('Dismiss')}
          </button>
          <button
            onClick={() => onReviewed(anomaly)}
            className="flex-1 px-4 py-2.5 rounded-lg border hover:bg-muted transition-colors flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            {tx('Mark Reviewed')}
          </button>
          <Link
            to="/dashboard/rules"
            className="flex-1 px-4 py-2.5 rounded-lg font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
          >
            <Zap className="w-4 h-4" />
            {tx('Go to Rules')}
          </Link>
        </div>
      </div>
    </div>
  )
}

export function Stratum() {
  const { t } = useTranslation()
  const { showPriceMetrics } = usePriceMetrics()
  const [selectedTimeframe, setSelectedTimeframe] = useState('7d')
  const [selectedInsight, setSelectedInsight] = useState<Insight | null>(null)
  const [selectedAnomaly, setSelectedAnomaly] = useState<Anomaly | null>(null)
  const [reviewedAnomalies, setReviewedAnomalies] = useState<number[]>([])

  // Get tenant ID from tenant store
  const tenantId = useTenantStore((state) => state.tenantId)

  // Fetch data from API
  const effectiveTenantId = tenantId ?? 0
  const { data: insightsData, isLoading: insightsLoading, refetch: refetchInsights } = useInsights(effectiveTenantId)
  const { data: _recommendationsData } = useRecommendations(effectiveTenantId)
  const { data: anomaliesData, isLoading: anomaliesLoading } = useAnomalies(effectiveTenantId)
  const { data: revenueForecast } = useMetricForecast({ metricType: 'revenue', horizon: 30 })
  const { data: last30Days } = useDashboardOverview('30d')
  const forecastPoints = revenueForecast?.predictions ?? []
  const baseline = last30Days?.has_campaigns ? last30Days.metrics : undefined

  // Transform API insights or fall back to mock
  const insights: Insight[] = useMemo(() => {
    if (insightsData?.actions && insightsData.actions.length > 0) {
      return (insightsData.actions as unknown[]).slice(0, 3).map((item, idx) => {
        const i = item as Record<string, unknown>
        return {
          id: (i.id as number) || idx + 1,
          type: (i.type as string) || (i.insight_type as string) || 'suggestion',
          priority: (i.priority as string) || 'medium',
          title: (i.title as string) || '',
          description: (i.description as string) || '',
          impact: (i.impact as string) || (i.expected_impact as string) || '+$0 estimated',
          campaign: (i.campaign as string) || (i.campaign_name as string) || 'All campaigns',
        }
      })
    }
    return []
  }, [insightsData])

  // Transform API anomalies or fall back to mock
  const anomalies: Anomaly[] = useMemo(() => {
    if (anomaliesData?.anomalies && anomaliesData.anomalies.length > 0) {
      return (anomaliesData.anomalies as unknown[]).slice(0, 3).map((item, idx) => {
        const a = item as Record<string, unknown>
        const deviation = a.deviation as number | undefined
        return {
          id: idx + 1,
          date: new Date((a.detected_at as string) || (a.date as string)).toLocaleDateString(dateLocale('en-US'), { month: 'short', day: 'numeric' }),
          metric: (a.metric as string) || (a.metric_name as string) || 'Unknown',
          value: (a.actual_value as number) || (a.value as number) || 0,
          expected: (a.expected_value as number) || (a.expected as number) || 0,
          deviation: deviation ? `${deviation > 0 ? ltrSign('+') : ltrSign('')}${(deviation * 100).toFixed(0)}%` : '0%',
          type: a.is_positive || a.type === 'positive' ? 'positive' : 'negative',
        }
      })
    }
    return []
  }, [anomaliesData])

  // Handle refresh
  const handleRefresh = () => {
    refetchInsights()
  }

  // Handle insight card click
  const handleInsightClick = (insight: Insight) => {
    setSelectedInsight(insight)
  }

  // Handle anomaly card click
  const handleAnomalyClick = (anomaly: Anomaly) => {
    setSelectedAnomaly(anomaly)
  }

  const handleAnomalyReviewed = (anomaly: Anomaly) => {
    setReviewedAnomalies(prev => [...prev, anomaly.id])
    setSelectedAnomaly(null)
  }

  const getInsightIcon = (type: string) => {
    switch (type) {
      case 'opportunity':
        return <Lightbulb className="w-5 h-5 text-[#27C39D]" />
      case 'warning':
        return <AlertTriangle className="w-5 h-5 text-[#F5A623]" />
      case 'suggestion':
        return <Sparkles className="w-5 h-5 text-primary" />
      default:
        return <Brain className="w-5 h-5" />
    }
  }

  const getPriorityBadge = (priority: string) => {
    const styles = {
      high: 'bg-[#E85D5D]/10 text-[#E85D5D]',
      medium: 'bg-[#F5A623]/10 text-[#F5A623]',
      low: 'bg-[#5B8DEF]/10 text-[#5B8DEF]',
    }
    return (
      <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', styles[priority as keyof typeof styles])}>
        {tx(priority.charAt(0).toUpperCase() + priority.slice(1))}
      </span>
    )
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Brain className="w-7 h-7 text-primary" />
            {t('stratum.title')}
          </h1>
          <p className="text-muted-foreground">{t('stratum.subtitle')}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex rounded-lg border overflow-hidden">
            {['24h', '7d', '30d', '90d'].map((tf) => (
              <button
                key={tf}
                onClick={() => setSelectedTimeframe(tf)}
                className={cn(
                  'px-4 py-2 text-sm transition-colors',
                  selectedTimeframe === tf
                    ? 'bg-primary text-primary-foreground'
                    : 'hover:bg-muted'
                )}
              >
                {tx(tf)}
              </button>
            ))}
          </div>
          <button
            onClick={handleRefresh}
            disabled={insightsLoading}
            className="p-2 rounded-lg border hover:bg-muted transition-colors disabled:opacity-50"
            aria-label={tx('Refresh insights')}
          >
            {insightsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          </button>
          <button className="p-2 rounded-lg border hover:bg-muted transition-colors" aria-label={tx('Settings')}>
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* AI Insights */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" />
            {t('stratum.aiInsights')}
          </h3>
          <button className="text-sm text-primary hover:underline">
            {t('common.viewAll')}
          </button>
        </div>

        {insightsLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <span className="ms-2 text-sm text-muted-foreground">{tx('Loading insights...')}</span>
          </div>
        ) : insights.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {insights.map((insight) => {
              return (
                <div
                  key={insight.id}
                  onClick={() => handleInsightClick(insight as Insight)}
                  className="p-4 rounded-lg border bg-background transition-colors cursor-pointer hover:shadow-md hover:border-primary/50"
                >
                  <div className="flex items-start justify-between mb-2">
                    {getInsightIcon(insight.type)}
                    {getPriorityBadge(insight.priority)}
                  </div>
                  <h4 className="font-medium text-sm mb-1">{tx(insight.title)}</h4>
                  <p className="text-xs text-muted-foreground mb-3 line-clamp-2">
                    {tx(insight.description)}
                  </p>
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'text-xs font-medium',
                        insight.impact.startsWith('+') ? 'text-[#27C39D]' : 'text-[#E85D5D]'
                      )}
                    >
                      {tx(insight.impact)}
                    </span>
                    <ArrowRight className="rtl-flip w-4 h-4 text-muted-foreground" />
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Sparkles className="w-10 h-10 text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground">{tx('No insights available yet.')}</p>
          </div>
        )}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Revenue Forecast — hidden when price metrics are off */}
        {!showPriceMetrics && <div className="lg:col-span-2" />}
        {showPriceMetrics && <div className="lg:col-span-2 rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold">{t('stratum.revenueForecast')}</h3>
              <p className="text-xs text-muted-foreground">
                {t('stratum.forecastDescription')}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-1">
                <div className="w-2 h-2 rounded-full bg-primary" />
                <span className="text-muted-foreground">{tx('Actual')}</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2 rounded-full bg-[#27C39D]" />
                <span className="text-muted-foreground">{tx('Predicted')}</span>
              </div>
            </div>
          </div>

          <div className="h-[300px]">
            {forecastPoints.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={forecastPoints}>

                  <defs>
                    <linearGradient id="colorPredicted" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value) => `$${formatCompactNumber(value)}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '0.5rem',
                    }}
                    formatter={((value: number) => { return [formatCurrency(value), ''] }) as any}
                  />
                  {/* Confidence interval */}
                  <Area
                    type="monotone"
                    dataKey="upperBound"
                    stroke="transparent"
                    fill="#10b981"
                    fillOpacity={0.1}
                  />
                  <Area
                    type="monotone"
                    dataKey="lowerBound"
                    stroke="transparent"
                    fill="#fff"
                    fillOpacity={1}
                  />
                  {/* Predicted line */}
                  <Line
                    type="monotone"
                    dataKey="predicted"
                    stroke="#10b981"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                  />
                  {/* Actual line */}
                  <Line
                    type="monotone"
                    dataKey="actual"
                    stroke="#0ea5e9"
                    strokeWidth={2}
                    dot={{ fill: '#0ea5e9', strokeWidth: 0, r: 3 }}
                    connectNulls={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-6">
                <TrendingUp className="w-10 h-10 text-muted-foreground/40 mb-3" />
                <p className="text-sm text-muted-foreground max-w-xs">
                  {tx('No forecast data available yet. Connect your ad platforms to see AI-powered revenue predictions.')}
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 pt-4 border-t">
            <div>
              <p className="text-xs text-muted-foreground">{t('stratum.forecastedRevenue')}</p>
              <p className="text-lg font-semibold">
                {forecastPoints.length > 0
                  ? formatCurrency(forecastPoints.reduce((sum, p) => sum + p.predicted, 0))
                  : '—'}
              </p>
              <p className="text-xs text-muted-foreground">{tx('Next {{count}} days', { count: forecastPoints.length || 30 })}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('stratum.modelAccuracy')}</p>
              <p className="text-lg font-semibold">
                {revenueForecast?.accuracy != null
                  ? `${revenueForecast.accuracy.toFixed(1)}%`
                  : '—'}
              </p>
            </div>
          </div>
        </div>}

        {/* What-If Simulator */}
        <SimulateSlider
          campaign={
            baseline && {
              name: tx('All campaigns, last 30 days'),
              currentSpend: baseline.spend.value,
              currentRevenue: baseline.revenue.value,
              currentROAS: baseline.roas.value,
              currentImpressions: baseline.impressions.value,
              currentClicks: baseline.clicks.value,
              currentConversions: baseline.conversions.value,
            }
          }
        />
      </div>

      {/* Second Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Attribution Model */}
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold mb-4">{t('stratum.attributionModel')}</h3>
          {([] as Array<{ name: string; value: number; color: string }>).length > 0 ? (
            <div className="flex items-center gap-6">
              <div className="w-48 h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[]}
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={2}
                      dataKey="value"
                    >
                      {([] as Array<{ name: string; value: number; color: string }>).map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '0.5rem',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 space-y-3">
                {([] as Array<{ name: string; value: number; color: string }>).map((item) => (
                  <div key={item.name} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-sm">{tx(item.name)}</span>
                    </div>
                    <span className="font-medium">{item.value}%</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-48 flex flex-col items-center justify-center text-center p-6">
              <Target className="w-10 h-10 text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground max-w-xs">
                {tx('No attribution data available yet. Attribution insights will appear once campaign data is collected.')}
              </p>
            </div>
          )}
        </div>

        {/* Anomaly Detection */}
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold">{t('stratum.anomalyDetection')}</h3>
            <span className="text-xs text-muted-foreground">{tx('Last 7 days')}</span>
          </div>

          {anomaliesLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
              <span className="ms-2 text-sm text-muted-foreground">{tx('Loading anomalies...')}</span>
            </div>
          ) : anomalies.length > 0 ? (
            <div className="space-y-3">
              {anomalies.map((anomaly, i) => {
                const isReviewed = reviewedAnomalies.includes(anomaly.id)
                return (
                  <div
                    key={anomaly.id || i}
                    onClick={() => !isReviewed && handleAnomalyClick(anomaly as Anomaly)}
                    className={cn(
                      'p-3 rounded-lg border transition-colors',
                      anomaly.type === 'positive'
                        ? 'bg-[#27C39D]/10 border-green-500'
                        : 'bg-[#E85D5D]/10 border-red-500',
                      isReviewed
                        ? 'opacity-60 cursor-default'
                        : 'cursor-pointer hover:shadow-md'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {isReviewed ? (
                          <CheckCircle2 className="w-4 h-4 text-muted-foreground" />
                        ) : anomaly.type === 'positive' ? (
                          <CheckCircle2 className="w-4 h-4 text-[#27C39D]" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-[#E85D5D]" />
                        )}
                        <span className="font-medium text-sm">{tx(anomaly.metric)}</span>
                        {isReviewed && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground">
                            {tx('Reviewed')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{anomaly.date}</span>
                        {!isReviewed && <ArrowRight className="rtl-flip w-3 h-3 text-muted-foreground" />}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-sm">
                      <div>
                        <span className="text-muted-foreground">{tx('Actual:')} </span>
                        <span className="font-medium">{anomaly.value}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">{tx('Expected:')} </span>
                        <span className="font-medium">{anomaly.expected}</span>
                      </div>
                      <span
                        className={cn(
                          'font-semibold',
                          anomaly.type === 'positive' ? 'text-[#27C39D]' : 'text-[#E85D5D]'
                        )}
                      >
                      {anomaly.deviation}
                    </span>
                  </div>
                </div>
                )
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <AlertTriangle className="w-10 h-10 text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground">{tx('No anomalies detected recently.')}</p>
            </div>
          )}
        </div>
      </div>

      {/* Insight Detail Modal */}
      {selectedInsight && (
        <InsightDetailModal
          insight={selectedInsight}
          onClose={() => setSelectedInsight(null)}
        />
      )}

      {/* Anomaly Detail Modal */}
      {selectedAnomaly && (
        <AnomalyDetailModal
          anomaly={selectedAnomaly}
          onClose={() => setSelectedAnomaly(null)}
          onReviewed={handleAnomalyReviewed}
        />
      )}

    </div>
  )
}

export default Stratum
