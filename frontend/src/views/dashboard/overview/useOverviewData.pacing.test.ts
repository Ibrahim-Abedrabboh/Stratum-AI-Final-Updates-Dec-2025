/**
 * The Overview pacing KPI reads the real /pacing/summary counts
 * (on track / at risk / will miss) instead of falling back to mock data.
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
vi.mock('@/api/autopilot', () => ({ useAutopilotActions: () => idle }))
vi.mock('@/api/pacing', () => ({
  useAllPacingStatus: () => idle,
  usePacingSummary: () => ({
    data: { asOfDate: '2026-12-20', total: 6, onTrack: 3, atRisk: 2, willMiss: 1 },
    isPending: false,
    error: null,
  }),
}))

import { useOverviewData } from './useOverviewData'

describe('useOverviewData pacing KPI', () => {
  it('counts at-risk and will-miss targets as breaches', () => {
    const { result } = renderHook(() => useOverviewData())

    expect(result.current.kpis.pacing).toEqual({
      onTrack: 3,
      breaches: 3,
    })
  })
})
