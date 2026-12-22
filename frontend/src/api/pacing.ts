/**
 * Stratum AI - Pacing & Forecasting API
 *
 * Handles targets, pacing calculations, forecasts, and alerts.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient, ApiResponse } from './client'

// =============================================================================
// Types (aligned with backend/app/models/pacing.py and endpoints/pacing.py)
// =============================================================================

export type TargetPeriod = 'monthly' | 'quarterly' | 'yearly' | 'custom'
export type TargetMetric =
  | 'spend'
  | 'revenue'
  | 'roas'
  | 'conversions'
  | 'leads'
  | 'pipeline_value'
  | 'won_revenue'
  | 'cpa'
  | 'cpl'
export type AlertSeverity = 'info' | 'warning' | 'critical'
export type AlertType =
  | 'underpacing_spend'
  | 'overpacing_spend'
  | 'roas_below_target'
  | 'conversions_below_target'
  | 'revenue_below_target'
  | 'pipeline_below_target'
  | 'pacing_cliff'
  | 'budget_exhaustion'
export type AlertStatus = 'active' | 'acknowledged' | 'resolved' | 'dismissed'

/** A target. The list route returns the core fields; GET /targets/{id} adds the rest. */
export interface Target {
  id: string
  name: string
  description?: string | null
  metricType: TargetMetric
  targetValue: number
  periodType: TargetPeriod
  periodStart: string
  periodEnd: string
  platform: string | null
  accountId: string | null
  campaignId: string | null
  isActive: boolean
  minValue?: number | null
  maxValue?: number | null
  warningThresholdPct?: number
  criticalThresholdPct?: number
  notifySlack?: boolean
  notifyEmail?: boolean
  notifyWhatsapp?: boolean
  /** User IDs; targets saved before recipients became user IDs may hold old addresses. */
  notificationRecipients?: Array<number | string> | null
  createdAt?: string
  updatedAt?: string
}

export interface DailyKPI {
  id: string
  tenantId: number
  date: string
  platform: string | null
  campaignId: string | null
  spend: number
  revenue: number
  conversions: number
  impressions: number
  clicks: number
  roas: number | null
  cpa: number | null
  ctr: number | null
}

/** Pacing state, in the order the backend summary counts it: will_miss > at_risk > on_track. */
export type PacingState = 'on_track' | 'at_risk' | 'will_miss'

export interface PacingStatus {
  targetId: string
  targetName: string
  metricType: TargetMetric
  targetValue: number
  status: PacingState
  /** Period-to-date actual. */
  currentValue: number
  /** Period-to-date value expected if pacing were linear. */
  expectedValue: number
  /** Actual as a % of expected-to-date. */
  pacingPct: number
  /** Actual as a % of the full target. */
  completionPct: number
  projectedValue: number
  projectedLower: number
  projectedUpper: number
  daysElapsed: number
  daysRemaining: number
  dailyAverage: number
  dailyNeeded: number
}

export interface PacingAlert {
  id: string
  targetId: string | null
  alertType: AlertType
  severity: AlertSeverity
  status: AlertStatus
  title: string
  message: string
  pacingDate: string
  currentValue: number | null
  targetValue: number | null
  projectedValue: number | null
  deviationPct: number | null
  daysRemaining: number | null
  platform: string | null
  campaignId: string | null
  createdAt: string
}

export interface PacingAlertStats {
  total: number
  active: number
  acknowledged: number
  resolved: number
  dismissed: number
  bySeverity: Partial<Record<AlertSeverity, number>>
  byType: Partial<Record<AlertType, number>>
}

export interface Forecast {
  id: string
  tenantId: number
  targetId?: string | null
  metricType: TargetMetric
  platform?: string | null
  campaignId?: string | null
  forecastDate: string
  generatedAt: string | null
  horizon: number
  predictions: ForecastPrediction[]
  modelType: string
  accuracy?: number | null
  confidenceLevel: number
}

export interface ForecastPrediction {
  date: string
  predicted: number
  lowerBound: number
  upperBound: number
  confidencePct: number
}

/** Counts of active targets whose period includes the as-of date. */
export interface PacingSummary {
  asOfDate: string
  total: number
  onTrack: number
  atRisk: number
  willMiss: number
}

export interface CreateTargetRequest {
  name: string
  description?: string
  metricType: TargetMetric
  targetValue: number
  periodType: TargetPeriod
  periodStart: string
  periodEnd: string
  platform?: string
  accountId?: string
  campaignId?: string
  minValue?: number
  maxValue?: number
  warningThresholdPct?: number
  criticalThresholdPct?: number
  notifySlack?: boolean
  notifyEmail?: boolean
  notifyWhatsapp?: boolean
  /** User IDs of active members of this workspace. */
  notificationRecipients?: number[]
}

/** Fields PATCH /pacing/targets/{id} accepts. */
export interface UpdateTargetRequest {
  name?: string
  description?: string
  targetValue?: number
  minValue?: number
  maxValue?: number
  warningThresholdPct?: number
  criticalThresholdPct?: number
  isActive?: boolean
  notifySlack?: boolean
  notifyEmail?: boolean
  notifyWhatsapp?: boolean
  /** User IDs of active members of this workspace. */
  notificationRecipients?: number[]
}

// =============================================================================
// Backend payload mapping
// Most pacing routes answer with {status, ...} in snake_case; the forecast
// and daily-KPI routes use the ApiResponse envelope in camelCase.
// =============================================================================

type Raw = Record<string, any>

const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** camelCase request object -> snake_case, dropping undefined values. */
function toSnake(obj: object): Raw {
  const out: Raw = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[snake(k)] = v
  }
  return out
}

function mapTarget(t: Raw): Target {
  const target: Target = {
    id: t.id,
    name: t.name,
    metricType: t.metric_type,
    targetValue: t.target_value,
    periodType: t.period_type,
    periodStart: t.period_start,
    periodEnd: t.period_end,
    platform: t.platform ?? null,
    accountId: t.account_id ?? null,
    campaignId: t.campaign_id ?? null,
    isActive: t.is_active,
  }
  const optional: Array<[keyof Target, string]> = [
    ['description', 'description'],
    ['minValue', 'min_value'],
    ['maxValue', 'max_value'],
    ['warningThresholdPct', 'warning_threshold_pct'],
    ['criticalThresholdPct', 'critical_threshold_pct'],
    ['notifySlack', 'notify_slack'],
    ['notifyEmail', 'notify_email'],
    ['notifyWhatsapp', 'notify_whatsapp'],
    ['notificationRecipients', 'notification_recipients'],
    ['createdAt', 'created_at'],
    ['updatedAt', 'updated_at'],
  ]
  for (const [key, raw] of optional) {
    if (raw in t) (target as unknown as Raw)[key] = t[raw]
  }
  return target
}

function pacingState(flags: Raw | undefined): PacingState {
  if (flags?.will_miss) return 'will_miss'
  if (flags?.at_risk) return 'at_risk'
  if (flags?.on_track) return 'on_track'
  return 'at_risk'
}

/** One target's pacing, or null when the backend has none (inactive, not started, ended). */
function mapPacing(p: Raw): PacingStatus | null {
  if (p?.status !== 'success') return null
  return {
    targetId: p.target_id,
    targetName: p.target_name,
    metricType: p.metric_type,
    targetValue: p.target_value,
    status: pacingState(p.status_flags),
    currentValue: p.mtd.actual,
    expectedValue: p.mtd.expected,
    pacingPct: p.pacing.pct,
    completionPct: p.pacing.completion_pct,
    projectedValue: p.projection.eom,
    projectedLower: p.projection.lower,
    projectedUpper: p.projection.upper,
    daysElapsed: p.period.days_elapsed,
    daysRemaining: p.period.days_remaining,
    dailyAverage: p.daily.average,
    dailyNeeded: p.daily.needed,
  }
}

function toStatuses(all: Raw): PacingStatus[] {
  return (all.targets ?? [])
    .map(mapPacing)
    .filter((p: PacingStatus | null): p is PacingStatus => p !== null)
}

function toSummary(all: Raw): PacingSummary {
  const s = all.summary ?? {}
  return {
    asOfDate: all.as_of_date,
    total: s.total ?? 0,
    onTrack: s.on_track ?? 0,
    atRisk: s.at_risk ?? 0,
    willMiss: s.will_miss ?? 0,
  }
}

/** /status and /summary are one backend handler that forecasts every target; fetch it once. */
const allPacingQuery = {
  queryKey: ['pacing', 'all'] as const,
  queryFn: async (): Promise<Raw> => (await apiClient.get<Raw>('/pacing/status')).data,
  refetchInterval: 60000,
}

function mapAlert(a: Raw): PacingAlert {
  return {
    id: a.id,
    targetId: a.target_id ?? null,
    alertType: a.alert_type,
    severity: a.severity,
    status: a.status,
    title: a.title,
    message: a.message,
    pacingDate: a.pacing_date,
    currentValue: a.current_value ?? null,
    targetValue: a.target_value ?? null,
    projectedValue: a.projected_value ?? null,
    deviationPct: a.deviation_pct ?? null,
    daysRemaining: a.days_remaining ?? null,
    platform: a.platform ?? null,
    campaignId: a.campaign_id ?? null,
    createdAt: a.created_at,
  }
}

// =============================================================================
// API Functions
// =============================================================================

export const pacingApi = {
  // Targets
  /** Active targets only, unless includeInactive is set (then all targets). */
  getTargets: async (params?: {
    includeInactive?: boolean
    metricType?: TargetMetric
    periodType?: TargetPeriod
    platform?: string
  }): Promise<Target[]> => {
    const query = toSnake({
      active_only: params?.includeInactive ? false : undefined,
      metric_type: params?.metricType,
      period_type: params?.periodType,
      platform: params?.platform,
    })
    const response = await apiClient.get<Raw>('/pacing/targets', { params: query })
    return (response.data.targets ?? []).map(mapTarget)
  },

  getTarget: async (targetId: string): Promise<Target> => {
    const response = await apiClient.get<Raw>(`/pacing/targets/${targetId}`)
    return mapTarget(response.data.target)
  },

  createTarget: async (data: CreateTargetRequest): Promise<{ id: string }> => {
    const response = await apiClient.post<Raw>('/pacing/targets', toSnake(data))
    return { id: response.data.target.id }
  },

  updateTarget: async (targetId: string, data: UpdateTargetRequest): Promise<{ id: string }> => {
    const response = await apiClient.patch<Raw>(`/pacing/targets/${targetId}`, toSnake(data))
    return { id: response.data.target.id }
  },

  deleteTarget: async (targetId: string): Promise<void> => {
    await apiClient.delete(`/pacing/targets/${targetId}`)
  },

  // Pacing
  getPacingStatus: async (targetId: string): Promise<PacingStatus | null> => {
    const response = await apiClient.get<Raw>(`/pacing/targets/${targetId}/pacing`)
    return mapPacing(response.data)
  },

  getAllPacingStatus: async (): Promise<PacingStatus[]> => {
    const response = await apiClient.get<Raw>('/pacing/status')
    return toStatuses(response.data)
  },

  getPacingSummary: async (): Promise<PacingSummary> => {
    const response = await apiClient.get<Raw>('/pacing/summary')
    return toSummary(response.data)
  },

  // Daily KPIs (all-platform rollup, or one platform)
  getDailyKPIs: async (params: { startDate: string; endDate: string; platform?: string }) => {
    const response = await apiClient.get<ApiResponse<DailyKPI[]>>('/pacing/kpis/daily', { params })
    return response.data.data
  },

  // Forecasts
  getForecast: async (targetId: string, horizon?: number) => {
    const response = await apiClient.get<ApiResponse<Forecast>>(`/pacing/targets/${targetId}/forecast`, {
      params: { horizon },
    })
    return response.data.data
  },

  getMetricForecast: async (params: { metricType: TargetMetric; platform?: string; horizon?: number }) => {
    const response = await apiClient.get<ApiResponse<Forecast>>('/pacing/forecast', { params })
    return response.data.data
  },

  generateForecast: async (targetId: string, horizon?: number) => {
    const response = await apiClient.post<ApiResponse<Forecast>>(`/pacing/targets/${targetId}/forecast/generate`, {
      horizon,
    })
    return response.data.data
  },

  // Alerts
  getAlerts: async (params?: {
    status?: AlertStatus
    severity?: AlertSeverity
    targetId?: string
  }): Promise<PacingAlert[]> => {
    const query = toSnake({
      status: params?.status,
      severity: params?.severity,
      target_id: params?.targetId,
    })
    const response = await apiClient.get<Raw>('/pacing/alerts', { params: query })
    return (response.data.alerts ?? []).map(mapAlert)
  },

  acknowledgeAlert: async (alertId: string): Promise<void> => {
    await apiClient.post(`/pacing/alerts/${alertId}/acknowledge`)
  },

  resolveAlert: async (alertId: string, notes?: string): Promise<void> => {
    await apiClient.post(`/pacing/alerts/${alertId}/resolve`, { resolution_notes: notes })
  },

  dismissAlert: async (alertId: string, notes?: string): Promise<void> => {
    await apiClient.post(`/pacing/alerts/${alertId}/dismiss`, { reason: notes })
  },

  getAlertStats: async (): Promise<PacingAlertStats> => {
    const response = await apiClient.get<Raw>('/pacing/alerts/stats')
    const d = response.data
    const byStatus = d.by_status ?? {}
    return {
      total: d.total_alerts ?? 0,
      active: byStatus.active ?? 0,
      acknowledged: byStatus.acknowledged ?? 0,
      resolved: byStatus.resolved ?? 0,
      dismissed: byStatus.dismissed ?? 0,
      bySeverity: d.by_severity ?? {},
      byType: d.by_type ?? {},
    }
  },
}

// =============================================================================
// React Query Hooks
// =============================================================================

// Targets
export function useTargets(params?: { includeInactive?: boolean; metricType?: TargetMetric; periodType?: TargetPeriod }) {
  return useQuery({
    queryKey: ['pacing', 'targets', params],
    queryFn: () => pacingApi.getTargets(params),
  })
}

export function useTarget(targetId: string) {
  return useQuery({
    queryKey: ['pacing', 'targets', targetId],
    queryFn: () => pacingApi.getTarget(targetId),
    enabled: !!targetId,
  })
}

export function useCreateTarget() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: pacingApi.createTarget,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacing'] })
    },
  })
}

export function useUpdateTarget() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ targetId, data }: { targetId: string; data: UpdateTargetRequest }) =>
      pacingApi.updateTarget(targetId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacing'] })
    },
  })
}

export function useDeleteTarget() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: pacingApi.deleteTarget,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacing'] })
    },
  })
}

// Pacing
export function usePacingStatus(targetId: string) {
  return useQuery({
    queryKey: ['pacing', 'status', targetId],
    queryFn: () => pacingApi.getPacingStatus(targetId),
    enabled: !!targetId,
    refetchInterval: 60000, // Refresh every minute
  })
}

export function useAllPacingStatus() {
  return useQuery({ ...allPacingQuery, select: toStatuses })
}

export function usePacingSummary() {
  return useQuery({ ...allPacingQuery, select: toSummary })
}

// Daily KPIs
export function useDailyKPIs(params: { startDate: string; endDate: string; platform?: string }) {
  return useQuery({
    queryKey: ['pacing', 'kpis', 'daily', params],
    queryFn: () => pacingApi.getDailyKPIs(params),
    enabled: !!params.startDate && !!params.endDate,
  })
}

// Forecasts
export function useForecast(targetId: string, horizon?: number) {
  return useQuery({
    queryKey: ['pacing', 'forecast', targetId, horizon],
    queryFn: () => pacingApi.getForecast(targetId, horizon),
    enabled: !!targetId,
  })
}

export function useMetricForecast(params: { metricType: TargetMetric; platform?: string; horizon?: number }) {
  return useQuery({
    queryKey: ['pacing', 'forecast', 'metric', params],
    queryFn: () => pacingApi.getMetricForecast(params),
  })
}

export function useGenerateForecast() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ targetId, horizon }: { targetId: string; horizon?: number }) =>
      pacingApi.generateForecast(targetId, horizon),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacing', 'forecast'] })
    },
  })
}

// Alerts
export function usePacingAlerts(params?: { status?: AlertStatus; severity?: AlertSeverity; targetId?: string }) {
  return useQuery({
    queryKey: ['pacing', 'alerts', params],
    queryFn: () => pacingApi.getAlerts(params),
    refetchInterval: 30000, // Refresh every 30 seconds
  })
}

export function useAcknowledgeAlert() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ alertId }: { alertId: string }) => pacingApi.acknowledgeAlert(alertId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacing', 'alerts'] })
    },
  })
}

export function useResolveAlert() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ alertId, notes }: { alertId: string; notes?: string }) =>
      pacingApi.resolveAlert(alertId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacing', 'alerts'] })
    },
  })
}

export function useDismissAlert() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ alertId, notes }: { alertId: string; notes?: string }) =>
      pacingApi.dismissAlert(alertId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacing', 'alerts'] })
    },
  })
}

export function useAlertStats() {
  return useQuery({
    queryKey: ['pacing', 'alerts', 'stats'],
    queryFn: pacingApi.getAlertStats,
    refetchInterval: 30000,
  })
}
