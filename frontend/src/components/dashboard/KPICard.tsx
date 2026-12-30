/**
 * KPI Card Component
 * Displays key performance indicators with trend indicators and animations
 */

import React, { useState } from 'react'
import CountUp from 'react-countup'
import { TrendingUp, TrendingDown, Eye, Bell, Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ltrSign, tx } from '@/i18n/tx'

interface KPICardProps {
  title: string
  value: string | number
  numericValue?: number
  prefix?: string
  suffix?: string
  decimals?: number
  delta?: number
  deltaText?: string
  trend?: 'up' | 'down' | 'neutral'
  trendIsGood?: boolean
  highlight?: boolean
  size?: 'small' | 'normal'
  icon?: React.ReactNode
  className?: string
  loading?: boolean
  enableAnimation?: boolean
  onViewDetails?: () => void
  onSetAlert?: () => void
  onExport?: () => void
}

export const KPICard: React.FC<KPICardProps> = ({
  title,
  value,
  numericValue,
  prefix = '',
  suffix = '',
  decimals = 0,
  delta,
  deltaText = 'vs last period',
  trend,
  trendIsGood = false,
  highlight = false,
  size = 'normal',
  icon,
  className = '',
  loading = false,
  enableAnimation = true,
  onViewDetails,
  onSetAlert,
  onExport,
}) => {
  const [showActions, setShowActions] = useState(false)
  const hasActions = onViewDetails || onSetAlert || onExport

  // Determine if trend is positive based on context
  const isPositiveTrend = trendIsGood ? trend === 'up' : trend === 'down'

  // Color classes for delta - using design system colors
  const deltaColorClass =
    delta !== undefined
      ? isPositiveTrend
        ? 'text-success'
        : 'text-danger'
      : 'text-muted-foreground'

  // Parse numeric value from string if needed
  const getNumericValue = (): number => {
    if (numericValue !== undefined) return numericValue
    if (typeof value === 'number') return value
    // Try to parse from formatted string
    const parsed = parseFloat(value.toString().replace(/[^0-9.-]/g, ''))
    return isNaN(parsed) ? 0 : parsed
  }

  // Loading skeleton
  if (loading) {
    return (
      <div
        className={cn(
          'relative overflow-hidden rounded-xl border bg-card animate-pulse',
          size === 'small' ? 'p-4' : 'p-6',
          className
        )}
      >
        <div className="relative space-y-3">
          <div className="flex items-center justify-between">
            <div className="h-4 w-24 bg-muted rounded" />
            <div className="h-5 w-5 bg-muted rounded" />
          </div>
          <div className={cn('h-8 bg-muted rounded', size === 'small' ? 'w-20' : 'w-28')} />
          {size === 'normal' && (
            <div className="flex items-center gap-2">
              <div className="h-4 w-4 bg-muted rounded" />
              <div className="h-4 w-16 bg-muted rounded" />
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl motion-card motion-enter group',
        highlight
          ? 'bg-gradient-to-br from-primary/90 to-cyan-500/80 text-primary-foreground shadow-glow border border-primary/30'
          : 'bg-foreground/[0.04] border border-foreground/[0.07] hover:bg-foreground/[0.07] hover:border-primary/20 hover:shadow-lg',
        size === 'small' ? 'p-4' : 'p-5',
        className
      )}
      onMouseEnter={() => hasActions && setShowActions(true)}
      onMouseLeave={() => setShowActions(false)}
      role="article"
      aria-label={`${tx(title)}: ${value}${delta !== undefined ? `, ${delta > 0 ? tx('up') : tx('down')} ${Math.abs(delta).toFixed(1)}% ${tx(deltaText)}` : ''}`}
    >
      {/* Accent border (top edge gradient) */}
      <div
        className={cn(
          'absolute start-0 top-0 w-full h-[2px] transition-opacity duration-200',
          highlight ? 'bg-primary-foreground/30 opacity-100' : 'bg-gradient-to-r from-primary/60 to-cyan-500/60 opacity-0 group-hover:opacity-100'
        )}
      />

      {/* Quick Actions Menu */}
      {hasActions && showActions && (
        <div className="absolute top-2 end-2 flex items-center gap-1 animate-in fade-in duration-200 z-10">
          {onViewDetails && (
            <button
              onClick={onViewDetails}
              className={cn(
                'p-1.5 rounded-md transition-colors',
                highlight
                  ? 'hover:bg-primary-foreground/20 text-primary-foreground'
                  : 'hover:bg-muted text-muted-foreground hover:text-foreground'
              )}
              title={tx('View details')}
              aria-label={tx('View details')}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
          )}
          {onSetAlert && (
            <button
              onClick={onSetAlert}
              className={cn(
                'p-1.5 rounded-md transition-colors',
                highlight
                  ? 'hover:bg-primary-foreground/20 text-primary-foreground'
                  : 'hover:bg-muted text-muted-foreground hover:text-foreground'
              )}
              title={tx('Set alert')}
              aria-label={tx('Set alert')}
            >
              <Bell className="w-3.5 h-3.5" />
            </button>
          )}
          {onExport && (
            <button
              onClick={onExport}
              className={cn(
                'p-1.5 rounded-md transition-colors',
                highlight
                  ? 'hover:bg-primary-foreground/20 text-primary-foreground'
                  : 'hover:bg-muted text-muted-foreground hover:text-foreground'
              )}
              title={tx('Export data')}
              aria-label={tx('Export data')}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Content */}
      <div className="relative">
        {/* Title */}
        <div className="flex items-center justify-between mb-2">
          <p
            className={cn(
              'text-sm font-medium',
              highlight ? 'text-primary-foreground/80' : 'text-muted-foreground'
            )}
          >
            {tx(title)}
          </p>
          {icon && (
            <div className={cn(
              highlight ? 'text-primary-foreground/80' : 'text-muted-foreground',
              'transition-transform group-hover:scale-110'
            )}>
              {icon}
            </div>
          )}
        </div>

        {/* Value with animation */}
        <div
          className={cn(
            'font-bold tabular-nums font-display',
            size === 'small' ? 'text-2xl' : 'text-3xl',
            highlight ? 'text-primary-foreground' : 'text-foreground'
          )}
        >
          {enableAnimation && numericValue !== undefined ? (
            <CountUp
              start={0}
              end={getNumericValue()}
              duration={0.8}
              decimals={decimals}
              prefix={prefix}
              suffix={suffix}
              separator=","
              preserveValue
            />
          ) : (
            value
          )}
        </div>

        {/* Delta (change indicator) - with motion-delta animation */}
        {delta !== undefined && (
          <div className={cn('mt-2 flex items-center text-sm motion-delta', deltaColorClass)}>
            {trend === 'up' && <TrendingUp className="h-4 w-4 me-1" aria-hidden="true" />}
            {trend === 'down' && <TrendingDown className="h-4 w-4 me-1" aria-hidden="true" />}
            <span className="font-semibold">
              {delta > 0 ? ltrSign('+') : ltrSign('')}
              {delta.toFixed(1)}%
            </span>
            <span
              className={cn(
                'ms-1 text-meta',
                highlight ? 'text-primary-foreground/70' : 'text-muted-foreground'
              )}
            >
              {tx(deltaText)}
            </span>
          </div>
        )}
      </div>

      {/* Decorative background pattern for highlighted cards */}
      {highlight && (
        <div className="absolute -end-4 -bottom-4 opacity-10" aria-hidden="true">
          <svg width="120" height="120" viewBox="0 0 120 120" fill="none">
            <circle cx="60" cy="60" r="50" stroke="currentColor" strokeWidth="2" />
            <circle cx="60" cy="60" r="35" stroke="currentColor" strokeWidth="2" />
            <circle cx="60" cy="60" r="20" stroke="currentColor" strokeWidth="2" />
          </svg>
        </div>
      )}
    </div>
  )
}

export default KPICard
