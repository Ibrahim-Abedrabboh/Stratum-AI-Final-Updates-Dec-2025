/**
 * Stratum AI - Campaign Drafts List
 *
 * View and manage campaign drafts with approval workflow.
 */

import React, { useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import {
  DocumentTextIcon,
  PencilSquareIcon,
  TrashIcon,
  PaperAirplaneIcon,
  CheckCircleIcon,
  ClockIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline'
import { cn } from '@/lib/utils'
import { useToast } from '@/components/ui/use-toast'
import { LoadError } from '@/components/ui/LoadError'
import {
  useCampaignDrafts,
  useSubmitDraft,
  usePublishDraft,
  useDeleteCampaignDraft,
} from '@/api/campaignBuilder'
import { dateLocale, tx } from '@/i18n/tx'

type DraftStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'publishing' | 'published' | 'failed'

interface CampaignDraft {
  id: string
  name: string
  platform: string
  status: DraftStatus
  budget?: { type?: string; amount?: number; currency?: string }
  objective?: string
  updatedAt: string
}

const statusConfig: Record<DraftStatus, { icon: React.ComponentType<{ className?: string }>; label: string; color: string }> = {
  draft: { icon: DocumentTextIcon, label: 'Draft', color: 'text-gray-600 bg-muted' },
  submitted: { icon: ClockIcon, label: 'Pending Approval', color: 'text-amber-600 bg-amber-100 dark:bg-amber-900/30' },
  approved: { icon: CheckCircleIcon, label: 'Approved', color: 'text-emerald-600 bg-emerald-100 dark:bg-emerald-900/30' },
  rejected: { icon: XCircleIcon, label: 'Rejected', color: 'text-red-600 bg-red-100 dark:bg-red-900/30' },
  publishing: { icon: ClockIcon, label: 'Publishing...', color: 'text-blue-600 bg-blue-100 dark:bg-blue-900/30' },
  published: { icon: CheckCircleIcon, label: 'Published', color: 'text-emerald-600 bg-emerald-100 dark:bg-emerald-900/30' },
  failed: { icon: XCircleIcon, label: 'Failed', color: 'text-red-600 bg-red-100 dark:bg-red-900/30' },
}

export default function CampaignDrafts() {
  const { tenantId } = useParams<{ tenantId: string }>()
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const { toast } = useToast()

  // API hooks
  const tenantIdNum = tenantId ? parseInt(tenantId, 10) : NaN
  const draftsQuery = useCampaignDrafts(tenantIdNum)
  const drafts: CampaignDraft[] = useMemo(
    () =>
      (draftsQuery.data ?? []).map((d) => ({
        id: d.id,
        name: d.name,
        platform: d.platform,
        status: d.status as DraftStatus,
        budget: d.draft_json?.budget,
        objective: d.draft_json?.objective,
        updatedAt: d.updated_at,
      })),
    [draftsQuery.data]
  )
  const submitDraft = useSubmitDraft(tenantIdNum)
  const publishDraft = usePublishDraft(tenantIdNum)
  const deleteDraft = useDeleteCampaignDraft(tenantIdNum)

  const handleDelete = async (draftId: string) => {
    if (confirm(tx('Are you sure you want to delete this draft?'))) {
      try {
        await deleteDraft.mutateAsync(draftId)
        toast({
          title: tx('Draft deleted'),
          description: tx('The campaign draft has been deleted successfully.'),
        })
      } catch (error) {
        toast({
          title: tx('Delete failed'),
          description: error instanceof Error ? tx(error.message) : tx('Failed to delete draft. Please try again.'),
          variant: 'destructive',
        })
      }
    }
  }

  const handleSubmit = async (draftId: string) => {
    try {
      await submitDraft.mutateAsync(draftId)
      toast({
        title: tx('Draft submitted'),
        description: tx('The campaign draft has been submitted for approval.'),
      })
    } catch (error) {
      toast({
        title: tx('Submit failed'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to submit draft. Please try again.'),
        variant: 'destructive',
      })
    }
  }

  const handlePublish = async (draftId: string) => {
    try {
      await publishDraft.mutateAsync(draftId)
      toast({
        title: tx('Campaign published'),
        description: tx('The campaign has been published successfully.'),
      })
    } catch (error) {
      toast({
        title: tx('Publish failed'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to publish campaign. Please try again.'),
        variant: 'destructive',
      })
    }
  }

  const filteredDrafts = drafts.filter(d =>
    statusFilter === 'all' || d.status === statusFilter
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{tx('Campaign Drafts')}</h1>
          <p className="text-muted-foreground">
            {draftsQuery.data
              ? tx('{{count}} draft{{s}} total', { count: drafts.length, s: drafts.length !== 1 ? 's' : '' })
              : ' '}
          </p>
        </div>
        <Link
          to={`/app/${tenantId}/campaigns/new`}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
        >
          {tx('Create New Draft')}
        </Link>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        {['all', 'draft', 'submitted', 'approved', 'rejected', 'published'].map((status) => (
          <button
            key={status}
            onClick={() => setStatusFilter(status)}
            className={cn(
              'px-3 py-1.5 text-sm rounded-lg transition-colors',
              statusFilter === status
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted hover:bg-muted/80'
            )}
          >
            {tx(status.charAt(0).toUpperCase() + status.slice(1))}
          </button>
        ))}
      </div>

      {/* Drafts List */}
      <div className="space-y-4">
        {filteredDrafts.map((draft) => {
          const status = statusConfig[draft.status] ?? statusConfig.draft
          const StatusIcon = status.icon

          return (
            <div
              key={draft.id}
              className="rounded-xl border bg-card p-6 shadow-card hover:shadow-lg transition-shadow"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-4">
                  <div className="p-3 rounded-lg bg-muted">
                    <DocumentTextIcon className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-lg">{draft.name}</h3>
                    <div className="flex items-center gap-3 mt-1 text-sm text-muted-foreground">
                      <span className="capitalize">{draft.platform}</span>
                      {draft.objective && <span className="capitalize">{draft.objective}</span>}
                      {draft.budget?.amount !== undefined && (
                        <span>
                          {`${draft.budget.currency ?? ''} ${draft.budget.amount}${
                            draft.budget.type === 'daily' ? '/day' : ' total'
                          }`.trim()}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                      <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full', status.color)}>
                        <StatusIcon className="h-3 w-3" />
                        {tx(status.label)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* Actions based on status */}
                  {draft.status === 'draft' && (
                    <>
                      <Link
                        to={`/app/${tenantId}/campaigns/drafts/${draft.id}`}
                        className="p-2 rounded-lg hover:bg-accent transition-colors"
                        title={tx('Edit')}
                      >
                        <PencilSquareIcon className="h-5 w-5" />
                      </Link>
                      <button
                        onClick={() => handleSubmit(draft.id)}
                        className="p-2 rounded-lg hover:bg-accent transition-colors"
                        title={tx('Submit for Approval')}
                      >
                        <PaperAirplaneIcon className="h-5 w-5" />
                      </button>
                      <button
                        onClick={() => handleDelete(draft.id)}
                        className="p-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 transition-colors"
                        title={tx('Delete')}
                      >
                        <TrashIcon className="h-5 w-5" />
                      </button>
                    </>
                  )}

                  {draft.status === 'approved' && (
                    <button
                      onClick={() => handlePublish(draft.id)}
                      disabled={publishDraft.isPending}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors disabled:opacity-50"
                    >
                      <PaperAirplaneIcon className="h-4 w-4" />
                      {tx('Publish')}
                    </button>
                  )}

                  {draft.status === 'rejected' && (
                    <Link
                      to={`/app/${tenantId}/campaigns/drafts/${draft.id}`}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-lg border hover:bg-accent transition-colors"
                    >
                      <PencilSquareIcon className="h-4 w-4" />
                      {tx('Edit & Resubmit')}
                    </Link>
                  )}
                </div>
              </div>

              {/* Metadata */}
              <div className="mt-4 pt-4 border-t flex items-center justify-between text-sm text-muted-foreground">
                <span>{tx('Updated {{value}}', { value: new Date(draft.updatedAt).toLocaleDateString(dateLocale()) })}</span>
              </div>
            </div>
          )
        })}
      </div>

      {draftsQuery.isLoading && (
        <div role="status" aria-label={tx('Loading')} className="h-32 animate-pulse rounded-xl bg-muted" />
      )}
      {draftsQuery.isError && <LoadError what={tx('Campaign drafts')} />}

      {draftsQuery.data && filteredDrafts.length === 0 && (
        <div className="rounded-xl border bg-muted/30 p-12 text-center">
          <DocumentTextIcon className="h-12 w-12 mx-auto text-muted-foreground" />
          <h3 className="mt-4 font-semibold">{tx('No Drafts Found')}</h3>
          <p className="text-muted-foreground mt-2">
            {statusFilter === 'all'
              ? tx('Create your first campaign draft to get started')
              : tx('No drafts with status "{{statusFilter}}"', { statusFilter })}
          </p>
          <Link
            to={`/app/${tenantId}/campaigns/new`}
            className="inline-block mt-4 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
          >
            {tx('Create Draft')}
          </Link>
        </div>
      )}
    </div>
  )
}
