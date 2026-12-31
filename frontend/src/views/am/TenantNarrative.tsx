/**
 * Tenant Narrative (Account Manager Client Story View)
 *
 * Detailed view of a specific tenant for client communication
 * Shows "what changed", timeline, blocked actions, and fix playbook
 */

import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { usePriceMetrics } from '@/hooks/usePriceMetrics'
import {
  TrustStatusHeader,
  EmqScoreCard,
  EmqTimeline,
  EmqFixPlaybookPanel,
  KpiStrip,
  measuredEmq,
  toPlaybookItems,
  toTimelineEvents,
  type Kpi,
} from '@/components/shared'
import {
  useTenant,
  useTenantOverview,
  useEmqScore,
  useAutopilotState,
  useEmqPlaybook,
  useEmqIncidents,
} from '@/api/hooks'
import { getActionTypeLabel, useAutopilotActions } from '@/api/autopilot'
import {
  ArrowLeftIcon,
  DocumentArrowDownIcon,
  CalendarIcon,
  XCircleIcon,
  ClockIcon,
} from '@heroicons/react/24/outline'
import { dateLocale, tx } from '@/i18n/tx'

export default function TenantNarrative() {
  const { tenantId } = useParams<{ tenantId: string }>()
  const { showPriceMetrics } = usePriceMetrics()
  const tid = parseInt(tenantId || '', 10)

  const [activeTab, setActiveTab] = useState<'summary' | 'timeline' | 'blocked' | 'playbook'>('summary')

  // Date range
  const dateRange = {
    start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0],
  }

  // Fetch data
  const { data: tenantData } = useTenant(tid)
  const { data: emqData } = useEmqScore(tid)
  const { data: autopilotData } = useAutopilotState(tid)
  const playbookQuery = useEmqPlaybook(tid)
  const incidentsQuery = useEmqIncidents(tid, dateRange.start, dateRange.end)
  const { data: totals } = useTenantOverview(tid)
  const heldQuery = useAutopilotActions(tid, { status: 'pending_approval', limit: 200 })

  const emqScore = measuredEmq(emqData)
  const autopilotMode = autopilotData?.mode ?? null
  const tenantName = tenantData?.name ?? tx('Tenant {{id}}', { id: tenantId })

  const totalSpend = totals?.kpis.total_spend ?? 0
  const kpis: Kpi[] = [
    { id: 'spend', label: 'Total spend', format: 'currency', value: totals?.kpis.total_spend ?? '—' },
    {
      id: 'revenue',
      label: 'Total revenue',
      format: 'currency',
      value: totals?.kpis.total_revenue ?? '—',
    },
    {
      id: 'roas',
      label: 'ROAS',
      format: 'multiplier',
      value: totals && totalSpend > 0 ? totals.kpis.roas : '—',
    },
    { id: 'cpa', label: 'CPA', format: 'currency', value: totals?.kpis.cpa || '—' },
  ]

  const heldActions = heldQuery.data?.actions ?? []
  const playbook = toPlaybookItems(playbookQuery.data, emqScore)
  const timeline = toTimelineEvents(incidentsQuery.data)
  const timelineEmpty = incidentsQuery.isError
    ? tx('Incidents could not be loaded.')
    : 'No incidents in this period.'

  const tabs = [
    { id: 'summary' as const, label: 'Client Summary' },
    { id: 'timeline' as const, label: 'What Changed' },
    { id: 'blocked' as const, label: 'What We Blocked' },
    { id: 'playbook' as const, label: 'Fix Playbook' },
  ]

  const handleExportPDF = () => {
    // Generate a printable PDF view of the narrative
    const printContent = document.querySelector('[data-tour="tenant-narrative"]')
    if (printContent) {
      const printWindow = window.open('', '_blank')
      if (printWindow) {
        printWindow.document.write(`
          <html>
            <head>
              <title>Client Narrative - ${tenantId}</title>
              <style>
                body { font-family: system-ui, sans-serif; padding: 2rem; color: #1a1a1a; }
                h1, h2, h3 { color: #111; }
                .metric { display: inline-block; margin: 0.5rem 1rem 0.5rem 0; padding: 0.5rem 1rem; background: #f5f5f5; border-radius: 8px; }
              </style>
            </head>
            <body>
              <h1>Client Narrative Report</h1>
              <p>Generated: ${new Date().toLocaleDateString(dateLocale())}</p>
              <hr />
              ${printContent.innerHTML}
            </body>
          </html>
        `)
        printWindow.document.close()
        printWindow.print()
      }
    }
  }

  const handleScheduleCall = () => {
    // Open calendar link for scheduling a follow-up call
    const subject = encodeURIComponent(`Stratum AI - Follow-up Call`)
    const body = encodeURIComponent(`Hi,\n\nI'd like to schedule a follow-up call to discuss your campaign performance.\n\nBest regards`)
    // Use mailto as a fallback for calendar integration
    window.open(`mailto:?subject=${subject}&body=${body}`, '_blank')
  }

  return (
    <div data-tour="tenant-narrative" className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link
            to="/dashboard/am/portfolio"
            className="p-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeftIcon className="rtl-flip w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-foreground">{tenantName}</h1>
              {tenantData && (
                <span className="px-2 py-1 rounded-full text-xs capitalize bg-stratum-500/10 text-stratum-400">
                  {tenantData.plan}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleScheduleCall}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors"
          >
            <CalendarIcon className="w-4 h-4" />
            {tx('Schedule Call')}
          </button>
          <button
            data-tour="export-pdf"
            onClick={handleExportPDF}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90 transition-colors"
          >
            <DocumentArrowDownIcon className="w-4 h-4" />
            {tx('Export PDF')}
          </button>
        </div>
      </div>

      {/* Trust Status */}
      <TrustStatusHeader
        emqScore={emqScore}
        autopilotMode={autopilotMode}
        onViewDetails={() => setActiveTab('timeline')}
      />

      {/* KPI Strip */}
      {showPriceMetrics && <KpiStrip kpis={kpis} emqScore={emqScore ?? undefined} />}

      {/* Tabs */}
      <div data-tour="narrative-tabs" className="flex flex-wrap items-center gap-2 border-b border-foreground/10 pb-4">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            data-tour={tab.id === 'playbook' ? 'fix-playbook' : undefined}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'px-4 py-2 rounded-lg transition-colors',
              activeTab === tab.id
                ? 'bg-stratum-500/10 text-stratum-400'
                : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5'
            )}
          >
            {tx(tab.label)}
            {tab.id === 'blocked' && heldActions.length > 0 && (
              <span className="ms-2 px-2 py-0.5 rounded-full bg-warning/20 text-warning text-xs">
                {heldActions.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            {emqScore === null ? (
              <p className="rounded-2xl border border-border bg-card p-6 text-muted-foreground">
                {tx('No signal data yet, so data quality cannot be scored.')}
              </p>
            ) : (
              <EmqScoreCard score={emqScore} showDrivers={false} />
            )}
          </div>
          <div>
            <EmqTimeline events={timeline} maxEvents={6} emptyMessage={tx(timelineEmpty)} />
          </div>
        </div>
      )}

      {activeTab === 'timeline' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">{tx('What Changed (Last 30 Days)')}</h2>
          </div>
          <EmqTimeline events={timeline} maxEvents={20} emptyMessage={tx(timelineEmpty)} />
        </div>
      )}

      {activeTab === 'blocked' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-foreground">{tx('What We Blocked')}</h2>
              <p className="text-sm text-muted-foreground">
                {tx('Autopilot actions held for manual review')}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {heldActions.length === 0 && (
              <p className="rounded-xl border border-border bg-card p-6 text-center text-muted-foreground">
                {heldQuery.isError
                  ? tx('Held actions could not be loaded.')
                  : heldQuery.isLoading
                    ? tx('Loading…')
                    : tx('No actions are being held.')}
              </p>
            )}
            {heldActions.map((action) => (
              <div
                key={action.id}
                className="flex items-start gap-3 p-4 rounded-xl bg-surface-secondary border border-foreground/10"
              >
                <div className="p-2 rounded-lg bg-warning/10">
                  <XCircleIcon className="w-5 h-5 text-warning" />
                </div>
                <div>
                  <h3 className="font-medium text-foreground">
                    {tx(getActionTypeLabel(action.action_type))}:{' '}
                    {action.entity_name ?? `${tx(action.entity_type)} ${action.entity_id}`}
                  </h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    {tx(action.error) ?? tx('Held for manual review')}
                  </p>
                  <p className="flex items-center gap-1 mt-2 text-sm text-muted-foreground">
                    <ClockIcon className="w-3 h-3" />
                    {new Date(action.created_at).toLocaleString(dateLocale())}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'playbook' && (
        <EmqFixPlaybookPanel
          items={playbook}
          onItemClick={() => {}}
          onAssign={() => {}}
          maxItems={10}
          emptyMessage={
            playbookQuery.isError ? tx('Fixes could not be loaded.') : tx('No fixes recommended right now.')
          }
        />
      )}
    </div>
  )
}
