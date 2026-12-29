/**
 * useOverviewData shows the tenant's own data or nothing. Empty, failed and
 * missing responses must never be replaced with sample figures.
 */
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const idle = { data: undefined as unknown, isPending: false, error: null as unknown }
const ok = (data: unknown) => ({ ...idle, data })
const fail = (status: number) => ({
  ...idle,
  error: { message: `Request failed with status code ${status}`, response: { status } },
})

const api = vi.hoisted(() => ({
  user: { tenant_id: 7 } as { tenant_id: number } | null,
  overview: {} as unknown,
  signal: {} as unknown,
  trust: {} as unknown,
  summary: {} as unknown,
  pacing: {} as unknown,
  recent: {} as unknown,
  held: {} as unknown,
}))

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: api.user }) }))
vi.mock('@/api/dashboard', () => ({
  useDashboardOverview: () => api.overview,
  useDashboardSignalHealth: () => api.signal,
}))
vi.mock('@/api/trustLayer', () => ({ useTrustStatus: () => api.trust }))
vi.mock('@/api/pacing', () => ({
  usePacingSummary: () => api.summary,
  useAllPacingStatus: () => api.pacing,
}))
vi.mock('@/api/autopilot', () => ({
  useAutopilotActions: (_tenant: number, filters: { status?: string }) =>
    filters.status === 'pending_approval' ? api.held : api.recent,
}))

import { useOverviewData } from './useOverviewData'

const action = (over: Record<string, unknown>) => ({
  id: 'a-1',
  action_type: 'pause_campaign',
  entity_type: 'campaign',
  entity_id: '99',
  entity_name: 'Real campaign',
  platform: 'meta',
  status: 'queued',
  created_at: '2026-12-20T10:00:00Z',
  error: null,
  requires_confirmation: false,
  approved_by: null,
  ...over,
})

const read = () => renderHook(() => useOverviewData()).result.current

beforeEach(() => {
  api.user = { tenant_id: 7 }
  api.overview = idle
  api.signal = idle
  api.trust = idle
  api.summary = idle
  api.pacing = idle
  api.recent = idle
  api.held = idle
})

describe('useOverviewData without data', () => {
  const EMPTY_KPIS = { trustGate: null, signalHealth: null, roas: null, pacing: null }

  it('leaves every KPI out when no endpoint has data', () => {
    const data = read()
    expect(data.kpis).toEqual(EMPTY_KPIS)
    expect(data.trustHolds).toEqual([])
    expect(data.pacingBreaches).toEqual([])
    expect(data.signal).toBeNull()
    expect(data.nominal).toBe(false)
  })

  it('keeps an empty actions list empty', () => {
    api.recent = ok({ actions: [], count: 0 })
    api.held = ok({ actions: [], count: 0 })
    const data = read()
    expect(data.autopilotDecisions).toEqual([])
    expect(data.alertSummaries.every((s) => s.count === 0)).toBe(true)
  })

  it('returns empty data, not sample data, without a tenant', () => {
    api.user = null
    const data = read()
    expect(data.kpis).toEqual(EMPTY_KPIS)
    expect(data.autopilotDecisions).toEqual([])
    expect(data.isLoading).toBe(false)
  })

  it('treats an unknown signal status as no score, not a score of 0', () => {
    api.signal = ok({ overall_score: 0, status: 'unknown', issues: ['No platforms connected'] })
    expect(read().kpis.signalHealth).toBeNull()
  })

  it('leaves ROAS out when nothing was spent', () => {
    api.overview = ok({
      metrics: { spend: { value: 0 }, roas: { value: 0, change_percent: 0 } },
    })
    expect(read().kpis.roas).toBeNull()
  })

  it('reports a failed holds or pacing request instead of an empty list', () => {
    api.held = fail(500)
    api.pacing = fail(404)
    const data = read()
    expect(data.trustHoldsError).toBeTruthy()
    expect(data.pacingError).toBeTruthy()
    expect(data.alertSummaries.some((s) => s.focus === 'trust-holds')).toBe(false)
  })
})

describe('useOverviewData with real data', () => {
  it('lists the actions the backend is holding as trust holds', () => {
    api.held = ok({
      actions: [
        action({
          status: 'pending_approval',
          requires_confirmation: true,
          error: 'Enforcement (soft_block): Budget cap exceeded',
        }),
      ],
      count: 1,
    })
    api.trust = ok({ automation_allowed: true, overall_status: 'ok', banners: [{}, {}, {}] })
    const data = read()
    expect(data.trustHolds).toEqual([
      {
        id: 'a-1',
        campaign: 'Real campaign',
        platform: 'meta',
        reason: 'Enforcement (soft_block): Budget cap exceeded',
        heldAt: '2026-12-20T10:00:00Z',
        action: 'pause',
        canConfirm: true,
      },
    ])
    // The count is held actions, not informational banners.
    expect(data.kpis.trustGate).toEqual({ status: 'pass', holds: 1 })
  })

  it('does not invent a trust score, and names the action correctly', () => {
    api.recent = ok({ actions: [action({}), action({ id: 'a-2', trust_score: 91 })], count: 2 })
    const [first, second] = read().autopilotDecisions
    expect(first.trust).toBeNull()
    expect(first.action).toBe('pause')
    expect(second.trust).toBe(91)
  })

  it('lists only targets that are off plan as pacing breaches', () => {
    const target = {
      targetId: 't-1',
      targetName: 'December spend',
      metricType: 'spend',
      targetValue: 10000,
      status: 'will_miss',
      currentValue: 3000,
      pacingPct: 50,
      daysRemaining: 11,
    }
    api.pacing = ok([target, { ...target, targetId: 't-2', status: 'on_track' }])
    expect(read().pacingBreaches).toEqual([
      {
        id: 't-1',
        target: 'December spend',
        metric: 'spend',
        actual: 3000,
        targetValue: 10000,
        pacingPct: 50,
        daysRemaining: 11,
      },
    ])
  })

  it('builds signal detail from measured platform rows', () => {
    api.signal = ok({ overall_score: 92, status: 'healthy', issues: [] })
    api.trust = ok({
      automation_allowed: true,
      overall_status: 'risk',
      banners: [],
      signal_health: {
        status: 'risk',
        issues: ['Late events'],
        platform_rows: [
          { platform: 'meta', emq_score: 90, event_loss_pct: 2, status: 'ok' },
          { platform: 'google', emq_score: 80, event_loss_pct: null, status: 'risk' },
        ],
      },
    })
    const data = read()
    expect(data.signal).toEqual({
      status: 'risk',
      emqScore: 85,
      eventLossPct: 2,
      affectedPlatforms: ['google'],
      issues: ['Late events'],
    })
    expect(data.kpis.signalHealth).toEqual({ score: 92, status: 'healthy' })
  })

  it('compares ROAS only with a real previous period', () => {
    const roas = (value: number, previous_value: number) => {
      api.overview = ok({ metrics: { spend: { value: 10 }, roas: { value, previous_value } } })
      return read().kpis.roas
    }
    expect(roas(3, 4)).toEqual({ value: 3, changePercent: -25 })
    // With no history the API repeats the current value.
    expect(roas(3, 3)).toEqual({ value: 3, changePercent: null })
  })

  it('is nominal only when the gate, signals and pacing are all confirmed good', () => {
    api.trust = ok({ automation_allowed: true, overall_status: 'ok', banners: [] })
    api.signal = ok({ overall_score: 92, status: 'healthy', issues: [] })
    api.summary = ok({ total: 1, onTrack: 1, atRisk: 0, willMiss: 0 })
    api.held = ok({ actions: [], count: 0 })
    expect(read().nominal).toBe(true)
    api.summary = ok({ total: 1, onTrack: 0, atRisk: 1, willMiss: 0 })
    expect(read().nominal).toBe(false)
  })
})
