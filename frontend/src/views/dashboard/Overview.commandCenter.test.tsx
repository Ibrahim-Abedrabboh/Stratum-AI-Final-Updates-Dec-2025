/**
 * Overview mounts the Command Center for real tenants (B-079 follow-up).
 *
 * The Command Center shows the nightly stored campaign scores. It needs a
 * tenant, so it is left out without one.
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'

const state = vi.hoisted(() => ({ hasTenant: true }))

vi.mock('./overview/useOverviewData', async () => {
  const mock = await import('./overview/__fixtures__/overviewFixtures')
  return {
    useOverviewData: () => ({
      kpis: mock.mockKpis,
      alertSummaries: mock.mockAlertSummaries,
      autopilotDecisions: mock.mockAutopilotDecisions,
      trustHolds: [],
      trustHoldsError: null,
      pacingBreaches: [],
      pacingError: null,
      signal: null,
      nominal: false,
      isLoading: false,
      error: null,
      hasTenant: state.hasTenant,
    }),
  }
})

vi.mock('@/components/billing/OutcomeNudge', () => ({ OutcomeNudge: () => null }))

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { tenant_id: 7 }, isAuthenticated: true }),
}))

vi.mock('@/api/autopilot', () => ({
  useConfirmAction: () => ({ mutateAsync: () => Promise.resolve(), isPending: false }),
  useDismissAction: () => ({ mutateAsync: () => Promise.resolve(), isPending: false }),
}))

vi.mock('./overview/CommandCenterPanel', () => ({
  CommandCenterPanel: ({ tenantId }: { tenantId: number }) => (
    <div data-testid="command-center">tenant {tenantId}</div>
  ),
}))

vi.mock('@/components/auth/ProtectedRoute', () => ({ meetsRoleRequirement: () => true }))
vi.mock('@/api/pacing', () => ({
  useDailyKPIs: () => ({ data: [], isLoading: false, isError: false }),
}))

import '@/i18n'
import Overview from './Overview'

beforeAll(() => {
  if (!('ResizeObserver' in globalThis)) {
    class ResizeObserverMock {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
    ;(globalThis as unknown as { ResizeObserver: typeof ResizeObserverMock }).ResizeObserver =
      ResizeObserverMock
  }
})

function renderOverview() {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={['/dashboard/overview']}>
        <Routes>
          <Route path="/dashboard/overview" element={<Overview />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  )
}

describe('Overview Command Center', () => {
  beforeEach(() => {
    state.hasTenant = true
  })

  it('mounts the Command Center for the signed-in tenant', () => {
    renderOverview()
    expect(screen.getByTestId('command-center')).toHaveTextContent('tenant 7')
  })

  it('leaves it out without a workspace', () => {
    state.hasTenant = false
    renderOverview()
    expect(screen.queryByTestId('command-center')).not.toBeInTheDocument()
    expect(screen.queryByText('Demo data')).not.toBeInTheDocument()
    expect(screen.getByText(/No workspace is linked/)).toBeInTheDocument()
  })
})
