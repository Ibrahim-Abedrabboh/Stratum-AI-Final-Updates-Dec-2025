/**
 * Dashboard tour Tests
 *
 * The tour used to stop after its welcome message: its other steps pointed at
 * elements that carried no `data-tour` marker, and its copy was English only.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: '1', name: 'A B', email: 'a@example.com', role: 'viewer', tenant_id: 1 },
    logout: vi.fn(),
  }),
}))
const none = vi.hoisted(() => () => null)
vi.mock('@/api/notifications', () => ({ useNotificationCount: () => ({ data: undefined }) }))
vi.mock('@/components/ui/command-palette', () => ({ CommandPalette: none }))
vi.mock('@/components/demo/DemoBanner', () => ({ DemoBanner: none }))
vi.mock('@/components/billing/TrialBanner', () => ({ TrialBanner: none }))
vi.mock('@/components/notifications/NotificationCenter', () => ({ NotificationCenter: none }))
vi.mock('@/components/onboarding/OnboardingChecklist', () => ({ OnboardingChecklist: none }))
vi.mock('@/components/ui/TrustGateIndicator', () => ({ TrustGateIndicator: none }))
vi.mock('@/components/onboarding', () => ({ OnboardingChat: none, OnboardingChatButton: none }))
vi.mock('@/components/feedback/FeedbackWidget', () => ({ FeedbackWidget: none }))
vi.mock('@/components/dashboard/CopilotChat', () => ({ CopilotChat: none }))
vi.mock('@/components/client/ClientContextSwitcher', () => ({ default: none }))
vi.mock('@/components/tenant/TenantSwitcher', () => ({ default: none }))
vi.mock('@/components/primitives/theme/ThemeToggle', () => ({ ThemeToggle: none }))
// Joyride needs real layout. Capture what it is given; the browser runs it.
const joyride = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }))
vi.mock('react-joyride', async (original) => ({
  ...(await original<object>()),
  default: (props: Record<string, unknown>) => {
    joyride.props = props
    return null
  },
}))

import DashboardLayout from '@/views/DashboardLayout'
import { JoyrideProvider } from './JoyrideWrapper'
import { dataTeamTour, generalTour, portfolioTour, tenantAdminTour, tenantNarrativeTour } from './tours'

const restartTour = (page?: ReactNode) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/dashboard/overview']}>
        <JoyrideProvider>
          <DashboardLayout />
          {page}
        </JoyrideProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Learning Hub' }))
  const name = i18n.t('learningHub.restartTour')
  fireEvent.click(screen.getByRole('button', { name: (label) => label.includes(name) }))
}
const steps = () => joyride.props?.steps as { target: string; content: string }[]

describe('dashboard tour', () => {
  beforeEach(async () => {
    joyride.props = null
    localStorage.clear()
    await act(() => i18n.changeLanguage('en'))
  })

  it('finds every step target in the dashboard, for the most restricted role', () => {
    restartTour()
    const missing = generalTour.steps
      .map((step) => step.target as string)
      .filter((target) => !document.querySelector(target))
    expect(missing).toEqual([])
    expect(steps()).toHaveLength(generalTour.steps.length)
  })

  it.each([portfolioTour, tenantNarrativeTour, tenantAdminTour, dataTeamTour])(
    'runs the $id on the page it is about',
    (tour) => {
      const targets = tour.steps.map((step) => step.target as string)
      const page = targets
        .filter((target) => target !== 'body')
        .map((target) => <div key={target} data-tour={target.match(/"(.+)"/)?.[1]} />)
      restartTour(page)
      expect(steps().map((step) => step.target)).toEqual(targets)
    }
  )

  it('leaves out a step whose target the user has collapsed', () => {
    restartTour()
    const overview = document.querySelector('[data-tour="overview"]')
    overview?.closest('ul')?.setAttribute('hidden', '')
    fireEvent.click(screen.getByRole('button', { name: 'Learning Hub' }))
    fireEvent.click(screen.getByRole('button', { name: /^Restart tour/ }))
    expect(steps().map((step) => step.target)).not.toContain('[data-tour="overview"]')
  })

  it('has Arabic copy for every step and button', async () => {
    await act(() => i18n.changeLanguage('ar'))
    restartTour()
    const copy = [
      ...steps().map((step) => step.content),
      ...Object.values(joyride.props?.locale as Record<string, string>),
    ]
    expect(copy.filter((text) => !/[\u0600-\u06FF]/.test(text))).toEqual([])
  })
})
