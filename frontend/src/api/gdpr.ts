/**
 * Stratum AI - GDPR Compliance API
 *
 * GDPR data management, export, anonymization, and audit logs
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient, ApiResponse, PaginatedResponse } from './client'

// Types
export type AuditAction =
  | 'login'
  | 'logout'
  | 'data_export'
  | 'data_delete'
  | 'consent_update'
  | 'user_create'
  | 'user_update'
  | 'user_delete'
  | 'campaign_create'
  | 'campaign_update'
  | 'campaign_delete'
  | 'settings_update'

export interface AuditLog {
  id: string
  userId: number
  userName: string
  tenantId: number | null
  action: AuditAction
  resourceType: string
  resourceId: string | null
  details: Record<string, unknown>
  ipAddress: string
  userAgent: string
  createdAt: string
}

export interface DataExportRequest {
  id: string
  userId: number
  status: 'pending' | 'processing' | 'completed' | 'failed'
  format: 'json' | 'csv'
  downloadUrl: string | null
  expiresAt: string | null
  createdAt: string
  completedAt: string | null
}

export interface ConsentRecord {
  id: string
  userId: number
  consentType: string
  granted: boolean
  grantedAt: string
  revokedAt: string | null
  ipAddress: string
  source: string
}

export interface AnonymizationRequest {
  id: string
  userId: number
  status: 'pending' | 'processing' | 'completed' | 'failed'
  scope: 'full' | 'partial'
  dataCategories: string[]
  createdAt: string
  completedAt: string | null
  error: string | null
}

export type DeletionRequestStatus = 'pending' | 'completed' | 'rejected' | 'cancelled'

export interface DeletionRequest {
  id: number
  status: DeletionRequestStatus
  created_at: string
  due_at: string
  decided_at: string | null
  decision_note: string | null
}

export interface AdminDeletionRequest extends DeletionRequest {
  user_id: number
  /** Null once the account is erased. */
  user_email: string | null
  user_name: string | null
}

export type DeletionDecision =
  | { id: number; approve: true }
  | { id: number; approve: false; note: string }

export interface AuditLogFilters {
  userId?: number
  tenantId?: number
  action?: AuditAction
  resourceType?: string
  startDate?: string
  endDate?: string
  skip?: number
  limit?: number
}

// API Functions
export const gdprApi = {
  /**
   * Download everything held about the signed-in user.
   *
   * The API answers with the file itself, always as JSON.
   */
  downloadExport: async (): Promise<void> => {
    const me = await apiClient.get<ApiResponse<{ id: number }>>('/users/me')
    const response = await apiClient.post<Blob>(
      '/gdpr/export',
      { user_id: me.data.data.id, format: 'json' },
      { responseType: 'blob' }
    )
    const url = URL.createObjectURL(response.data)
    const link = document.createElement('a')
    link.href = url
    link.download = `user_data_export_${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  },

  /**
   * Get export status
   */
  getExportStatus: async (id: string): Promise<DataExportRequest> => {
    const response = await apiClient.get<ApiResponse<DataExportRequest>>(
      `/gdpr/export/${id}`
    )
    return response.data.data
  },

  /**
   * Get all export requests for user
   */
  getExportHistory: async (): Promise<DataExportRequest[]> => {
    const response = await apiClient.get<ApiResponse<DataExportRequest[]>>('/gdpr/export')
    return response.data.data
  },

  /**
   * Request data anonymization
   */
  requestAnonymization: async (
    scope: 'full' | 'partial',
    dataCategories?: string[]
  ): Promise<AnonymizationRequest> => {
    const response = await apiClient.post<ApiResponse<AnonymizationRequest>>(
      '/gdpr/anonymize',
      { scope, data_categories: dataCategories }
    )
    return response.data.data
  },

  /**
   * Get anonymization status
   */
  getAnonymizationStatus: async (id: string): Promise<AnonymizationRequest> => {
    const response = await apiClient.get<ApiResponse<AnonymizationRequest>>(
      `/gdpr/anonymize/${id}`
    )
    return response.data.data
  },

  /**
   * Get audit logs (admin only)
   */
  getAuditLogs: async (filters: AuditLogFilters = {}): Promise<PaginatedResponse<AuditLog>> => {
    const response = await apiClient.get<ApiResponse<PaginatedResponse<AuditLog>>>(
      '/gdpr/audit-logs',
      { params: filters }
    )
    return response.data.data
  },

  /**
   * Get user's consent records
   */
  getConsentRecords: async (userId?: number): Promise<ConsentRecord[]> => {
    const params = userId ? { user_id: userId } : {}
    const response = await apiClient.get<ApiResponse<ConsentRecord[]>>(
      '/gdpr/consent',
      { params }
    )
    return response.data.data
  },

  /**
   * Update consent
   */
  updateConsent: async (
    consentType: string,
    granted: boolean
  ): Promise<ConsentRecord> => {
    const response = await apiClient.post<ApiResponse<ConsentRecord>>(
      '/gdpr/consent',
      { consent_type: consentType, granted }
    )
    return response.data.data
  },

  /**
   * Get data categories available for export/anonymization
   */
  getDataCategories: async (): Promise<{ id: string; name: string; description: string }[]> => {
    const response = await apiClient.get<ApiResponse<{ id: string; name: string; description: string }[]>>(
      '/gdpr/data-categories'
    )
    return response.data.data
  },

  /** Ask for the signed-in user's account to be deleted. An admin decides. */
  requestDeletion: async (): Promise<DeletionRequest> => {
    const response = await apiClient.post<ApiResponse<DeletionRequest>>('/gdpr/delete')
    return response.data.data
  },

  /** The signed-in user's latest deletion request, or null. */
  getMyDeletionRequest: async (): Promise<DeletionRequest | null> => {
    const response = await apiClient.get<ApiResponse<DeletionRequest | null>>('/gdpr/delete')
    return response.data.data ?? null
  },

  cancelDeletion: async (): Promise<DeletionRequest> => {
    const response = await apiClient.delete<ApiResponse<DeletionRequest>>('/gdpr/delete')
    return response.data.data
  },

  /** Every deletion request in the organization (admin only). */
  getDeletionRequests: async (): Promise<AdminDeletionRequest[]> => {
    const response = await apiClient.get<ApiResponse<AdminDeletionRequest[]>>(
      '/gdpr/deletion-requests'
    )
    return response.data.data
  },

  /** Approving erases the account at once. */
  decideDeletion: async (decision: DeletionDecision): Promise<AdminDeletionRequest> => {
    const url = `/gdpr/deletion-requests/${decision.id}`
    const response = decision.approve
      ? await apiClient.post<ApiResponse<AdminDeletionRequest>>(`${url}/approve`, {
          confirmation: 'CONFIRM_DELETE',
        })
      : await apiClient.post<ApiResponse<AdminDeletionRequest>>(`${url}/reject`, {
          note: decision.note,
        })
    return response.data.data
  },
}

// React Query Hooks

export function useExportData() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: gdprApi.downloadExport,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gdpr', 'exports'] })
    },
  })
}

export function useExportStatus(id: string) {
  return useQuery({
    queryKey: ['gdpr', 'exports', id],
    queryFn: () => gdprApi.getExportStatus(id),
    enabled: !!id,
    refetchInterval: (query) => {
      const data = query.state.data
      if (data?.status === 'completed' || data?.status === 'failed') {
        return false
      }
      return 5000 // Poll every 5 seconds while processing
    },
  })
}

export function useExportHistory() {
  return useQuery({
    queryKey: ['gdpr', 'exports'],
    queryFn: gdprApi.getExportHistory,
  })
}

export function useAnonymizeData() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ scope, dataCategories }: { scope: 'full' | 'partial'; dataCategories?: string[] }) =>
      gdprApi.requestAnonymization(scope, dataCategories),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gdpr', 'anonymization'] })
    },
  })
}

export function useAnonymizationStatus(id: string) {
  return useQuery({
    queryKey: ['gdpr', 'anonymization', id],
    queryFn: () => gdprApi.getAnonymizationStatus(id),
    enabled: !!id,
    refetchInterval: (query) => {
      const data = query.state.data
      if (data?.status === 'completed' || data?.status === 'failed') {
        return false
      }
      return 5000
    },
  })
}

export function useAuditLogs(filters: AuditLogFilters = {}) {
  return useQuery({
    queryKey: ['gdpr', 'audit-logs', filters],
    queryFn: () => gdprApi.getAuditLogs(filters),
    staleTime: 30 * 1000,
  })
}

export function useConsentRecords(userId?: number) {
  return useQuery({
    queryKey: ['gdpr', 'consent', userId],
    queryFn: () => gdprApi.getConsentRecords(userId),
  })
}

export function useUpdateConsent() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ consentType, granted }: { consentType: string; granted: boolean }) =>
      gdprApi.updateConsent(consentType, granted),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gdpr', 'consent'] })
    },
  })
}

export function useDataCategories() {
  return useQuery({
    queryKey: ['gdpr', 'data-categories'],
    queryFn: gdprApi.getDataCategories,
    staleTime: 10 * 60 * 1000, // 10 minutes
  })
}

const DELETION_KEY = ['gdpr', 'deletion']

export function useMyDeletionRequest() {
  return useQuery({
    queryKey: [...DELETION_KEY, 'mine'],
    queryFn: gdprApi.getMyDeletionRequest,
  })
}

export function useDeletionRequests() {
  return useQuery({
    queryKey: [...DELETION_KEY, 'all'],
    queryFn: gdprApi.getDeletionRequests,
  })
}

export function useRequestDeletion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: gdprApi.requestDeletion,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DELETION_KEY }),
  })
}

export function useCancelDeletion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: gdprApi.cancelDeletion,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DELETION_KEY }),
  })
}

export function useDecideDeletion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: gdprApi.decideDeletion,
    // Also after a refusal: another admin may have decided first.
    onSettled: () => queryClient.invalidateQueries({ queryKey: DELETION_KEY }),
  })
}
