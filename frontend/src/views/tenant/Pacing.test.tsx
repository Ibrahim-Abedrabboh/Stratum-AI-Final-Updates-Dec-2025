/**
 * The Pacing page renders the backend's pacing states and alert fields.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const ok = (data: unknown) => ({ data, isError: false })
const mutation = { mutate: vi.fn() }

const hookState = {
  targets: ok([]) as { data: unknown; isError: boolean },
  pacing: ok([
    {
      targetId: 't-1',
      targetName: 'December spend',
      metricType: 'spend',
      targetValue: 10000,
      status: 'will_miss',
      currentValue: 3000,
      expectedValue: 6000,
      pacingPct: 50,
      completionPct: 30,
      projectedValue: 6500,
      projectedLower: 6000,
      projectedUpper: 7000,
      daysElapsed: 20,
      daysRemaining: 11,
      dailyAverage: 150,
      dailyNeeded: 636.36,
    },
  ]) as { data: unknown; isError: boolean },
  summary: ok({ asOfDate: '2026-12-20', total: 3, onTrack: 1, atRisk: 1, willMiss: 1 }),
  alerts: ok([
    {
      id: 'a-1',
      targetId: 't-1',
      alertType: 'underpacing_spend',
      severity: 'critical',
      status: 'active',
      title: 'Spend underpacing',
      message: 'Spend is 50% behind plan',
      pacingDate: '2026-12-20',
      currentValue: 3000,
      targetValue: 10000,
      projectedValue: null,
      deviationPct: null,
      daysRemaining: 11,
      platform: 'meta',
      campaignId: null,
      createdAt: '2026-12-20T08:00:00Z',
    },
  ]),
}

vi.mock('@/api/hooks', () => ({
  useTargets: () => hookState.targets,
  useAllPacingStatus: () => hookState.pacing,
  usePacingSummary: () => hookState.summary,
  usePacingAlerts: () => hookState.alerts,
  useAlertStats: () => ({ data: { active: 1 } }),
  useAcknowledgeAlert: () => mutation,
  useResolveAlert: () => mutation,
}))

import Pacing from './Pacing'

const renderPage = () =>
  render(
    <MemoryRouter>
      <Pacing />
    </MemoryRouter>
  )

describe('Pacing page', () => {
  it('shows the summary counts and a will-miss target', () => {
    renderPage()

    expect(screen.getByText('Will Miss')).toBeInTheDocument()
    expect(screen.getByText('December spend')).toBeInTheDocument()
    expect(screen.getByText('Will miss')).toBeInTheDocument()
    expect(screen.getByText(/needed 636\.36\/day/)).toBeInTheDocument()
  })

  it('shows alert title and copes with missing values', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /Alerts/ }))

    expect(screen.getByText('Spend underpacing')).toBeInTheDocument()
    expect(screen.getByText('Spend is 50% behind plan')).toBeInTheDocument()
    expect(screen.getByText(/Projected: —/)).toBeInTheDocument()
    expect(screen.queryByText(/Deviation:/)).not.toBeInTheDocument()
  })

  it('reports a load failure', () => {
    hookState.pacing = { data: undefined, isError: true }
    renderPage()

    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded')
  })
})
