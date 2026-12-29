import { cn } from '@/lib/utils'
import { tx } from '@/i18n/tx'

/** Says that a page's data could not be loaded, so it is not mistaken for "none". */
export function LoadError({ what, className }: { what: string; className?: string }) {
  return (
    <div
      role="alert"
      className={cn('rounded-xl border border-danger/30 bg-danger/5 p-6 text-sm text-danger', className)}
    >
      {tx('{{what}} could not be loaded.', { what: tx(what) })}
    </div>
  )
}
