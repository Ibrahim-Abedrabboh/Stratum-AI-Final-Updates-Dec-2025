/**
 * EMQ Score Card
 * Displays the Event Measurement Quality score with gauge and drivers breakdown
 */

import { cn } from '@/lib/utils'
import { ConfidenceBandBadge, getConfidenceBand } from './ConfidenceBandBadge'
import {
  ClockIcon,
  ExclamationCircleIcon,
  ChartBarIcon,
  BugAntIcon,
} from '@heroicons/react/24/outline'
import { ltrSign, tx } from '@/i18n/tx'

interface EmqDriver {
  name: string
  value: number // 0-100
  weight: number
  status: 'good' | 'warning' | 'critical'
}

interface EmqScoreCardProps {
  score: number // 0-100
  previousScore?: number
  /** Measured drivers. Without them the breakdown is left out. */
  drivers?: EmqDriver[]
  showDrivers?: boolean
  compact?: boolean
  className?: string
}

const driverIcons: Record<string, typeof ClockIcon> = {
  Freshness: ClockIcon,
  'Data Loss': ExclamationCircleIcon,
  Variance: ChartBarIcon,
  Errors: BugAntIcon,
}

function ScoreGauge({ score, size = 120 }: { score: number; size?: number }) {
  const band = getConfidenceBand(score)
  const strokeWidth = 8
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const strokeDashoffset = circumference - (score / 100) * circumference

  const color = band === 'reliable' ? '#22c55e' :
                band === 'directional' ? '#f59e0b' : '#ef4444'

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg className="transform -rotate-90" width={size} height={size}>
        {/* Background circle */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-foreground/10"
        />
        {/* Progress circle */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-colors duration-700 ease-out"
        />
      </svg>
      {/* Center text */}
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold text-foreground">{score}</span>
        <span className="text-xs text-muted-foreground">{tx('EMQ')}</span>
      </div>
    </div>
  )
}

export function EmqScoreCard({
  score,
  previousScore,
  drivers = [],
  showDrivers = true,
  compact = false,
  className,
}: EmqScoreCardProps) {
  const delta = previousScore ? score - previousScore : null

  if (compact) {
    return (
      <div className={cn(
        'flex items-center gap-3 p-3 rounded-xl bg-surface-secondary border border-foreground/10',
        className
      )}>
        <ScoreGauge score={score} size={60} />
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg font-semibold text-foreground">{tx('EMQ Score')}</span>
            <ConfidenceBandBadge score={score} size="sm" />
          </div>
          {delta !== null && (
            <span className={cn(
              'text-sm',
              delta > 0 ? 'text-success' : delta < 0 ? 'text-danger' : 'text-muted-foreground'
            )}>
              {tx('{{delta}}{{delta2}} from yesterday', { delta: delta > 0 ? ltrSign('+') : ltrSign(''), delta2: delta })}
            </span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className={cn(
      'p-6 rounded-2xl bg-surface-secondary border border-foreground/10',
      className
    )}>
      <div className="flex items-start justify-between mb-6">
        <div>
          <h3 className="text-lg font-semibold text-foreground">{tx('Event Measurement Quality')}</h3>
          <p className="text-sm text-muted-foreground mt-1">
            {tx('How reliable is your data today?')}
          </p>
        </div>
        <ConfidenceBandBadge score={score} />
      </div>

      <div className="flex items-center gap-8">
        <ScoreGauge score={score} />

        {showDrivers && drivers.length > 0 && (
          <div className="flex-1 space-y-3">
            {drivers.map((driver) => {
              const Icon = driverIcons[driver.name] || ChartBarIcon
              return (
                <div key={driver.name} className="flex items-center gap-3">
                  <Icon className={cn(
                    'w-4 h-4',
                    driver.status === 'good' ? 'text-success' :
                    driver.status === 'warning' ? 'text-warning' : 'text-danger'
                  )} />
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm text-muted-foreground">{tx(driver.name)}</span>
                      <span className={cn(
                        'text-sm font-medium',
                        driver.status === 'good' ? 'text-success' :
                        driver.status === 'warning' ? 'text-warning' : 'text-danger'
                      )}>
                        {driver.value}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-foreground/10 rounded-full overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-[width] duration-500',
                          driver.status === 'good' ? 'bg-success' :
                          driver.status === 'warning' ? 'bg-warning' : 'bg-danger'
                        )}
                        style={{ width: `${driver.value}%` }}
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {delta !== null && (
        <div className="mt-4 pt-4 border-t border-foreground/10">
          <span className={cn(
            'text-sm',
            delta > 0 ? 'text-success' : delta < 0 ? 'text-danger' : 'text-muted-foreground'
          )}>
            {tx('{{delta}}{{delta2}} points from yesterday', { delta: delta > 0 ? ltrSign('+') : ltrSign(''), delta2: delta })}
          </span>
        </div>
      )}
    </div>
  )
}

export default EmqScoreCard
