/** Admin list of account deletion requests, with approve and decline. */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  useDecideDeletion,
  useDeletionRequests,
  type AdminDeletionRequest,
  type DeletionRequestStatus,
} from '@/api/gdpr'
import { ConfirmDrawer } from '@/components/primitives/ConfirmDrawer'
import { StatusPill, type StatusPillVariant } from '@/components/primitives/StatusPill'
import { toast } from '@/components/ui/use-toast'
import { DELETE_WORD, TypeDelete } from './TypeDelete'
import { tx } from '@/i18n/tx'

const VARIANT: Record<DeletionRequestStatus, StatusPillVariant> = {
  pending: 'degraded',
  completed: 'healthy',
  rejected: 'neutral',
  cancelled: 'neutral',
}

type Decision = { row: AdminDeletionRequest; kind: 'approve' | 'reject' }

export function DeletionRequestReview() {
  const { t, i18n } = useTranslation()
  const query = useDeletionRequests()
  const decide = useDecideDeletion()
  const [decision, setDecision] = useState<Decision | null>(null)
  const [text, setText] = useState('')

  if (query.isLoading) {
    return <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
  }
  if (query.isError) {
    return <p className="text-sm text-muted-foreground">{t('deletion.listError')}</p>
  }
  const rows = query.data ?? []
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('deletion.none')}</p>
  }

  const name = (row: AdminDeletionRequest) =>
    row.user_name || row.user_email || t('deletion.person', { id: row.user_id })
  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language)
  const start = (next: Decision | null) => {
    setText('')
    setDecision(next)
  }

  const confirm = async () => {
    if (!decision) return
    try {
      await decide.mutateAsync(
        decision.kind === 'approve'
          ? { id: decision.row.id, approve: true }
          : { id: decision.row.id, approve: false, note: text.trim() }
      )
      start(null)
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail
      toast({
        title: t('deletion.notDecided'),
        description: typeof detail === 'string' ? tx(detail) : t('deletion.tryAgain'),
        variant: 'destructive',
      })
    }
  }

  const approving = decision?.kind === 'approve'

  return (
    <>
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-medium text-foreground">{name(row)}</p>
              <p className="text-xs text-muted-foreground">
                {row.user_email && row.user_name && (
                  <>
                    <bdi>{row.user_email}</bdi>
                    {' · '}
                  </>
                )}
                {row.status === 'pending'
                  ? t('deletion.dueBy', { date: date(row.due_at) })
                  : row.decided_at && date(row.decided_at)}
              </p>
            </div>
            {row.status === 'pending' ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-label={t('deletion.declineFor', { name: name(row) })}
                  onClick={() => start({ row, kind: 'reject' })}
                  className="rounded-lg border border-border px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted"
                >
                  {t('deletion.decline')}
                </button>
                <button
                  type="button"
                  aria-label={t('deletion.deleteFor', { name: name(row) })}
                  onClick={() => start({ row, kind: 'approve' })}
                  className="rounded-lg border border-danger px-3 py-1.5 text-sm text-danger transition-colors hover:bg-danger/10"
                >
                  {t('deletion.approve')}
                </button>
              </div>
            ) : (
              <StatusPill variant={VARIANT[row.status]} size="sm">
                {t(`deletion.status.${row.status}`)}
              </StatusPill>
            )}
          </li>
        ))}
      </ul>

      <ConfirmDrawer
        open={decision !== null}
        onOpenChange={(open) => !open && start(null)}
        title={
          decision
            ? t(approving ? 'deletion.approveTitle' : 'deletion.declineTitle', {
                name: name(decision.row),
              })
            : ''
        }
        description={t(approving ? 'deletion.approveDesc' : 'deletion.declineDesc')}
        variant={approving ? 'destructive' : 'default'}
        warning={approving ? t('deletion.approveWarning') : undefined}
        confirmLabel={t(approving ? 'deletion.approve' : 'deletion.declineConfirm')}
        onConfirm={confirm}
        loading={decide.isPending}
        disabled={approving ? text !== DELETE_WORD : text.trim().length < 3}
      >
        {approving ? (
          <TypeDelete value={text} onChange={setText} />
        ) : (
          <label className="mt-4 block text-sm text-muted-foreground">
            {t('deletion.reason')}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={1000}
              rows={4}
              className="mt-2 w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
        )}
      </ConfirmDrawer>
    </>
  )
}
