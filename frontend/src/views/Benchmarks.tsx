import { useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  Tooltip,
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
} from 'recharts'
import {
  Trophy,
  TrendingUp,
  TrendingDown,
  Target,
  Globe,
  Download,
  RefreshCw,
  Info,
  ExternalLink,
  Plus,
  Smartphone,
  Monitor,
  Laptop,
  Tablet,
  Loader2,
} from 'lucide-react'
import { cn, formatCurrency, formatPercent, formatCompactNumber } from '@/lib/utils'
import { WidgetState } from '@/components/widgets/WidgetState'
import { SmartTooltip } from '@/components/guide/SmartTooltip'
import { useCompetitors } from '@/api/hooks'
import type { Competitor } from '@/api/competitors'
import apiClient from '@/api/client'
import { tx } from '@/i18n/tx'

// ── Interfaces for benchmark data ──────────────────────────────────

interface BenchmarkMetric {
  label: string
  yours: number
  industry: number
  /** 0-100, higher is better for every metric, cost metrics included. */
  percentile: number
  trend: 'up' | 'down'
  format?: 'percent' | 'currency'
  invertTrend?: boolean
  tooltip: string
}

interface RadarDataPoint {
  metric: string
  you: number
  industry: number
}

interface GeoRegion {
  region?: string
  name?: string
  impressions: number
  ctr: number
  roas?: number
}

interface LanguageBreakdown {
  flag?: string
  name?: string
  language?: string
  impressions: number
  ctr: number
  share?: number
}

interface DeviceBreakdown {
  name?: string
  device?: string
  share: number
  ctr: number
  roas?: number
}

interface OsBreakdown {
  name?: string
  os?: string
  share: number
  ctr: number
  roas?: number
}

interface BenchmarkData {
  metrics: BenchmarkMetric[] | null
  geoData: GeoRegion[] | null
  languageData: LanguageBreakdown[] | null
  deviceData: DeviceBreakdown[] | null
  osData: OsBreakdown[] | null
}

// ── API mapping ────────────────────────────────────────────────────

/** One metric row as the API returns it. */
interface ApiBenchmarkMetric {
  metric: string
  your_value: number
  benchmark_median: number
  your_percentile: number
  is_higher_better: boolean
}

const METRIC_LABELS: Record<string, { label: string; format?: 'percent' | 'currency' }> = {
  roas: { label: 'ROAS' },
  ctr: { label: 'CTR', format: 'percent' },
  cvr: { label: 'Conv. Rate', format: 'percent' },
  cpc: { label: 'CPC', format: 'currency' },
  cpm: { label: 'CPM', format: 'currency' },
  cpa: { label: 'CPA', format: 'currency' },
}

/**
 * Map the API's metric rows onto the card shape.
 *
 * The two differ deliberately: the API speaks in metric names and percentiles,
 * the card speaks in labels and formats. Assigning the response straight to
 * `benchmarkData.metrics` renders `undefined` in every card, which formatValue
 * would then show as "—" — indistinguishable from having no data.
 *
 * `invertTrend` follows `is_higher_better` from the server rather than being
 * hardcoded here: for CPC and CPA, being below the median is the good outcome.
 */
function mapBenchmarkMetrics(rows: ApiBenchmarkMetric[]): BenchmarkMetric[] {
  return rows.map((row) => {
    const meta = METRIC_LABELS[row.metric] ?? { label: row.metric.toUpperCase() }
    return {
      label: meta.label,
      yours: row.your_value,
      industry: row.benchmark_median,
      percentile: row.your_percentile,
      trend: row.your_percentile >= 50 ? ('up' as const) : ('down' as const),
      format: meta.format,
      invertTrend: !row.is_higher_better,
      tooltip: tx('Your {{label}} ranks at percentile {{your_percentile}} of the industry reference table. Higher is better{{is_higher_better}}.', { label: tx(meta.label), your_percentile: Math.round(row.your_percentile), is_higher_better: row.is_higher_better ? '' : tx(', so a lower cost ranks higher') }),
    }
  })
}

// ── Constants ──────────────────────────────────────────────────────

export function Benchmarks() {
  const { t } = useTranslation()
  const [selectedIndustry, setSelectedIndustry] = useState('ecommerce')
  const [selectedPlatform, setSelectedPlatform] = useState('all')
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  // Fetch competitors from API
  const { data: competitorsData, isLoading: isLoadingCompetitors, refetch: refetchCompetitors } = useCompetitors()

  // Benchmark data state (loaded from API when available)
  const [benchmarkData, setBenchmarkData] = useState<BenchmarkData>({
    metrics: null,
    geoData: null,
    languageData: null,
    deviceData: null,
    osData: null,
  })

  // Refresh handler — fetches latest data from API
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true)
    try {
      const params: Record<string, string> = {}
      if (selectedPlatform !== 'all') params.platform = selectedPlatform
      if (selectedIndustry) params.industry = selectedIndustry

      // /audit-services/benchmarks/metrics, not /benchmarks/metrics. No router
      // declares a /benchmarks prefix — the real benchmark routes live under
      // /audit-services. This call 404'd into the Promise.allSettled below and
      // the whole view fell back to zeros, so every card read "—" and the radar
      // sat at the origin: "we measured you and you scored nothing" rather than
      // "this never loaded".
      //
      // /benchmarks/geographic and /benchmarks/audience are not fetched at all
      // any more. They never existed either, and there is nothing honest to
      // point them at: crm.touchpoints carries device_type and country, but as
      // touchpoint counts, while these panels want impressions, CTR and ROAS
      // per geography and device. Serving counts under those labels would
      // invent the numbers.
      const metricsRes = await apiClient
        .get('/audit-services/benchmarks/metrics', { params })
        .catch(() => null)

      const payload = metricsRes ? (metricsRes.data?.data ?? metricsRes.data) : null
      setLoadFailed(!payload)
      // Figures for a previous industry or platform must not stay under new filters.
      setBenchmarkData((prev) => ({
        ...prev,
        metrics: payload?.metrics ? mapBenchmarkMetrics(payload.metrics) : null,
      }))
      refetchCompetitors()
    } catch {
      // Silently handle errors — empty states will show
    } finally {
      setIsRefreshing(false)
    }
  }, [selectedPlatform, selectedIndustry, refetchCompetitors])

  // Generate Meta Ads Library URL
  const getMetaAdsLibraryUrl = (name: string, country: string = 'SA') => {
    return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&q=${encodeURIComponent(name)}&search_type=keyword_unordered`
  }

  // Generate Google Ads Transparency URL
  const getGoogleTransparencyUrl = (name: string) => {
    return `https://adstransparency.google.com/?query=${encodeURIComponent(name)}`
  }

  // Check if user has competitors
  const hasCompetitors = (competitorsData?.items?.length || 0) > 0

  const benchmarkMetrics = benchmarkData.metrics ?? []
  const metricsState = { isLoading: isRefreshing, isError: loadFailed }
  const metricsMessage = benchmarkData.metrics ? undefined : 'Click refresh to load data'

  // Percentiles share one 0-100 scale; the reference median is the 50th by definition.
  const radarData: RadarDataPoint[] = benchmarkMetrics.map((m) => ({
    metric: m.label,
    you: m.percentile,
    industry: 50,
  }))

  const formatValue = (value: number, format?: string) => {
    if (format === 'percent') return formatPercent(value)
    if (format === 'currency') return formatCurrency(value)
    return value.toFixed(2) + 'x'
  }

  // Device icon helper
  const getDeviceIcon = (device: string) => {
    const d = device.toLowerCase()
    if (d.includes('mobile') || d.includes('phone')) return <Smartphone className="w-4 h-4" />
    if (d.includes('tablet') || d.includes('ipad')) return <Tablet className="w-4 h-4" />
    if (d.includes('desktop') || d.includes('pc')) return <Monitor className="w-4 h-4" />
    return <Laptop className="w-4 h-4" />
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Trophy className="w-7 h-7 text-primary" />
            {t('benchmarks.title')}
          </h1>
          <p className="text-muted-foreground">{t('benchmarks.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedIndustry}
            onChange={(e) => setSelectedIndustry(e.target.value)}
            className="px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="ecommerce">{tx('E-commerce')}</option>
            <option value="saas">{tx('SaaS')}</option>
            <option value="finance">{tx('Finance')}</option>
            <option value="retail">{tx('Retail')}</option>
          </select>

          <select
            value={selectedPlatform}
            onChange={(e) => setSelectedPlatform(e.target.value)}
            className="px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">{tx('All Platforms')}</option>
            <option value="google">{tx('Google Ads')}</option>
            <option value="meta">{tx('Meta Ads')}</option>
            <option value="tiktok">{tx('TikTok Ads')}</option>
          </select>

          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            aria-label={tx('Refresh benchmark data')}
            className="p-2 rounded-lg border hover:bg-muted transition-colors disabled:opacity-50"
            title={tx('Refresh benchmark data')}
          >
            <RefreshCw className={cn('w-4 h-4', isRefreshing && 'animate-spin')} />
          </button>

          <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
            <Download className="w-4 h-4" />
            {t('common.export')}
          </button>
        </div>
      </div>

      {/* Benchmark Summary Cards */}
      {benchmarkMetrics.length === 0 && (
        <WidgetState
          query={metricsState}
          emptyMessage={tx(metricsMessage)}
          className="h-28 rounded-xl border bg-card"
        />
      )}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {benchmarkMetrics.map((metric: BenchmarkMetric) => {
          const isAboveAvg = metric.invertTrend
            ? metric.yours < metric.industry
            : metric.yours > metric.industry
          const diff = metric.industry > 0 ? ((metric.yours - metric.industry) / metric.industry) * 100 : 0

          return (
            <div key={metric.label} className="p-4 rounded-xl border bg-card">
              <div className="flex items-center justify-between mb-2">
                <SmartTooltip content={tx(metric.tooltip)} position="top">
                  <span className="text-sm text-muted-foreground flex items-center gap-1 cursor-help">
                    {tx(metric.label)}
                    <Info className="w-3 h-3" />
                  </span>
                </SmartTooltip>
                <span className="text-xs text-muted-foreground">
                  {tx('Percentile {{percentile}}', { percentile: Math.round(metric.percentile) })}
                </span>
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-2xl font-bold">
                    {formatValue(metric.yours, metric.format)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {tx('Industry: {{industry}}', { industry: formatValue(metric.industry, metric.format) })}
                  </p>
                </div>
                <div
                  className={cn(
                    'flex items-center gap-1 text-sm font-medium',
                    isAboveAvg ? 'text-green-500' : 'text-red-500'
                  )}
                >
                  {isAboveAvg ? (
                    <TrendingUp className="w-4 h-4" />
                  ) : (
                    <TrendingDown className="w-4 h-4" />
                  )}
                  {Math.abs(diff).toFixed(0)}%
                </div>
              </div>
              <div className="mt-3 h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width]',
                    isAboveAvg ? 'bg-green-500' : 'bg-red-500'
                  )}
                  style={{ width: `${metric.percentile}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>

      {/* Your Competitors Section */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Target className="w-5 h-5 text-primary" />
              {tx('Your Tracked Competitors')}
            </h2>
            <p className="text-xs text-muted-foreground">
              {tx('Click to view their ads in Meta Ads Library or Google Transparency')}
            </p>
          </div>
          <Link
            to="/dashboard/competitors"
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {tx('Add Competitor')}
          </Link>
        </div>

        {isLoadingCompetitors ? (
          <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            {tx('Loading competitors...')}
          </div>
        ) : !hasCompetitors ? (
          <div className="text-center py-8">
            <p className="text-muted-foreground mb-3">{tx('No competitors tracked yet')}</p>
            <Link
              to="/dashboard/competitors"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border hover:bg-muted transition-colors"
            >
              <Plus className="w-4 h-4" />
              {tx('Add Your First Competitor')}
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(competitorsData?.items || []).slice(0, 6).map((competitor: Competitor) => (
              <div key={competitor.id} className="p-3 rounded-lg border bg-background">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="font-medium text-sm">{competitor.name || competitor.domain}</p>
                    <p className="text-xs text-muted-foreground">{competitor.domain}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={getMetaAdsLibraryUrl(competitor.name || competitor.domain, 'SA')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 transition-colors"
                  >
                    <span className="font-bold">M</span>
                    {tx('Meta')}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={getGoogleTransparencyUrl(competitor.name || competitor.domain)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-green-500/10 text-green-600 hover:bg-green-500/20 transition-colors"
                  >
                    <span className="font-bold">G</span>
                    {tx('Google')}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Competitor comparison.

            The chart that stood here plotted two hard-coded rows — "Your Brand"
            at ROAS 3.5 / CTR 2.8 / CPC 1.2 and "Industry Avg" at 3.0 / 2.4 / 1.3
            — plus one row per tracked competitor whose ROAS, CTR, CPC and share
            were computed from the row's index in the array. None of the numbers
            came from anywhere.

            We have no source for a competitor's ROAS or for an industry average;
            both need a paid provider. The tenant's own figures are real but live
            on Campaigns and Overview, where they are labelled as theirs. */}
        <div className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold mb-2">{t('benchmarks.competitorComparison')}</h2>
          <div className="h-[300px] flex flex-col items-center justify-center text-center gap-2 px-6">
            <Info className="w-6 h-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {tx('Competitor ROAS, CTR and CPC are not available.')}
            </p>
            <p className="text-xs text-muted-foreground/70 max-w-sm">
              {tx('These need an ad-intelligence provider. What we can observe about a competitor — their Meta Ad Library activity and site metadata — is on the Competitors page.')}
            </p>
            <Link
              to="/competitors"
              className="mt-1 text-xs font-medium text-primary hover:underline"
            >
              {tx('Go to Competitors')}
            </Link>
          </div>
        </div>

        {/* Performance Radar */}
        <div className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold mb-4">{t('benchmarks.performanceRadar')}</h2>
          {radarData.length < 3 ? (
            <WidgetState
              query={metricsState}
              emptyMessage={tx(metricsMessage)}
              className="h-[300px]"
            />
          ) : (
            <>
              <div className="h-[300px]" data-testid="benchmark-radar">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid className="stroke-muted" />
                    <PolarAngleAxis dataKey="metric" tick={{ fontSize: 12 }} />
                    <PolarRadiusAxis tick={{ fontSize: 10 }} domain={[0, 100]} />
                    <Radar
                      name={tx('You')}
                      dataKey="you"
                      stroke="#0ea5e9"
                      fill="#0ea5e9"
                      fillOpacity={0.3}
                    />
                    <Radar
                      name={tx('Industry median')}
                      dataKey="industry"
                      stroke="#6b7280"
                      fill="#6b7280"
                      fillOpacity={0.1}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '0.5rem',
                      }}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
              <div className="flex justify-center gap-6 mt-2">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-primary" />
                  <span className="text-sm text-muted-foreground">{tx('Your percentile')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-gray-400" />
                  <span className="text-sm text-muted-foreground">{tx('Industry median (50th percentile)')}</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Language & Device Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Language Breakdown */}
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-semibold flex items-center gap-2">
                <Globe className="w-5 h-5 text-primary" />
                {tx('Language Breakdown')}
              </h2>
              <p className="text-xs text-muted-foreground">{tx('Performance by audience language')}</p>
            </div>
          </div>

          {benchmarkData.languageData && benchmarkData.languageData.length > 0 ? (
            <div className="space-y-3">
              {benchmarkData.languageData.map((lang: LanguageBreakdown, i: number) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg border bg-background">
                  <div className="flex items-center gap-3">
                    <span className="text-lg">{lang.flag || '🌐'}</span>
                    <div>
                      <p className="font-medium text-sm">{lang.name || lang.language}</p>
                      <p className="text-xs text-muted-foreground">{tx('{{impressions}} impressions', { impressions: formatCompactNumber(lang.impressions || 0) })}</p>
                    </div>
                  </div>
                  <div className="text-end">
                    <p className="font-semibold text-sm">{tx('{{ctr}} CTR', { ctr: formatPercent(lang.ctr || 0) })}</p>
                    <p className="text-xs text-muted-foreground">{lang.share ? tx('{{share}}% of traffic', { share: lang.share }) : ''}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8">
              <Globe className="w-7 h-7 mx-auto text-muted-foreground mb-3" />
              <p className="text-sm text-muted-foreground mb-1">{tx('Language breakdown not available')}</p>
              <p className="text-xs text-muted-foreground">{tx('This needs per-language impression and CTR data, which we don\'t collect yet.')}</p>
            </div>
          )}
        </div>

        {/* Device Breakdown */}
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-semibold flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-primary" />
                {tx('Device Breakdown')}
              </h2>
              <p className="text-xs text-muted-foreground">{tx('Performance by device type')}</p>
            </div>
          </div>

          {benchmarkData.deviceData && benchmarkData.deviceData.length > 0 ? (
            <div className="space-y-3">
              {benchmarkData.deviceData.map((device: DeviceBreakdown, i: number) => {
                const pct = device.share || 0
                return (
                  <div key={i} className="p-3 rounded-lg border bg-background">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        {getDeviceIcon(device.name || device.device || '')}
                        <span className="font-medium text-sm">{device.name || device.device}</span>
                      </div>
                      <span className="text-sm font-semibold">{pct}%</span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-[width]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between mt-1 text-xs text-muted-foreground">
                      <span>{tx('CTR: {{ctr}}', { ctr: formatPercent(device.ctr || 0) })}</span>
                      <span>{tx('ROAS: {{roas}}', { roas: device.roas ? tx('{{roas}}x', { roas: device.roas.toFixed(1) }) : '—' })}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="text-center py-8">
              <Smartphone className="w-7 h-7 mx-auto text-muted-foreground mb-3" />
              <p className="text-sm text-muted-foreground mb-1">{tx('Device breakdown not available')}</p>
              <p className="text-xs text-muted-foreground">{tx('Touchpoints record a device type, but not the impressions and CTR this panel reports.')}</p>
            </div>
          )}
        </div>
      </div>

      {/* Operating System Breakdown */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Monitor className="w-5 h-5 text-primary" />
              {tx('Operating System')}
            </h2>
            <p className="text-xs text-muted-foreground">{tx('Performance breakdown by OS')}</p>
          </div>
        </div>

        {benchmarkData.osData && benchmarkData.osData.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {benchmarkData.osData.map((os: OsBreakdown, i: number) => (
              <div key={i} className="p-4 rounded-lg border bg-background text-center">
                <div className="w-12 h-12 mx-auto mb-2 rounded-xl bg-muted flex items-center justify-center">
                  <span className="text-lg font-bold text-muted-foreground">
                    {(os.name || os.os || '?').charAt(0).toUpperCase()}
                  </span>
                </div>
                <p className="font-medium text-sm mb-1">{os.name || os.os}</p>
                <p className="text-2xl font-bold">{os.share || 0}%</p>
                <div className="flex justify-center gap-3 mt-2 text-xs text-muted-foreground">
                  <span>{tx('CTR {{ctr}}', { ctr: formatPercent(os.ctr || 0) })}</span>
                  <span>{tx('ROAS {{roas}}', { roas: os.roas ? tx('{{roas}}x', { roas: os.roas.toFixed(1) }) : '—' })}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8">
            <Monitor className="w-7 h-7 mx-auto text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground mb-1">{tx('OS breakdown not available')}</p>
            <p className="text-xs text-muted-foreground">{tx('This needs per-OS delivery data, which we don\'t collect yet.')}</p>
          </div>
        )}
      </div>

      {/* Geographic Performance */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Globe className="w-5 h-5 text-primary" />
              {t('benchmarks.geographicPerformance')}
            </h2>
            <p className="text-xs text-muted-foreground">{t('benchmarks.performanceByRegion')}</p>
          </div>
        </div>

        {benchmarkData.geoData && benchmarkData.geoData.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {benchmarkData.geoData.map((region: GeoRegion, i: number) => (
              <div key={i} className="p-4 rounded-lg border bg-background">
                <p className="font-medium text-sm mb-2">{region.region || region.name}</p>
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{tx('Impressions')}</span>
                    <span className="font-medium">{formatCompactNumber(region.impressions || 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{tx('CTR')}</span>
                    <span className="font-medium">{formatPercent(region.ctr || 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{tx('ROAS')}</span>
                    <span className="font-semibold text-green-500">{region.roas ? tx('{{roas}}x', { roas: region.roas.toFixed(1) }) : '—'}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8">
            <Globe className="w-7 h-7 mx-auto text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground mb-1">{tx('Regional performance not available')}</p>
            <p className="text-xs text-muted-foreground">{tx('Touchpoints record a country, but not the impressions and ROAS this panel reports.')}</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default Benchmarks
