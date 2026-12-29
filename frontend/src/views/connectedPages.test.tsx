/**
 * Pages that called routes the API does not serve, or misread its replies.
 * `serve` answers only the listed routes, as the real API does; anything else
 * is a 404, so a wrong address fails here.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import type { ReactElement } from 'react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'
import { apiClient } from '@/api/client'
import { campaignsApi } from '@/api/campaigns'
import { Toaster } from '@/components/ui/toaster'
import { useToast } from '@/components/ui/use-toast'

const logout = vi.hoisted(() => vi.fn())
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '1', role: 'admin', name: 'Admin' }, logout }),
}))
vi.mock('@/components/primitives/theme/ThemeProvider', async (original) => ({
  ...(await original<object>()),
  useTheme: () => ({ theme: 'light', setTheme: vi.fn() }),
}))
vi.mock('@/hooks/usePriceMetrics', () => ({ usePriceMetrics: () => ({ showPriceMetrics: true }) }))

import Assets from './Assets'
import { Settings } from './Settings'
import KGProblemDetection from './knowledge-graph/KGProblemDetection'
import KGRevenueAttribution from './knowledge-graph/KGRevenueAttribution'
import PortalDashboard from './portal/PortalDashboard'
import ABTesting from './tenant/ABTesting'
import AuditLog from './tenant/AuditLog'
import CampaignBuilder from './tenant/CampaignBuilder'
import CampaignDrafts from './tenant/CampaignDrafts'
import ClientAssignments from './tenant/ClientAssignments'
import DeadLetterQueue from './tenant/DeadLetterQueue'

type Handler = (body: Record<string, unknown>) => unknown
let sent: Array<{ call: string; body: Record<string, unknown> }>
const realAdapter = apiClient.defaults.adapter

const serve = (routes: Record<string, unknown | Handler>) => {
  apiClient.defaults.adapter = async (config) => {
    const call = `${config.method} ${config.url?.split('?')[0]}`
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : {}
    sent.push({ call, body })
    if (!(call in routes)) {
      throw new AxiosError('404', 'ERR_BAD_REQUEST', config, null, {
        status: 404, statusText: '', headers: {}, config, data: { detail: 'Not Found' },
      })
    }
    const reply = routes[call]
    const data = typeof reply === 'function' ? (reply as Handler)(body) : reply
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  }
}
const call = (name: string) => sent.find((s) => s.call === name)

const show = (ui: ReactElement, path = '/', pattern = '*') =>
  render(
    <HelmetProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={pattern} element={ui} />
            <Route path="*" element={<p>Other page</p>} />
          </Routes>
          <Toaster />
        </MemoryRouter>
      </QueryClientProvider>
    </HelmetProvider>
  )

beforeEach(() => {
  sent = []
  serve({})
  vi.stubGlobal('confirm', () => true)
})
afterEach(() => {
  const { result } = renderHook(() => useToast())
  act(() => result.current.dismiss())
  apiClient.defaults.adapter = realAdapter
  vi.unstubAllGlobals()
  logout.mockReset()
})

const DRAFT = {
  id: 'd1',
  name: 'Spring launch',
  platform: 'meta',
  ad_account_id: 'a1',
  status: 'draft',
  draft_json: {
    objective: 'leads',
    budget: { type: 'daily', amount: 75, currency: 'KWD' },
    schedule: { start: '2027-01-05', end: null },
    targeting: { locations: ['Kuwait'], ageMin: 21, ageMax: 50, genders: ['all'] },
    creatives: [],
  },
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-02T00:00:00Z',
}
const BUILDER = '/campaign-builder/tenant/7/campaign-drafts'

describe('Campaign drafts', () => {
  it('lists the drafts the API has', async () => {
    serve({ [`get ${BUILDER}`]: { data: [DRAFT] } })
    show(<CampaignDrafts />, '/app/7/campaigns/drafts', '/app/:tenantId/campaigns/drafts')
    expect(await screen.findByText('Spring launch')).toBeInTheDocument()
    expect(screen.getByText('KWD 75/day')).toBeInTheDocument()
    expect(screen.queryByText(/created by/i)).not.toBeInTheDocument()
  })

  it('does not call a failed load an empty list', async () => {
    show(<CampaignDrafts />, '/app/7/campaigns/drafts', '/app/:tenantId/campaigns/drafts')
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded/i)
    expect(screen.queryByText('No Drafts Found')).not.toBeInTheDocument()
  })

  it('opens a draft with its content and saves the same draft', async () => {
    serve({
      [`get ${BUILDER}/d1`]: { data: DRAFT },
      [`put ${BUILDER}/d1`]: { data: DRAFT },
    })
    show(<CampaignBuilder />, '/app/7/campaigns/drafts/d1', '/app/:tenantId/campaigns/drafts/:draftId')
    fireEvent.click(await screen.findByRole('button', { name: /next|continue/i }))
    const name = await screen.findByDisplayValue('Spring launch')
    fireEvent.change(name, { target: { value: 'Spring launch 2' } })
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))
    await waitFor(() => expect(call(`put ${BUILDER}/d1`)).toBeDefined())
    const { body } = call(`put ${BUILDER}/d1`)!
    expect(body.name).toBe('Spring launch 2')
    expect(body.draft_json).toMatchObject({ objective: 'leads', budget: { amount: 75, currency: 'KWD' } })
    expect(call(`post ${BUILDER}`)).toBeUndefined()
  })

  it('offers no editing when the draft cannot be loaded', async () => {
    show(<CampaignBuilder />, '/app/7/campaigns/drafts/d1', '/app/:tenantId/campaigns/drafts/:draftId')
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded/i)
    expect(screen.queryByRole('button', { name: /save draft/i })).not.toBeInTheDocument()
  })
})

describe('Change password', () => {
  const open = () =>
    show(<Settings />, '/dashboard/settings/security', '/dashboard/settings/:tab')
  const type = (values: string[]) =>
    ['Current Password', 'New Password', 'Confirm New Password'].forEach((label, i) =>
      fireEvent.change(screen.getByPlaceholderText(label), { target: { value: values[i] } })
    )

  it('changes it and signs out', async () => {
    serve({ 'post /users/me/password': { success: true, data: {} } })
    open()
    type(['OldPassw0rd', 'NewPassw0rd', 'NewPassw0rd'])
    fireEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    await waitFor(() => expect(logout).toHaveBeenCalled())
    expect(call('post /users/me/password')!.body).toEqual({
      current_password: 'OldPassw0rd',
      new_password: 'NewPassw0rd',
    })
  })

  it('stops when the new passwords differ', () => {
    open()
    type(['OldPassw0rd', 'NewPassw0rd', 'Different1'])
    fireEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/do not match/i)
    expect(call('post /users/me/password')).toBeUndefined()
  })

  it('says when the change is refused', async () => {
    open()
    type(['OldPassw0rd', 'NewPassw0rd', 'NewPassw0rd'])
    fireEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(logout).not.toHaveBeenCalled()
  })
})

describe('Client portal', () => {
  it('sends a request to the route that exists', async () => {
    serve({ 'post /clients/portal/requests': { success: true } })
    show(<PortalDashboard />)
    fireEvent.click((await screen.findAllByRole('button', { name: /request/i }))[0])
    fireEvent.change(screen.getAllByRole('textbox').slice(-1)[0], { target: { value: 'Pause it' } })
    fireEvent.click(screen.getByRole('button', { name: /submit/i }))
    expect(await screen.findByText('Request Submitted')).toBeInTheDocument()
  })
})

describe('Client assignments', () => {
  it('shows who is assigned and changes the primary contact', async () => {
    const person = { user_name: 'Sam Lee', user_email: 's@x.io', user_role: 'analyst', created_at: '' }
    serve({
      'get /clients': { data: { items: [{ id: 3, name: 'Real client' }], total: 1 } },
      'get /users': { data: [] },
      'get /clients/3/assignments': { data: [{ id: 90, user_id: 5, is_primary: false, ...person }] },
      'patch /clients/3/assignments/5': { data: {} },
    })
    show(<ClientAssignments />)
    expect(await screen.findByText('Sam Lee')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Set as primary' }))
    expect(await screen.findByText('Primary')).toBeInTheDocument()
  })
})

describe('Knowledge graph', () => {
  it('shows the problems the API found, and what it could not check', async () => {
    serve({
      'get /knowledge-graph/insights/problems': {
        problems: [
          { id: 'p1', severity: 'high', category: 'revenue', title: 'Revenue is falling', description: 'Down 30%', detected_at: '2026-12-28T00:00:00Z', solutions: [] },
        ],
        total: 1,
        by_severity: { critical: 0, high: 1, medium: 0, low: 0 },
        unavailable: [{ key: 'blocked_automations', reason: 'no link' }],
      },
    })
    show(<KGProblemDetection />)
    expect(await screen.findByText('Revenue is falling')).toBeInTheDocument()
    expect(screen.getByText(/blocked automations/i)).toBeInTheDocument()
    expect(screen.queryByText(/revenue at risk/i)).not.toBeInTheDocument()
  })

  it('never says all is well when problems could not be loaded', async () => {
    show(<KGProblemDetection />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded/i)
    expect(screen.queryByText(/running smoothly|no issues found/i)).not.toBeInTheDocument()
  })

  it('shows revenue by channel from the API', async () => {
    serve({
      'get /knowledge-graph/analytics/revenue/by-channel': [
        { channel: 'meta', transaction_count: 4, revenue: 300, avg_order_value: 75 },
        { channel: 'google', transaction_count: 1, revenue: 100, avg_order_value: 100 },
      ],
    })
    show(<KGRevenueAttribution />)
    expect(await screen.findByText('$400')).toBeInTheDocument()
    expect(screen.getByText('75%')).toBeInTheDocument()
  })

  it('shows no $0 revenue when it could not be loaded', async () => {
    const { container } = show(<KGRevenueAttribution />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/\$0/)
  })
})

describe('Pages without a service behind them', () => {
  it.each([
    ['A/B testing', ABTesting, /no active|create your first/i],
    ['Dead letter queue', DeadLetterQueue, /no failed events|delivered successfully/i],
    ['Audit log', AuditLog, /no audit|no entries/i],
  ])('%s says it could not load instead of looking empty', async (_name, Page, reassuring) => {
    const { container } = show(<Page />, '/app/7/x', '/app/:tenantId/x')
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(/could not be loaded/i)
    expect(container.textContent).not.toMatch(reassuring)
  })
})

describe('Assets', () => {
  it('deletes the selected assets and keeps the selection when that fails', async () => {
    serve({ 'get /assets': { data: { items: [{ id: 4, name: 'Banner', asset_type: 'image' }], total: 1 } } })
    show(<Assets />)
    await screen.findByText('Banner')
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Some assets were not deleted')).toBeInTheDocument()
    expect(call('delete /assets/4')).toBeDefined()
  })

  it('does not say there are none when they could not be loaded', async () => {
    serve({})
    show(<Assets />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be loaded/i)
    expect(screen.queryByText('No assets yet')).toBeNull()
  })

  it('says when an upload failed', async () => {
    serve({ 'get /assets': { data: { items: [], total: 0 } } })
    const { container } = show(<Assets />)
    await screen.findByText('No assets yet')
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'banner.png', { type: 'image/png' })] } })
    expect(await screen.findByText('File not uploaded')).toBeInTheDocument()
  })
})

describe('Pausing a campaign', () => {
  it('never records a pause that the ad platform did not get', async () => {
    serve({ 'patch /campaigns/1': { data: {} } })
    await expect(campaignsApi.pauseCampaign('1')).rejects.toThrow(/not connected/i)
    expect(sent).toHaveLength(0)
  })
})
