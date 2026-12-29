/**
 * Pages that used to fill gaps with sample tenants, incidents, invoices and
 * scores. With no data, or a failed request, they must show none of it.
 */
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import '@/i18n'

const query = (data?: unknown, over = {}) => ({
  data,
  isLoading: false,
  isError: false,
  isFetching: false,
  dataUpdatedAt: 0,
  refetch: vi.fn(),
  ...over,
})
const api = vi.hoisted(() => ({ base: undefined as unknown, data: {} as Record<string, unknown> }))
const mutation = { mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false }

vi.mock('@/api/hooks', () => {
  const read = (key: string) => () => api.data[key] ?? api.base
  const names = [
    'useEmqScore',
    'useEmqVolatility',
    'useEmqIncidents',
    'useEmqPlaybook',
    'useEmqBenchmarks',
    'useEmqPortfolio',
    'useSignalHealth',
    'useAutopilotState',
    'useTenantRecommendations',
    'useTenantOverview',
    'useTenant',
    'useTenants',
    'useTenantUsage',
    'useSuperAdminTenants',
    'useRevenue',
    'useChurnRisks',
    'useSystemHealth',
    'useAuditLogs',
    'useBillingPlans',
    'useBillingInvoices',
    'useBillingSubscriptions',
    'useLivePredictions',
    'useBudgetOptimization',
    'usePredictionAlerts',
  ]
  return {
    ...Object.fromEntries(names.map((name) => [name, read(name)])),
    useEmqScores: (ids: number[]) => ids.map(() => api.data.useEmqScore ?? api.base),
    useUpdateAutopilotMode: () => mutation,
    useSuspendTenant: () => mutation,
  }
})
vi.mock('@/api/autopilot', () => ({
  useAutopilotActions: () => api.data.useAutopilotActions ?? api.base,
  getActionTypeLabel: (type: string) => type,
}))
vi.mock('@/hooks/usePriceMetrics', () => ({ usePriceMetrics: () => ({ showPriceMetrics: true }) }))
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

import Predictions from './Predictions'
import Portfolio from './am/Portfolio'
import TenantNarrative from './am/TenantNarrative'
import Audit from './superadmin/Audit'
import Benchmarks from './superadmin/Benchmarks'
import Billing from './superadmin/Billing'
import ControlTower from './superadmin/ControlTower'
import System from './superadmin/System'
import TenantProfile from './superadmin/TenantProfile'
import TenantsList from './superadmin/TenantsList'
import Console from './tenant/Console'
import SignalHub from './tenant/SignalHub'

const renderPage = (Page: ComponentType) =>
  render(
    <MemoryRouter initialEntries={['/t/7']}>
      <Routes>
        <Route path="/t/:tenantId" element={<Page />} />
      </Routes>
    </MemoryRouter>
  )

beforeEach(() => {
  api.data = {}
  api.base = query()
})

/** Names and figures from the sample data these pages used to show. */
const SAMPLE = new RegExp(
  [
    'Fashion Forward|Acme Corp|TechStart|HealthPlus|GreenGrow|Jennifer|Sarah Johnson',
    'john@example|suspicious|203\\.0\\.113|Summer Sale|Broad Interest|Brand Awareness|Conversion tracking variance|API connection timeout',
    'TikTok conversion|pixel data loss|\\$45,890|\\$24,500|1,250|15420|99\\.99|2\\.4 hours|92%',
    'E-commerce|\\b(65|72|78|82|85)\\b|Normal \\(60%\\)|protected',
  ].join('|')
)

const pages: Array<[string, ComponentType]> = [
  ['Console', Console],
  ['Signal Hub', SignalHub],
  ['Predictions', Predictions],
  ['AM portfolio', Portfolio],
  ['AM tenant narrative', TenantNarrative],
  ['Tenant profile', TenantProfile],
  ['Tenants list', TenantsList],
  ['Control Tower', ControlTower],
  ['Billing', Billing],
  ['System', System],
  ['Benchmarks', Benchmarks],
  ['Audit', Audit],
]

describe.each(pages)('%s', (_name, Page) => {
  it.each([
    ['no data', () => query()],
    ['failed requests', () => query(undefined, { isError: true })],
  ])('shows no sample data with %s', (_state, make) => {
    api.base = make()
    const { container } = renderPage(Page)
    expect(container.textContent).not.toMatch(SAMPLE)
  })
})

describe.each(pages.filter(([name]) => !['Tenant profile'].includes(name)))(
  '%s failure state',
  (_name, Page) => {
    it('says that something could not be loaded', () => {
      api.base = query(undefined, { isError: true })
      renderPage(Page)
      expect(screen.getAllByText(/could not be loaded/i).length).toBeGreaterThan(0)
    })
  }
)

describe('placeholder EMQ scores', () => {
  it.each([
    ['Console', Console],
    ['Signal Hub', SignalHub],
    ['AM tenant narrative', TenantNarrative],
    ['Tenant profile', TenantProfile],
  ] as Array<[string, ComponentType]>)('are not shown on %s', (_name, Page) => {
    api.data.useEmqScore = query({ score: 75, previousScore: 73, drivers: [], noData: true })
    api.data.useAutopilotState = query({ mode: 'normal', budgetAtRisk: 15000 })
    const { container } = renderPage(Page)
    expect(container.textContent).not.toMatch(/75|73|15,000|15K/)
  })
})

describe('real data', () => {
  it('Audit lists recorded events', () => {
    api.data.useAuditLogs = query({
      logs: [{ id: 1, timestamp: null, action: 'plan_updated', success: false, error_message: 'Nope' }],
      total: 1,
    })
    renderPage(Audit)
    expect(screen.getByText('plan_updated')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Nope')).toBeInTheDocument()
  })

  it('Audit does not read as a clean record when the log is unreadable', () => {
    api.data.useAuditLogs = query({ logs: [], total: 0, message: 'not yet migrated' })
    renderPage(Audit)
    expect(screen.getByText('Audit logs could not be loaded.')).toBeInTheDocument()
  })

  it('Signal Hub shows measured platform figures and dashes for the rest', () => {
    api.data.useSignalHealth = query({
      platform_rows: [
        { platform: 'meta', status: 'risk', emq_score: 88, event_loss_pct: 2.5, freshness_minutes: null },
      ],
      issues: ['Late events'],
      actions: ['Check the pixel'],
    })
    renderPage(SignalHub)
    expect(screen.getByText('88')).toBeInTheDocument()
    expect(screen.getByText('2.5%')).toBeInTheDocument()
    expect(screen.getByText('Late events')).toBeInTheDocument()
    expect(screen.getByText('Check the pixel')).toBeInTheDocument()
  })

  it('Signal Hub ignores a volatility index with no weekly data behind it', () => {
    api.data.useEmqVolatility = query({ svi: 15.3, trend: 'stable', weeklyData: [] })
    renderPage(SignalHub)
    expect(screen.getByText('No volatility data')).toBeInTheDocument()
  })

  it('Portfolio puts the lowest measured EMQ first and marks unmeasured tenants', () => {
    api.data.useTenants = query({ items: [{ id: 1, name: 'Real client', plan: 'pro' }] })
    api.data.useEmqScore = query({ score: 75, noData: true })
    renderPage(Portfolio)
    expect(screen.getByText('Real client')).toBeInTheDocument()
    expect(screen.getAllByText('No signal data').length).toBeGreaterThan(1)
    expect(screen.queryByText('75')).not.toBeInTheDocument()
  })

  it('System marks what the backend does not measure', () => {
    const none = null
    api.data.useSystemHealth = query({
      services: { database: 'healthy', redis: 'unhealthy' },
      queue: { depth: 0 },
      api: { requests_24h: none, error_rate: none, latency_p50_ms: none },
      pipeline: { success_rate_24h: none, jobs_failed_24h: none },
      resources: { cpu_percent: 12, memory_percent: none, disk_percent: none },
      platforms: { meta: { status: 'unknown', success_rate: none } },
    })
    renderPage(System)
    expect(screen.getByText('12%')).toBeInTheDocument()
    expect(screen.getAllByText('Not measured')).toHaveLength(8)
    // With Redis down the depth is unknown, not 0.
    expect(screen.getByText('Unknown')).toBeInTheDocument()
  })

  it('Control Tower does not count tenants when none was measured', () => {
    api.data.useEmqPortfolio = query({
      totalTenants: 0,
      byBand: { reliable: 0, directional: 0, unsafe: 0 },
    })
    renderPage(ControlTower)
    expect(screen.getAllByText('No EMQ scores measured today.').length).toBeGreaterThan(0)
    expect(screen.queryByText('0 tenants')).not.toBeInTheDocument()
  })

  it('Predictions shows campaign estimates and no estimate where there is no spend', () => {
    const campaign = {
      campaign_id: 1,
      campaign_name: 'Real campaign',
      platform: 'meta',
      current_metrics: { roas: 2.5, spend: 100, revenue: 250 },
      health_score: 64,
      status: 'good',
      optimal_budget: {
        current_daily_budget: 3,
        optimal_daily_budget: 4,
        change_percent: 30,
        expected_roas_at_optimal: 2.4,
        confidence: 0.61,
      },
      budget_scenarios: [],
    }
    api.data.useLivePredictions = query({
      prediction: {
        campaign_analyses: [
          campaign,
          {
            ...campaign,
            campaign_id: 2,
            campaign_name: 'No spend yet',
            current_metrics: { roas: 0, spend: 0, revenue: 0 },
            optimal_budget: { error: 'No spend data available' },
          },
        ],
      },
    })
    renderPage(Predictions)
    expect(screen.getByText('+30%')).toBeInTheDocument()
    expect(screen.getByText('61%')).toBeInTheDocument()
    expect(screen.getByText('No spend yet')).toBeInTheDocument()
    expect(screen.queryByText('0.00x')).not.toBeInTheDocument()
  })
})
