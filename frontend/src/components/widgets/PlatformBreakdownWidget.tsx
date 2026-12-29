import { useMemo } from 'react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts'
import { cn, getPlatformColor } from '@/lib/utils'
import { useDashboardData } from '@/contexts/DashboardDataContext'
import { WidgetState } from './WidgetState'

interface PlatformBreakdownWidgetProps {
  className?: string
}

export function PlatformBreakdownWidget({ className }: PlatformBreakdownWidgetProps) {
  const { overview } = useDashboardData()
  const platformSummary = overview.data?.platforms

  const chartData = useMemo(() => {
    if (!platformSummary || platformSummary.length === 0) return []

    const totalSpend = platformSummary.reduce((sum, p) => sum + p.spend, 0)
    if (totalSpend === 0) return []

    return platformSummary.filter((p) => p.spend > 0).map((p) => ({
      name: p.platform.charAt(0).toUpperCase() + p.platform.slice(1),
      value: Math.round(p.spend / totalSpend * 100),
      color: getPlatformColor(p.platform),
    }))
  }, [platformSummary])

  if (chartData.length === 0) {
    return <WidgetState query={overview} className={className} />
  }

  return (
    <div className={cn('h-full p-4', className)}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={chartData}
            cx="50%"
            cy="50%"
            innerRadius={50}
            outerRadius={80}
            paddingAngle={2}
            dataKey="value"
          >
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: 'hsl(var(--card))',
              border: '1px solid hsl(var(--border))',
              borderRadius: '8px',
            }}
            formatter={((value: number) => { return [`${value}%`, 'Share'] }) as any}
          />
          <Legend
            verticalAlign="bottom"
            height={36}
            formatter={(value) => <span className="text-xs text-foreground">{value}</span>}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
