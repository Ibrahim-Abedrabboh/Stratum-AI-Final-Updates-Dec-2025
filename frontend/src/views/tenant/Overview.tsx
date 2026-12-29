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
  type PlaybookItem,
  type TimelineEvent,
  type Action,
  type ActionType,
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
import { useDashboardOverview, type MetricValue } from '@/api/dashboard'
import { useApproveAction, useDismissAction, useQueueAction } from '@/api/autopilot'
import { TrustGatePanel } from '@/components/trust/TrustGatePanel'
import { EmergencyStop } from '@/components/autopilot/EmergencyStop'
import { useTenantId } from '@/stores/tenantStore'
import { cn } from '@/lib/utils'
import { useToast } from '@/components/ui/use-toast'
import { exportDashboardPDF } from '@/utils/pdfExport'
import { DocumentArrowDownIcon, CalendarIcon } from '@heroicons/react/24/outline'

const NO_VALUE = '—'

/**
 * The previous period's value, or undefined when there was none. With no
 * history the API sends 0 or repeats the current value.
 */
function previousValue(metric: MetricValue): number | undefined {
  const previous = metric.previous_value
  return previous && previous !== metric.value ? previous : undefined
}

function actionType(type: string): ActionType {
  if (type === 'anomaly_investigation') return 'risk'
  if (['fix_campaign', 'signal_health', 'creative_refresh'].includes(type)) return 'fix'
  return 'recommendation'
}

/** Holds a section's place while its data loads. */
function SectionSkeleton({ className }: { className: string }) {
  return (
    <div
      role="status"
      aria-label="Loading"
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

  // Mutation hooks for autopilot actions
  const approveAction = useApproveAction(tid)
  const dismissAction = useDismissAction(tid)
  const queueAction = useQueueAction(tid)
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
  const emqScore = emqData && !emqData.noData ? emqData.score : null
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
      const previous = (metric?: MetricValue) => (metric ? previousValue(metric) : undefined)
      // ROAS needs spend and CPA needs conversions; the API sends 0 without.
      const roas = m && m.spend.value > 0 ? m.roas : undefined
      const cpa = m && m.conversions.value > 0 ? m.cpa : undefined
      return [
        kpi('spend', 'Spend', 'currency', m?.spend.value, previous(m?.spend)),
        kpi('revenue', 'Revenue', 'currency', m?.revenue.value, previous(m?.revenue)),
        kpi('roas', 'ROAS', 'multiplier', roas?.value, previous(roas)),
        kpi('cpa', 'CPA', 'currency', cpa?.value, previous(cpa)),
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

  const playbook: PlaybookItem[] =
    emqScore === null
      ? []
      : (playbookQuery.data ?? []).map((item) => ({
          ...item,
          owner: item.owner ?? undefined,
          estimatedTime: item.estimatedTime ?? undefined,
          platform: item.platform ?? undefined,
          actionUrl: item.actionUrl ?? undefined,
        }))

  // emqImpact is left out: the API measures it against a fixed score of 80.
  const timeline: TimelineEvent[] = (incidentsQuery.data ?? []).map((i) => ({
    id: i.id,
    type: i.type,
    title: i.title,
    description: i.description ?? undefined,
    timestamp: new Date(i.timestamp),
    platform: i.platform ?? undefined,
    severity: i.severity,
    recoveryHours: i.recoveryHours ?? undefined,
  }))

  const actions: Action[] = (recommendationsQuery.data?.recommendations ?? []).map((r, index) => ({
    id: r.id ?? `recommendation-${index}`,
    type: actionType(r.type),
    title: r.title,
    description: r.description,
    status: 'pending',
    priority: r.priority === 'critical' || r.priority === 'high' ? 1 : 2,
  }))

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
        title: 'Assigned',
        description: `"${item.title}" has been assigned to ${item.owner || 'Team'} and marked as in progress.`,
      })
    } catch (error) {
      toast({
        title: 'Assignment Failed',
        description: error instanceof Error ? error.message : 'Failed to assign playbook item.',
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
        title: 'Fix Applied',
        description: `Successfully applied: ${item.title}. Expected EMQ improvement: +${item.estimatedImpact}`,
      })
    } catch (error) {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to apply fix',
        variant: 'destructive',
      })
    }
  }

  // Handler: Apply action
  const handleApplyAction = async (action: Action) => {
    try {
      await approveAction.mutateAsync(action.id)
      toast({
        title: 'Action Applied',
        description: `Successfully applied: ${action.title}`,
      })
    } catch (error) {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to apply action',
        variant: 'destructive',
      })
    }
  }

  // Handler: Dismiss action
  const handleDismissAction = async (action: Action) => {
    try {
      await dismissAction.mutateAsync(action.id)
      toast({
        title: 'Action Dismissed',
        description: `Dismissed: ${action.title}`,
      })
    } catch (error) {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to dismiss action',
        variant: 'destructive',
      })
    }
  }

  // Handler: Queue action
  const handleQueueAction = async (action: Action) => {
    try {
      await queueAction.mutateAsync({
        action_type: 'budget_increase', // Default type, would be determined by action
        entity_type: 'campaign',
        entity_id: action.id,
        entity_name: action.title,
        platform: action.platform || 'unknown',
        action_json: { description: action.description },
      })
      toast({
        title: 'Action Queued',
        description: `Queued for later: ${action.title}`,
      })
    } catch (error) {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to queue action',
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
      toast({ title: 'Export Started', description: 'Generating PDF report...' })
      await exportDashboardPDF(`Tenant_${tid}`)
      toast({ title: 'Export Complete', description: 'Report PDF has been downloaded.' })
    } catch (error) {
      toast({
        title: 'Export Failed',
        description: error instanceof Error ? error.message : 'Failed to generate report PDF.',
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Overview</h1>
          <p className="text-muted-foreground">Trust & Performance Dashboard</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleDateRangeChange}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors"
          >
            <CalendarIcon className="w-4 h-4" />
            {dateRangeLabel}
          </button>
          <button
            onClick={handleExportReport}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90 transition-colors"
          >
            <DocumentArrowDownIcon className="w-4 h-4" />
            Export Report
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
              // Unknown state fails closed: no action can be applied.
              autopilotMode={autopilotMode ?? 'frozen'}
              onApply={handleApplyAction}
              onDismiss={handleDismissAction}
              onQueue={handleQueueAction}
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
