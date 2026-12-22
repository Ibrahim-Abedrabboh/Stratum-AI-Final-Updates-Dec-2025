/**
 * Command Center dismissals are recorded in the actions queue, but they are
 * not autopilot decisions: the Overview decisions list leaves them out.
 */
import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const idle = { data: undefined, isPending: false, error: null }

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { tenant_id: 7 } }),
}))
vi.mock('@/api/dashboard', () => ({
  useDashboardOverview: () => idle,
  useDashboardSignalHealth: () => idle,
}))
vi.mock('@/api/trustLayer', () => ({ useTrustStatus: () => idle }))
vi.mock('@/api/pacing', () => ({ usePacingSummary: () => idle }))
vi.mock('@/api/autopilot', () => ({
  useAutopilotActions: () => ({
    data: [
      {
        id: 'a-1',
        action_type: 'budget_increase',
        status: 'applied',
        entity_type: 'campaign',
        entity_id: 'ext_1',
        entity_name: 'Spring Sale',
        created_at: '2026-12-21T08:00:00Z',
      },
      {
        id: 'a-2',
        action_type: 'dismiss_recommendation',
        status: 'dismissed',
        entity_type: 'campaign',
        entity_id: 'ext_2',
        entity_name: 'Steady',
        created_at: '2026-12-21T09:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
}))

import { useOverviewData } from './useOverviewData'

describe('useOverviewData decisions', () => {
  it('leaves Command Center dismissals out of the autopilot decisions', () => {
    const { result } = renderHook(() => useOverviewData())

    expect(result.current.autopilotDecisions.map((d) => d.id)).toEqual(['a-1'])
  })
})
