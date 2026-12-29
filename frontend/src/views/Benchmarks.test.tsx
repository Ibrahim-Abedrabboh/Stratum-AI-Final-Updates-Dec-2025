import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'

const get = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', () => ({ default: { get } }))
vi.mock('@/api/hooks', () => ({
  useCompetitors: () => ({ data: { items: [] }, isLoading: false, refetch: vi.fn() }),
}))

import { Benchmarks } from './Benchmarks'

const renderPage = () =>
  render(
    <MemoryRouter>
      <Benchmarks />
    </MemoryRouter>
  )
const refresh = () => fireEvent.click(screen.getByRole('button', { name: /refresh/i }))

describe('Benchmarks', () => {
  beforeEach(() => {
    get.mockReset()
  })

  it('shows no metric cards or radar before anything is loaded', () => {
    renderPage()
    expect(screen.queryByText('ROAS')).not.toBeInTheDocument()
    expect(screen.queryByTestId('benchmark-radar')).not.toBeInTheDocument()
  })

  it('says there is no data when the API has nothing to compare', async () => {
    get.mockResolvedValue({ data: { metrics: [] } })
    renderPage()
    refresh()
    expect((await screen.findAllByText(/no data yet/i)).length).toBeGreaterThan(0)
    expect(screen.queryByTestId('benchmark-radar')).not.toBeInTheDocument()
  })

  it('says so when the request fails', async () => {
    get.mockRejectedValue(new Error('500'))
    renderPage()
    refresh()
    expect((await screen.findAllByText(/could not be loaded/i)).length).toBeGreaterThan(0)
  })

  it('shows the figures the API returns, including a measured zero', async () => {
    const row = (metric: string, your_value: number) => ({
      metric,
      your_value,
      benchmark_median: 2.5,
      your_percentile: 63,
      is_higher_better: true,
    })
    get.mockResolvedValue({ data: { metrics: [row('roas', 3.17), row('ctr', 0), row('cvr', 1.9)] } })
    renderPage()
    refresh()
    expect(await screen.findByText('3.17x')).toBeInTheDocument()
    expect(screen.getByText('0.0%')).toBeInTheDocument()
    expect(screen.getByTestId('benchmark-radar')).toBeInTheDocument()
  })

  it('shows no percentile for cost metrics, where the API ranking is unreliable', async () => {
    get.mockResolvedValue({
      data: {
        metrics: [
          {
            metric: 'cpc',
            your_value: 0.05,
            benchmark_median: 0.8,
            your_percentile: 10,
            is_higher_better: false,
          },
        ],
      },
    })
    renderPage()
    refresh()
    expect(await screen.findByText('CPC')).toBeInTheDocument()
    expect(screen.queryByText(/percentile 10/i)).not.toBeInTheDocument()
  })
})
