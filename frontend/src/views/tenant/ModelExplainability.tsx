/**
 * Stratum AI - Model Explainability Page
 *
 * SHAP/LIME-based model explanations for ML predictions.
 */

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import { apiClient, ApiResponse } from '@/api/client'
import {
  SparklesIcon,
  ChartBarIcon,
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
  InformationCircleIcon,
  CpuChipIcon,
  BeakerIcon,
} from '@heroicons/react/24/outline'
import { WidgetState } from '@/components/widgets/WidgetState'
import { cn } from '@/lib/utils'
import { ltrSign, tx } from '@/i18n/tx'

// Types
type ModelType = 'roas_optimizer' | 'conversion_predictor' | 'ltv_predictor' | 'attribution'
type ExplanationType = 'shap' | 'lime' | 'feature_importance'

interface FeatureImportance {
  feature: string
  importance: number
  direction: 'positive' | 'negative' | 'neutral'
  description: string
}

interface SHAPExplanation {
  baseValue: number
  predictedValue: number
  features: {
    name: string
    value: number
    shapValue: number
    contribution: 'positive' | 'negative'
  }[]
  plot: string // Base64 encoded image or chart data
}

interface LIMEExplanation {
  prediction: number
  intercept: number
  features: {
    name: string
    weight: number
    value: number
    contribution: number
  }[]
  localFidelity: number
}

interface ModelInfo {
  id: string
  name: string
  type: ModelType
  version: string
  trainedAt: string
  metrics: {
    accuracy?: number
    precision?: number
    recall?: number
    f1?: number
    auc?: number
    mae?: number
    rmse?: number
  }
  featureCount: number
  sampleCount: number
}

interface PredictionExplanation {
  predictionId: string
  modelType: ModelType
  inputFeatures: Record<string, number | string>
  prediction: number
  confidence: number
  shap?: SHAPExplanation
  lime?: LIMEExplanation
  featureImportance: FeatureImportance[]
  insights: string[]
}

// API Functions
const explainabilityApi = {
  getModels: async () => {
    const response = await apiClient.get<ApiResponse<ModelInfo[]>>('/ml/models')
    return response.data.data
  },

  getModelInfo: async (modelType: ModelType) => {
    const response = await apiClient.get<ApiResponse<ModelInfo>>(`/ml/models/${modelType}`)
    return response.data.data
  },

  getFeatureImportance: async (modelType: ModelType) => {
    const response = await apiClient.get<ApiResponse<FeatureImportance[]>>(`/ml/models/${modelType}/feature-importance`)
    return response.data.data
  },

  explainPrediction: async (params: {
    modelType: ModelType
    inputData: Record<string, number | string>
    explanationType: ExplanationType
  }) => {
    const response = await apiClient.post<ApiResponse<PredictionExplanation>>('/ml/explain', params)
    return response.data.data
  },

  getSHAPSummary: async (modelType: ModelType) => {
    const response = await apiClient.get<ApiResponse<{
      summaryPlot: string
      features: Array<{ name: string; meanAbsShap: number; stdShap: number }>
    }>>(`/ml/models/${modelType}/shap-summary`)
    return response.data.data
  },

  getLTVPrediction: async (params: { customerId?: string; segment?: string }) => {
    const response = await apiClient.post<ApiResponse<{
      predictedLTV: number
      confidence: number
      timeHorizon: string
      breakdown: Array<{ period: string; value: number }>
      factors: FeatureImportance[]
    }>>('/ml/predictions/ltv', params)
    return response.data.data
  },
}

// Hooks
function useModels() {
  return useQuery({
    queryKey: ['ml', 'models'],
    queryFn: explainabilityApi.getModels,
  })
}

function useModelInfo(modelType: ModelType) {
  return useQuery({
    queryKey: ['ml', 'models', modelType],
    queryFn: () => explainabilityApi.getModelInfo(modelType),
    enabled: !!modelType,
  })
}

function useFeatureImportance(modelType: ModelType) {
  return useQuery({
    queryKey: ['ml', 'models', modelType, 'feature-importance'],
    queryFn: () => explainabilityApi.getFeatureImportance(modelType),
    enabled: !!modelType,
  })
}

function useSHAPSummary(modelType: ModelType) {
  return useQuery({
    queryKey: ['ml', 'models', modelType, 'shap-summary'],
    queryFn: () => explainabilityApi.getSHAPSummary(modelType),
    enabled: !!modelType,
  })
}

// useExplainPrediction is reserved for future use
// function _useExplainPrediction() {
//   return useMutation({
//     mutationFn: explainabilityApi.explainPrediction,
//   })
// }

function useLTVPrediction() {
  return useMutation({
    mutationFn: explainabilityApi.getLTVPrediction,
  })
}

const modelTypeLabels: Record<ModelType, string> = {
  roas_optimizer: 'ROAS Optimizer',
  conversion_predictor: 'Conversion Predictor',
  ltv_predictor: 'LTV Predictor',
  attribution: 'Attribution Model',
}

export default function ModelExplainability() {
  const { tenantId: _tenantId } = useParams<{ tenantId: string }>()
  const [selectedModel, setSelectedModel] = useState<ModelType>('roas_optimizer')
  const [activeTab, setActiveTab] = useState<'overview' | 'shap' | 'lime' | 'ltv'>('overview')

  const { data: _models } = useModels()
  const modelInfoQuery = useModelInfo(selectedModel)
  const modelInfo = modelInfoQuery.data
  const importanceQuery = useFeatureImportance(selectedModel)
  const featureImportance = importanceQuery.data
  const shapQuery = useSHAPSummary(selectedModel)
  const shapSummary = shapQuery.data
  const ltvPrediction = useLTVPrediction()

  const tabs = [
    { id: 'overview' as const, label: 'Overview' },
    { id: 'shap' as const, label: 'SHAP Analysis' },
    { id: 'lime' as const, label: 'LIME Explanations' },
    { id: 'ltv' as const, label: 'LTV Predictions' },
  ]

  const maxImportance = featureImportance
    ? Math.max(...featureImportance.map((f) => Math.abs(f.importance)))
    : 1

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{tx('Model Explainability')}</h1>
          <p className="text-muted-foreground">
            {tx('Understand how ML models make predictions with SHAP and LIME')}
          </p>
        </div>
        <select
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value as ModelType)}
          className="px-4 py-2 rounded-lg border bg-background"
        >
          {Object.entries(modelTypeLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {tx(label)}
            </option>
          ))}
        </select>
      </div>

      {/* Tabs */}
      <div className="border-b">
        <nav className="flex gap-4 overflow-x-auto [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'px-4 py-2 border-b-2 font-medium text-sm transition-colors',
                activeTab === tab.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              {tx(tab.label)}
            </button>
          ))}
        </nav>
      </div>

      {/* Overview Tab */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Model Info */}
          {!modelInfo && (
            <WidgetState query={modelInfoQuery} className="rounded-xl border bg-card h-24" />
          )}
          {modelInfo && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <div className="flex items-center gap-2 mb-2">
                  <CpuChipIcon className="h-5 w-5 text-primary" />
                  <p className="text-sm text-muted-foreground">{tx('Model')}</p>
                </div>
                <p className="text-xl font-bold">{tx(modelInfo.name)}</p>
                <p className="text-sm text-muted-foreground">v{modelInfo.version}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground mb-2">{tx('Features')}</p>
                <p className="text-2xl font-bold">{modelInfo.featureCount}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground mb-2">{tx('Training Samples')}</p>
                <p className="text-2xl font-bold">{modelInfo.sampleCount.toLocaleString()}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground mb-2">
                  {modelInfo.metrics.accuracy !== undefined ? tx('Accuracy') : tx('RMSE')}
                </p>
                <p className="text-2xl font-bold">
                  {modelInfo.metrics.accuracy !== undefined
                    ? `${(modelInfo.metrics.accuracy * 100).toFixed(1)}%`
                    : (modelInfo.metrics.rmse?.toFixed(3) ?? '—')}
                </p>
              </div>
            </div>
          )}

          {/* Feature Importance */}
          <div className="rounded-xl border bg-card p-6 shadow-card">
            <div className="flex items-center gap-3 mb-6">
              <ChartBarIcon className="h-6 w-6 text-primary" />
              <h2 className="text-lg font-semibold">{tx('Feature Importance')}</h2>
            </div>

            {!featureImportance?.length && <WidgetState query={importanceQuery} />}
            <div className="space-y-4">
              {featureImportance?.slice(0, 15).map((feature) => (
                <div key={feature.feature}>
                  <div className="flex items-center justify-between text-sm mb-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{tx(feature.feature)}</span>
                      {feature.direction === 'positive' && (
                        <ArrowTrendingUpIcon className="h-4 w-4 text-emerald-500" />
                      )}
                      {feature.direction === 'negative' && (
                        <ArrowTrendingDownIcon className="h-4 w-4 text-red-500" />
                      )}
                    </div>
                    <span className="text-muted-foreground">
                      {(feature.importance * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="w-full bg-muted rounded-full h-2">
                    <div
                      className={cn(
                        'h-2 rounded-full',
                        feature.direction === 'positive' && 'bg-emerald-500',
                        feature.direction === 'negative' && 'bg-red-500',
                        feature.direction === 'neutral' && 'bg-blue-500'
                      )}
                      style={{ width: `${(Math.abs(feature.importance) / maxImportance) * 100}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{tx(feature.description)}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Model Info Card */}
          <div className="rounded-xl border bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800 p-6">
            <div className="flex items-start gap-3">
              <InformationCircleIcon className="h-6 w-6 text-blue-600 mt-0.5" />
              <div>
                <h3 className="font-medium text-blue-900 dark:text-blue-100">{tx('About Model Explainability')}</h3>
                <p className="text-sm text-blue-700 dark:text-blue-300 mt-2">
                  <strong>{tx('SHAP (SHapley Additive exPlanations)')}</strong> {tx('uses game theory to calculate feature contributions. Each feature\'s SHAP value represents its contribution to pushing the prediction away from the baseline.')}
                </p>
                <p className="text-sm text-blue-700 dark:text-blue-300 mt-2">
                  <strong>{tx('LIME (Local Interpretable Model-agnostic Explanations)')}</strong> {tx('creates locally faithful explanations by training interpretable models on perturbations of the input.')}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SHAP Tab */}
      {activeTab === 'shap' && (
        <div className="space-y-6">
          {/* SHAP Summary */}
          <div className="rounded-xl border bg-card p-6 shadow-card">
            <div className="flex items-center gap-3 mb-6">
              <SparklesIcon className="h-6 w-6 text-purple-600" />
              <h2 className="text-lg font-semibold">{tx('SHAP Feature Summary')}</h2>
            </div>

            {!shapSummary?.features.length && <WidgetState query={shapQuery} />}
            {shapSummary && (
              <div className="space-y-4">
                {shapSummary.features.slice(0, 15).map((feature) => (
                  <div key={feature.name} className="flex items-center gap-4">
                    <div className="w-40 text-sm font-medium truncate">{tx(feature.name)}</div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <div
                          className="h-6 bg-gradient-to-r from-blue-500 to-red-500 rounded"
                          style={{
                            width: `${(feature.meanAbsShap / shapSummary.features[0].meanAbsShap) * 100}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div className="w-20 text-end text-sm text-muted-foreground">
                      {feature.meanAbsShap.toFixed(4)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 p-4 rounded-lg bg-muted/50">
              <p className="text-sm">
                <span className="font-medium">{tx('How to read:')}</span> {tx('Features are ranked by their mean absolute SHAP value across all samples. Higher values indicate features that have more impact on predictions. The color gradient shows the distribution of SHAP values (blue = negative impact, red = positive impact).')}
              </p>
            </div>
          </div>

        </div>
      )}

      {/* LIME Tab */}
      {activeTab === 'lime' && (
        <div className="space-y-6">
          <div className="rounded-xl border bg-card p-6 shadow-card">
            <div className="flex items-center gap-3 mb-6">
              <BeakerIcon className="h-6 w-6 text-emerald-600" />
              <h2 className="text-lg font-semibold">{tx('LIME Local Explanations')}</h2>
            </div>

            <p className="text-muted-foreground mb-6">
              {tx('LIME explains individual predictions by learning a simple, interpretable model around the prediction point.')}
            </p>

            {/* No screen can pick a prediction to explain yet, so there is nothing to show. */}
            <WidgetState query={{ isLoading: false, isError: false }} />
          </div>
        </div>
      )}

      {/* LTV Tab */}
      {activeTab === 'ltv' && (
        <div className="space-y-6">
          <div className="rounded-xl border bg-card p-6 shadow-card">
            <div className="flex items-center gap-3 mb-6">
              <SparklesIcon className="h-6 w-6 text-primary" />
              <h2 className="text-lg font-semibold">{tx('Lifetime Value Predictions')}</h2>
            </div>

            <p className="text-muted-foreground mb-6">
              {tx('ML-powered LTV predictions help you understand customer value and optimize acquisition strategies.')}
            </p>

            {/* LTV Calculator */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <h4 className="font-medium">{tx('Predict LTV for all customers')}</h4>
                <button
                  onClick={() => ltvPrediction.mutate({ segment: 'all' })}
                  disabled={ltvPrediction.isPending}
                  className="w-full px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {ltvPrediction.isPending ? tx('Calculating...') : tx('Calculate LTV')}
                </button>
              </div>

              {ltvPrediction.isError && (
                <WidgetState query={{ isLoading: false, isError: true }} />
              )}

              {/* LTV Results */}
              {ltvPrediction.data && (
                <div className="space-y-4">
                  <div className="rounded-lg bg-primary/10 p-4">
                    <p className="text-sm text-muted-foreground">{tx('Predicted LTV')}</p>
                    <p className="text-3xl font-bold text-primary">
                      ${ltvPrediction.data.predictedLTV.toFixed(2)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {tx('{{timeHorizon}} | {{confidence}}% confidence', { timeHorizon: ltvPrediction.data.timeHorizon, confidence: (ltvPrediction.data.confidence * 100).toFixed(0) })}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-medium">{tx('Key Factors')}</p>
                    {ltvPrediction.data.factors.slice(0, 5).map((factor) => (
                      <div key={factor.feature} className="flex items-center justify-between text-sm">
                        <span>{tx(factor.feature)}</span>
                        <span className={cn(
                          factor.direction === 'positive' ? 'text-emerald-600' : 'text-red-600'
                        )}>
                          {factor.direction === 'positive' ? ltrSign('+') : ltrSign('-')}{(factor.importance * 100).toFixed(0)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

        </div>
      )}
    </div>
  )
}
