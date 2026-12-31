import { Plus, Pause, Play, BarChart3, Upload, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tx } from '@/i18n/tx'

interface QuickActionsWidgetProps {
  className?: string
}

const actions = [
  { id: 1, label: 'New Campaign', icon: Plus, color: 'bg-primary hover:bg-primary/90 focus-visible:ring-primary' },
  { id: 2, label: 'Pause All', icon: Pause, color: 'bg-warning/90 hover:bg-warning/90 focus-visible:ring-warning' },
  { id: 3, label: 'Resume All', icon: Play, color: 'bg-success/90 hover:bg-success/90 focus-visible:ring-success' },
  { id: 4, label: 'View Reports', icon: BarChart3, color: 'bg-info/90 hover:bg-info/90 focus-visible:ring-info' },
  { id: 5, label: 'Upload Asset', icon: Upload, color: 'bg-primary/90 hover:bg-primary/90 focus-visible:ring-primary' },
  { id: 6, label: 'New Rule', icon: Zap, color: 'bg-info/90 hover:bg-info/90 focus-visible:ring-info' },
]

export function QuickActionsWidget({ className }: QuickActionsWidgetProps) {
  return (
    <div className={cn('h-full p-4', className)}>
      <div className="grid grid-cols-2 gap-2 h-full">
        {actions.map((action) => {
          const Icon = action.icon
          return (
            <button
              key={action.id}
              className={cn(
                'flex flex-col items-center justify-center gap-2 p-3 rounded-lg text-foreground transition-colors duration-200',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                'active:scale-95 motion-card',
                action.color
              )}
              aria-label={tx(action.label)}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-xs font-medium">{tx(action.label)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
