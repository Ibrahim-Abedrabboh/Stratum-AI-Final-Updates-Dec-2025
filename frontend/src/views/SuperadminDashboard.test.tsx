import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'

const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/api/client', () => ({ default: client, apiClient: client }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { name: 'Admin' } }) }))
vi.mock('@/hooks/usePriceMetrics', () => ({ usePriceMetrics: () => ({ showPriceMetrics: true }) }))

import SuperadminDashboard from './SuperadminDashboard'

const renderPage = () =>
  render(
    <MemoryRouter>
      <SuperadminDashboard />
    </MemoryRouter>
  )
const openTab = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } })
const REASSURING =
  /No tenants at high churn risk|within their usage limits|All Clear|No tenants found|No audit logs found|No invoices found|No active subscriptions|Loading health/

describe('SuperadminDashboard', () => {
  beforeEach(() => {
    client.get.mockReset()
  })

  it('never reads as all clear when the requests fail', async () => {
    client.get.mockRejectedValue(new Error('500'))
    const { container } = renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded.*churn risk/i)
    for (const tab of ['Overview', 'Tenants', 'Churn Risk', 'Audit Log', 'Billing']) {
      openTab(tab)
      expect(container.textContent).not.toMatch(REASSURING)
    }
    openTab('Churn Risk')
    expect(container.textContent).not.toMatch(/\$0|0%/)
  })

  it('says all clear only when the API returned an empty list', async () => {
    client.get.mockImplementation((url: string) =>
      url.includes('/churn') ? ok({ at_risk_tenants: [] }) : Promise.reject(new Error('500'))
    )
    renderPage()
    expect(await screen.findByText(/No tenants at high churn risk/)).toBeInTheDocument()
  })

  it('shows no MRR or billing date a subscription does not have', async () => {
    client.get.mockImplementation((url: string) =>
      url.includes('/billing/subscriptions')
        ? ok({ subscriptions: [{ id: 1, tenant_id: 4, tenant_name: 'Real Co', plan_name: 'pro', status: 'active' }] })
        : Promise.reject(new Error('500'))
    )
    renderPage()
    await screen.findByRole('alert')
    openTab('Billing')
    openTab('Subscriptions')
    const row = screen.getByText('Real Co').closest('tr')
    expect(row?.textContent).not.toMatch(/\$0/)
    expect(row?.textContent).not.toContain(new Date().toLocaleDateString())
  })
})
