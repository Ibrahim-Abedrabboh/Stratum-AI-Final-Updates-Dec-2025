/**
 * Tenant Overview (Head of Marketing View)
 *
 * Primary goal: Trust, control, decisions, reporting
 * Shows EMQ + Confidence + Autopilot Mode + KPIs
 *
 * Shows only the tenant's own data. A figure with no source is left out, and
 * an empty or failed list says so. Left out because the API has no
 * measurement behind them: budget at risk (a flat amount per queued action),
 * volatility and EMQ drivers (estimated when absent), and yesterday's EMQ
 * (score minus 2 when there is no earlier day).
 */

import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  TrustStatusHeader,
  EmqScoreCard,
  EmqFixPlaybookPanel,
  EmqTimeline,
  KpiStrip,
  ActionsPanel,
  measuredEmq,
  toActions,
  toPlaybookItems,
  toTimelineEvents,
  type PlaybookItem,
  type Kpi,
} from '@/components/shared'
import {
  useEmqScore,
  useAutopilotState,
  useEmqPlaybook,
  useEmqIncidents,
  useUpdatePlaybookItem,
} from '@/api/hooks'
import { useTenantOverview, useTenantRecommendations } from '@/api/hooks'
import { useDashboardOverview } from '@/api/dashboard'
import { previousValue } from '@/lib/dashboardMetrics'
import { TrustGatePanel } from '@/components/trust/TrustGatePanel'
import { EmergencyStop } from '@/components/autopilot/EmergencyStop'
import { useTenantId } from '@/stores/tenantStore'
import { cn } from '@/lib/utils'
import { useToast } from '@/components/ui/use-toast'
import { exportDashboardPDF } from '@/utils/pdfExport'
import { DocumentArrowDownIcon, CalendarIcon } from '@heroicons/react/24/outline'
import { tx } from '@/i18n/tx'

const NO_VALUE = '—'

/** Holds a section's place while its data loads. */
function SectionSkeleton({ className }: { className: string }) {
  return (
    <div
      role="status"
      aria-label={tx('Loading')}
      className={cn('rounded-2xl bg-muted/40 animate-pulse', className)}
    />
  )
}

/** First day of a range of `days` days that ends today. */
function rangeStart(days: number): string {
  return new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
}

export default function TenantOverview() {
  const { t } = useTranslation()
  const { tenantId } = useParams<{ tenantId: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const sessionTenantId = useTenantId()
  // /dashboard/trust mounts this view with no :tenantId URL segment —
  // fall back to the session tenant so tenant-scoped calls hit the right
  // tenant instead of the hardcoded 1.
  const tid = tenantId ? parseInt(tenantId, 10) : (sessionTenantId ?? 1)

  // Date range state
  const [dateRange, setDateRange] = useState({
    start: rangeStart(30),
    end: new Date().toISOString().split('T')[0],
  })
  const [dateRangeLabel, setDateRangeLabel] = useState('Last 30 days')

  const updatePlaybookItem = useUpdatePlaybookItem(tid)

  // Fetch data
  const { data: emqData, isLoading: emqLoading } = useEmqScore(tid)
  const { data: autopilotData, isLoading: autopilotLoading } = useAutopilotState(tid)
  const playbookQuery = useEmqPlaybook(tid)
  const incidentsQuery = useEmqIncidents(tid, dateRange.start, dateRange.end)
  const recommendationsQuery = useTenantRecommendations(tid)
  const { data: totals, isLoading: totalsLoading } = useTenantOverview(tid)
  // The only source with a real previous period. It always answers for the
  // signed-in user's own tenant, so never use it for another tenant.
  const isOwnTenant = tid === sessionTenantId
  const { data: periodData, isLoading: periodLoading } = useDashboardOverview(
    'custom',
    isOwnTenant,
    dateRange.start,
    dateRange.end
  )
  const kpisLoading = isOwnTenant ? periodLoading : totalsLoading

  // Without signal data the API sends a placeholder score, and fixes chosen
  // from it. Neither describes this tenant.
  const emqScore = measuredEmq(emqData)
  const autopilotMode = autopilotData?.mode ?? null

  const buildKpis = (): Kpi[] => {
    const kpi = (
      id: string,
      label: string,
      format: Kpi['format'],
      value: number | null | undefined,
      previous?: number
    ): Kpi => ({
      id,
      label,
      format,
      value: value ?? NO_VALUE,
      previousValue: previous,
      trendIsPositive: id !== 'cpa',
      confidence: emqScore ?? undefined,
    })

    if (isOwnTenant) {
      const m = periodData?.has_campaigns ? periodData.metrics : undefined
      // ROAS needs spend and CPA needs conversions; the API sends 0 without.
      const roas = m && m.spend.value > 0 ? m.roas : undefined
      const cpa = m && m.conversions.value > 0 ? m.cpa : undefined
      return [
        kpi('spend', 'Spend', 'currency', m?.spend.value, previousValue(m?.spend)),
        kpi('revenue', 'Revenue', 'currency', m?.revenue.value, previousValue(m?.revenue)),
        kpi('roas', 'ROAS', 'multiplier', roas?.value, previousValue(roas)),
        kpi('cpa', 'CPA', 'currency', cpa?.value, previousValue(cpa)),
      ]
    }

    const k = totals?.kpis
    return [
      kpi('spend', 'Spend', 'currency', k?.total_spend),
      kpi('revenue', 'Revenue', 'currency', k?.total_revenue),
      kpi('roas', 'ROAS', 'multiplier', k && k.total_spend > 0 ? k.roas : null),
      kpi('cpa', 'CPA', 'currency', k?.cpa || null),
    ]
  }

  const playbook = toPlaybookItems(playbookQuery.data, emqScore)
  const timeline = toTimelineEvents(incidentsQuery.data)
  const actions = toActions(recommendationsQuery.data?.recommendations)

  const playbookEmpty = () => {
    if (emqScore === null) return t('trustPage.playbookNoData')
    return playbookQuery.isError ? t('trustPage.playbookError') : t('trustPage.playbookEmpty')
  }

  // Handler: View EMQ details in signal hub
  const handleViewDetails = () => {
    navigate(`/tenant/${tid}/signal-hub`)
  }

  // Handler: Playbook item click - navigate to fix page or show details
  const handlePlaybookItemClick = (item: PlaybookItem) => {
    if (item.actionUrl) {
      navigate(item.actionUrl)
    } else {
      // Navigate to signal-hub with item context
      navigate(`/tenant/${tid}/signal-hub?issue=${item.id}`)
    }
  }

  // Handler: Assign playbook item
  const handlePlaybookAssign = async (item: PlaybookItem) => {
    try {
      await updatePlaybookItem.mutateAsync({
        itemId: item.id,
        updates: { status: 'in_progress', owner: item.owner || 'Team' },
      })
      toast({
        title: tx('Assigned'),
        description: tx('"{{title}}" has been assigned to {{owner}} and marked as in progress.', { title: tx(item.title), owner: item.owner || tx('Team') }),
      })
    } catch (error) {
      toast({
        title: tx('Assignment Failed'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to assign playbook item.'),
        variant: 'destructive',
      })
    }
  }

  // Handler: Apply playbook fix
  const handlePlaybookApply = async (item: PlaybookItem) => {
    try {
      await updatePlaybookItem.mutateAsync({
        itemId: item.id,
        updates: { status: 'completed' },
      })
      toast({
        title: tx('Fix Applied'),
        description: tx('Successfully applied: {{title}}. Expected EMQ improvement: +{{estimatedImpact}}', { title: tx(item.title), estimatedImpact: item.estimatedImpact }),
      })
    } catch (error) {
      toast({
        title: tx('Error'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to apply fix'),
        variant: 'destructive',
      })
    }
  }

  // Handler: Date range change
  const handleDateRangeChange = () => {
    // Cycle through common date ranges
    const ranges = [
      { days: 7, label: 'Last 7 days' },
      { days: 14, label: 'Last 14 days' },
      { days: 30, label: 'Last 30 days' },
      { days: 90, label: 'Last 90 days' },
    ]
    const currentIndex = ranges.findIndex((r) => r.label === dateRangeLabel)
    const nextIndex = (currentIndex + 1) % ranges.length
    const nextRange = ranges[nextIndex]

    const end = new Date()

    setDateRange({
      start: rangeStart(nextRange.days),
      end: end.toISOString().split('T')[0],
    })
    setDateRangeLabel(nextRange.label)
  }

  // Handler: Export report
  const handleExportReport = async () => {
    try {
      toast({ title: tx('Export Started'), description: tx('Generating PDF report...') })
      await exportDashboardPDF(`Tenant_${tid}`)
      toast({ title: tx('Export Complete'), description: tx('Report PDF has been downloaded.') })
    } catch (error) {
      toast({
        title: tx('Export Failed'),
        description: error instanceof Error ? tx(error.message) : tx('Failed to generate report PDF.'),
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{tx('Overview')}</h1>
          <p className="text-muted-foreground">{tx('Trust & Performance Dashboard')}</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleDateRangeChange}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors"
          >
            <CalendarIcon className="w-4 h-4" />
            {tx(dateRangeLabel)}
          </button>
          <button
            onClick={handleExportReport}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90 transition-colors"
          >
            <DocumentArrowDownIcon className="w-4 h-4" />
            {tx('Export Report')}
          </button>
        </div>
      </div>

      {/* Trust Status Header - Always visible */}
      <div data-tour="trust-header">
        {emqLoading || autopilotLoading ? (
          <SectionSkeleton className="h-56" />
        ) : (
          <TrustStatusHeader
            emqScore={emqScore}
            autopilotMode={autopilotMode}
            onViewDetails={handleViewDetails}
          />
        )}
      </div>

      {/* Emergency stop — operator kill switch for autopilot execution */}
      <EmergencyStop tenantId={tid} />

      {/* KPI Strip with confidence stamp */}
      <div data-tour="kpi-strip">
        {kpisLoading ? (
          <SectionSkeleton className="h-32" />
        ) : (
          <KpiStrip kpis={buildKpis()} emqScore={emqScore ?? undefined} />
        )}
      </div>

      {/* Main content grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left column - EMQ Details */}
        <div className="lg:col-span-2 space-y-6">
          {/* Trust Gate — live engine posture + "would this run?" preview */}
          <div data-tour="trust-gate">
            <TrustGatePanel tenantId={tid} />
          </div>

          {/* EMQ Score Card */}
          {emqScore !== null && <EmqScoreCard score={emqScore} showDrivers={false} />}

          {/* Fix Playbook */}
          <div data-tour="fix-playbook">
            {playbookQuery.isLoading || emqLoading ? (
              <SectionSkeleton className="h-48" />
            ) : (
              <EmqFixPlaybookPanel
                items={playbook}
                onItemClick={handlePlaybookItemClick}
                onAssign={handlePlaybookAssign}
                onApply={handlePlaybookApply}
                maxItems={5}
                emptyMessage={playbookEmpty()}
              />
            )}
          </div>
        </div>

        {/* Right column - Actions & Timeline */}
        <div className="space-y-6">
          {/* Actions Panel */}
          {recommendationsQuery.isLoading ? (
            <SectionSkeleton className="h-48" />
          ) : (
            <ActionsPanel
              actions={actions}
              autopilotMode={autopilotMode ?? 'frozen'}
              readOnly
              maxActions={5}
              emptyMessage={
                recommendationsQuery.isError ? t('trustPage.actionsError') : undefined
              }
            />
          )}

          {/* Incident Timeline */}
          {incidentsQuery.isLoading ? (
            <SectionSkeleton className="h-48" />
          ) : (
            <EmqTimeline
              events={timeline}
              maxEvents={5}
              emptyMessage={
                incidentsQuery.isError
                  ? t('trustPage.incidentsError')
                  : t('trustPage.incidentsEmpty')
              }
            />
          )}
        </div>
      </div>
    </div>
  )
}
