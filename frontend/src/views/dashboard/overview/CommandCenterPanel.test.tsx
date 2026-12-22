import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const hooks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  dismissAsync: vi.fn(),
  isPending: false,
  role: 'manager',
  dismissedCount: 0,
}));

// The panel offers Apply and Dismiss only to the roles the server accepts.
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { tenant_id: 1, role: hooks.role } }),
}));

const scaleItem = {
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
  recommendations: ['Increase budget'],
};
const watchItem = {
  ...scaleItem,
  campaign_id: 8,
  campaign_name: 'Steady',
  action: 'watch' as const,
};

vi.mock('@/api/hooks/useTenantDashboard', () => ({
  useCommandCenter: () => ({
    data: {
      items: [scaleItem, watchItem],
      scored_as_of: '2026-12-19',
      summary: {
        total: 2,
        scale: 1,
        watch: 1,
        fix: 0,
        unscored: 0,
        dismissed: hooks.dismissedCount,
      },
    },
    isLoading: false,
    error: null,
  }),
  useApplyCommandCenterAction: () => ({
    mutateAsync: hooks.mutateAsync,
    isPending: hooks.isPending,
  }),
  useDismissCommandCenterRecommendation: () => ({
    mutateAsync: hooks.dismissAsync,
    isPending: false,
  }),
}));

import { CommandCenterPanel } from './CommandCenterPanel';

function openRow(name: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
}

describe('CommandCenterPanel Apply', () => {
  beforeEach(() => {
    hooks.mutateAsync.mockReset();
    hooks.dismissAsync.mockReset();
    hooks.role = 'manager';
    hooks.dismissedCount = 0;
  });

  it('confirms the budget change, then queues it and reports approval needed', async () => {
    hooks.mutateAsync.mockResolvedValue({
      auto_approved: false,
      requires_approval: true,
      reason: 'Approval required for all actions',
    });
    render(<CommandCenterPanel tenantId={1} />);
    openRow('Spring Sale');
    fireEvent.click(screen.getByRole('button', { name: 'Apply Action' }));

    expect(screen.getAllByText(/Raise the daily budget by 20%/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/goes through the trust gate/i).length).toBeGreaterThan(0);
    expect(hooks.mutateAsync).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Queue budget increase' }));

    await waitFor(() =>
      expect(hooks.mutateAsync).toHaveBeenCalledWith({
        campaignId: 7,
        expectedAction: 'scale',
        scoreDate: '2026-12-19',
      })
    );
    const status = await screen.findByText(/Spring Sale: queued and waiting for approval/i);
    expect(status.closest('[role="status"]')).not.toBeNull();
  });

  it('shows the trust gate block reason when the action is refused', async () => {
    hooks.mutateAsync.mockRejectedValue({
      response: {
        status: 409,
        data: {
          detail: 'Signal health is no_data. Action blocked — manual intervention required.',
        },
      },
    });
    render(<CommandCenterPanel tenantId={1} />);
    openRow('Spring Sale');
    fireEvent.click(screen.getByRole('button', { name: 'Apply Action' }));
    fireEvent.click(screen.getByRole('button', { name: 'Queue budget increase' }));

    const message = await screen.findByText(/Signal health is no_data/);
    expect(message.closest('[role="alert"]')).not.toBeNull();
  });

  it('has nothing to apply for a watch campaign', () => {
    render(<CommandCenterPanel tenantId={1} />);
    openRow('Steady');
    const apply = screen.getByRole('button', { name: 'Apply Action' });
    expect(apply).toBeDisabled();
  });

  it('confirms Dismiss, then hides the recommendation until it changes', async () => {
    hooks.dismissAsync.mockResolvedValue({ already_dismissed: false });
    render(<CommandCenterPanel tenantId={1} />);
    openRow('Spring Sale');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(screen.getAllByText(/until its recommendation changes/i).length).toBeGreaterThan(0);
    expect(hooks.dismissAsync).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss recommendation' }));

    await waitFor(() =>
      expect(hooks.dismissAsync).toHaveBeenCalledWith({
        campaignId: 7,
        expectedAction: 'scale',
        scoreDate: '2026-12-19',
      })
    );
    const status = await screen.findByText(/Spring Sale: dismissed until its recommendation changes/i);
    expect(status.closest('[role="status"]')).not.toBeNull();
    expect(hooks.mutateAsync).not.toHaveBeenCalled();
  });

  it('can dismiss a watch campaign and reports a refused dismissal', async () => {
    hooks.dismissAsync.mockRejectedValue({
      response: { status: 409, data: { detail: 'The campaign\'s score has changed.' } },
    });
    render(<CommandCenterPanel tenantId={1} />);
    openRow('Steady');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss recommendation' }));

    const message = await screen.findByText(/score has changed/);
    expect(message.closest('[role="alert"]')).not.toBeNull();
  });

  it('offers no Apply or Dismiss to roles the server would refuse', () => {
    hooks.role = 'analyst';
    render(<CommandCenterPanel tenantId={1} />);
    openRow('Spring Sale');

    const dismiss = screen.getByRole('button', { name: 'Dismiss' });
    expect(dismiss).toBeDisabled();
    expect(dismiss).toHaveAttribute('title', 'Managers and admins only');
    expect(screen.getByRole('button', { name: 'Apply Action' })).toBeDisabled();
    // The reason is visible text too, not only a tooltip on a disabled button.
    expect(screen.getByText(/Apply and Dismiss are available to managers and admins/)).toBeInTheDocument();
  });

  it('uses the singular for one dismissed recommendation', () => {
    hooks.dismissedCount = 1;
    render(<CommandCenterPanel tenantId={1} />);

    expect(screen.getByText('1 recommendation dismissed until it changes.')).toBeInTheDocument();
  });

  it('says how many recommendations are dismissed', () => {
    hooks.dismissedCount = 2;
    render(<CommandCenterPanel tenantId={1} />);

    expect(screen.getByText(/2 recommendations dismissed until they change/)).toBeInTheDocument();
  });
});
