/**
 * The Pacing page renders the backend's pacing states and alert fields.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import en from '@/i18n/locales/en/translation.json'
import ar from '@/i18n/locales/ar/translation.json'

// Real translation files, so a missing key fails and Arabic can be checked.
const lang = vi.hoisted(() => ({ current: 'en' }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => {
      const value = key
        .split('.')
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          lang.current === 'ar' ? ar : en
        )
      if (typeof value !== 'string') return `MISSING:${key}`
      return value.replace(/\{\{(\w+)\}\}/g, (_, name) => String(vars?.[name] ?? ''))
    },
    i18n: { language: lang.current },
  }),
}))

const ok = (data: unknown) => ({ data, isError: false, isPending: false })
const mutation = { mutate: vi.fn(), isPending: false }
const useTargets = vi.fn()
let alertStats: { data: unknown } = { data: { active: 1 } }

const hookState = {
  targets: ok([]) as { data: unknown; isError: boolean; isPending: boolean },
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
  ]) as { data: unknown; isError: boolean; isPending: boolean },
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
  useTargets: (...args: unknown[]) => {
    useTargets(...args)
    return hookState.targets
  },
  useAllPacingStatus: () => hookState.pacing,
  usePacingSummary: () => hookState.summary,
  usePacingAlerts: () => hookState.alerts,
  useAlertStats: () => alertStats,
  useAcknowledgeAlert: () => mutation,
  useResolveAlert: () => mutation,
}))

const auth = vi.hoisted(() => ({ role: 'manager' }))
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { tenant_id: 1, role: auth.role } }),
}))

// The dialog has its own tests; here only its wiring matters.
vi.mock('./pacing/NewTargetDialog', () => ({
  NewTargetDialog: ({
    open,
    onCreated,
    onOpenChange,
  }: {
    open: boolean
    onCreated?: (name: string) => void
    onOpenChange: (open: boolean) => void
  }) =>
    open ? (
      <div>
        <button type="button" onClick={() => onCreated?.('Q1 revenue')}>
          stub-create
        </button>
        <button type="button" onClick={() => onOpenChange(false)}>
          stub-close
        </button>
      </div>
    ) : null,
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

  it('names each alert action and asks for inactive targets too', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /Alerts/ }))

    expect(screen.getByRole('button', { name: 'Acknowledge Spend underpacing' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Resolve Spend underpacing' })).toBeEnabled()
    expect(screen.getByText('Critical')).toBeInTheDocument()
    expect(useTargets).toHaveBeenCalledWith({ includeInactive: true })
  })

  it('shows no badge when there are no active alerts', () => {
    alertStats = { data: { active: 0 } }
    renderPage()

    expect(screen.getByRole('button', { name: 'Alerts' })).toHaveTextContent(/^Alerts$/)
    alertStats = { data: { active: 1 } }
  })

  it('announces loading while pacing is pending', () => {
    const saved = hookState.pacing
    hookState.pacing = { data: undefined, isError: false, isPending: true }
    renderPage()

    expect(screen.getByRole('status')).toHaveTextContent('Loading pacing')
    hookState.pacing = saved
  })

  it('reports a load failure', () => {
    hookState.pacing = { data: undefined, isError: true, isPending: false }
    renderPage()

    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded')
  })

  it('lets managers open the New Target dialog and confirms the new target', () => {
    auth.role = 'manager'
    hookState.pacing = ok([])
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: /New Target/ }))
    fireEvent.click(screen.getByRole('button', { name: 'stub-create' }))

    expect(screen.getByRole('status')).toHaveTextContent('Q1 revenue')
  })

  it('does not offer New Target to roles that cannot create targets', () => {
    auth.role = 'analyst'
    renderPage()

    expect(screen.queryByRole('button', { name: /New Target/ })).not.toBeInTheDocument()
    auth.role = 'manager'
  })

  it('renders in Arabic', () => {
    lang.current = 'ar'
    hookState.pacing = ok([])
    renderPage()

    expect(screen.getByRole('heading', { name: 'الوتيرة والتوقعات' })).toBeInTheDocument()
    expect(screen.getByText('الأهداف النشطة')).toBeInTheDocument()
    expect(screen.queryByText(/MISSING:/)).not.toBeInTheDocument()
    lang.current = 'en'
  })

  it('returns focus to New Target when the dialog closes', async () => {
    auth.role = 'manager'
    hookState.pacing = ok([])
    renderPage()
    const newTarget = screen.getByRole('button', { name: /New Target/ })

    fireEvent.click(newTarget)
    fireEvent.click(screen.getByRole('button', { name: 'stub-close' }))

    await waitFor(() => expect(newTarget).toHaveFocus())
    expect(screen.queryByRole('button', { name: 'stub-close' })).not.toBeInTheDocument()
  })

  it('shows alert actions to analysts but not to viewers', () => {
    auth.role = 'viewer'
    const { unmount } = renderPage()
    fireEvent.click(screen.getByRole('button', { name: /Alerts/ }))

    expect(screen.getByText('Spend underpacing')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Acknowledge/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Resolve/ })).not.toBeInTheDocument()
    unmount()

    auth.role = 'analyst'
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /Alerts/ }))

    expect(screen.getByRole('button', { name: 'Acknowledge Spend underpacing' })).toBeInTheDocument()
    auth.role = 'manager'
  })
})
