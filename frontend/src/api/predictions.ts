/**
 * Stratum AI - Predictions API
 *
 * Types match backend/app/api/v1/endpoints/predictions.py. Every figure is
 * computed from the tenant's own campaigns; there is no prediction, and no
 * budget advice, until the tenant has campaigns.
 */

import { useQuery } from '@tanstack/react-query'
import { apiClient, ApiResponse } from './client'

/** A suggested budget for one campaign, or the reason there is none. */
export type OptimalBudget =
  | {
      current_daily_budget: number
      optimal_daily_budget: number
      change_percent: number
      expected_roas_at_optimal: number
      /** 0 to 0.95 */
      confidence: number
    }
  | { error: string }

export interface BudgetScenario {
  budget_change_percent: number
  new_spend: number
  predicted_roas: number
  predicted_revenue: number
  is_current: boolean
}

export interface CampaignAnalysis {
  campaign_id: number
  campaign_name: string
  platform: string
  current_metrics: { roas: number; spend: number; revenue: number }
  /** 0 to 100 */
  health_score: number
  status: string
  optimal_budget: OptimalBudget
  budget_scenarios: BudgetScenario[]
}

export interface LivePredictions {
  prediction: {
    portfolio_metrics: {
      total_spend: number
      total_revenue: number
      portfolio_roas: number
      campaign_count: number
      avg_health_score: number
    }
    campaign_analyses: CampaignAnalysis[]
  } | null
  generated_at?: string
}

export interface PredictionAlert {
  campaign_id: number
  campaign_name: string
  type: string
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info'
  message: string
  recommendation: string
}

export interface BudgetReallocation {
  campaign_id: number
  campaign_name: string
  current_budget: number
  recommended_budget: number
  change_percent: number
  reason: string
}

/**
 * The API also returns potential_uplift. It is a flat 12% of revenue plus
 * assumed gains, not a prediction, so it is not typed or shown.
 */
export interface BudgetOptimization {
  budget_reallocation?: BudgetReallocation[]
}

export const predictionsApi = {
  getLivePredictions: async (): Promise<LivePredictions> => {
    const response = await apiClient.get<ApiResponse<LivePredictions>>('/predictions/live')
    return response.data.data
  },

  getPredictionAlerts: async (): Promise<PredictionAlert[]> => {
    const response = await apiClient.get<ApiResponse<{ alerts?: PredictionAlert[] }>>(
      '/predictions/alerts'
    )
    return response.data.data.alerts ?? []
  },

  getBudgetOptimization: async (): Promise<BudgetOptimization> => {
    const response = await apiClient.get<ApiResponse<BudgetOptimization>>(
      '/predictions/optimize/budget'
    )
    return response.data.data
  },
}

export function useLivePredictions() {
  return useQuery({
    queryKey: ['predictions', 'live'],
    queryFn: predictionsApi.getLivePredictions,
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  })
}

export function usePredictionAlerts() {
  return useQuery({
    queryKey: ['predictions', 'alerts'],
    queryFn: predictionsApi.getPredictionAlerts,
    staleTime: 30 * 1000,
  })
}

export function useBudgetOptimization() {
  return useQuery({
    queryKey: ['predictions', 'budget-optimization'],
    queryFn: predictionsApi.getBudgetOptimization,
    staleTime: 5 * 60 * 1000,
  })
}
