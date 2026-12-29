import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'

const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: client, default: client }))

import { Toaster } from '@/components/ui/toaster'
import { DeletionRequestReview } from './DeletionRequestReview'
import { MyDeletionRequest } from './MyDeletionRequest'

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } })
const request = {
  id: 4,
  status: 'pending',
  created_at: '2026-12-01T00:00:00Z',
  due_at: '2026-12-31T12:00:00Z',
  decided_at: null,
  decision_note: null,
}
const row = { ...request, user_id: 9, user_email: 'marlow@example.com', user_name: 'Marlow' }

const show = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
      <Toaster />
    </QueryClientProvider>
  )

beforeEach(() => {
  client.get.mockReset()
  client.post.mockReset()
  client.delete.mockReset()
})

describe('MyDeletionRequest', () => {
  it('sends a request only after DELETE is typed, then shows its status', async () => {
    client.get.mockImplementationOnce(() => ok(null)).mockImplementation(() => ok(request))
    client.post.mockImplementation(() => ok(request))
    show(<MyDeletionRequest />)
    fireEvent.click(await screen.findByRole('button', { name: 'Request deletion' }))
    const send = screen.getByRole('button', { name: 'Send request' })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } })
    fireEvent.click(send)
    expect(await screen.findByText(/waiting for an admin/i)).toBeInTheDocument()
    expect(client.post).toHaveBeenCalledWith('/gdpr/delete')
    expect(screen.queryByRole('button', { name: 'Request deletion' })).not.toBeInTheDocument()
  })

  it('says when the request was not sent', async () => {
    client.get.mockImplementation(() => ok(null))
    client.post.mockRejectedValue(new Error('500'))
    show(<MyDeletionRequest />)
    fireEvent.click(await screen.findByRole('button', { name: 'Request deletion' }))
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByText('Deletion request not sent')).toBeInTheDocument()
  })

  it('withdraws an open request', async () => {
    client.get.mockImplementation(() => ok(request))
    client.delete.mockImplementation(() => ok({ ...request, status: 'cancelled' }))
    show(<MyDeletionRequest />)
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw request' }))
    await waitFor(() => expect(client.delete).toHaveBeenCalledWith('/gdpr/delete'))
  })

  it('shows why a request was declined and allows another', async () => {
    client.get.mockImplementation(() =>
      ok({ ...request, status: 'rejected', decision_note: 'Invoices must be kept.' })
    )
    show(<MyDeletionRequest />)
    expect(await screen.findByText(/Invoices must be kept\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Request deletion' })).toBeInTheDocument()
  })

  it('does not offer a request while the status is unknown', async () => {
    client.get.mockRejectedValue(new Error('500'))
    show(<MyDeletionRequest />)
    expect(await screen.findByText(/could not be loaded/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Request deletion' })).not.toBeInTheDocument()
  })
})

describe('DeletionRequestReview', () => {
  it('erases an account only after DELETE is typed', async () => {
    client.get.mockImplementation(() => ok([row]))
    client.post.mockImplementation(() => ok({ ...row, status: 'completed' }))
    show(<DeletionRequestReview />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account of Marlow' }))
    const confirm = screen.getByRole('button', { name: 'Delete account' })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } })
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(client.post).toHaveBeenCalledWith('/gdpr/deletion-requests/4/approve', {
        confirmation: 'CONFIRM_DELETE',
      })
    )
  })

  it('needs a reason to decline', async () => {
    client.get.mockImplementation(() => ok([row]))
    client.post.mockImplementation(() => ok({ ...row, status: 'rejected' }))
    show(<DeletionRequestReview />)
    fireEvent.click(await screen.findByRole('button', { name: 'Decline request of Marlow' }))
    const confirm = screen.getByRole('button', { name: 'Decline request' })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'Legal hold' } })
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(client.post).toHaveBeenCalledWith('/gdpr/deletion-requests/4/reject', {
        note: 'Legal hold',
      })
    )
  })

  it("shows the server's reason when a decision is refused", async () => {
    client.get.mockImplementation(() => ok([row]))
    client.post.mockRejectedValue({
      response: { data: { detail: 'Another admin must approve your own deletion request' } },
    })
    show(<DeletionRequestReview />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account of Marlow' }))
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }))
    expect(await screen.findByText(/Another admin must approve/)).toBeInTheDocument()
  })

  it('does not call a failed load an empty list', async () => {
    client.get.mockRejectedValue(new Error('500'))
    show(<DeletionRequestReview />)
    expect(await screen.findByText(/could not be loaded/i)).toBeInTheDocument()
    expect(screen.queryByText(/no deletion requests/i)).not.toBeInTheDocument()
  })
})
