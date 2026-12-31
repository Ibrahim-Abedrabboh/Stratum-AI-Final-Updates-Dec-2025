/**
 * Stratum AI - Attribution Page
 *
 * Multi-touch attribution analysis with data-driven models (Markov, Shapley).
 */

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  useAttributionSummary,
  useTopConversionPaths,
  useCompareModels,
  useTrainedModels,
  useTrainMarkovModel,
  useTrainShapleyModel,
} from '@/api/hooks'
import type { AttributionModel as ApiAttributionModel } from '@/api/attribution'
import {
  ChartPieIcon,
  ArrowPathIcon,
  BeakerIcon,
  LightBulbIcon,
  ArrowsRightLeftIcon,
  SparklesIcon,
  CloudArrowUpIcon,
  LinkIcon,
} from '@heroicons/react/24/outline'
import { LoadError } from '@/components/ui/LoadError'
import { cn } from '@/lib/utils'
import { dateLocale, tx } from '@/i18n/tx'

// ---------------------------------------------------------------------------
// Local view-model types
// ---------------------------------------------------------------------------

type TabType = 'overview' | 'models' | 'paths' | 'compare'

/** Superset of the API AttributionModel – adds data-driven model keys used by the UI selector. */
type AttributionModel = ApiAttributionModel | 'markov' | 'shapley'

/** Shape of a single channel row inside the attribution summary response. */
interface ChannelBreakdown {
  channel: string
  conversions: number
  attributedRevenue: number
  attributionWeight: number
}

/** The summary object the Overview tab renders. */
interface AttributionSummaryView {
  totalConversions: number
  totalRevenue: number
  channelBreakdown: ChannelBreakdown[]
}

/** A single conversion-path row returned by the top-paths endpoint. */
interface ConversionPathView {
  path: string[]
  conversions: number
  totalRevenue: number
  avgTimeToConversion: number
}

/** Channel row inside the model-comparison response. */
interface ComparisonChannel {
  channel: string
  attributionByModel: Record<string, number | undefined>
}

/** The comparison object the Compare tab renders. */
interface AttributionComparisonView {
  models: string[]
  channels: ComparisonChannel[]
}

/** A trained model row displayed in the AI Models tab. */
interface TrainedModelView {
  id: string
  name: string
  modelType: string
  trainedAt: string
  accuracy: number | null
  status: 'active' | 'training' | 'failed' | string
}

const modelLabels: Record<AttributionModel, string> = {
  first_touch: 'First Touch',
  last_touch: 'Last Touch',
  linear: 'Linear',
  time_decay: 'Time Decay',
  position_based: 'Position Based',
  w_shaped: 'W-Shaped',
  markov: 'Markov Chain',
  shapley: 'Shapley Value',
}

export default function Attribution() {
  const { tenantId: _tenantId } = useParams<{ tenantId: string }>()
  const [activeTab, setActiveTab] = useState<TabType>('overview')
  const [selectedModel, setSelectedModel] = useState<AttributionModel>('linear')
  const [dateRange] = useState({
    startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    endDate: new Date().toISOString().split('T')[0],
  })

  // API hooks — cast to local view-model types where the runtime shape
  // diverges from the strict API schema definitions.
  const { data: summary, isLoading: loadingSummary, isError: summaryFailed } = useAttributionSummary({
    ...dateRange,
    model: selectedModel as ApiAttributionModel,
  }) as { data: AttributionSummaryView | undefined; isLoading: boolean; isError: boolean }

  const { data: topPaths, isLoading: loadingPaths, isError: pathsFailed } = useTopConversionPaths({
    ...dateRange,
    limit: 10,
  }) as { data: ConversionPathView[] | undefined; isLoading: boolean; isError: boolean }

  const compareModels: ApiAttributionModel[] = ['first_touch', 'last_touch', 'linear', 'position_based', 'time_decay']
  const { data: comparison, isLoading: loadingComparison, isError: comparisonFailed } = useCompareModels({
    ...dateRange,
    models: compareModels,
  }) as { data: AttributionComparisonView | undefined; isLoading: boolean; isError: boolean }

  const { data: trainedModels, isLoading: loadingModels } = useTrainedModels() as {
    data: TrainedModelView[] | undefined
    isLoading: boolean
  }
  const trainMarkov = useTrainMarkovModel()
  const trainShapley = useTrainShapleyModel()

  const tabs = [
    { id: 'overview' as TabType, label: 'Overview' },
    { id: 'models' as TabType, label: 'AI Models' },
    { id: 'paths' as TabType, label: 'Conversion Paths' },
    { id: 'compare' as TabType, label: 'Model Comparison' },
  ]

  const models: AttributionModel[] = ['first_touch', 'last_touch', 'linear', 'time_decay', 'position_based', 'markov', 'shapley']

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{tx('Multi-Touch Attribution')}</h1>
          <p className="text-muted-foreground">
            {tx('Understand the true impact of each channel on conversions')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value as AttributionModel)}
            className="px-3 py-2 rounded-lg border bg-background"
          >
            {models.map((model) => (
              <option key={model} value={model}>
                {tx(modelLabels[model])}
              </option>
            ))}
          </select>
        </div>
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
          {/* Loading State */}
          {loadingSummary && (
            <div className="flex items-center justify-center py-12">
              <ArrowPathIcon className="h-6 w-6 animate-spin text-primary" />
              <span className="ms-3 text-muted-foreground">{tx('Loading attribution data...')}</span>
            </div>
          )}

          {/* Empty State — Data Import Explanation */}
          {summaryFailed && <LoadError what={tx('Attribution data')} />}
          {!loadingSummary && !summaryFailed && !summary && (
            <div className="rounded-xl border bg-card p-8 shadow-card">
              <div className="text-center mb-6">
                <ChartPieIcon className="h-12 w-12 mx-auto text-muted-foreground" />
                <h3 className="mt-4 text-lg font-semibold">{tx('No Attribution Data Yet')}</h3>
                <p className="text-muted-foreground mt-2 max-w-lg mx-auto">
                  {tx('Attribution data is automatically imported from your connected ad platforms and website analytics.')}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
                <div className="rounded-lg border p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <LinkIcon className="h-5 w-5 text-primary" />
                    <h4 className="font-medium text-sm">{tx('1. Connect Platforms')}</h4>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tx('Link your Meta, Google, TikTok, or Snapchat ad accounts from the Connect Platforms page.')}
                  </p>
                </div>
                <div className="rounded-lg border p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <CloudArrowUpIcon className="h-5 w-5 text-primary" />
                    <h4 className="font-medium text-sm">{tx('2. Data Sync')}</h4>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tx('Conversion events, touchpoints, and channel data are synced automatically every 6 hours.')}
                  </p>
                </div>
                <div className="rounded-lg border p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <SparklesIcon className="h-5 w-5 text-primary" />
                    <h4 className="font-medium text-sm">{tx('3. AI Attribution')}</h4>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tx('Train Markov or Shapley models for data-driven attribution once sufficient data is collected.')}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Summary Stats */}
          {summary && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{tx('Total Conversions')}</p>
                <p className="text-2xl font-bold">{summary.totalConversions.toLocaleString()}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{tx('Total Revenue')}</p>
                <p className="text-2xl font-bold">${summary.totalRevenue.toLocaleString()}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{tx('Unique Channels')}</p>
                <p className="text-2xl font-bold">{summary.channelBreakdown.length}</p>
              </div>
              <div className="rounded-xl border bg-card p-6 shadow-card">
                <p className="text-sm text-muted-foreground">{tx('Model')}</p>
                <p className="text-xl font-bold">{tx(modelLabels[selectedModel])}</p>
              </div>
            </div>
          )}

          {/* Channel Attribution */}
          {summary && (
            <div className="rounded-xl border bg-card p-6 shadow-card">
              <h2 className="text-lg font-semibold mb-4">{tx('Channel Attribution')}</h2>
              <div className="space-y-4">
                {summary.channelBreakdown.map((channel: ChannelBreakdown) => (
                  <div key={channel.channel}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium">{channel.channel}</span>
                      <div className="flex gap-4">
                        <span className="text-muted-foreground">
                          {tx('{{conversions}} conversions', { conversions: channel.conversions.toLocaleString() })}
                        </span>
                        <span className="font-medium">
                          ${channel.attributedRevenue.toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="w-full bg-muted rounded-full h-2">
                      <div
                        className="h-2 rounded-full bg-primary"
                        style={{ width: `${channel.attributionWeight * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Model Info */}
          <div className="rounded-xl border bg-card p-6 shadow-card">
            <div className="flex items-start gap-3">
              <LightBulbIcon className="h-5 w-5 text-amber-500 mt-0.5" />
              <div>
                <h3 className="font-medium">{tx('About {{value}}', { value: tx(modelLabels[selectedModel]) })}</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {selectedModel === 'first_touch' && tx('Gives 100% credit to the first touchpoint in the customer journey.')}
                  {selectedModel === 'last_touch' && tx('Gives 100% credit to the last touchpoint before conversion.')}
                  {selectedModel === 'linear' && tx('Distributes credit equally across all touchpoints in the journey.')}
                  {selectedModel === 'time_decay' && tx('Gives more credit to touchpoints closer to the conversion time.')}
                  {selectedModel === 'position_based' && tx('Gives 40% to first, 40% to last, and 20% distributed among middle touchpoints.')}
                  {selectedModel === 'markov' && tx('Uses transition probabilities to determine each channel\'s contribution to conversions.')}
                  {selectedModel === 'shapley' && tx('Uses game theory to fairly distribute credit based on each channel\'s marginal contribution.')}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Models Tab */}
      {activeTab === 'models' && (
        <div className="space-y-6">
          {/* Train New Models */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl border bg-card p-6 shadow-card">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-lg bg-purple-100 dark:bg-purple-900/20">
                  <BeakerIcon className="h-5 w-5 text-purple-600" />
                </div>
                <div>
                  <h3 className="font-medium">{tx('Markov Chain Model')}</h3>
                  <p className="text-sm text-muted-foreground">
                    {tx('Probabilistic model based on channel transitions')}
                  </p>
                </div>
              </div>
              <button
                onClick={() => trainMarkov.mutate(dateRange)}
                disabled={trainMarkov.isPending}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50"
              >
                {trainMarkov.isPending ? (
                  <ArrowPathIcon className="h-4 w-4 animate-spin" />
                ) : (
                  <SparklesIcon className="h-4 w-4" />
                )}
                {tx('Train Markov Model')}
              </button>
            </div>

            <div className="rounded-xl border bg-card p-6 shadow-card">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/20">
                  <ChartPieIcon className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <h3 className="font-medium">{tx('Shapley Value Model')}</h3>
                  <p className="text-sm text-muted-foreground">
                    {tx('Game theory-based fair attribution')}
                  </p>
                </div>
              </div>
              <button
                onClick={() => trainShapley.mutate(dateRange)}
                disabled={trainShapley.isPending}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {trainShapley.isPending ? (
                  <ArrowPathIcon className="h-4 w-4 animate-spin" />
                ) : (
                  <SparklesIcon className="h-4 w-4" />
                )}
                {tx('Train Shapley Model')}
              </button>
            </div>
          </div>

          {/* Trained Models */}
          {loadingModels && (
            <div className="flex items-center justify-center py-12">
              <ArrowPathIcon className="h-6 w-6 animate-spin text-primary" />
              <span className="ms-3 text-muted-foreground">{tx('Loading trained models...')}</span>
            </div>
          )}

          {!loadingModels && (!trainedModels || trainedModels.length === 0) && (
            <div className="rounded-xl border bg-muted/30 p-8 text-center">
              <BeakerIcon className="h-7 w-7 mx-auto text-muted-foreground" />
              <h3 className="mt-3 font-semibold">{tx('No Trained Models')}</h3>
              <p className="text-sm text-muted-foreground mt-1">
                {tx('Train a Markov or Shapley model above to get started with data-driven attribution.')}
              </p>
            </div>
          )}

          {!loadingModels && trainedModels && trainedModels.length > 0 && (
            <div className="rounded-xl border bg-card shadow-card overflow-hidden">
              <div className="p-4 border-b">
                <h3 className="font-medium">{tx('Trained Models')}</h3>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="px-4 py-3 text-start text-sm font-medium">{tx('Model')}</th>
                    <th className="px-4 py-3 text-start text-sm font-medium">{tx('Type')}</th>
                    <th className="px-4 py-3 text-start text-sm font-medium">{tx('Trained')}</th>
                    <th className="px-4 py-3 text-end text-sm font-medium">{tx('Accuracy')}</th>
                    <th className="px-4 py-3 text-center text-sm font-medium">{tx('Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {trainedModels.map((model: TrainedModelView) => (
                    <tr key={model.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{tx(model.name)}</td>
                      <td className="px-4 py-3 text-sm capitalize">{tx(model.modelType.replace('_', ' '))}</td>
                      <td className="px-4 py-3 text-sm">
                        {new Date(model.trainedAt).toLocaleDateString(dateLocale())}
                      </td>
                      <td className="px-4 py-3 text-end font-medium">
                        {model.accuracy ? `${(model.accuracy * 100).toFixed(1)}%` : '-'}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={cn(
                            'px-2 py-1 rounded-full text-xs',
                            model.status === 'active' && 'bg-emerald-100 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300',
                            model.status === 'training' && 'bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300',
                            model.status === 'failed' && 'bg-red-100 dark:bg-red-900/20 text-red-700 dark:text-red-300'
                          )}
                        >
                          {tx(model.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Conversion Paths Tab */}
      {activeTab === 'paths' && (
        <div>
          {loadingPaths && (
            <div className="flex items-center justify-center py-12">
              <ArrowPathIcon className="h-6 w-6 animate-spin text-primary" />
              <span className="ms-3 text-muted-foreground">{tx('Loading conversion paths...')}</span>
            </div>
          )}

          {pathsFailed && <LoadError what={tx('Conversion paths')} />}
          {!loadingPaths && !pathsFailed && (!topPaths || topPaths.length === 0) && (
            <div className="rounded-xl border bg-muted/30 p-12 text-center">
              <ArrowsRightLeftIcon className="h-12 w-12 mx-auto text-muted-foreground" />
              <h3 className="mt-4 font-semibold">{tx('No Conversion Paths Yet')}</h3>
              <p className="text-muted-foreground mt-2">
                {tx('Conversion path data will appear once enough touchpoint data has been collected from your connected platforms.')}
              </p>
            </div>
          )}

          {!loadingPaths && topPaths && topPaths.length > 0 && (
            <div className="rounded-xl border bg-card shadow-card overflow-hidden">
              <div className="p-4 border-b">
                <h3 className="font-medium">{tx('Top Conversion Paths')}</h3>
                <p className="text-sm text-muted-foreground">
                  {tx('Most common channel sequences leading to conversions')}
                </p>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="px-4 py-3 text-start text-sm font-medium">{tx('Path')}</th>
                    <th className="px-4 py-3 text-end text-sm font-medium">{tx('Conversions')}</th>
                    <th className="px-4 py-3 text-end text-sm font-medium">{tx('Revenue')}</th>
                    <th className="px-4 py-3 text-end text-sm font-medium">{tx('Avg. Time')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {topPaths.map((path: ConversionPathView, idx: number) => (
                    <tr key={idx} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          {path.path.map((channel: string, i: number) => (
                            <span key={i} className="flex items-center gap-1">
                              <span className="px-2 py-1 rounded bg-muted text-xs font-medium">
                                {tx(channel)}
                              </span>
                              {i < path.path.length - 1 && (
                                <ArrowsRightLeftIcon className="h-3 w-3 text-muted-foreground" />
                              )}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-end font-medium">
                        {path.conversions.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-end font-medium">
                        ${path.totalRevenue.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-end text-sm text-muted-foreground">
                        {tx('{{avgTimeToConversion}} days', { avgTimeToConversion: path.avgTimeToConversion.toFixed(1) })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Model Comparison Tab */}
      {activeTab === 'compare' && loadingComparison && (
        <div className="flex items-center justify-center py-12">
          <ArrowPathIcon className="h-6 w-6 animate-spin text-primary" />
          <span className="ms-3 text-muted-foreground">{tx('Loading model comparison...')}</span>
        </div>
      )}

      {activeTab === 'compare' && comparisonFailed && <LoadError what={tx('The model comparison')} />}
      {activeTab === 'compare' && !loadingComparison && !comparisonFailed && !comparison && (
        <div className="rounded-xl border bg-muted/30 p-12 text-center">
          <ChartPieIcon className="h-12 w-12 mx-auto text-muted-foreground" />
          <h3 className="mt-4 font-semibold">{tx('No Comparison Data')}</h3>
          <p className="text-muted-foreground mt-2">
            {tx('Model comparison data will be available once attribution data is collected.')}
          </p>
        </div>
      )}

      {activeTab === 'compare' && comparison && (
        <div className="rounded-xl border bg-card shadow-card overflow-hidden">
          <div className="p-4 border-b">
            <h3 className="font-medium">{tx('Attribution Model Comparison')}</h3>
            <p className="text-sm text-muted-foreground">
              {tx('See how different models attribute revenue to each channel')}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-4 py-3 text-start text-sm font-medium">{tx('Channel')}</th>
                  {comparison.models.map((model: string) => (
                    <th key={model} className="px-4 py-3 text-end text-sm font-medium">
                      {tx(modelLabels[model as AttributionModel]) || tx(model)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {comparison.channels.map((channel: ComparisonChannel) => (
                  <tr key={channel.channel} className="hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium">{channel.channel}</td>
                    {comparison.models.map((model: string) => (
                      <td key={model} className="px-4 py-3 text-end">
                        ${channel.attributionByModel[model]?.toLocaleString() || '0'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
