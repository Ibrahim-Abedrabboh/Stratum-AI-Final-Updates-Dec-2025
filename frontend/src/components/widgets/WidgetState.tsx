import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { tx } from '@/i18n/tx'

interface WidgetStateProps {
  query: { isLoading: boolean; isError: boolean }
  /** Shown when the request worked but returned nothing. */
  emptyMessage?: string
  className?: string
}

/** Fills a widget that has nothing to show: loading, failed or empty. */
export function WidgetState({ query, emptyMessage, className }: WidgetStateProps) {
  const { t } = useTranslation()
  if (query.isLoading) {
    return (
      <div
        role="status"
        aria-label={t('dataState.loading')}
        className={cn('h-full min-h-12 p-4', className)}
      >
        <div className="h-full min-h-6 animate-pulse rounded bg-muted" />
      </div>
    )
  }
  return (
    <div className={cn('flex h-full items-center justify-center p-4 text-center', className)}>
      <p className="text-sm text-muted-foreground">
        {query.isError ? t('dataState.error') : (tx(emptyMessage) ?? t('dataState.empty'))}
      </p>
    </div>
  )
}
