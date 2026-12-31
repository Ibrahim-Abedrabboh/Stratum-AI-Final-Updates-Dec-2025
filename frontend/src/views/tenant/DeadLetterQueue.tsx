/**
 * Stratum AI - Dead Letter Queue Page
 *
 * Dedicated view for managing CAPI failed events with retry capabilities.
 */

import { PlatformLogo } from '@/components/primitives/PlatformLogo';
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient, ApiResponse } from '@/api/client'
import {
  ArrowPathIcon,
  TrashIcon,
  EyeIcon,
  FunnelIcon,
  CheckCircleIcon,
  XCircleIcon,
  ClockIcon,
  DocumentMagnifyingGlassIcon,
} from '@heroicons/react/24/outline'
import { LoadError } from '@/components/ui/LoadError'
import { cn } from '@/lib/utils'
import { dateLocale, tx } from '@/i18n/tx'

// Types
type DLQStatus = 'pending' | 'retrying' | 'failed' | 'resolved'
type Platform = 'meta' | 'google' | 'tiktok' | 'snapchat'

interface DLQEntry {
  id: string
  tenantId: number
  eventId: string
  eventType: string
  platform: Platform
  status: DLQStatus
  payload: Record<string, unknown>
  errorMessage: string
  errorCode?: string
  retryCount: number
  maxRetries: number
  firstFailedAt: string
  lastRetryAt?: string
  resolvedAt?: string
  createdAt: string
}

interface DLQStats {
  total: number
  pending: number
  retrying: number
  failed: number
  resolved: number
  byPlatform: Record<Platform, number>
  avgRetryCount: number
  oldestEntry: string
}

// API Functions
const dlqApi = {
  getEntries: async (params?: { status?: DLQStatus; platform?: Platform; limit?: number; offset?: number }) => {
    const response = await apiClient.get<ApiResponse<DLQEntry[]>>('/capi/dead-letter-queue', { params })
    return response.data.data
  },

  getEntry: async (entryId: string) => {
    const response = await apiClient.get<ApiResponse<DLQEntry>>(`/capi/dead-letter-queue/${entryId}`)
    return response.data.data
  },

  getStats: async () => {
    const response = await apiClient.get<ApiResponse<DLQStats>>('/capi/dead-letter-queue/stats')
    return response.data.data
  },

  retryEntry: async (entryId: string) => {
    const response = await apiClient.post<ApiResponse<DLQEntry>>(`/capi/dead-letter-queue/${entryId}/retry`)
    return response.data.data
  },

  retryAll: async (params?: { status?: DLQStatus; platform?: Platform }) => {
    const response = await apiClient.post<ApiResponse<{ queued: number }>>('/capi/dead-letter-queue/retry-all', params)
    return response.data.data
  },

  resolveEntry: async (entryId: string, reason: string) => {
    const response = await apiClient.post<ApiResponse<DLQEntry>>(`/capi/dead-letter-queue/${entryId}/resolve`, { reason })
    return response.data.data
  },

  deleteEntry: async (entryId: string) => {
    const response = await apiClient.delete<ApiResponse<void>>(`/capi/dead-letter-queue/${entryId}`)
    return response.data
  },

  purgeResolved: async (olderThan: number) => {
    const response = await apiClient.post<ApiResponse<{ deleted: number }>>('/capi/dead-letter-queue/purge', { olderThan })
    return response.data.data
  },
}

// Hooks
function useDLQEntries(params?: { status?: DLQStatus; platform?: Platform; limit?: number; offset?: number }) {
  return useQuery({
    queryKey: ['dlq', 'entries', params],
    queryFn: () => dlqApi.getEntries(params),
    refetchInterval: 30000, // Auto-refresh every 30 seconds
  })
}

function useDLQStats() {
  return useQuery({
    queryKey: ['dlq', 'stats'],
    queryFn: dlqApi.getStats,
    refetchInterval: 30000,
  })
}

function useRetryEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: dlqApi.retryEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dlq'] })
    },
  })
}

function useRetryAll() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: dlqApi.retryAll,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dlq'] })
    },
  })
}

function useResolveEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ entryId, reason }: { entryId: string; reason: string }) =>
      dlqApi.resolveEntry(entryId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dlq'] })
    },
  })
}

function useDeleteEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: dlqApi.deleteEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dlq'] })
    },
  })
}

// Status colors
const statusColors: Record<DLQStatus, string> = {
  pending: 'bg-warning/15 text-warning',
  retrying: 'bg-info/15 text-info',
  failed: 'bg-danger/10 text-danger',
  resolved: 'bg-success/15 text-success',
}

export default function DeadLetterQueue() {
  const { tenantId: _tenantId } = useParams<{ tenantId: string }>()
  const [filterStatus, setFilterStatus] = useState<DLQStatus | ''>('')
  const [filterPlatform, setFilterPlatform] = useState<Platform | ''>('')
  const [selectedEntry, setSelectedEntry] = useState<DLQEntry | null>(null)
  const [showPayloadModal, setShowPayloadModal] = useState(false)

  const { data: stats, isLoading: _loadingStats } = useDLQStats()
  const { data: entries, isError } = useDLQEntries({
    status: filterStatus || undefined,
    platform: filterPlatform || undefined,
    limit: 100,
  })

  const retryEntry = useRetryEntry()
  const retryAll = useRetryAll()
  const resolveEntry = useResolveEntry()
  const deleteEntry = useDeleteEntry()

  const handleRetryAll = () => {
    if (window.confirm(tx('Are you sure you want to retry all pending and failed entries?'))) {
      retryAll.mutate({
        status: filterStatus || undefined,
        platform: filterPlatform || undefined,
      })
    }
  }

  const handleResolve = (entry: DLQEntry) => {
    const reason = window.prompt(tx('Enter resolution reason:'))
    if (reason) {
      resolveEntry.mutate({ entryId: entry.id, reason })
    }
  }

  const handleDelete = (entry: DLQEntry) => {
    if (window.confirm(tx('Are you sure you want to delete this entry? This cannot be undone.'))) {
      deleteEntry.mutate(entry.id)
    }
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold">{tx('Dead Letter Queue')}</h1>
        <LoadError what={tx('Failed events')} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{tx('Dead Letter Queue')}</h1>
          <p className="text-muted-foreground">
            {tx('Manage failed CAPI events and retry delivery')}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleRetryAll}
            disabled={retryAll.isPending || !entries?.length}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border hover:bg-muted disabled:opacity-50"
          >
            <ArrowPathIcon className={cn('h-4 w-4', retryAll.isPending && 'animate-spin')} />
            {tx('Retry All')}
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="rounded-xl border bg-card p-4 shadow-card">
            <div className="flex items-center gap-2">
              <DocumentMagnifyingGlassIcon className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{tx('Total')}</p>
            </div>
            <p className="text-2xl font-bold mt-1">{stats.total.toLocaleString()}</p>
          </div>
          <div className="rounded-xl border bg-card p-4 shadow-card">
            <div className="flex items-center gap-2">
              <ClockIcon className="h-5 w-5 text-warning" />
              <p className="text-sm text-muted-foreground">{tx('Pending')}</p>
            </div>
            <p className="text-2xl font-bold mt-1 text-warning">{stats.pending.toLocaleString()}</p>
          </div>
          <div className="rounded-xl border bg-card p-4 shadow-card">
            <div className="flex items-center gap-2">
              <ArrowPathIcon className="h-5 w-5 text-info" />
              <p className="text-sm text-muted-foreground">{tx('Retrying')}</p>
            </div>
            <p className="text-2xl font-bold mt-1 text-info">{stats.retrying.toLocaleString()}</p>
          </div>
          <div className="rounded-xl border bg-card p-4 shadow-card">
            <div className="flex items-center gap-2">
              <XCircleIcon className="h-5 w-5 text-danger" />
              <p className="text-sm text-muted-foreground">{tx('Failed')}</p>
            </div>
            <p className="text-2xl font-bold mt-1 text-danger">{stats.failed.toLocaleString()}</p>
          </div>
          <div className="rounded-xl border bg-card p-4 shadow-card">
            <div className="flex items-center gap-2">
              <CheckCircleIcon className="h-5 w-5 text-success" />
              <p className="text-sm text-muted-foreground">{tx('Resolved')}</p>
            </div>
            <p className="text-2xl font-bold mt-1 text-success">{stats.resolved.toLocaleString()}</p>
          </div>
        </div>
      )}

      {/* Platform Breakdown */}
      {stats && (
        <div className="rounded-xl border bg-card p-6 shadow-card">
          <h3 className="font-semibold mb-4">{tx('Failures by Platform')}</h3>
          <div className="flex gap-4 flex-wrap">
            {Object.entries(stats.byPlatform).map(([platform, count]) => (
              <div
                key={platform}
                className="flex items-center gap-2 rounded-lg border border-border px-4 py-2"
              >
                <PlatformLogo platform={platform} className="h-6 w-6" />
                <span className="font-medium capitalize">{platform}</span>
                <span className="text-lg font-bold">{count}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-4 p-4 rounded-xl border bg-card">
        <FunnelIcon className="h-5 w-5 text-muted-foreground" />
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as DLQStatus | '')}
          className="px-3 py-2 rounded-lg border bg-background"
        >
          <option value="">{tx('All Statuses')}</option>
          <option value="pending">{tx('Pending')}</option>
          <option value="retrying">{tx('Retrying')}</option>
          <option value="failed">{tx('Failed')}</option>
          <option value="resolved">{tx('Resolved')}</option>
        </select>
        <select
          value={filterPlatform}
          onChange={(e) => setFilterPlatform(e.target.value as Platform | '')}
          className="px-3 py-2 rounded-lg border bg-background"
        >
          <option value="">{tx('All Platforms')}</option>
          <option value="meta">{tx('Meta')}</option>
          <option value="google">{tx('Google')}</option>
          <option value="tiktok">{tx('TikTok')}</option>
          <option value="snapchat">{tx('Snapchat')}</option>
        </select>
      </div>

      {/* Entries Table */}
      <div className="rounded-xl border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-4 py-3 text-start text-sm font-medium">{tx('Event')}</th>
              <th className="px-4 py-3 text-start text-sm font-medium">{tx('Platform')}</th>
              <th className="px-4 py-3 text-start text-sm font-medium">{tx('Error')}</th>
              <th className="px-4 py-3 text-center text-sm font-medium">{tx('Retries')}</th>
              <th className="px-4 py-3 text-center text-sm font-medium">{tx('Status')}</th>
              <th className="px-4 py-3 text-start text-sm font-medium">{tx('First Failed')}</th>
              <th className="px-4 py-3 text-end text-sm font-medium">{tx('Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {entries?.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center">
                  <CheckCircleIcon className="h-12 w-12 mx-auto text-success mb-3" />
                  <p className="text-lg font-medium">{tx('No Failed Events')}</p>
                  <p className="text-muted-foreground">{tx('All CAPI events are being delivered successfully')}</p>
                </td>
              </tr>
            ) : (
              entries?.map((entry) => (
                <tr key={entry.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <p className="font-medium">{entry.eventType}</p>
                    <p className="text-xs text-muted-foreground font-mono">{entry.eventId.slice(0, 12)}...</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2 text-sm capitalize">
                      <PlatformLogo platform={entry.platform} className="h-5 w-5 rounded-md" />
                      {tx(entry.platform)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-sm text-danger truncate max-w-xs">
                      {tx(entry.errorMessage)}
                    </p>
                    {entry.errorCode && (
                      <p className="text-xs text-muted-foreground">{tx('Code: {{errorCode}}', { errorCode: entry.errorCode })}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={cn(
                      'font-medium',
                      entry.retryCount >= entry.maxRetries ? 'text-danger' : ''
                    )}>
                      {entry.retryCount}/{entry.maxRetries}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={cn('px-2 py-1 rounded-full text-xs', statusColors[entry.status])}>
                      {tx(entry.status)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm">
                    {new Date(entry.firstFailedAt).toLocaleString(dateLocale())}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button
                        onClick={() => {
                          setSelectedEntry(entry)
                          setShowPayloadModal(true)
                        }}
                        className="p-2 rounded hover:bg-muted"
                        title={tx('View Payload')}
                      >
                        <EyeIcon className="h-4 w-4" />
                      </button>
                      {entry.status !== 'resolved' && (
                        <button
                          onClick={() => retryEntry.mutate(entry.id)}
                          disabled={retryEntry.isPending}
                          className="p-2 rounded hover:bg-muted text-info"
                          title={tx('Retry')}
                        >
                          <ArrowPathIcon className={cn('h-4 w-4', retryEntry.isPending && 'animate-spin')} />
                        </button>
                      )}
                      {entry.status !== 'resolved' && (
                        <button
                          onClick={() => handleResolve(entry)}
                          className="p-2 rounded hover:bg-muted text-success"
                          title={tx('Mark Resolved')}
                        >
                          <CheckCircleIcon className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        onClick={() => handleDelete(entry)}
                        className="p-2 rounded hover:bg-muted text-danger"
                        title={tx('Delete')}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      {/* Payload Modal */}
      {showPayloadModal && selectedEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-card rounded-xl shadow-lg max-w-2xl w-full mx-4 max-h-[80vh] overflow-hidden">
            <div className="p-4 border-b flex items-center justify-between">
              <h3 className="font-semibold">{tx('Event Payload')}</h3>
              <button
                onClick={() => setShowPayloadModal(false)}
                className="p-2 rounded hover:bg-muted"
              >
                <XCircleIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 overflow-auto max-h-[60vh]">
              <div className="mb-4">
                <p className="text-sm text-muted-foreground">{tx('Event ID')}</p>
                <p className="font-mono text-sm">{selectedEntry.eventId}</p>
              </div>
              <div className="mb-4">
                <p className="text-sm text-muted-foreground">{tx('Event Type')}</p>
                <p className="font-medium">{selectedEntry.eventType}</p>
              </div>
              <div className="mb-4">
                <p className="text-sm text-muted-foreground">{tx('Error Message')}</p>
                <p className="text-danger">{tx(selectedEntry.errorMessage)}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-2">{tx('Payload')}</p>
                <pre className="bg-muted rounded-lg p-4 overflow-auto text-xs font-mono">
                  {JSON.stringify(selectedEntry.payload, null, 2)}
                </pre>
              </div>
            </div>
            <div className="p-4 border-t flex justify-end gap-2">
              <button
                onClick={() => setShowPayloadModal(false)}
                className="px-4 py-2 rounded-lg border hover:bg-muted"
              >
                {tx('Close')}
              </button>
              <button
                onClick={() => {
                  retryEntry.mutate(selectedEntry.id)
                  setShowPayloadModal(false)
                }}
                disabled={selectedEntry.status === 'resolved'}
                className="px-4 py-2 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {tx('Retry Event')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
