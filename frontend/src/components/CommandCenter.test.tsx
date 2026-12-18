import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { CommandCenter } from './CommandCenter'

vi.mock('@/api/hooks/useTenantDashboard', () => ({
  useCommandCenter: vi.fn(),
}))

import { useCommandCenter } from '@/api/hooks/useTenantDashboard'

const mockUseCommandCenter = useCommandCenter as ReturnType<typeof vi.fn>

const item = {
  campaign_id: 7,
  campaign_name: 'Spring Sale',
  platform: 'meta',
  status: 'active',
  spend: 100,
  revenue: 400,
  roas: 4,
  cpa: 5,
  ctr: 2,
  conversions: 20,
  scaling_score: 0.42,
  health_score: 81.5,
  action: 'scale' as const,
  signals: { roas_momentum: 0.5, cpa_delta: -0.1, cvr_delta: 0.2, ctr_delta: 0 },
  recommendations: ['Increase budget by 15%', 'Duplicate the top ad set'],
}

describe('CommandCenter (stored nightly scores, B-079)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('says when scores are from and how many campaigns are unscored', () => {
    mockUseCommandCenter.mockReturnValue({
      data: {
        items: [item],
        scored_as_of: '2026-12-16',
        summary: { total: 1, scale: 1, watch: 0, fix: 0, unscored: 2 },
      },
      isLoading: false,
      error: null,
    })
    render(<CommandCenter tenantId={1} />)
    expect(screen.getByText(/Scores from 2026-12-16/)).toBeInTheDocument()
    expect(screen.getByText(/2 campaigns not scored yet/)).toBeInTheDocument()
  })

  it('explains when there are no scores yet', () => {
    mockUseCommandCenter.mockReturnValue({
      data: {
        items: [],
        scored_as_of: null,
        summary: { total: 0, scale: 0, watch: 0, fix: 0, unscored: 3 },
      },
      isLoading: false,
      error: null,
    })
    render(<CommandCenter tenantId={1} />)
    expect(screen.getByText(/No scores yet/)).toBeInTheDocument()
  })

  it('shows the stored recommendations when a row is expanded', () => {
    mockUseCommandCenter.mockReturnValue({
      data: {
        items: [item],
        scored_as_of: '2026-12-16',
        summary: { total: 1, scale: 1, watch: 0, fix: 0, unscored: 0 },
      },
      isLoading: false,
      error: null,
    })
    render(<CommandCenter tenantId={1} />)
    fireEvent.click(screen.getByText('Spring Sale'))
    expect(screen.getByText('Increase budget by 15%')).toBeInTheDocument()
    expect(screen.getByText('Duplicate the top ad set')).toBeInTheDocument()
  })

  it('expands a row from an accessible button', () => {
    mockUseCommandCenter.mockReturnValue({
      data: {
        items: [item],
        scored_as_of: '2026-12-16',
        summary: { total: 1, scale: 1, watch: 0, fix: 0, unscored: 0 },
      },
      isLoading: false,
      error: null,
    })
    render(<CommandCenter tenantId={1} />)
    const toggle = screen.getByRole('button', { name: /Spring Sale/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Increase budget by 15%')).toBeInTheDocument()
  })
})
