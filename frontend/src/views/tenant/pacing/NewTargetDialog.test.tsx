/**
 * New Target dialog: validates input, sends the backend's create body, and
 * picks alert recipients from the workspace's active users (owner decision:
 * recipients are user IDs, never free-form addresses).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import en from '@/i18n/locales/en/translation.json'

// Real English copy, so a missing translation key fails the test.
function translate(key: string, vars?: Record<string, unknown>): string {
  const value = key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en)
  if (typeof value !== 'string') return `MISSING:${key}`
  return value.replace(/\{\{(\w+)\}\}/g, (_, name) => String(vars?.[name] ?? ''))
}

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate, i18n: { language: 'en', dir: () => 'ltr' } }),
}))

const create = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }))

vi.mock('@/api/pacing', () => ({
  useCreateTarget: () => create,
}))

const team = vi.hoisted(() => ({
  data: [] as Array<Record<string, unknown>>,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
}))

const ACTIVE_OPS = { id: 5, tenant_id: 1, email: 'ops@example.com', full_name: 'Ops Lead', role: 'manager', is_active: true }
const ACTIVE_FIN = { id: 7, tenant_id: 1, email: 'fin@example.com', full_name: 'Finance', role: 'analyst', is_active: true }
const INACTIVE = { id: 6, tenant_id: 1, email: 'gone@example.com', full_name: 'Gone User', role: 'analyst', is_active: false }

vi.mock('@/api/team', () => ({
  useTeamMembers: () => team,
}))

import { NewTargetDialog } from './NewTargetDialog'

function fill(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function fillValidForm() {
  fill(/^Name/, 'December spend')
  fill(/^Target value/, '15000')
  fill(/^Start date/, '2026-12-01')
  fill(/^End date/, '2026-12-31')
}

describe('NewTargetDialog', () => {
  beforeEach(() => {
    create.mutateAsync.mockReset()
    team.data = [ACTIVE_OPS, INACTIVE, ACTIVE_FIN]
    team.isLoading = false
    team.isError = false
    team.refetch.mockReset()
  })

  it('refuses to submit without the required fields', () => {
    render(<NewTargetDialog open onOpenChange={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    expect(screen.getByText('Enter a name.')).toBeInTheDocument()
    expect(screen.getByText('Enter a value above 0.')).toBeInTheDocument()
    expect(screen.getByText('Choose a start date.')).toBeInTheDocument()
    expect(screen.getByText('Choose an end date.')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Name/)).toHaveFocus()
    expect(create.mutateAsync).not.toHaveBeenCalled()
  })

  it('refuses an end date before the start date', () => {
    render(<NewTargetDialog open onOpenChange={() => {}} />)
    fillValidForm()
    fill(/^End date/, '2026-11-01')

    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    expect(screen.getByText('The end date must be on or after the start date.')).toBeInTheDocument()
    expect(create.mutateAsync).not.toHaveBeenCalled()
  })

  it('creates the target with the chosen recipients and closes', async () => {
    create.mutateAsync.mockResolvedValue({ id: 't-9' })
    const onOpenChange = vi.fn()
    const onCreated = vi.fn()
    render(<NewTargetDialog open onOpenChange={onOpenChange} onCreated={onCreated} />)
    fillValidForm()
    fireEvent.click(screen.getByRole('checkbox', { name: /Ops Lead/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'WhatsApp' }))

    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    await waitFor(() =>
      expect(create.mutateAsync).toHaveBeenCalledWith({
        name: 'December spend',
        metricType: 'spend',
        targetValue: 15000,
        periodType: 'monthly',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        platform: undefined,
        warningThresholdPct: 10,
        criticalThresholdPct: 20,
        notifySlack: true,
        notifyEmail: true,
        notifyWhatsapp: true,
        notificationRecipients: [5],
      })
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onCreated).toHaveBeenCalledWith('December spend')
  })

  it('offers only active users as recipients', () => {
    render(<NewTargetDialog open onOpenChange={() => {}} />)

    expect(screen.getByRole('checkbox', { name: /Ops Lead/ })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Gone User/ })).not.toBeInTheDocument()
  })

  it('shows the server reason when creation is refused', async () => {
    create.mutateAsync.mockRejectedValue({
      response: { status: 422, data: { detail: 'Alert recipients must be active users of this workspace; not allowed: [5]' } },
    })
    render(<NewTargetDialog open onOpenChange={() => {}} />)
    fillValidForm()
    fireEvent.click(screen.getByRole('checkbox', { name: /Ops Lead/ }))

    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Alert recipients must be active users')
    // The member list may be stale (someone was deactivated): reload it.
    expect(team.refetch).toHaveBeenCalled()
  })

  it('marks the end date itself when it is before the start date', () => {
    render(<NewTargetDialog open onOpenChange={() => {}} />)
    fillValidForm()
    fill(/^End date/, '2026-11-01')

    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    expect(screen.getByLabelText(/^End date/)).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText(/^End date/)).toHaveFocus()
  })

  it('refuses empty thresholds instead of saving 0', () => {
    render(<NewTargetDialog open onOpenChange={() => {}} />)
    fillValidForm()
    fireEvent.click(screen.getByRole('checkbox', { name: /Ops Lead/ }))
    fill(/^Warning at/, '')

    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    expect(screen.getByLabelText(/^Warning at/)).toHaveAttribute('aria-invalid', 'true')
    expect(create.mutateAsync).not.toHaveBeenCalled()
  })

  it('needs a recipient when e-mail or WhatsApp alerts are on', () => {
    render(<NewTargetDialog open onOpenChange={() => {}} />)
    fillValidForm()

    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    expect(screen.getByText('Choose at least one recipient for email or WhatsApp alerts.')).toBeInTheDocument()
    expect(create.mutateAsync).not.toHaveBeenCalled()
  })

  it('sends only recipients who are still active', async () => {
    create.mutateAsync.mockResolvedValue({ id: 't-1' })
    const { rerender } = render(<NewTargetDialog open onOpenChange={() => {}} />)
    fillValidForm()
    fireEvent.click(screen.getByRole('checkbox', { name: /Ops Lead/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Finance/ }))

    // Finance is deactivated while the dialog is open and the list reloads.
    team.data = [ACTIVE_OPS, { ...ACTIVE_FIN, is_active: false }]
    rerender(<NewTargetDialog open onOpenChange={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    await waitFor(() => expect(create.mutateAsync).toHaveBeenCalled())
    expect(create.mutateAsync.mock.calls[0][0].notificationRecipients).toEqual([5])
  })

  it('says when members are still loading', () => {
    team.data = []
    team.isLoading = true
    render(<NewTargetDialog open onOpenChange={() => {}} />)

    expect(screen.getByText('Loading workspace members…')).toBeInTheDocument()
  })
})
