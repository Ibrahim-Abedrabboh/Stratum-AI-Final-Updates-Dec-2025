/**
 * /dashboard/trust shows the tenant's own figures, or says there are none.
 * It must not fill gaps with sample KPIs, fixes, incidents or actions.
 */
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'

const query = (data?: unknown, over = {}) => ({ data, isLoading: false, isError: false, ...over })
const mutation = { mutateAsync: vi.fn(), isPending: false }

const api = vi.hoisted(() => ({
  sessionTenant: 7 as number | null,
  emq: {} as unknown,
  autopilot: {} as unknown,
  playbook: {} as unknown,
  incidents: {} as unknown,
  totals: {} as unknown,
  period: {} as unknown,
  recommendations: {} as unknown,
}))

vi.mock('@/api/hooks', () => ({
  useEmqScore: () => api.emq,
  useAutopilotState: () => api.autopilot,
  useEmqPlaybook: () => api.playbook,
  useEmqIncidents: () => api.incidents,
  useUpdatePlaybookItem: () => mutation,
  useTenantOverview: () => api.totals,
  useTenantRecommendations: () => api.recommendations,
}))
vi.mock('@/api/dashboard', () => ({ useDashboardOverview: () => api.period }))
vi.mock('@/api/autopilot', () => ({
  useApproveAction: () => mutation,
  useDismissAction: () => mutation,
  useQueueAction: () => mutation,
}))
vi.mock('@/components/trust/TrustGatePanel', () => ({ TrustGatePanel: () => null }))
vi.mock('@/components/autopilot/EmergencyStop', () => ({ EmergencyStop: () => null }))
vi.mock('@/stores/tenantStore', () => ({ useTenantId: () => api.sessionTenant }))
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/utils/pdfExport', () => ({ exportDashboardPDF: vi.fn() }))

import TenantOverview from './Overview'

const metric = (value: number, previous: number | null) => ({ value, previous_value: previous })
const period = (over = {}) => ({
  has_campaigns: true,
  metrics: {
    spend: metric(1200, 1000),
    revenue: metric(3600, 4000),
    roas: metric(3, 4),
    cpa: metric(12, 10),
    conversions: metric(100, 100),
    ...over,
  },
})

/** Values from the sample data this page used to show. */
const SAMPLE =
  /45,000|180,000|4\.00x|\$25\b|EMQ 85|EMQ 75|Fix Meta pixel|Google Ads API timeout|tracking degraded|sync restored|Summer Sale|Broad Targeting|Stable|Budget at Risk/

const renderPage = () =>
  render(
    <MemoryRouter>
      <TenantOverview />
    </MemoryRouter>
  )

beforeEach(() => {
  api.sessionTenant = 7
  api.emq = query()
  api.autopilot = query()
  api.playbook = query()
  api.incidents = query()
  api.totals = query()
  api.period = query()
  api.recommendations = query()
})

describe('Trust overview without data', () => {
  it('shows no sample figures when nothing loaded', () => {
    const { container } = renderPage()
    expect(container.textContent).not.toMatch(SAMPLE)
    expect(container.textContent).not.toMatch(/vs prev/)
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4)
  })

  it('shows empty states for empty lists', () => {
    api.playbook = query([])
    api.incidents = query([])
    api.recommendations = query({ recommendations: [], total: 0 })
    api.emq = query({ score: 90, previousScore: 88, drivers: [] })
    const { container } = renderPage()
    expect(container.textContent).not.toMatch(SAMPLE)
    expect(screen.getByText('No fixes recommended right now.')).toBeInTheDocument()
    expect(screen.getByText('No incidents in this period.')).toBeInTheDocument()
    expect(screen.getByText('No pending actions')).toBeInTheDocument()
  })

  it('says a list could not be loaded when the request failed', () => {
    const failed = query(undefined, { isError: true })
    api.emq = query({ score: 90, previousScore: null, drivers: [] })
    api.playbook = failed
    api.incidents = failed
    api.recommendations = failed
    renderPage()
    expect(screen.getByText('Fixes could not be loaded.')).toBeInTheDocument()
    expect(screen.getByText('Incidents could not be loaded.')).toBeInTheDocument()
    expect(screen.getByText('Actions could not be loaded.')).toBeInTheDocument()
  })

  // The API sends a placeholder score of 75, and fixes based on it, when a
  // tenant has no signal data. Neither is a measurement.
  it('ignores the placeholder EMQ score and its fixes', () => {
    api.emq = query({ score: 75, previousScore: 73, drivers: [], noData: true })
    api.playbook = query([
      {
        id: 'x',
        title: 'Placeholder fix',
        description: '',
        priority: 'low',
        estimatedImpact: 2,
        status: 'pending',
      },
    ])
    const { container } = renderPage()
    expect(container.textContent).not.toMatch(/75|73/)
    expect(screen.queryByText('Placeholder fix')).not.toBeInTheDocument()
    expect(screen.getByText('EMQ —')).toBeInTheDocument()
  })

  it('does not show autopilot as normal when its state is unknown', () => {
    renderPage()
    expect(screen.queryByText('Normal')).not.toBeInTheDocument()
    expect(screen.getByText('Autopilot status unavailable')).toBeInTheDocument()
  })
})

describe('Trust overview with real data', () => {
  const strip = () => within(document.querySelector('[data-tour="kpi-strip"]') as HTMLElement)

  it('compares KPIs with the real previous period', () => {
    api.period = query(period())
    renderPage()
    expect(strip().getByText('$1,200')).toBeInTheDocument()
    expect(strip().getAllByText('20.0%')).toHaveLength(2) // spend and CPA: up 20%
    expect(strip().getByText('10.0%')).toBeInTheDocument() // revenue: down 10%
    expect(strip().getByText('25.0%')).toBeInTheDocument() // ROAS: down 25%
  })

  // With no history the API repeats the current value as the previous one.
  it('leaves the comparison out when there is no earlier period', () => {
    api.period = query(
      period({
        spend: metric(1200, 1200),
        revenue: metric(3600, 3600),
        roas: metric(3, 3),
        cpa: metric(12, 0),
      })
    )
    renderPage()
    expect(strip().getByText('$1,200')).toBeInTheDocument()
    expect(strip().queryByText('vs prev')).not.toBeInTheDocument()
  })

  it('shows a dash, not 0, for ROAS without spend and CPA without conversions', () => {
    api.period = query(
      period({
        spend: metric(0, null),
        revenue: metric(0, null),
        roas: metric(0, null),
        cpa: metric(0, null),
        conversions: metric(0, null),
      })
    )
    renderPage()
    expect(strip().getAllByText('$0')).toHaveLength(2)
    expect(strip().getAllByText('—')).toHaveLength(2)
  })

  // /dashboard/overview always answers for the signed-in user's own tenant.
  it("uses the viewed tenant's totals when it is not the session tenant", () => {
    api.sessionTenant = null
    api.period = query(period())
    api.totals = query({ kpis: { total_spend: 500, total_revenue: 900, roas: 1.8, cpa: 0 } })
    renderPage()
    expect(strip().getByText('$500')).toBeInTheDocument()
    expect(strip().queryByText('$1,200')).not.toBeInTheDocument()
    expect(strip().queryByText('vs prev')).not.toBeInTheDocument()
  })

  it('shows the measured EMQ score without estimated extras', () => {
    api.emq = query({ score: 91.5, previousScore: 89.5, drivers: [] })
    api.autopilot = query({ mode: 'limited', budgetAtRisk: 15000 })
    api.recommendations = query({
      recommendations: [
        {
          type: 'fix_campaign',
          priority: 'high',
          title: 'Investigate: Real campaign',
          description: 'ROAS -30.0% vs baseline.',
          expected_impact: { scaling_score: -0.6 },
        },
      ],
      total: 1,
    })
    renderPage()
    expect(screen.getByText('EMQ 91.5')).toBeInTheDocument()
    expect(screen.getByText('Limited')).toBeInTheDocument()
    expect(screen.getByText('Investigate: Real campaign')).toBeInTheDocument()
    expect(screen.queryByText(/from yesterday/)).not.toBeInTheDocument()
    expect(screen.queryByText(/15,000|15K/)).not.toBeInTheDocument()
    expect(screen.queryByText('Freshness')).not.toBeInTheDocument()
  })
})

describe('Trust overview in the light theme', () => {
  it('uses theme tokens for text that is not on a coloured button', () => {
    api.emq = query({ score: 91, previousScore: 90, drivers: [] })
    api.period = query(period())
    api.incidents = query([
      {
        id: 'i',
        type: 'degradation',
        title: 'Real incident',
        timestamp: '2026-12-20T10:00:00Z',
        severity: 'high',
      },
    ])
    const { container } = renderPage()
    const white = [...container.querySelectorAll('.text-white')].filter(
      (el) => el.tagName !== 'BUTTON'
    )
    expect(white).toEqual([])
    // Its old gradient class was never defined, so it was white on white.
    expect(screen.getByRole('button', { name: /Export Report/ })).toHaveClass(
      'bg-primary',
      'text-primary-foreground'
    )
  })
})
