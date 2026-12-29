/** Event Volume bars must be scaled inside a container with a real height. */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const stats = vi.hoisted(() => ({
  daily: [
    { date: '2026-12-01', count: 50 },
    { date: '2026-12-02', count: 200 },
  ] as Array<{ date: string; count: number }>,
}))

vi.mock('@/api/cdp', async (importOriginal) => {
  const none = () => ({ data: undefined, isLoading: false, refetch: vi.fn() })
  return {
    ...(await importOriginal<object>()),
    useCDPHealth: none,
    useProfileStatistics: none,
    useSegments: none,
    useAnomalySummary: none,
    useEventStatistics: () => ({
      data: { daily_volume: stats.daily, events_by_name: [] },
      isLoading: false,
      refetch: vi.fn(),
    }),
  }
})

import CDPDashboard from './CDPDashboard'

const renderPage = () =>
  render(
    <MemoryRouter>
      <CDPDashboard />
    </MemoryRouter>
  )

describe('CDP Event Volume chart', () => {
  it('scales each bar inside a full-height track', () => {
    renderPage()
    const small = screen.getByTitle('2026-12-01: 50 events')
    const large = screen.getByTitle('2026-12-02: 200 events')
    expect(small.style.height).toBe('25%')
    expect(large.style.height).toBe('100%')
    // A percentage height only resolves when the parents have a set height.
    expect(small.parentElement).toHaveClass('flex-1', 'min-h-0')
    expect(small.parentElement?.parentElement).toHaveClass('h-full')
  })

  it('says there is no data when there are no days', () => {
    stats.daily = []
    renderPage()
    expect(screen.getByText('No event data available')).toBeInTheDocument()
  })
})
