import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'

const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/api/client', () => ({ apiClient: client }))

import ModelExplainability from './ModelExplainability'

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ModelExplainability />
      </MemoryRouter>
    </QueryClientProvider>
  )

const SAMPLE = /94\.2|3\.2x|3x higher|82%|\b0\.42|42%|Budget × CTR|High-quality creative|bid by 20%|\$500/

describe('ModelExplainability', () => {
  beforeEach(() => {
    client.get.mockReset()
    client.post.mockReset()
  })

  it.each([
    ['failed requests', () => client.get.mockRejectedValue(new Error('404')), /could not be loaded/i],
    ['empty responses', () => client.get.mockResolvedValue({ data: { data: null } }), /no data yet/i],
  ])('shows no sample explanation on any tab with %s', async (_name, arrange, message) => {
    arrange()
    const { container } = renderPage()
    expect((await screen.findAllByText(message)).length).toBeGreaterThan(0)
    for (const tab of ['SHAP Analysis', 'LIME Explanations', 'LTV Predictions', 'Overview']) {
      fireEvent.click(screen.getByRole('button', { name: tab }))
      expect(container.textContent).not.toMatch(SAMPLE)
    }
  })

  it('shows the feature importance the API returns', async () => {
    client.get.mockImplementation((url: string) =>
      Promise.resolve({
        data: {
          data: url.endsWith('/feature-importance')
            ? [{ feature: 'recency', importance: 0.314, direction: 'positive', description: '' }]
            : null,
        },
      })
    )
    renderPage()
    expect(await screen.findByText('recency')).toBeInTheDocument()
    expect(screen.getByText('31.4%')).toBeInTheDocument()
  })

  it('says so when an LTV prediction fails', async () => {
    client.get.mockResolvedValue({ data: { data: null } })
    client.post.mockRejectedValue(new Error('404'))
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'LTV Predictions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Calculate LTV' }))
    expect(await screen.findByText(/could not be loaded/i)).toBeInTheDocument()
  })
})
