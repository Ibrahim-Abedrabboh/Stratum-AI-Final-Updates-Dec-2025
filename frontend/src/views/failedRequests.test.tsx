/**
 * Forms that used to report success when the request failed. Every request
 * here is refused, so none of them may claim the work was done.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { AxiosError, type AxiosRequestConfig } from 'axios'
import type { ReactElement } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'
import { apiClient } from '@/api/client'
import { useToast } from '@/components/ui/use-toast'
import { Toaster } from '@/components/ui/toaster'
import { SlackIntegration } from '@/components/settings/SlackIntegration'
import { useTenantStore } from '@/stores/tenantStore'

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '1', role: 'admin', name: 'Admin' } }),
}))
vi.mock('@/components/primitives/theme/ThemeProvider', async (original) => ({
  ...(await original<object>()),
  useTheme: () => ({ theme: 'light', setTheme: vi.fn() }),
}))

import DripCampaignBuilder from './DripCampaignBuilder'
import GDPR from './GDPR'
import { Settings } from './Settings'
import PortalDashboard from './portal/PortalDashboard'
import AdAccounts from './tenant/AdAccounts'
import CampaignBuilder from './tenant/CampaignBuilder'
import ClientAssignments from './tenant/ClientAssignments'
import WhatsAppContacts from './whatsapp/WhatsAppContacts'
import WhatsAppTemplates from './whatsapp/WhatsAppTemplates'

type Reply = (config: AxiosRequestConfig) => unknown
const FAIL = Symbol('fail')
let sent: string[]
let bodies: unknown[]
const realAdapter = apiClient.defaults.adapter

/** Answer each request with data, or refuse it by returning FAIL. */
const serve = (reply: Reply = () => FAIL) => {
  apiClient.defaults.adapter = async (config) => {
    sent.push(`${config.method} ${config.url}`)
    bodies.push(config.data)
    const data = reply(config)
    if (data === FAIL) {
      throw new AxiosError('refused', 'ERR_BAD_REQUEST', config, null, {
        status: 400,
        statusText: '',
        headers: {},
        config,
        data: {},
      })
    }
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  }
}

const renderAt = (element: ReactElement, path = '/', pattern = '*') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={pattern} element={element} />
          <Route path="/app/7/campaigns/drafts" element={<p>Drafts page</p>} />
        </Routes>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>
  )

const SUCCESS = /demo mode|saved!|submitted|successful/i
const alertSpy = vi.fn()
const alerted = () => alertSpy.mock.calls.flat().join(' ')

beforeEach(() => {
  sent = []
  bodies = []
  serve()
  alertSpy.mockReset()
  vi.stubGlobal('alert', alertSpy)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
  localStorage.clear()
})
afterEach(() => {
  // Toasts live outside React, so one test's would show in the next.
  const { result } = renderHook(() => useToast())
  act(() => result.current.dismiss())
  apiClient.defaults.adapter = realAdapter
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Settings', () => {
  it('has no page-wide save button, which sent an empty update', () => {
    renderAt(<Settings />, '/dashboard/settings/security', '/dashboard/settings/:tab')
    expect(screen.queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument()
  })

  it('does not claim a deletion request was submitted', async () => {
    renderAt(<Settings />, '/dashboard/settings/gdpr', '/dashboard/settings/:tab')
    fireEvent.click(screen.getByRole('button', { name: /delete/i }))
    expect(await screen.findByText('Deletion request not sent')).toBeInTheDocument()
    expect(alerted()).not.toMatch(SUCCESS)
  })

  it('says when a data export fails', async () => {
    serve((c) => (c.url === '/users/me' ? { data: { id: 9 } } : FAIL))
    renderAt(<Settings />, '/dashboard/settings/gdpr', '/dashboard/settings/:tab')
    fireEvent.click(screen.getByRole('button', { name: /export/i }))
    expect(await screen.findByText('Export failed')).toBeInTheDocument()
    expect(JSON.parse(String(bodies[bodies.length - 1]))).toMatchObject({ user_id: 9 })
  })

  it('saves the company name, and says when it could not', async () => {
    useTenantStore.setState({ tenant: { id: 7, name: 'Old name', settings: {} } as never })
    renderAt(<Settings />, '/dashboard/settings/organization', '/dashboard/settings/:tab')
    fireEvent.change(screen.getByDisplayValue('Old name'), { target: { value: 'New name' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save organization' }))
    expect(await screen.findByText('Organization not saved')).toBeInTheDocument()
    expect(useTenantStore.getState().tenant?.name).toBe('Old name')

    serve((c) => (c.method === 'patch' ? { success: true, data: {} } : FAIL))
    fireEvent.click(screen.getByRole('button', { name: 'Save organization' }))
    await waitFor(() => expect(useTenantStore.getState().tenant?.name).toBe('New name'))
    expect(sent).toContain('patch /tenants/7')
    expect(JSON.parse(String(bodies[bodies.length - 1]))).toEqual({ name: 'New name' })
  })
})

describe('Data & Privacy page', () => {
  it('says when a deletion request or an export fails', async () => {
    renderAt(<GDPR />)
    expect(await screen.findByText('Consent records could not be loaded.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Export as JSON' }))
    expect(await screen.findByText('Export failed')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Request deletion' }))
    fireEvent.change(await screen.findByLabelText('Type DELETE to confirm'), {
      target: { value: 'DELETE' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit deletion request' }))
    expect(await screen.findByText('Deletion request not sent')).toBeInTheDocument()
  })
})

describe('Campaign builder', () => {
  const path = '/app/7/campaigns/new'
  const pattern = '/app/:tenantId/campaigns/new'

  it('stays on the page when a draft is not saved', async () => {
    renderAt(<CampaignBuilder />, path, pattern)
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }))
    expect(await screen.findByText('Draft not saved')).toBeInTheDocument()
    expect(screen.queryByText('Drafts page')).not.toBeInTheDocument()
    expect(alerted()).toBe('')
  })

  it('submits the same draft again when a submit is retried', async () => {
    serve((c) => (c.url?.endsWith('/submit') || c.method === 'get' ? FAIL : { data: { id: 'd1' } }))
    renderAt(<CampaignBuilder />, path, pattern)
    for (let i = 0; i < 10 && !screen.queryByRole('button', { name: /submit for approval/i }); i++) {
      fireEvent.click(screen.getByRole('button', { name: /next|continue/i }))
    }
    const submitted = () => sent.filter((r) => r.endsWith('/campaign-drafts/d1/submit')).length
    fireEvent.click(screen.getByRole('button', { name: /submit for approval/i }))
    expect(await screen.findByText('Not submitted for approval')).toBeInTheDocument()
    expect(submitted()).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /submit for approval/i }))
    await waitFor(() => expect(submitted()).toBe(2))
    expect(sent.filter((r) => /^post .*campaign-drafts$/.test(r))).toHaveLength(1)
    // Edits made after the first attempt must reach the draft before it is submitted.
    expect(sent.filter((r) => /^put .*campaign-drafts\/d1$/.test(r))).toHaveLength(1)
    expect(screen.queryByText('Drafts page')).not.toBeInTheDocument()
  })
})

describe('Drip campaign builder', () => {
  it.each([
    ['the server is unreachable', () => Promise.reject(new TypeError('offline'))],
    ['the server refuses it', () => Promise.resolve({ ok: false, json: async () => ({}) })],
  ])('does not claim a sequence was saved when %s', async (_name, reply) => {
    vi.mocked(fetch).mockImplementation(reply as never)
    renderAt(<DripCampaignBuilder />)
    fireEvent.click(screen.getByRole('button', { name: /^save/i }))
    expect(await screen.findByText('Sequence not saved')).toBeInTheDocument()
    expect(alerted()).toBe('')
    expect(localStorage.getItem('drip_sequence')).toBeNull()
  })
})

describe('Client portal', () => {
  it('keeps the request form open when it cannot be sent', async () => {
    renderAt(<PortalDashboard />)
    fireEvent.click((await screen.findAllByRole('button', { name: /request/i }))[0])
    const text = screen.getAllByRole('textbox').slice(-1)[0]
    fireEvent.change(text, { target: { value: 'Please pause it' } })
    fireEvent.click(screen.getByRole('button', { name: /submit/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/not sent/i)
    expect(screen.queryByText('Request Submitted')).not.toBeInTheDocument()
    expect(text).toHaveValue('Please pause it')
  })
})

describe('WhatsApp', () => {
  it('does not list a contact that was not created', async () => {
    renderAt(<WhatsAppContacts />)
    fireEvent.click(screen.getByRole('button', { name: /add contact/i }))
    fireEvent.change(screen.getByPlaceholderText('+1234567890'), { target: { value: '+15550001' } })
    fireEvent.submit(screen.getByPlaceholderText('+1234567890').closest('form')!)
    expect(await screen.findByText('Contact not added')).toBeInTheDocument()
    expect(screen.getByDisplayValue('+15550001')).toBeInTheDocument()
    expect(screen.queryByText(/\+15550001/)).not.toBeInTheDocument()
  })

  it('does not pretend to import contacts', async () => {
    const { container } = renderAt(<WhatsAppContacts />)
    fireEvent.click(screen.getByRole('button', { name: /import/i }))
    const input = document.querySelector('input[type="file"]') ?? container
    fireEvent.change(input, { target: { files: [new File(['a'], 'c.csv', { type: 'text/csv' })] } })
    fireEvent.click(screen.getByRole('button', { name: 'Import Contacts' }))
    expect(await screen.findByText('No contacts were imported')).toBeInTheDocument()
  })

  it('does not list a template that was not created', async () => {
    renderAt(<WhatsAppTemplates />)
    fireEvent.click(screen.getAllByRole('button', { name: /create template/i })[0])
    const form = document.querySelector('form')!
    const [name] = Array.from(form.querySelectorAll('input'))
    fireEvent.change(name, { target: { value: 'my_template' } })
    fireEvent.submit(form)
    expect(await screen.findByText('Template not created')).toBeInTheDocument()
    expect(screen.getByDisplayValue('my_template')).toBeInTheDocument()
  })
})

describe('Client assignments', () => {
  it('keeps a person assigned when removing them fails', async () => {
    serve((c) => {
      if (c.method !== 'get') return FAIL
      if (c.url === '/users') return { data: [] }
      if (c.url === '/clients/3/assignments') {
        return { data: [{ user_id: 5, user_name: 'Sam Lee', user_role: 'analyst', is_primary: false }] }
      }
      return { data: { items: [{ id: 3, name: 'Real client' }] } }
    })
    renderAt(<ClientAssignments />)
    expect(await screen.findByText('Sam Lee')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove assignment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }))
    expect(await screen.findByText('Person not removed')).toBeInTheDocument()
    expect(screen.getByText('Sam Lee')).toBeInTheDocument()
  })
})

describe('Ad accounts', () => {
  it('says when a sync fails', async () => {
    renderAt(<AdAccounts />, '/app/7/ad-accounts', '/app/:tenantId/ad-accounts')
    fireEvent.click(screen.getByRole('button', { name: /sync/i }))
    expect(await screen.findByText('Sync failed')).toBeInTheDocument()
  })
})

describe('Slack connection test', () => {
  it('fails when the server cannot be reached', async () => {
    renderAt(<SlackIntegration initialConfig={{ enabled: true, webhookUrl: 'https://hooks.test/x' }} />)
    fireEvent.click(screen.getByRole('button', { name: /test/i }))
    expect(await screen.findByText(/fail/i)).toBeInTheDocument()
  })
})
