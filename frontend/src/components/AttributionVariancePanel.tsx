/**
 * Stratum AI - Attribution Variance Panel Component
 *
 * Displays attribution variance between ad platforms and GA4.
 * Helps identify discrepancies in revenue and conversion tracking.
 */

import { PlatformLogo } from '@/components/primitives/PlatformLogo';
import React, { useState } from 'react'
import {
  useAttributionVariance,
  PlatformVarianceRow,
  MetricCard,
  getStatusLabel,
} from '@/api/trustLayer'
import { useCanFeature } from '@/stores/featureFlagsStore'
import { ltrSign, tx } from '@/i18n/tx'

// =============================================================================
// Types
// =============================================================================

interface AttributionVariancePanelProps {
  tenantId: number
  date?: string
  compact?: boolean
}

// =============================================================================
// Sub-components
// =============================================================================

const MetricCardComponent: React.FC<{ card: MetricCard }> = ({ card }) => {
  const statusColors: Record<string, string> = {
    ok: 'border-success/30 bg-success/10',
    risk: 'border-warning/30 bg-warning/10',
    degraded: 'border-warning/30 bg-warning/10',
    neutral: 'border-border bg-muted',
  }

  const valueColors: Record<string, string> = {
    ok: 'text-success',
    risk: 'text-warning',
    degraded: 'text-warning',
    neutral: 'text-muted-foreground',
  }

  return (
    <div className={`rounded-lg border p-4 ${statusColors[card.status]}`}>
      <div className="text-sm font-medium text-muted-foreground">{tx(card.title)}</div>
      <div className={`text-2xl font-bold mt-1 ${valueColors[card.status]}`}>
        {card.value}
      </div>
    </div>
  )
}

const VarianceBar: React.FC<{ variance: number }> = ({ variance }) => {
  const absVariance = Math.abs(variance)
  const width = Math.min(absVariance, 100)
  const isPositive = variance >= 0

  return (
    <div className="flex items-center space-x-2 rtl:space-x-reverse">
      <div className="w-24 h-4 bg-muted rounded-full overflow-hidden relative">
        <div className="absolute inset-y-0 left-1/2 w-0.5 bg-muted" />
        <div
          className={`absolute inset-y-0 ${isPositive ? 'left-1/2' : 'right-1/2'} ${
            absVariance < 15 ? 'bg-success' :
            absVariance < 30 ? 'bg-warning' :
            'bg-danger'
          }`}
          style={{ width: `${width / 2}%` }}
        />
      </div>
      <span className={`text-sm font-medium ${
        absVariance < 15 ? 'text-success' :
        absVariance < 30 ? 'text-warning' :
        'text-danger'
      }`}>
        {variance >= 0 ? ltrSign('+') : ltrSign('')}{variance.toFixed(1)}%
      </span>
    </div>
  )
}

const PlatformVarianceRowComponent: React.FC<{ row: PlatformVarianceRow }> = ({ row }) => {
  const statusColors: Record<string, string> = {
    healthy: 'bg-success/15 text-success',
    minor_variance: 'bg-warning/15 text-warning',
    moderate_variance: 'bg-warning/15 text-warning',
    high_variance: 'bg-danger/10 text-danger',
    no_data: 'bg-muted text-foreground',
  }

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value)
  }

  const formatNumber = (value: number) => {
    return new Intl.NumberFormat('en-US').format(value)
  }

  return (
    <tr className="border-b border-border hover:bg-muted">
      <td className="py-3 px-4">
        <div className="flex items-center space-x-2 rtl:space-x-reverse">
          <PlatformLogo platform={row.platform} className="h-6 w-6" />
          <span className="font-medium text-foreground capitalize">{row.platform}</span>
        </div>
      </td>
      <td className="py-3 px-4 text-end">
        <div className="text-sm text-foreground">{formatCurrency(row.ga4_revenue)}</div>
        <div className="text-xs text-muted-foreground">{tx('{{ga4_conversions}} conv', { ga4_conversions: formatNumber(row.ga4_conversions) })}</div>
      </td>
      <td className="py-3 px-4 text-end">
        <div className="text-sm text-foreground">{formatCurrency(row.platform_revenue)}</div>
        <div className="text-xs text-muted-foreground">{tx('{{platform_conversions}} conv', { platform_conversions: formatNumber(row.platform_conversions) })}</div>
      </td>
      <td className="py-3 px-4">
        <VarianceBar variance={row.revenue_delta_pct} />
      </td>
      <td className="py-3 px-4 text-center">
        <div className="flex items-center justify-center">
          <div className="w-16 bg-muted rounded-full h-2 me-2">
            <div
              className={`h-2 rounded-full ${
                row.confidence >= 0.8 ? 'bg-success' :
                row.confidence >= 0.5 ? 'bg-warning' :
                'bg-danger'
              }`}
              style={{ width: `${row.confidence * 100}%` }}
            />
          </div>
          <span className="text-xs text-muted-foreground">{(row.confidence * 100).toFixed(0)}%</span>
        </div>
      </td>
      <td className="py-3 px-4 text-center">
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${statusColors[row.status]}`}>
          {tx(getStatusLabel(row.status))}
        </span>
      </td>
    </tr>
  )
}

// =============================================================================
// Main Component
// =============================================================================

export const AttributionVariancePanel: React.FC<AttributionVariancePanelProps> = ({
  tenantId,
  date,
  compact = false,
}) => {
  const canAttributionVariance = useCanFeature('attribution_variance')
  const [expanded, setExpanded] = useState(!compact)

  const { data, isLoading, error, refetch } = useAttributionVariance(tenantId, date)

  if (!canAttributionVariance) {
    return (
      <div className="bg-muted rounded-lg border border-border p-6 text-center">
        <div className="text-muted-foreground">
          {tx('Attribution Variance feature is not enabled for your plan.')}
        </div>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="bg-card rounded-lg border border-border p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-muted rounded w-1/4" />
          <div className="grid grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 bg-muted rounded" />
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-danger/10 rounded-lg border border-danger/30 p-6">
        <div className="text-danger">{tx('Failed to load attribution variance data.')}</div>
        <button
          onClick={() => refetch()}
          className="mt-2 text-sm text-danger hover:text-danger underline"
        >
          {tx('Try again')}
        </button>
      </div>
    )
  }

  if (!data) {
    return null
  }

  return (
    <div className="bg-card rounded-lg border border-border overflow-hidden">
      {/* Header */}
      <div
        className="px-6 py-4 border-b border-border flex items-center justify-between cursor-pointer hover:bg-muted"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center space-x-3 rtl:space-x-reverse">
          <h3 className="text-lg font-semibold text-foreground">{tx('Attribution Variance')}</h3>
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
            data.status === 'healthy' ? 'bg-success/15 text-success' :
            data.status === 'minor_variance' ? 'bg-warning/15 text-warning' :
            data.status === 'moderate_variance' ? 'bg-warning/15 text-warning' :
            data.status === 'high_variance' ? 'bg-danger/10 text-danger' :
            'bg-muted text-foreground'
          }`}>
            {tx(getStatusLabel(data.status))}
          </span>
        </div>
        <div className="flex items-center space-x-2 rtl:space-x-reverse">
          <span className="text-sm text-muted-foreground">{data.date}</span>
          <svg
            className={`w-5 h-5 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`}
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
          </svg>
        </div>
      </div>

      {/* Content */}
      {expanded && (
        <div className="p-6 space-y-6">
          {/* Metric Cards */}
          {data.cards.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {data.cards.map((card, index) => (
                <MetricCardComponent key={index} card={card} />
              ))}
            </div>
          )}

          {/* Variance Summary */}
          <div className="bg-muted rounded-lg p-4">
            <div className="grid grid-cols-2 gap-6">
              <div>
                <div className="text-sm text-muted-foreground mb-1">{tx('Overall Revenue Variance')}</div>
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <span className={`text-2xl font-bold ${
                    Math.abs(data.overall_revenue_variance_pct) < 15 ? 'text-success' :
                    Math.abs(data.overall_revenue_variance_pct) < 30 ? 'text-warning' :
                    'text-danger'
                  }`}>
                    {data.overall_revenue_variance_pct >= 0 ? ltrSign('+') : ltrSign('')}
                    {data.overall_revenue_variance_pct.toFixed(1)}%
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {tx('Platform {{overall_revenue_variance_pct}}-reports vs GA4', { overall_revenue_variance_pct: data.overall_revenue_variance_pct >= 0 ? tx('over') : tx('under') })}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground mb-1">{tx('Overall Conversion Variance')}</div>
                <div className="flex items-center space-x-3 rtl:space-x-reverse">
                  <span className={`text-2xl font-bold ${
                    Math.abs(data.overall_conversion_variance_pct) < 15 ? 'text-success' :
                    Math.abs(data.overall_conversion_variance_pct) < 30 ? 'text-warning' :
                    'text-danger'
                  }`}>
                    {data.overall_conversion_variance_pct >= 0 ? ltrSign('+') : ltrSign('')}
                    {data.overall_conversion_variance_pct.toFixed(1)}%
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {tx('Platform {{overall_conversion_variance_pct}}-reports vs GA4', { overall_conversion_variance_pct: data.overall_conversion_variance_pct >= 0 ? tx('over') : tx('under') })}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Platform Table */}
          {data.platform_rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted border-b border-border">
                    <th scope="col" className="py-3 px-4 text-start text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {tx('Platform')}
                    </th>
                    <th scope="col" className="py-3 px-4 text-end text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {tx('GA4')}
                    </th>
                    <th scope="col" className="py-3 px-4 text-end text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {tx('Platform')}
                    </th>
                    <th scope="col" className="py-3 px-4 text-start text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {tx('Revenue Variance')}
                    </th>
                    <th scope="col" className="py-3 px-4 text-center text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {tx('Confidence')}
                    </th>
                    <th scope="col" className="py-3 px-4 text-center text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {tx('Status')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.platform_rows.map((row, index) => (
                    <PlatformVarianceRowComponent key={index} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Banners */}
          {data.banners.length > 0 && (
            <div className="space-y-2">
              {data.banners.map((banner, index) => (
                <div
                  key={index}
                  className={`rounded-lg p-4 ${
                    banner.type === 'error' ? 'bg-danger/10 border border-danger/30' :
                    banner.type === 'warning' ? 'bg-warning/10 border border-warning/30' :
                    'bg-info/10 border border-info/30'
                  }`}
                >
                  <div className="flex items-start">
                    <div className="flex-1">
                      <h4 className={`text-sm font-medium ${
                        banner.type === 'error' ? 'text-danger' :
                        banner.type === 'warning' ? 'text-warning' :
                        'text-info'
                      }`}>
                        {tx(banner.title)}
                      </h4>
                      <p className="mt-1 text-sm text-muted-foreground">{tx(banner.message)}</p>
                      {banner.actions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {banner.actions.map((action, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center px-2 py-1 rounded text-xs font-medium bg-card border border-border text-muted-foreground"
                            >
                              {tx(action)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Empty State */}
          {data.platform_rows.length === 0 && data.cards.length === 0 && (
            <div className="text-center py-8">
              <div className="text-muted-foreground text-4xl mb-3">📈</div>
              <div className="text-muted-foreground">{tx('No attribution variance data available for this date.')}</div>
              <div className="text-sm text-muted-foreground mt-1">
                {tx('Ensure GA4 is connected and data has synced.')}
              </div>
            </div>
          )}

          {/* Info Box */}
          <div className="bg-muted rounded-lg p-4 text-sm text-muted-foreground">
            <div className="flex items-start space-x-2 rtl:space-x-reverse">
              <svg className="w-5 h-5 text-muted-foreground flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
              </svg>
              <div>
                <strong>{tx('About Attribution Variance:')}</strong> {tx('Variance between platform-reported and GA4 data is normal due to different attribution windows and tracking methods. Variance under 15% is typically acceptable. Higher variance may indicate tracking issues or attribution window mismatches.')}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default AttributionVariancePanel
