/**
 * Stratum AI - API Hooks
 *
 * Centralized barrel file that re-exports all API hooks
 * and adds new hooks for superadmin endpoints.
 */

import { useQuery } from '@tanstack/react-query'
import { apiClient, ApiResponse } from './client'

// =============================================================================
// Re-exports from other API files
// =============================================================================

// EMQ V2 hooks
export {
  useEmqScore,
  useEmqScores,
  useConfidence,
  useEmqPlaybook,
  useUpdatePlaybookItem,
  useEmqIncidents,
  useEmqImpact,
  useEmqVolatility,
  useAutopilotState,
  useUpdateAutopilotMode,
  useEmqBenchmarks,
  useEmqPortfolio,
} from './emqV2'

// Admin hooks
export {
  useUsers,
  useUser,
  useCreateUser,
  useUpdateUser,
  useDeleteUser,
  useResetUserPassword,
  useTenants,
  useTenant,
  useCreateTenant,
  useUpdateTenant,
  useDeleteTenant,
  useSuspendTenant,
  useReactivateTenant,
  useTenantUsers,
} from './admin'

// Superadmin Analytics hooks
export {
  usePlatformOverview,
  useTenantProfitability,
  useSignalHealthTrends,
  useActionsAnalytics,
} from './superadminAnalytics'

// Competitors hooks
export {
  useCompetitors,
  useCompetitor,
  useCreateCompetitor,
  useUpdateCompetitor,
  useDeleteCompetitor,
  useRefreshCompetitor,
  useScanCompetitor,
} from './competitors'

// Predictions hooks
export {
  useLivePredictions,
  usePredictionAlerts,
  useBudgetOptimization,
} from './predictions'

// Insights hooks
export {
  useInsights,
  useRecommendations,
  useAnomalies,
  useKPIs,
} from './insights'

// Trust Layer hooks
export {
  useSignalHealth,
  useSignalHealthHistory,
  useAttributionVariance,
  useTrustStatus,
} from './trustLayer'

// Autopilot hooks
export {
  useAutopilotStatus,
  useAutopilotActions,
  useActionsSummary,
  useAutopilotAction,
  useQueueAction,
  useApproveAction,
  useApproveAllActions,
  useDismissAction,
} from './autopilot'

// Campaigns hooks
export {
  useCampaigns,
  useCampaign,
  useCreateCampaign,
  useUpdateCampaign,
  useDeleteCampaign,
  useCampaignMetrics,
  useSyncCampaign,
  useBulkUpdateCampaignStatus,
  usePauseCampaign,
  useActivateCampaign,
} from './campaigns'

// Assets hooks
export {
  useAssets,
  useAsset,
  useCreateAsset,
  useUploadAsset,
  useUpdateAsset,
  useDeleteAsset,
  useAssetFolders,
  useCreateFolder,
  useFatiguedAssets,
  useCalculateFatigue,
  useBulkDeleteAssets,
  useBulkTagAssets,
} from './assets'

// Rules hooks
export {
  useRules,
  useRule,
  useCreateRule,
  useUpdateRule,
  useDeleteRule,
  useToggleRule,
  useDuplicateRule,
  useExecuteRule,
  useRuleExecutions,
  useRuleTemplates,
  useValidateConditions,
} from './rules'

// Feature flags hooks
export {
  useFeatureFlags,
  useUpdateFeatureFlags,
  useSuperadminFeatureFlags,
  useSuperadminUpdateFeatureFlags,
  useSuperadminResetFeatureFlags,
} from './featureFlags'

// GDPR hooks (exclude useAuditLogs since we have our own)
export {
  useExportData,
  useExportStatus,
  useExportHistory,
  useAnonymizeData,
  useAnonymizationStatus,
  useConsentRecords,
  useUpdateConsent,
  useDataCategories,
  useRequestDeletion,
  useCancelDeletion,
} from './gdpr'

// CRM/HubSpot Integration hooks
export {
  useCRMConnections,
  useTriggerCRMSync,
  useCRMContacts,
  useCRMDeals,
  usePipelineSummary,
  useWritebackConfig,
  useUpdateWritebackConfig,
} from './crm'

// Pacing & Forecasting hooks
export {
  useTargets,
  useTarget,
  useCreateTarget,
  useUpdateTarget,
  useDeleteTarget,
  usePacingStatus,
  useAllPacingStatus,
  usePacingSummary,
  useDailyKPIs,
  useForecast,
  useMetricForecast,
  useGenerateForecast,
  usePacingAlerts,
  useAcknowledgeAlert,
  useResolveAlert,
  useDismissAlert,
  useAlertStats,
} from './pacing'

// Profit ROAS hooks
export {
  useProducts,
  useProduct,
  useCreateProduct,
  useUpdateProduct,
  useDeleteProduct,
  useImportProducts,
  useProductMargins,
  useSetProductMargin,
  useMarginRules,
  useMarginRule,
  useCreateMarginRule,
  useUpdateMarginRule,
  useDeleteMarginRule,
  useUploadCOGS,
  useCOGSUploads,
  useCOGSUpload,
  useDailyProfitMetrics,
  useProfitSummary,
  useGenerateProfitReport,
  useProfitReports,
  useProfitReport,
  useTrueROAS,
} from './profit'

// Attribution hooks
export {
  useAttributionSummary,
  useDailyAttributedRevenue,
  useChannelTransitions,
  useTopConversionPaths,
  useAssistedConversions,
  useTimeLagReport,
  useTrainedModels,
  useTrainedModel,
  useTrainMarkovModel,
  useTrainShapleyModel,
  useCompareModels,
  useArchiveModel,
  useActivateModel,
} from './attribution'

// Reporting hooks
export {
  useReportTemplates,
  useReportTemplate,
  useCreateReportTemplate,
  useUpdateReportTemplate,
  useDeleteReportTemplate,
  useReportSchedules,
  useReportSchedule,
  useCreateReportSchedule,
  useUpdateReportSchedule,
  useDeleteReportSchedule,
  usePauseReportSchedule,
  useResumeReportSchedule,
  useGenerateReport,
  useReportExecutions,
  useReportExecution,
  useDeliveryStatus,
  useDeliveryChannelConfigs,
  useUpdateDeliveryChannelConfig,
  useVerifyDeliveryChannel,
} from './reporting'

// Tenant Dashboard hooks
export {
  useUpdateTenantSettings,
} from './hooks/useTenantDashboard'

// =============================================================================
// Tenant Overview Hooks (for tenant dashboard)
// =============================================================================

/**
 * Get tenant overview KPIs for the dashboard.
 *
 * Adapts the flat `/tenant/{id}/dashboard/overview` payload into the
 * `{ kpis }` shape this hook's consumers expect. (The previous
 * `/analytics/tenant-overview` endpoint returns a LIST of tenants, which
 * crashed every consumer that read `data.kpis` off it.)
 */
export function useTenantOverview(tenantId: number) {
  return useQuery({
    queryKey: ['tenant', 'overview', tenantId],
    queryFn: async () => {
      const response = await apiClient.get<ApiResponse<{
        total_spend: number
        total_revenue: number
        portfolio_roas: number
        avg_cpa: number
      }>>(`/tenant/${tenantId}/dashboard/overview`)
      const overview = response.data.data
      return {
        kpis: {
          total_spend: overview.total_spend,
          total_revenue: overview.total_revenue,
          roas: overview.portfolio_roas,
          cpa: overview.avg_cpa,
        },
      }
    },
    enabled: !!tenantId,
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  })
}

export interface TenantRecommendation {
  type: string
  priority: string
  title: string
  description: string
  entity_id?: string | null
  /** Raw engine values such as { scaling_score }, not a forecast. */
  expected_impact?: Record<string, unknown> | null
}

/**
 * Get tenant recommendations
 */
export function useTenantRecommendations(tenantId: number, options?: { limit?: number }) {
  return useQuery({
    queryKey: ['tenant', 'recommendations', tenantId, options],
    queryFn: async () => {
      const params = options?.limit ? `?limit=${options.limit}` : ''
      const response = await apiClient.get<ApiResponse<{
        recommendations: TenantRecommendation[]
        total: number
      }>>(`/insights/tenant/${tenantId}/recommendations${params}`)
      return response.data.data
    },
    staleTime: 60 * 1000,
  })
}

// =============================================================================
// Superadmin Dashboard Types
// =============================================================================

// These match backend/app/api/v1/endpoints/superadmin.py. A null figure is one
// the backend does not measure yet: show it as unavailable, never as 0.

export interface RevenueMetrics {
  mrr: number
  arr: number
  arpa: number
  active_tenants: number
  trial_tenants: number
  total_tenants: number
}

export interface TenantPortfolioItem {
  id: number
  name: string
  slug: string
  plan: string
  status: string
  mrr: number
  users_count: number
  users_limit: number
  campaigns_count: number
  churn_risk: number | null
  created_at: string
}

export interface SystemHealthMetrics {
  pipeline: { success_rate_24h: number | null; jobs_failed_24h: number | null }
  api: {
    requests_24h: number | null
    error_rate: number | null
    latency_p50_ms: number | null
  }
  queue: { depth: number }
  platforms: Record<string, { status: string; success_rate: number | null }>
  resources: {
    cpu_percent: number | null
    memory_percent: number | null
    disk_percent: number | null
  }
  services: Record<string, string>
}

export interface ChurnRisk {
  tenant_id: number
  tenant_name: string
  plan: string
  risk_score: number
  risk_factors: string[]
  mrr_at_risk: number
}

export interface TenantUsage {
  tenant_id: number
  tenant_name: string
  plan: string
  usage: Record<'users' | 'campaigns' | 'connectors', { current: number; limit: number }>
}

export interface AuditLogEntry {
  id: string | number
  timestamp: string | null
  tenant_id: number | null
  user_id: number | null
  user_email: string | null
  action: string
  resource_type: string | null
  resource_id: string | null
  details: Record<string, unknown> | string | null
  ip_address: string | null
  success: boolean
  error_message: string | null
}

export interface AuditLogFilters {
  start_date?: string
  end_date?: string
  action?: string
  skip?: number
  limit?: number
}

export interface AuditLogPage {
  logs: AuditLogEntry[]
  total: number
  /** Set when the log could not be read. */
  message?: string
}

export interface BillingPlan {
  id: string
  name: string
  display_name?: string
  tier: string
  price: number
  billing_period?: string
  limits?: { max_users?: number; max_campaigns?: number; max_connectors?: number }
}

export interface BillingInvoice {
  id: string | number
  invoice_number: string | null
  tenant_name: string | null
  total: number
  currency: string | null
  status: string
  due_date: string | null
  paid_at: string | null
}

export interface BillingSubscription {
  id: string | number
  tenant_name: string | null
  plan_id: string
  plan_name: string | null
  status: string
  current_period_start: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean | null
}

// =============================================================================
// Superadmin API Functions
// =============================================================================

export const superadminApi = {
  getRevenue: async (): Promise<RevenueMetrics> => {
    const response = await apiClient.get<ApiResponse<RevenueMetrics>>('/superadmin/revenue')
    return response.data.data
  },

  getTenantsPortfolio: async (): Promise<{ tenants: TenantPortfolioItem[]; total: number }> => {
    const response = await apiClient.get<
      ApiResponse<{ tenants: TenantPortfolioItem[]; total: number }>
    >('/superadmin/tenants/portfolio', { params: { limit: 100 } })
    return response.data.data
  },

  getTenantUsage: async (tenantId: number): Promise<TenantUsage> => {
    const response = await apiClient.get<ApiResponse<TenantUsage>>(
      `/superadmin/tenants/${tenantId}/usage`
    )
    return response.data.data
  },

  getSystemHealth: async (): Promise<SystemHealthMetrics> => {
    const response = await apiClient.get<ApiResponse<SystemHealthMetrics>>(
      '/superadmin/system/health'
    )
    return response.data.data
  },

  getChurnRisks: async (params?: { min_risk?: number; limit?: number }): Promise<ChurnRisk[]> => {
    const response = await apiClient.get<ApiResponse<{ at_risk_tenants: ChurnRisk[] }>>(
      '/superadmin/churn/risks',
      { params }
    )
    return response.data.data.at_risk_tenants
  },

  // Audit Logs
  getAuditLogs: async (params?: AuditLogFilters): Promise<AuditLogPage> => {
    const response = await apiClient.get<ApiResponse<AuditLogPage>>('/superadmin/audit', { params })
    return response.data.data
  },

  getBillingPlans: async (): Promise<BillingPlan[]> => {
    const response = await apiClient.get<ApiResponse<{ plans: BillingPlan[] }>>(
      '/superadmin/billing/plans'
    )
    return response.data.data.plans
  },

  getBillingInvoices: async (): Promise<BillingInvoice[]> => {
    const response = await apiClient.get<ApiResponse<{ invoices: BillingInvoice[] }>>(
      '/superadmin/billing/invoices',
      { params: { limit: 100 } }
    )
    return response.data.data.invoices
  },

  getBillingSubscriptions: async (): Promise<BillingSubscription[]> => {
    const response = await apiClient.get<ApiResponse<{ subscriptions: BillingSubscription[] }>>(
      '/superadmin/billing/subscriptions',
      { params: { limit: 100 } }
    )
    return response.data.data.subscriptions
  },
}

// =============================================================================
// Superadmin React Query Hooks
// =============================================================================

/** Every tenant with its plan, status and usage counts */
export function useSuperAdminTenants() {
  return useQuery({
    queryKey: ['superadmin', 'tenants'],
    queryFn: superadminApi.getTenantsPortfolio,
    staleTime: 30 * 1000,
  })
}

/** One tenant's usage against its plan limits */
export function useTenantUsage(tenantId: number) {
  return useQuery({
    queryKey: ['superadmin', 'tenants', tenantId, 'usage'],
    queryFn: () => superadminApi.getTenantUsage(tenantId),
    enabled: !!tenantId,
    staleTime: 60 * 1000,
  })
}

/** Platform revenue */
export function useRevenue() {
  return useQuery({
    queryKey: ['superadmin', 'revenue'],
    queryFn: superadminApi.getRevenue,
    staleTime: 60 * 1000,
  })
}

/** System health; unmeasured figures are null */
export function useSystemHealth() {
  return useQuery({
    queryKey: ['superadmin', 'system', 'health'],
    queryFn: superadminApi.getSystemHealth,
    staleTime: 30 * 1000,
    refetchInterval: 30 * 1000, // Refresh every 30 seconds
  })
}

/** Tenants at risk of churning */
export function useChurnRisks(params?: { min_risk?: number; limit?: number }) {
  return useQuery({
    queryKey: ['superadmin', 'churn', 'risks', params],
    queryFn: () => superadminApi.getChurnRisks(params),
    staleTime: 5 * 60 * 1000,
  })
}

/**
 * Get audit logs
 */
export function useAuditLogs(params?: AuditLogFilters) {
  return useQuery({
    queryKey: ['superadmin', 'audit', params],
    queryFn: () => superadminApi.getAuditLogs(params),
    staleTime: 30 * 1000,
  })
}

/** Billing plans */
export function useBillingPlans() {
  return useQuery({
    queryKey: ['superadmin', 'billing', 'plans'],
    queryFn: superadminApi.getBillingPlans,
    staleTime: 5 * 60 * 1000,
  })
}

/** Invoices across tenants */
export function useBillingInvoices() {
  return useQuery({
    queryKey: ['superadmin', 'billing', 'invoices'],
    queryFn: superadminApi.getBillingInvoices,
    staleTime: 60 * 1000,
  })
}

/** Subscriptions across tenants */
export function useBillingSubscriptions() {
  return useQuery({
    queryKey: ['superadmin', 'billing', 'subscriptions'],
    queryFn: superadminApi.getBillingSubscriptions,
    staleTime: 60 * 1000,
  })
}

