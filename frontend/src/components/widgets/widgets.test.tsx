/**
 * Custom Dashboard widgets show the tenant's own data, or say there is none.
 * They used to fall back to a random simulation labelled "LIVE".
 */
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import '@/i18n'

const query = (data?: unknown, over = {}) => ({
  data,
  isLoading: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
  ...over,
})
const api = vi.hoisted(() => ({}) as Record<string, unknown>)

vi.mock('@/contexts/DashboardDataContext', () => ({
  useDashboardData: () => ({
    overview: api.overview,
    topCampaigns: api.campaigns,
    daily: api.daily,
  }),
}))
vi.mock('@/api/predictions', () => ({
  useLivePredictions: () => api.live,
  usePredictionAlerts: () => api.alerts,
  useBudgetOptimization: () => api.budget,
}))
vi.mock('@/api/notifications', () => ({ useNotifications: () => api.notifications }))

import { AlertsWidget } from './AlertsWidget'
import { BudgetOptimizerWidget } from './BudgetOptimizerWidget'
import { CampaignsWidget } from './CampaignsWidget'
import { ChartWidget } from './ChartWidget'
import { KPIWidget } from './KPIWidget'
import { LivePredictionsWidget } from './LivePredictionsWidget'
import { PlatformBreakdownWidget } from './PlatformBreakdownWidget'
import { ROASAlertsWidget } from './ROASAlertsWidget'
import { SimulateSlider } from './SimulateSlider'
import { SimulatorWidget } from './SimulatorWidget'

const KEYS = ['overview', 'campaigns', 'daily', 'live', 'alerts', 'budget', 'notifications']
const setAll = (value: unknown) => KEYS.forEach((key) => (api[key] = value))
beforeEach(() => setAll(query()))

const widgets: Array<{ name: string; widget: ReactElement }> = [
  { name: 'spend KPI', widget: <KPIWidget type="spend" /> },
  { name: 'ROAS KPI', widget: <KPIWidget type="roas" /> },
  { name: 'CTR KPI', widget: <KPIWidget type="ctr" /> },
  { name: 'revenue chart', widget: <ChartWidget type="revenue" /> },
  { name: 'top campaigns', widget: <CampaignsWidget /> },
  { name: 'platform breakdown', widget: <PlatformBreakdownWidget /> },
  { name: 'alerts', widget: <AlertsWidget /> },
  { name: 'budget simulator', widget: <SimulatorWidget /> },
  { name: 'predictions', widget: <LivePredictionsWidget /> },
  { name: 'ROAS alerts', widget: <ROASAlertsWidget /> },
  { name: 'budget optimizer', widget: <BudgetOptimizerWidget /> },
]

describe.each(widgets)('$name widget', ({ widget }) => {
  it('shows no figures and no "LIVE" label without data', () => {
    const { container } = render(widget)
    // The ROAS alert filters show their own counts, which are truly 0.
    const text = (container.textContent ?? '').replace(/\(0\)|0 active alerts/g, '')
    expect(text).not.toMatch(/\d/)
    expect(text).not.toMatch(/LIVE/)
  })

  it('says the request failed instead of reading as empty', () => {
    setAll(query(undefined, { isError: true }))
    render(widget)
    expect(screen.getByText('Could not be loaded. Try again.')).toBeInTheDocument()
  })
})

const metric = (value: number, previous_value: number) => ({ value, previous_value })
const overview = {
  has_campaigns: true,
  metrics: {
    spend: metric(1200, 1000),
    roas: metric(3, 3),
    impressions: metric(0, 0),
    ctr: metric(0, 0),
  },
  platforms: [],
}

describe('widgets with data', () => {
  it('compares a KPI with a real previous period only', () => {
    api.overview = query(overview)
    const { rerender } = render(<KPIWidget type="spend" />)
    expect(screen.getByText('$1,200')).toBeInTheDocument()
    expect(screen.getByText('+20.0%')).toBeInTheDocument()
    rerender(<KPIWidget type="roas" />)
    expect(screen.getByText('3.00x')).toBeInTheDocument()
    expect(screen.queryByText(/vs previous/)).not.toBeInTheDocument()
  })

  it('does not show a CTR of 0% without impressions', () => {
    api.overview = query(overview)
    render(<KPIWidget type="ctr" />)
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  })

  it('lists campaigns, with a trend only when a score is stored', () => {
    const campaign = { id: 1, name: 'Real one', platform: 'meta', roas: 4.5, spend: 100 }
    api.campaigns = query({
      campaigns: [
        { ...campaign, trend: 'up', scaling_score: 0.4 },
        { ...campaign, id: 2, name: 'Unscored', trend: 'up', scaling_score: null },
      ],
    })
    render(<CampaignsWidget />)
    expect(screen.getByText('Real one')).toBeInTheDocument()
    expect(screen.getByText('Unscored')).toBeInTheDocument()
    expect(screen.getAllByLabelText('Trending up')).toHaveLength(1)
  })

  it('lists notifications', () => {
    api.notifications = query([
      { id: 1, title: 'Real alert', message: 'M', type: 'error', created_at: '2026-12-20T10:00:00Z' },
    ])
    render(<AlertsWidget />)
    expect(screen.getByText('Real alert')).toBeInTheDocument()
  })

  it('shows portfolio health without the assumed revenue uplift', () => {
    api.live = query({
      prediction: {
        portfolio_metrics: { portfolio_roas: 2.5, avg_health_score: 64, campaign_count: 1 },
        campaign_analyses: [
          {
            campaign_id: 1,
            campaign_name: 'Real one',
            platform: 'meta',
            health_score: 64,
            current_metrics: { roas: 2.5 },
          },
        ],
        potential_uplift: { potential_additional_revenue: 12345 },
      },
    })
    render(<LivePredictionsWidget />)
    expect(screen.getByText('Real one')).toBeInTheDocument()
    expect(screen.queryByText(/Uplift|12345|12\.3k/)).not.toBeInTheDocument()
  })

  it('shows the suggested budget split', () => {
    api.budget = query({
      budget_reallocation: [
        {
          campaign_id: 1,
          campaign_name: 'Real one',
          current_budget: 100,
          recommended_budget: 130,
          change_percent: 30,
        },
      ],
    })
    render(<BudgetOptimizerWidget />)
    expect(screen.getByText('+30%')).toBeInTheDocument()
  })
})

describe('SimulateSlider', () => {
  const baseline = {
    name: 'All campaigns',
    currentSpend: 100,
    currentRevenue: 300,
    currentROAS: 3,
    currentImpressions: 1000,
    currentClicks: 50,
    currentConversions: 5,
  }
  it('has no sliders without the tenant’s own baseline', () => {
    const { rerender } = render(<SimulateSlider />)
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
    expect(screen.getByText(/before it can estimate/)).toBeInTheDocument()
    rerender(<SimulateSlider campaign={{ ...baseline, currentClicks: 0 }} />)
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
  })
  it('projects from a real baseline', () => {
    render(<SimulateSlider campaign={baseline} />)
    expect(screen.getAllByRole('slider')).toHaveLength(3)
  })
})
