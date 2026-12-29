/** Ask for your own account to be deleted, and follow what happens to the request. */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCancelDeletion, useMyDeletionRequest, useRequestDeletion } from '@/api/gdpr'
import { ConfirmDrawer } from '@/components/primitives/ConfirmDrawer'
import { toast } from '@/components/ui/use-toast'
import { DELETE_WORD, TypeDelete } from './TypeDelete'

export function MyDeletionRequest() {
  const { t, i18n } = useTranslation()
  const query = useMyDeletionRequest()
  const requestDeletion = useRequestDeletion()
  const cancel = useCancelDeletion()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')

  if (query.isLoading) {
    return <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
  }
  // Without the status we cannot tell whether a request is already open.
  if (query.isError) {
    return <p className="text-sm text-muted-foreground">{t('deletion.statusError')}</p>
  }

  const request = query.data
  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language)

  const close = (next: boolean) => {
    setOpen(next)
    if (!next) setTyped('')
  }

  const send = async () => {
    try {
      await requestDeletion.mutateAsync()
      close(false)
    } catch {
      toast({
        title: t('deletion.notSent'),
        description: t('deletion.notSentDesc'),
        variant: 'destructive',
      })
    }
  }

  const withdraw = async () => {
    try {
      await cancel.mutateAsync()
    } catch {
      toast({
        title: t('deletion.notWithdrawn'),
        description: t('deletion.tryAgain'),
        variant: 'destructive',
      })
    }
  }

  if (request?.status === 'pending') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <p className="text-sm text-foreground">
          {t('deletion.pending', { sent: date(request.created_at), due: date(request.due_at) })}
        </p>
        <button
          type="button"
          onClick={withdraw}
          disabled={cancel.isPending}
          className="rounded-lg border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          {t('deletion.withdraw')}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {request?.status === 'rejected' && (
        <p className="rounded-lg border border-border bg-card p-4 text-sm text-foreground">
          {t('deletion.rejected', { reason: request.decision_note })}
        </p>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg border border-danger px-4 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger/10"
      >
        {t('deletion.request')}
      </button>
      <ConfirmDrawer
        open={open}
        onOpenChange={close}
        title={t('deletion.confirmTitle')}
        description={t('deletion.confirmDesc')}
        variant="destructive"
        warning={t('deletion.requestWarning')}
        confirmLabel={t('deletion.send')}
        onConfirm={send}
        loading={requestDeletion.isPending}
        disabled={typed !== DELETE_WORD}
      >
        <TypeDelete value={typed} onChange={setTyped} />
      </ConfirmDrawer>
    </div>
  )
}
